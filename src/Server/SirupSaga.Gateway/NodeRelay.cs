using System.Collections.Concurrent;
using System.Buffers.Binary;
using SirupSaga.Protocol;
using SirupSaga.Transport;

namespace SirupSaga.Gateway;

// 브라우저 세션을 현재 GameNode lane에 연결한다. 게임 상태는 갖지 않고 "이 세션의 packet이 어느 lane으로
// 가고, 어느 lane에서 온 것만 받는가"만 소유한다. WebSocket은 lane이 바뀌어도 그대로다.
public sealed class NodeRelay(IConfiguration config, IHostEnvironment environment, ILogger<NodeRelay> log, AdmissionApi admissions) : BackgroundService
{
    private readonly ConcurrentDictionary<Guid, GatewaySession> _sessions = [];
    private readonly ConcurrentDictionary<Guid, NodeLane> _routes = [];
    // 새 lane에 Hello를 보내고 HelloResult를 기다리는 세션이다. 값은 수락 여부다.
    private readonly ConcurrentDictionary<Guid, TaskCompletionSource<bool>> _bootstrap = [];
    private readonly Dictionary<RelayEndpoint, (NodeLane Lane, Task Run)> _lanes = [];
    private readonly object _laneLock = new();
    private CancellationToken _stop;
    private NodeLane? _default;

    public Guid GatewayId { get; } = Guid.NewGuid();
    public AdmissionApi Admissions => admissions;
    public bool Connected { get { lock (_laneLock) return _lanes.Values.Any(v => v.Lane.Connected); } }

    public void Add(GatewaySession session)
    {
        _sessions.TryAdd(session.Id, session);
        lock (_laneLock)
        {
            var lane = _default?.Connected == true ? _default : _lanes.Values.Select(v => v.Lane).FirstOrDefault(v => v.Connected);
            // 연결된 lane이 없으면 route를 두지 않는다. 그러면 Send가 false를 돌려준다.
            if (lane is not null) _routes[session.Id] = lane;
        }
    }

    public void Remove(GatewaySession session)
    {
        _sessions.TryRemove(session.Id, out _);
        // 빈 packet은 "이 세션이 끝났다"는 알림이다. 큐가 포화면 알림이 빠질 수 있다.
        if (_routes.TryRemove(session.Id, out var lane)) lane.Send(Envelope(session, []));
        if (_bootstrap.TryRemove(session.Id, out var waiter)) waiter.TrySetCanceled();
    }

    // GameNode는 봉투의 값을 믿고 세션을 만든다. 값은 브라우저 입력이 아니라 Gateway가 확인한 admission에서 온다.
    private NodeEnvelope Envelope(GatewaySession session, byte[] packet)
    {
        var identity = session.Identity;
        return new()
        {
            SessionId = session.Id, GatewayId = GatewayId, SessionGeneration = session.Generation,
            CharacterOwnerEpoch = identity?.OwnerEpoch ?? 0, RouteEpoch = identity?.RouteEpoch ?? 0, Packet = packet,
            CharacterId = identity?.CharacterId ?? Guid.Empty, AdmissionId = identity?.AdmissionId ?? Guid.Empty,
            WorldId = identity?.WorldId ?? 0, ChannelId = identity?.ChannelId ?? 0, AdmissionExpiresAt = identity?.ExpiresAt ?? 0
        };
    }

    // false의 처리는 호출자(GatewaySession) 책임이다.
    public bool Send(GatewaySession session, byte[] packet) =>
        _routes.TryGetValue(session.Id, out var lane) && lane.Send(Envelope(session, packet));

    private NodeLane Lane(RelayEndpoint endpoint)
    {
        lock (_laneLock)
        {
            if (_lanes.TryGetValue(endpoint, out var value)) return value.Lane;
            var lane = new NodeLane(endpoint, environment.IsDevelopment(), Receive, Disconnected, log);
            _lanes.Add(endpoint, (lane, lane.RunAsync(_stop)));
            return lane;
        }
    }

    // 세션의 route를 지정한 노드로 바꾼다. 5초 안에 새 노드가 Hello를 수락해야 한다.
    // 실패하면 예외(취소, InvalidDataException)로 알리며 세션을 닫는 일은 호출자가 한다.
    public async Task BindNodeAsync(GatewaySession session, string nodeId, string host, int port, byte[] hello, CancellationToken token, bool force = false)
    {
        _routes.TryGetValue(session.Id, out var previous);
        bool sameEndpoint = previous is not null && previous.Endpoint.Host == host && previous.Endpoint.TcpPort == port;
        if (sameEndpoint && !force) return;
        // 같은 노드의 instance 인계는 한 TCP stream의 종료→Hello 순서를 유지한다.
        // default/실제 node ID가 다른 lane을 만들면 Hello가 종료보다 먼저 도착한다.
        var next = sameEndpoint ? previous! : Lane(new(nodeId, host, port));
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(5));
        while (!next.Connected) await Task.Delay(20, deadline.Token);
        var waiter = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        if (!_bootstrap.TryAdd(session.Id, waiter)) throw new InvalidDataException("Node route switch already pending");
        // route를 먼저 바꿔야 이전 lane의 늦은 응답이 Receive에서 버려진다.
        _routes[session.Id] = next;
        previous?.Send(Envelope(session, []));
        try
        {
            // 새 노드에게는 처음 접속이므로 Hello의 순번(offset 8)을 1로 되돌린다.
            var initial = (byte[])hello.Clone();
            BinaryPrimitives.WriteUInt32LittleEndian(initial.AsSpan(8), 1);
            if (!next.Send(Envelope(session, initial))) throw new InvalidDataException("Node bootstrap queue saturated");
            if (!await waiter.Task.WaitAsync(deadline.Token)) throw new InvalidDataException("Node rejected protocol bootstrap");
        }
        finally { _bootstrap.TryRemove(session.Id, out _); }
    }

    // lane의 수신 task에서 실행한다. 던지는 예외는 그 lane의 연결을 끊는다.
    private void Receive(NodeLane lane, NodeEnvelope envelope)
    {
        if (envelope.GatewayId != GatewayId) throw new InvalidDataException("Gateway binding mismatch");
        // 이전 route나 이전 연결 세대의 늦은 응답은 조용히 버린다.
        if (!_routes.TryGetValue(envelope.SessionId, out var current) || current != lane
            || !_sessions.TryGetValue(envelope.SessionId, out var session) || envelope.SessionGeneration != session.Generation) return;
        if (_bootstrap.TryGetValue(envelope.SessionId, out var waiter))
        {
            if (envelope.Packet.Length == 0) { waiter.TrySetResult(false); return; }
            var header = PacketCodec.ReadHeader(envelope.Packet);
            if (header.PacketId == PacketId.HelloResult) { waiter.TrySetResult(((HelloResult)PacketCodec.Decode(envelope.Packet).Body).Accepted); return; }
            if (header.PacketId == PacketId.ProtocolError) { waiter.TrySetResult(false); return; }
        }
        session.Receive(envelope);
    }

    // 끊긴 lane의 세션은 이어 붙이지 않고 닫는다. 브라우저가 다시 접속해 저장된 상태에서 시작한다.
    private void Disconnected(NodeLane lane)
    {
        foreach (var route in _routes.Where(v => v.Value == lane))
        {
            if (_sessions.TryGetValue(route.Key, out var session)) session.Abort();
            if (_bootstrap.TryRemove(route.Key, out var waiter)) waiter.TrySetResult(false);
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _ = InternalConnection.ServiceKey();
        _stop = stoppingToken;
        _default = Lane(new("default", config["Node:Host"] ?? "127.0.0.1", config.GetValue("Node:Port", 25044)));
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                // 모든 lane이 끊겼을 때만 World에서 살아 있는 노드를 찾는다.
                if (!Connected)
                {
                    try
                    {
                        if (await admissions.ResolveBootstrapAsync(stoppingToken) is {} node)
                            Lane(new(node.Identity.NodeId + ":" + node.Identity.Incarnation.ToString("N"), node.Host, node.Port));
                    }
                    catch (Exception error) when (error is IOException or HttpRequestException or OperationCanceledException)
                    {
                        if (!stoppingToken.IsCancellationRequested) log.LogWarning("Bootstrap node discovery failed: {Reason}", error.GetType().Name);
                    }
                }
                await Task.Delay(1000, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        Task[] tasks;
        lock (_laneLock) tasks = _lanes.Values.Select(v => v.Run).ToArray();
        await Task.WhenAll(tasks);
    }
}
