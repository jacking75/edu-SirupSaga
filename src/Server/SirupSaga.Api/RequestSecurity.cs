using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using SirupSaga.Persistence;

namespace SirupSaga.Api;

public static class RequestSecurity
{
    public const string SessionCookie = "SirupSaga.Session";
    public const string CsrfCookie = "SirupSaga.Csrf";
    private static readonly ConcurrentDictionary<string, long> Nonces = new(StringComparer.Ordinal);

    public static CookieOptions Cookie(HttpContext context, IWebHostEnvironment environment) => new()
    {
        HttpOnly = true, Secure = !(environment.IsDevelopment() && context.Connection.RemoteIpAddress?.IsLoopback() == true),
        SameSite = SameSiteMode.Strict, Path = "/", MaxAge = TimeSpan.FromHours(12), IsEssential = true
    };

    public static bool CheckCsrf(HttpContext context, IConfiguration configuration)
    {
        var origin = context.Request.Headers.Origin.ToString();
        var expected = context.Request.Scheme + "://" + context.Request.Host;
        var allowed = (configuration["Api:Origins"] ?? "http://localhost:25041,http://127.0.0.1:25041").Split(',');
        if (origin != expected && !allowed.Contains(origin, StringComparer.Ordinal)) return false;
        var cookie = context.Request.Cookies[CsrfCookie] ?? "";
        var header = context.Request.Headers["X-CSRF-Token"].ToString();
        return cookie.Length == 64 && header.Length == 64 && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(cookie), Encoding.UTF8.GetBytes(header));
    }

    public static async Task<bool> CheckInternalAsync(HttpContext context, IConfiguration configuration, IWebHostEnvironment environment)
    {
        if (!(context.Request.IsHttps || environment.IsDevelopment() && context.Connection.RemoteIpAddress?.IsLoopback() == true)) return false;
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

    private static bool IsLoopback(this System.Net.IPAddress address) => System.Net.IPAddress.IsLoopback(address);
}
