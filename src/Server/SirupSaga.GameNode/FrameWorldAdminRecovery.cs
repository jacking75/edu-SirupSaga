using SirupSaga.Persistence;
using SirupSaga.Content;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class AdminSeedLoad { public Guid? Token;public long Epoch,Next;public bool Loaded; }
    private readonly Dictionary<MapInstanceKey,AdminSeedLoad> _adminSeedLoads=[];
    private readonly Dictionary<CombatMob,Guid> _adminSpawnIds=[];
    private readonly Dictionary<CombatMob,int> _adminSpawnOrdinals=[];
    private readonly Dictionary<RuntimeSession,Guid> _adminPlacementAcks=[];
    private readonly Dictionary<RuntimeSession,Guid> _adminEventFailures=[];
    private void AdminRecoverMobSeeds()
    {
        if(_nodeMembership?.Enabled!=true)return;
        foreach(var pair in _combatMaps)
        {
            if(!pair.Value.Loaded)continue;
            var fence=_nodeMembership.Lease(Location(pair.Key))?.Fence;if(fence is null)continue;
            if(!_adminSeedLoads.TryGetValue(pair.Key,out var state))_adminSeedLoads.Add(pair.Key,state=new());
            if(state.Token is not null||state.Loaded&&state.Epoch==fence.OwnerEpoch&&Environment.TickCount64<state.Next)continue;
            var key=pair.Key;var context=new IoContext(Guid.Empty,0,fence.OwnerEpoch,Guid.NewGuid());state.Token=context.RequestToken;
            if(!_io.Begin(context,()=>_repository.LoadWorldAdminMobSeedsAsync(fence),completion=>
            {
                if(state.Token!=completion.Context.RequestToken)return;state.Token=null;state.Next=Environment.TickCount64+5000;
                if(completion.Result is not WorldAdminMobSeed[] seeds||_nodeMembership.Lease(Location(key))?.Fence!=fence||!_combatMaps.ContainsKey(key))return;
                foreach(var seed in seeds)InstallAdminSeed(seed);state.Loaded=true;state.Epoch=fence.OwnerEpoch;
            }))state.Token=null;
        }
        foreach(var key in _adminSeedLoads.Keys.Where(key=>!_combatMaps.ContainsKey(key)).ToArray())_adminSeedLoads.Remove(key);
        foreach(var mob in _adminSpawnIds.Keys.Where(mob=>!_combatMaps.TryGetValue(mob.MapKey,out var map)||!map.Mobs.Any(value=>ReferenceEquals(value.Mob,mob))).ToArray()){_adminSpawnIds.Remove(mob);_adminSpawnOrdinals.Remove(mob);}
    }
    private void InstallAdminSeed(WorldAdminMobSeed seed)
    {
        var key=new MapInstanceKey(seed.Location.WorldId,seed.Location.ChannelId,seed.Location.MapId,seed.Location.InstanceId);
        if(!_combatMaps.TryGetValue(key,out var map)||_adminSpawnIds.Any(pair=>pair.Value==seed.SpawnId))return;
        SpawnEventMob(key,seed.TemplateId,seed.X,seed.Y,seed.OperationId,seed.Ordinal);_adminSpawnIds.Add(map.Mobs[^1].Mob,seed.SpawnId);_adminSpawnOrdinals.Add(map.Mobs[^1].Mob,seed.Ordinal);
    }
    private void RecoverAdminPlacement(RuntimeSession session,WorldAdminPlacement? pending)
    {
        if(pending is null||session.Closing||session.TransferFrozen||session.AssetOperation is not null||session.Fighter is not{} fighter||HasUnresolvedKill(fighter))return;
        if(pending.CharacterId!=session.Binding.CharacterId||pending.Location.WorldId!=session.Binding.WorldId||pending.Location.ChannelId!=session.Binding.ChannelId||session.Lease!.OwnerEpoch<pending.SourceOwnerEpoch)return;
        if(Location(fighter.MapKey)!=pending.Location||Math.Abs((long)fighter.X-pending.X)>3||Math.Abs((long)fighter.Y-pending.Y)>3)
        {
            _worldAdminEffects.Enqueue((pending.OperationId,new("warp",pending.CharacterId,pending.Location.MapId,pending.X,pending.Y,pending.Location.InstanceId)));return;
        }
        if(_adminPlacementAcks.ContainsKey(session))return;
        var owner=Owner(session);var location=Location(fighter.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());_adminPlacementAcks.Add(session,context.RequestToken);
        if(!_io.Begin(context,async()=>{await _repository.CompleteWorldAdminPlacementAsync(pending.OperationId,owner,location);return true;},completion=>
        {if(_adminPlacementAcks.GetValueOrDefault(session)!=completion.Context.RequestToken)return;_adminPlacementAcks.Remove(session);if(completion.Error is null&&_worldAdmin.TryGetValue(session,out var state)&&state.Projection is{} projection)state.Projection=projection with{PendingPlacement=null};}))_adminPlacementAcks.Remove(session);
    }
    private void RecoverAdminEventStart(RuntimeSession session,WorldAdminEventStart? pending)
    {
        if(pending is null||pending.Status!="Pending"||session.Lease is null||session.LeaseFailed||session.Closing||session.Fighter is null||EventBusy(session)||_assetOperations.ContainsKey(pending.EventId)||_adminEventFailures.ContainsKey(session))return;
        string? failure=null;
        var social=SocialState(session).Projection;
        if(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()>=pending.ExpiresAt)failure="admin_event_start_expired";
        else if(session.Binding.WorldId!=pending.WorldId||session.Binding.ChannelId!=pending.ChannelId||session.Fighter.MapKey.MapId!=pending.EntryMapId||session.Fighter.MapKey.InstanceId!=Guid.Empty)failure="admin_event_source_changed";
        else if(social is null)return;
        else if(social.PartyId!=pending.PartyId||social.LeaderCharacterId!=pending.CharacterId||!social.PartyMembers.Select(p=>p.CharacterId).Order().SequenceEqual(pending.Members.Order()))failure="admin_event_party_changed";
        else
        {
            var members=pending.Members.Select(CurrentEventCharacter).ToArray();
            if(members.Any(p=>p is null||p.Projection?.Key!=session.Projection!.Key||p.Closing))return;
            if(members.Cast<RuntimeSession>().Any(EventBusy))return;
            try{_=EventRules.Start(pending.EventId,1,(PartyEventKind)pending.Kind,pending.CharacterId,members.Cast<RuntimeSession>().Select(p=>new PartyEventMember(p.Binding.CharacterId,p.Fighter!.Stats.Level,p.Binding.WorldId,p.Binding.ChannelId,p.Fighter.MapKey.MapId,p.Fighter.MapKey.InstanceId)).ToArray(),DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());}
            catch(InvalidDataException error){failure=error.Message;}
        }
        if(failure is null){EnterEvent(session,new(pending.EventId,0,pending.Kind,Guid.Empty,0,0,0,0,0),true);return;}
        var owner=Owner(session);var location=Location(session.Fighter.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());_adminEventFailures.Add(session,context.RequestToken);
        if(!_io.Begin(context,async()=>{await _repository.FailWorldAdminEventStartAsync(pending.OperationId,owner,location,failure);return true;},completion=>
        {if(_adminEventFailures.GetValueOrDefault(session)!=completion.Context.RequestToken)return;_adminEventFailures.Remove(session);if(_worldAdmin.TryGetValue(session,out var state))state.NextPoll=0;}))_adminEventFailures.Remove(session);
    }
}
