using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
namespace SirupSaga.GameNode;
public static class NodeServiceSecurity
{
    private static readonly ConcurrentDictionary<string,long> Nonces = new(StringComparer.Ordinal);
    public static async Task<bool> CheckAsync(HttpContext context, IConfiguration configuration, IWebHostEnvironment environment)
    {
        if (!(context.Request.IsHttps || environment.IsDevelopment() && context.Connection.RemoteIpAddress is { } remote && System.Net.IPAddress.IsLoopback(remote))) return false;
        var key = configuration["SirupSaga:ServiceKey"];
        if (string.IsNullOrEmpty(key)) return false;
        byte[] keyBytes;
        try { keyBytes = Convert.FromBase64String(key); } catch (FormatException) { return false; }
        if (keyBytes.Length < 32) return false;
        var timestamp = context.Request.Headers["X-Service-Timestamp"].ToString();
        var nonce = context.Request.Headers["X-Service-Nonce"].ToString();
        var signature = context.Request.Headers["X-Service-Signature"].ToString();
        var clock = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (!long.TryParse(timestamp, out var time) || time < clock - 30_000 || time > clock + 30_000 || !Guid.TryParse(nonce, out _)) return false;
        if (context.Request.ContentLength is null or > 8192) return false;
        context.Request.EnableBuffering();
        using var buffer = new MemoryStream();
        await context.Request.Body.CopyToAsync(buffer, context.RequestAborted);
        context.Request.Body.Position = 0;
        if (buffer.Length > 8192) return false;
        var bodyHash = Convert.ToHexStringLower(SHA256.HashData(buffer.ToArray()));
        var signed = Encoding.UTF8.GetBytes(timestamp + "\n" + nonce + "\n" + bodyHash);
        var expected = HMACSHA256.HashData(keyBytes, signed);
        byte[] actual;
        try { actual = Convert.FromHexString(signature); } catch (FormatException) { return false; }
        if (!CryptographicOperations.FixedTimeEquals(expected, actual)) return false;
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var item in Nonces.Where(item => item.Value < now - 30_000)) Nonces.TryRemove(item.Key, out _);
        return Nonces.TryAdd(nonce, now);
    }

}
