using SirupSaga.Content;
using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private readonly Dictionary<CombatMob,Guid> _eventMobSources=[];
    private readonly HashSet<CombatMob> _advancedBosses=[];
    private readonly long _bossTimeoutMilliseconds;
    private sealed class BossMap(long deadline)
    {
        public readonly long Deadline=deadline;
        public readonly Dictionary<Guid,Guid> ExitOperations=[];
        public bool Expired;
        public long EmptySince,RetryAt;
        public Guid? ResetToken;
    }
    private readonly Dictionary<MapInstanceKey,BossMap> _bossMaps=[];
    private void AdminBosses()
    {
        foreach(var pair in _eventMobSources)
            pair.Key.DamageBlocked=pair.Key.Rule.MobId==8800000 && _eventMobSources.Any(arm=>arm.Value==pair.Value &&
                arm.Key.MapKey==pair.Key.MapKey && arm.Key.Rule.MobId is >=8800003 and <=8800010 && arm.Key.Hp>0);
        // 재시작으로 계산 actor를 잃은 terminal 보스는 새 보상 없이 닫는다.
        foreach(var pair in _reactorMaps.Where(pair=>pair.Key.InstanceId==Guid.Empty && pair.Value.Loaded &&
            pair.Value.States.Values.Any(state=>state.Retired && state.TemplateId is 9000001 or 9000002)))
            if(!_bossMaps.ContainsKey(pair.Key))_bossMaps.Add(pair.Key,new(0));
        long now=Environment.TickCount64;
        foreach(var pair in _bossMaps.ToArray())
        {
            var key=pair.Key;var state=pair.Value;
            if(!_reactorMaps.TryGetValue(key,out var reactors)||!reactors.Loaded ||
                _nodeMembership?.Lease(Location(key))?.Fence!=reactors.Fence)continue;
            var members=_sessions.Values.Where(session=>session.Projection?.Key==key).ToArray();
            if(now>=state.Deadline)state.Expired=true;
            if(state.Expired)foreach(var session in members.Where(session=>!session.Closing && !session.TransferFrozen && session.Lease is not null &&
                session.Fighter is not null && !EventBusy(session) && !HasTransferPending(session)))
            {
                int destination=key.MapId switch{220080001=>220080000,280030000=>211042300,_=>0};
                if(destination==0)continue;
                if(!state.ExitOperations.TryGetValue(session.Binding.CharacterId,out var operation))
                    state.ExitOperations.Add(session.Binding.CharacterId,operation=Guid.NewGuid());
                BeginAssetTransfer(session,operation,destination,0,300);
            }
            if(members.Length!=0){state.EmptySince=0;continue;}
            if(state.EmptySince==0){state.EmptySince=now;continue;}
            if(now-state.EmptySince<5000 || now<state.RetryAt || state.ResetToken is not null ||
                _assetOperations.Values.Any(operation=>operation.Map==key) || _liveAbilities.Any(effect=>effect.Work.Map==key) ||
                _combatMaps.TryGetValue(key,out var combat) && (combat.Loading || combat.Mobs.Any(value=>value.Mob.Kill is not null && !value.Mob.KillResolved)))continue;
            var context=new IoContext(Guid.Empty,0,0,Guid.NewGuid());state.ResetToken=context.RequestToken;
            if(!_io.Begin(context,()=>_repository.ResetEmptyWorldReactorsAsync(reactors.Fence),completion=>
            {
                if(!_bossMaps.TryGetValue(key,out var current)||!ReferenceEquals(current,state)||state.ResetToken!=completion.Context.RequestToken)return;
                state.ResetToken=null;state.RetryAt=Environment.TickCount64+1000;
                if(completion.Result is not WorldReactorSnapshot[] saved ||
                    !_reactorMaps.TryGetValue(key,out var currentReactors)||!ReferenceEquals(currentReactors,reactors))return;
                foreach(var snapshot in saved)
                {
                    int index=Array.FindIndex(reactors.Placements,placement=>placement.SeedId==snapshot.SeedId);
                    if(index>=0)reactors.States[index+1]=snapshot.State;
                }
                EraseDynamicMobs(key);
                if(_combatMaps.TryGetValue(key,out var map))
                {foreach(var drop in map.Drops.Keys)map.RemovedDrops.Add(drop);map.Drops.Clear();}
                _bossMaps.Remove(key);ReactorChanged(key);
            }))state.ResetToken=null;
        }
    }
    private void EraseDynamicMobs(MapInstanceKey key)
    {
        if(!_combatMaps.TryGetValue(key,out var map))return;
        foreach(var value in map.Mobs.Where(value=>_eventMobSources.ContainsKey(value.Mob)).ToArray())
        {
            _world.RetireActor(key,value.Mob.Handle);map.Mobs.Remove(value);
            _rewardRetry.Remove(value.Mob);_partyRewards.Remove(value.Mob);
        }
        ForgetEventMobs(key);
    }
    private void PublishBossPhases()
    {
        foreach(var pair in _eventMobSources.ToArray())
        {
            var mob=pair.Key;
            if(!mob.Retired || !mob.KillResolved || !mob.RewardCommitted || _advancedBosses.Contains(mob))continue;
            int next=BossPhaseRules.Next(mob.Rule.MobId);
            _advancedBosses.Add(mob);
            if(next!=0){if(_adminSpawnIds.ContainsKey(mob)){int ordinal=_adminSpawnOrdinals.GetValueOrDefault(mob);InstallAdminSeed(new(GameRepository.WorldAdminSpawnId(pair.Value,next,ordinal),pair.Value,Location(mob.MapKey),next,mob.X,mob.Y,ordinal));}else if(_sackMobSeeds.TryGetValue(mob,out var sack))InstallSackSeed(sack with{SpawnId=GameRepository.SackSpawnId(sack.OperationId,next,sack.Ordinal),TemplateId=next});else SpawnEventMob(mob.MapKey,next,mob.X,mob.Y,pair.Value,0);}
        }
    }
    private void ForgetEventMobs(MapInstanceKey key)
    {
        foreach(var mob in _eventMobSources.Keys.Where(mob=>mob.MapKey==key).ToArray())
        {_eventMobSources.Remove(mob);_advancedBosses.Remove(mob);}
        _bossMaps.Remove(key);
    }
}
