using System.Net;
using System.Net.Sockets;
using System.Collections.Concurrent;
using SirupSaga.Transport;

namespace SirupSaga.GameNode;

public sealed class NodePeer
{
    public Guid Id { get; } = Guid.NewGuid();
    public ByteQueue<NodeEnvelope> Outbound { get; } = new(4096, 8 * 1024 * 1024, e => e.Packet.Length + EnvelopeCodec.FixedSize);
    public required CancellationTokenSource Stop { get; init; }
    public void Abort() { try { Stop.Cancel(); } catch (ObjectDisposedException) { } }
}
public sealed class NodeListener(FrameRuntime runtime, IConfiguration config, IHostEnvironment environment, ILogger<NodeListener> log) : BackgroundService
{
    private readonly ConcurrentDictionary<Guid, Task> _connections = new();
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _ = InternalConnection.ServiceKey();
        var listener = new TcpListener(IPAddress.Loopback, config.GetValue("Node:Port", 25044));
        listener.Start();
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                var client = await listener.AcceptTcpClientAsync(stoppingToken);
                client.NoDelay = true;
                var id = Guid.NewGuid();
                var task = HandleAsync(client, stoppingToken);
                _connections[id] = task;
                _ = task.ContinueWith(completed => _connections.TryRemove(id, out _), TaskScheduler.Default);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        finally { listener.Stop(); await Task.WhenAll(_connections.Values); }
    }
    private async Task HandleAsync(TcpClient client, CancellationToken stoppingToken)
    {
        using (client)
        using (var stop = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken))
        {
            var peer = new NodePeer { Stop = stop };
            Task? sender = null;
            try
            {
                using var authDeadline = CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
                authDeadline.CancelAfter(TimeSpan.FromSeconds(5));
                await using Stream stream = await InternalConnection.ServerAsync(client, environment.IsDevelopment(), authDeadline.Token);
                sender = SendAsync(stream, peer);
                while (!stop.IsCancellationRequested)
                {
                    var envelope = await EnvelopeCodec.ReadAsync(stream, stop.Token);
                    if (!runtime.TryEnqueue(new(peer, envelope))) throw new InvalidDataException("Input queue saturated");
                }
            }
            catch (Exception ex) when (ex is IOException or OperationCanceledException or InvalidDataException or SocketException or System.Security.Authentication.AuthenticationException)
            { if (!stoppingToken.IsCancellationRequested) log.LogInformation("Internal peer closed: {Reason}", ex.GetType().Name); }
            finally
            {
                stop.Cancel();
                peer.Outbound.Complete();
                runtime.PeerClosed(peer.Id);
                if (sender is not null)
                    try { await sender; } catch (Exception ex) when (ex is IOException or OperationCanceledException or SocketException) { }
            }
        }
    }
    private async Task SendAsync(Stream stream, NodePeer peer)
    {
        try
        {
            await foreach (var batch in peer.Outbound.ReadBatchesAsync(64,128*1024,peer.Stop.Token))
            {
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(peer.Stop.Token);
                deadline.CancelAfter(TimeSpan.FromSeconds(5));
                await EnvelopeCodec.WriteBatchAsync(stream, batch, deadline.Token);
            }
        }
        catch(Exception error)when(error is IOException or OperationCanceledException or SocketException or InvalidDataException)
        {if(!peer.Stop.IsCancellationRequested)log.LogWarning("Internal sender ended: {Reason}",error.GetType().Name);throw;}
        finally { peer.Abort(); }
    }
}
