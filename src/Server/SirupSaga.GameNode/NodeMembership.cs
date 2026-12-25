using SirupSaga.Content;
using SirupSaga.Persistence;
using System.Collections.Concurrent;

namespace SirupSaga.GameNode;

// SQL I/O는 별도 서비스에서 수행하고 frame에는 불변 lease snapshot만 게시한다.
public sealed class NodeMembership(IConfiguration configuration,GameRepository repository,ContentCatalog content,ILogger<NodeMembership> log):BackgroundService
{
    public bool Enabled=>configuration.GetValue("Distributed:Enabled",false);
    public NodeIdentity Identity{get;}=new(configuration["Node:Id"]??"local",Guid.NewGuid());
    private sealed record State(long Deadline,IReadOnlyDictionary<CombatLocation,(MapLeaseView Lease,long Deadline)> Maps,bool Draining=false);
    private State _state=new(0,new Dictionary<CombatLocation,(MapLeaseView,long)>());
    private readonly object _stateLock=new();
    private readonly ConcurrentDictionary<CombatLocation,byte> _tracked=[];
    private readonly ConcurrentDictionary<Guid,byte> _pinnedInstances=[];
    private readonly ConcurrentDictionary<CombatLocation,MapLeaseFence> _retireRequests=[];
    private readonly ConcurrentQueue<MapLeaseFence> _retired=[];
    private IReadOnlySet<CombatLocation> _configuredLocations=new HashSet<CombatLocation>();
    public void PinInstance(Guid instanceId)
    {if(instanceId==Guid.Empty)throw new ArgumentException("instance ID is empty");_pinnedInstances[instanceId]=0;}
    public void UnpinInstance(Guid instanceId)=>_pinnedInstances.TryRemove(instanceId,out _);
    public void RequestRetire(MapLeaseFence fence)
    {if(fence.Location.InstanceId!=Guid.Empty && fence.Owner==Identity && !Volatile.Read(ref _configuredLocations).Contains(fence.Location) &&
        !_pinnedInstances.ContainsKey(fence.Location.InstanceId))_retireRequests.TryAdd(fence.Location,fence);}
    public bool TryTakeRetired(out MapLeaseFence? fence)=>_retired.TryDequeue(out fence);
    public MapLeaseFence[] InstanceFences()=>Volatile.Read(ref _state).Maps.Values
        .Where(value=>value.Item1.Location.InstanceId!=Guid.Empty).Select(value=>value.Item1.Fence).ToArray();
    public void Track(MapLeaseView lease)
    {
        if(lease.Node.Identity!=Identity || !content.Preview().Maps.Any(m=>m.MapId==lease.Location.MapId))throw new PersistenceException("map_route_wrong_node");
        _tracked.TryAdd(lease.Location,0);
        lock(_stateLock)
        {
            var old=Volatile.Read(ref _state);var maps=new Dictionary<CombatLocation,(MapLeaseView,long)>(old.Maps){[lease.Location]=(lease,Environment.TickCount64+8000)};
            Volatile.Write(ref _state,new(old.Deadline,maps,old.Draining));
        }
    }
    public MapLeaseView? Lease(CombatLocation location)
    {
        var state=Volatile.Read(ref _state);long now=Environment.TickCount64;
        return now<state.Deadline && state.Maps.TryGetValue(location,out var map) && now<map.Deadline?map.Lease:null;
    }
    public bool Draining=>Volatile.Read(ref _state).Draining;
    public bool Available=>!Enabled || Environment.TickCount64<Volatile.Read(ref _state).Deadline;
    protected override async Task ExecuteAsync(CancellationToken token)
    {
        if(!Enabled)return;
        int world=configuration.GetValue("Node:WorldId",1);
        int[] channels=configuration.GetSection("Node:Channels").Get<int[]>()??[1,2];
        int[] maps=configuration.GetSection("Node:Maps").Get<int[]>()??content.Preview().Maps.Select(m=>m.MapId).ToArray();
        var configuredLocations=configuration.GetSection("Node:Locations").Get<ConfiguredLocation[]>();
        var locations=configuredLocations is { Length: > 0 }
            ?configuredLocations.Select(value=>new CombatLocation(value.WorldId,value.ChannelId,value.MapId,value.InstanceId)).Distinct().ToArray()
            :channels.SelectMany(channel=>maps.Select(map=>new CombatLocation(world,channel,map,Guid.Empty))).ToArray();
        var knownMaps=content.Preview().Maps.Select(map=>map.MapId).ToHashSet();
        if(locations.Any(location=>location.WorldId<=0 || location.ChannelId<=0 || !knownMaps.Contains(location.MapId)))
            throw new InvalidOperationException("Node:Locations contains an invalid world, channel or content map.");
        Volatile.Write(ref _configuredLocations,locations.ToHashSet());
        var registration=new NodeRegistration(Identity,configuration["Node:Host"]??"127.0.0.1",configuration.GetValue("Node:Port",25044),configuration["Node:HttpBase"]??"http://127.0.0.1:25045");
        bool registered=false;
        while(!token.IsCancellationRequested)
        {
            try
            {
                long start=Environment.TickCount64;
                NodeView node;
                if(!registered){node=await repository.RegisterNodeAsync(registration,token);registered=true;}
                else node=await repository.RenewNodeAsync(Identity,token);
                var next=new Dictionary<CombatLocation,(MapLeaseView,long)>();
                var released=new HashSet<CombatLocation>();
                var retirements=new Dictionary<CombatLocation,MapLeaseFence>();
                foreach(var location in locations.Concat(_tracked.Keys).Distinct())
                {
                    var old=Lease(location);long before=Environment.TickCount64;
                    if (node.Draining && old is null) continue;
                    try
                    {
                        if(old is not null && _retireRequests.TryRemove(location,out var requested) && requested==old.Fence &&
                            !_pinnedInstances.ContainsKey(location.InstanceId))
                        {
                            try
                            {
                                await repository.ReleaseEmptyMapLeaseAsync(old.Fence,token);
                                _tracked.TryRemove(location,out _);released.Add(location);retirements[location]=old.Fence;continue;
                            }
                            catch(PersistenceException error)when(error.Code is "map_not_empty" or "map_transfer_pending" or "map_event_pending" or "map_admin_instance_pending"){}
                        }
                        if (node.Draining && old is not null)
                        {
                            try { await repository.ReleaseEmptyMapLeaseAsync(old.Fence, token); released.Add(location); continue; }
                            catch (PersistenceException error) when (error.Code is "map_not_empty" or "map_transfer_pending" or "map_event_pending" or "map_admin_instance_pending") { }
                        }
                        var lease=old is null?await repository.AcquireMapLeaseAsync(Identity,location,token):await repository.RenewMapLeaseAsync(old.Fence,token);
                        next[location]=(lease,before+8000);
                    }
                    catch(PersistenceException error)when(error.Code is "map_owned" or "map_lease_lost" or "node_draining"){}
                }
                lock(_stateLock)
                {
                    foreach(var old in Volatile.Read(ref _state).Maps)
                        if(!next.ContainsKey(old.Key) && (!released.Contains(old.Key) || retirements.TryGetValue(old.Key,out var retired) && old.Value.Lease.Fence!=retired))
                        {next[old.Key]=old.Value;if(released.Contains(old.Key))_tracked.TryAdd(old.Key,0);}
                    Volatile.Write(ref _state,new(start+8000,next,node.Draining));
                }
                foreach(var retired in retirements.Values)_retired.Enqueue(retired);
            }
            catch(Exception error)when(error is not OperationCanceledException)
            {log.LogWarning("Node membership refresh failed: {Reason}",error is PersistenceException p?p.Code:error.GetType().Name);}
            try{await Task.Delay(2000,token);}catch(OperationCanceledException){}
        }
    }
    public sealed record ConfiguredLocation(int WorldId,int ChannelId,int MapId,Guid InstanceId=default);
}
