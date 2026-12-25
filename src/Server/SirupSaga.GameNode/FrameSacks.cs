using SirupSaga.Content;
using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class SackLoad {public Guid? Token;public long Next,Epoch;}
    private readonly Dictionary<MapInstanceKey,SackLoad> _sackLoads=[];
    private readonly Dictionary<CombatMob,SackMobSeed> _sackMobSeeds=[];
    private bool? _sacksEnabled;

    private void AdminSacks()
    {
        _sacksEnabled??=_content.Items.Definitions.Any(definition=>definition.SpawnMobs is{Length:>0});
        if(!_sacksEnabled.Value)return;
        foreach(var pair in _combatMaps.Where(pair=>!pair.Value.Loading).ToArray())
        {
            var key=pair.Key;var map=pair.Value;var fence=_nodeMembership?.Lease(Location(key))?.Fence;
            var local=fence is null?_sessions.Values.FirstOrDefault(session=>session.Lease is not null && !session.LeaseFailed &&
                !session.Closing && session.Fighter?.MapKey==key):null;
            if(_nodeMembership is not null && fence is null || fence is null && local is null)continue;
            if(!_sackLoads.TryGetValue(key,out var state))_sackLoads.Add(key,state=new());
            long epoch=fence?.OwnerEpoch??local!.Lease!.OwnerEpoch;
            if(state.Token is not null || state.Epoch==epoch && Environment.TickCount64<state.Next)continue;
            state.Epoch=epoch;var localOwner=local is null?null:Owner(local);
            var context=new IoContext(Guid.Empty,0,epoch,Guid.NewGuid());state.Token=context.RequestToken;
            if(!_io.Begin(context,async()=>fence is not null?await _repository.LoadSackMobSeedsAsync(fence):
                await _repository.LoadLocalSackMobSeedsAsync(localOwner!,Location(key)),completion=>
            {
                if(state.Token!=completion.Context.RequestToken)return;state.Token=null;state.Next=Environment.TickCount64+5000;
                if(completion.Result is not SackMobSeed[] seeds || !_combatMaps.TryGetValue(key,out var current)||!ReferenceEquals(current,map))return;
                if(fence is not null && _nodeMembership?.Lease(Location(key))?.Fence!=fence)return;
                if(fence is null && (local!.LeaseFailed || local.Lease?.OwnerEpoch!=epoch))return;
                foreach(var seed in seeds)InstallSackSeed(seed);
            }))state.Token=null;
        }
        foreach(var key in _sackLoads.Keys.Where(key=>!_combatMaps.ContainsKey(key)).ToArray())_sackLoads.Remove(key);
        foreach(var mob in _sackMobSeeds.Keys.Where(mob=>!_combatMaps.TryGetValue(mob.MapKey,out var map)||
            !map.Mobs.Any(value=>ReferenceEquals(value.Mob,mob))).ToArray())_sackMobSeeds.Remove(mob);
    }
    private void InstallSackSeed(SackMobSeed seed)
    {
        var key=new MapInstanceKey(seed.Location.WorldId,seed.Location.ChannelId,seed.Location.MapId,seed.Location.InstanceId);
        if(!_combatMaps.TryGetValue(key,out var map)||_sackMobSeeds.Values.Any(value=>value.SpawnId==seed.SpawnId))return;
        SpawnEventMob(key,seed.TemplateId,seed.X,seed.Y,seed.OperationId,seed.Ordinal,"sack");
        _sackMobSeeds.Add(map.Mobs[^1].Mob,seed);
    }
}
