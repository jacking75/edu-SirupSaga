using System.Collections.Concurrent;
using System.Buffers.Binary;
using SirupSaga.Protocol;
using SirupSaga.Transport;

namespace SirupSaga.Gateway;

public sealed class NodeRelay(IConfiguration config,IHostEnvironment environment,ILogger<NodeRelay> log,AdmissionApi admissions):BackgroundService
{
    private readonly ConcurrentDictionary<Guid,GatewaySession> _sessions=[];
    private readonly ConcurrentDictionary<Guid,NodeLane> _routes=[];
    private readonly ConcurrentDictionary<Guid,TaskCompletionSource<bool>> _bootstrap=[];
    private readonly Dictionary<RelayEndpoint,(NodeLane Lane,Task Run)> _lanes=[];
    private readonly object _laneLock=new();
    private CancellationToken _stop;
    private NodeLane? _default;
    public Guid GatewayId{get;}=Guid.NewGuid();
    public AdmissionApi Admissions=>admissions;
    public bool Connected { get { lock (_laneLock) return _lanes.Values.Any(v => v.Lane.Connected); } }
    public void Add(GatewaySession session)
    {
        _sessions.TryAdd(session.Id, session);
        lock (_laneLock)
        {
            var lane = _default?.Connected == true ? _default : _lanes.Values.Select(v => v.Lane).FirstOrDefault(v => v.Connected);
            if (lane is not null) _routes[session.Id] = lane;
        }
    }
    public void Remove(GatewaySession session)
    {
        _sessions.TryRemove(session.Id,out _);
        if(_routes.TryRemove(session.Id,out var lane))lane.Send(Envelope(session,[]));
        if(_bootstrap.TryRemove(session.Id,out var waiter))waiter.TrySetCanceled();
    }
    private NodeEnvelope Envelope(GatewaySession session,byte[] packet)
    {
        var identity=session.Identity;
        return new(){SessionId=session.Id,GatewayId=GatewayId,SessionGeneration=session.Generation,
            CharacterOwnerEpoch=identity?.OwnerEpoch??0,RouteEpoch=identity?.RouteEpoch??0,Packet=packet,
            CharacterId=identity?.CharacterId??Guid.Empty,AdmissionId=identity?.AdmissionId??Guid.Empty,
            WorldId=identity?.WorldId??0,ChannelId=identity?.ChannelId??0,AdmissionExpiresAt=identity?.ExpiresAt??0};
    }
    public bool Send(GatewaySession session,byte[] packet)=>_routes.TryGetValue(session.Id,out var lane) && lane.Send(Envelope(session,packet));
    private NodeLane Lane(RelayEndpoint endpoint)
    {
        lock(_laneLock)
        {
            if(_lanes.TryGetValue(endpoint,out var value))return value.Lane;
            var lane=new NodeLane(endpoint,environment.IsDevelopment(),Receive,Disconnected,log);
            _lanes.Add(endpoint,(lane,lane.RunAsync(_stop)));return lane;
        }
    }
    public async Task BindNodeAsync(GatewaySession session,string nodeId,string host,int port,byte[] hello,CancellationToken token,bool force=false)
    {
        _routes.TryGetValue(session.Id,out var previous);
        bool sameEndpoint=previous is not null && previous.Endpoint.Host==host && previous.Endpoint.TcpPort==port;
        if(sameEndpoint && !force)return;
        // 같은 노드의 instance 인계는 한 TCP stream의 종료→Hello 순서를 유지한다.
        // default/실제 node ID가 다른 lane을 만들면 Hello가 종료보다 먼저 도착한다.
        var next=sameEndpoint?previous!:Lane(new(nodeId,host,port));
        using var deadline=CancellationTokenSource.CreateLinkedTokenSource(token);deadline.CancelAfter(TimeSpan.FromSeconds(5));
        while(!next.Connected)await Task.Delay(20,deadline.Token);
        var waiter=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        if(!_bootstrap.TryAdd(session.Id,waiter))throw new InvalidDataException("Node route switch already pending");
        _routes[session.Id]=next;previous?.Send(Envelope(session,[]));
        try
        {
            var initial=(byte[])hello.Clone();BinaryPrimitives.WriteUInt32LittleEndian(initial.AsSpan(8),1);
            if(!next.Send(Envelope(session,initial)))throw new InvalidDataException("Node bootstrap queue saturated");
            if(!await waiter.Task.WaitAsync(deadline.Token))throw new InvalidDataException("Node rejected protocol bootstrap");
        }
        finally{_bootstrap.TryRemove(session.Id,out _);}
    }
    private void Receive(NodeLane lane,NodeEnvelope envelope)
    {
        if(envelope.GatewayId!=GatewayId)throw new InvalidDataException("Gateway binding mismatch");
        if(!_routes.TryGetValue(envelope.SessionId,out var current) || current!=lane || !_sessions.TryGetValue(envelope.SessionId,out var session) || envelope.SessionGeneration!=session.Generation)return;
        if(_bootstrap.TryGetValue(envelope.SessionId,out var waiter))
        {
            if(envelope.Packet.Length==0){waiter.TrySetResult(false);return;}
            var header=PacketCodec.ReadHeader(envelope.Packet);
            if(header.PacketId==PacketId.HelloResult){waiter.TrySetResult(((HelloResult)PacketCodec.Decode(envelope.Packet).Body).Accepted);return;}
            if(header.PacketId==PacketId.ProtocolError){waiter.TrySetResult(false);return;}
        }
        session.Receive(envelope);
    }
    private void Disconnected(NodeLane lane)
    {
        foreach(var route in _routes.Where(v=>v.Value==lane))
        {if(_sessions.TryGetValue(route.Key,out var session))session.Abort();if(_bootstrap.TryRemove(route.Key,out var waiter))waiter.TrySetResult(false);}
    }
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _=InternalConnection.ServiceKey();_stop=stoppingToken;
        _default=Lane(new("default",config["Node:Host"]??"127.0.0.1",config.GetValue("Node:Port",25044)));
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                if (!Connected)
                {
                    try
                    {
                        if (await admissions.ResolveBootstrapAsync(stoppingToken) is {} node)
                            Lane(new(node.Identity.NodeId + ":" + node.Identity.Incarnation.ToString("N"), node.Host, node.Port));
                    }
                    catch (Exception error) when (error is IOException or HttpRequestException or OperationCanceledException)
                    { if (!stoppingToken.IsCancellationRequested) log.LogWarning("Bootstrap node discovery failed: {Reason}", error.GetType().Name); }
                }
                await Task.Delay(1000, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        Task[] tasks;lock(_laneLock)tasks=_lanes.Values.Select(v=>v.Run).ToArray();await Task.WhenAll(tasks);
    }
}
