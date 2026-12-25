using System.Net;
using System.Net.Sockets;
using SirupSaga.Transport;

namespace SirupSaga.Gateway;

internal sealed record RelayEndpoint(string NodeId, string Host, int TcpPort);

// GameNode 한 곳으로 가는 TCP 통로다. 수명은 세 겹이다.
//  - lane: NodeRelay가 endpoint마다 하나 만들고 Gateway가 끝날 때까지 RunAsync가 돈다.
//  - 연결: TCP 접속부터 끊김까지다. 끊기면 1초 뒤 새 연결을 맺는다.
//  - 송신 큐: 연결마다 새로 만든다. 끊긴 연결에 남은 packet은 다음 연결로 넘기지 않는다.
internal sealed class NodeLane(RelayEndpoint endpoint, bool development, Action<NodeLane, NodeEnvelope> receive, Action<NodeLane> disconnected, ILogger log)
{
    public RelayEndpoint Endpoint => endpoint;

    private ByteQueue<NodeEnvelope> _outbound = NewQueue();

    // 4096개 또는 8 MiB 중 먼저 닿는 쪽이 한도다. 전송 중인 batch도 끝날 때까지 byte 예약에 남는다.
    private static ByteQueue<NodeEnvelope> NewQueue() => new(4096, 8 * 1024 * 1024, e => e.Packet.Length + EnvelopeCodec.FixedSize);

    private int _connected;
    public bool Connected => Volatile.Read(ref _connected) == 1;

    // false는 "보내지 않았다"는 뜻이다(미연결 또는 큐 포화). 재시도는 하지 않으므로 호출자가 처리한다.
    public bool Send(NodeEnvelope envelope) => Connected && _outbound.TryWrite(envelope);

    public async Task RunAsync(CancellationToken token)
    {
        if (development && (!IPAddress.TryParse(endpoint.Host, out var address) || !IPAddress.IsLoopback(address)))
            throw new InvalidOperationException("Development internal transport must use loopback");
        while (!token.IsCancellationRequested)
        {
            using var tcp = new TcpClient { NoDelay = true };
            // connection 취소는 수신 루프와 송신 task를 함께 끝낸다. 어느 쪽이 먼저 실패해도 상대를 멈춘다.
            using var connection = CancellationTokenSource.CreateLinkedTokenSource(token);
            try
            {
                await tcp.ConnectAsync(endpoint.Host, endpoint.TcpPort, token);
                using var auth = CancellationTokenSource.CreateLinkedTokenSource(token);
                auth.CancelAfter(TimeSpan.FromSeconds(5));
                await using Stream stream = await InternalConnection.ClientAsync(tcp, endpoint.Host, development, auth.Token);
                // 새 큐를 먼저 놓고 Connected를 게시한다. 반대 순서면 Send가 닫힌 큐를 볼 수 있다.
                _outbound = NewQueue();
                Volatile.Write(ref _connected, 1);
                var send = SendLoop(stream, connection);
                try
                {
                    // 수신은 이 task가 직접 한다. receive가 던지면 연결 전체를 버린다.
                    while (!connection.IsCancellationRequested)
                        receive(this, await EnvelopeCodec.ReadAsync(stream, connection.Token));
                }
                finally
                {
                    connection.Cancel();
                    try { await send; }
                    catch (OperationCanceledException) { }
                    catch (IOException) { }
                }
            }
            // 해석할 수 없는 내부 packet 하나로 lane task가 끝나면 다시 연결하지 않는다. 연결을 버리고 새로 맺는다.
            catch (Exception error) when (error is IOException or SocketException or InvalidDataException or OperationCanceledException
                or System.Security.Authentication.AuthenticationException or SirupSaga.Protocol.ProtocolViolationException)
            {
                if (!token.IsCancellationRequested) log.LogWarning("Node {Node} connection ended: {Reason}", endpoint.NodeId, error.GetType().Name);
            }
            finally
            {
                // 순서: 새 Send 차단 → 이 lane을 쓰던 세션 정리(NodeRelay.Disconnected) → 큐 닫기.
                Volatile.Write(ref _connected, 0);
                disconnected(this);
                _outbound.Complete();
            }
            try { await Task.Delay(1000, token); }
            catch (OperationCanceledException) { }
        }
    }

    // 큐의 유일한 consumer이자 socket의 유일한 writer다. 준비된 packet을 64개·128 KiB까지 묶어 보낸다.
    private async Task SendLoop(Stream stream, CancellationTokenSource stop)
    {
        try
        {
            await foreach (var batch in _outbound.ReadBatchesAsync(64, 128 * 1024, stop.Token))
            {
                // 상대가 읽지 않으면 5초 뒤 쓰기를 취소하고 연결을 버린다.
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(stop.Token);
                deadline.CancelAfter(TimeSpan.FromSeconds(5));
                await EnvelopeCodec.WriteBatchAsync(stream, batch, deadline.Token);
                if (AttackTrace.Enabled)
                    foreach (var envelope in batch) GatewaySession.TraceAttack("G3.tcp-sent", envelope.SessionGeneration, envelope.Packet);
            }
        }
        catch (Exception error) when (error is IOException or OperationCanceledException or SocketException or InvalidDataException)
        {
            if (!stop.IsCancellationRequested) log.LogWarning("Node {Node} sender ended: {Reason}", endpoint.NodeId, error.GetType().Name);
            throw;
        }
        finally { stop.Cancel(); }
    }
}
