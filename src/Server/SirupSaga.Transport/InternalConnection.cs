using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace SirupSaga.Transport;

public static class InternalConnection
{
    public static byte[] ServiceKey()
    {
        var value = Environment.GetEnvironmentVariable("SirupSaga__ServiceKey");
        var key = string.IsNullOrWhiteSpace(value) ? [] : Convert.FromBase64String(value);
        if (key.Length < 32) throw new InvalidOperationException("SirupSaga__ServiceKey requires 32 random bytes in base64");
        return key;
    }
    public static async Task<Stream> ServerAsync(TcpClient client, bool development, CancellationToken token)
    {
        Stream stream = client.GetStream();
        if (!development)
        {
            string path = Environment.GetEnvironmentVariable("SirupSaga__InternalCertificate")
                ?? throw new InvalidOperationException("Internal TLS certificate is required");
            var cert = X509CertificateLoader.LoadPkcs12FromFile(path,
                Environment.GetEnvironmentVariable("SirupSaga__InternalCertificatePassword"));
            var ssl = new SslStream(stream, leaveInnerStreamOpen: false);
            await ssl.AuthenticateAsServerAsync(new SslServerAuthenticationOptions
            {
                ServerCertificate = cert, ClientCertificateRequired = true,
                EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13
            }, token);
            stream = ssl;
        }
        byte[] nonce = RandomNumberGenerator.GetBytes(32);
        await stream.WriteAsync(nonce, token);
        byte[] response = new byte[32];
        await stream.ReadExactlyAsync(response, token);
        if (!CryptographicOperations.FixedTimeEquals(response, HMACSHA256.HashData(ServiceKey(), nonce)))
            throw new AuthenticationException("Invalid service identity");
        return stream;
    }
    public static async Task<Stream> ClientAsync(TcpClient client, string host, bool development, CancellationToken token)
    {
        Stream stream = client.GetStream();
        if (!development)
        {
            string path = Environment.GetEnvironmentVariable("SirupSaga__InternalClientCertificate")
                ?? throw new InvalidOperationException("Internal TLS client certificate is required");
            var cert = X509CertificateLoader.LoadPkcs12FromFile(path,
                Environment.GetEnvironmentVariable("SirupSaga__InternalClientCertificatePassword"));
            var ssl = new SslStream(stream, leaveInnerStreamOpen: false);
            await ssl.AuthenticateAsClientAsync(new SslClientAuthenticationOptions
            {
                TargetHost = host, ClientCertificates = new X509CertificateCollection { cert },
                EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13
            }, token);
            stream = ssl;
        }
        byte[] nonce = new byte[32];
        await stream.ReadExactlyAsync(nonce, token);
        await stream.WriteAsync(HMACSHA256.HashData(ServiceKey(), nonce), token);
        return stream;
    }
}
