namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    // 0페이즈의 계산/IO 상태를 확인한 뒤 별도 membership 서비스에 SQL 해제를 요청한다.
    // 진행 중 PQ는 PinInstance로 빈 중간 맵도 유지한다.
    private bool CanRetireInstance(MapInstanceKey key)=>key.InstanceId!=Guid.Empty &&
        !_sessions.Values.Any(session=>session.Projection?.Key==key) &&
        !_assetOperations.Values.Any(operation=>operation.Map==key) &&
        !_liveAbilities.Any(effect=>effect.Work.Map==key) &&
        (!_combatMaps.TryGetValue(key,out var combat) || !combat.Loading && combat.Mobs.All(value=>value.Mob.Kill is null || value.Mob.KillResolved));
    private void RequestInstanceRetirements()
    {
        if(_nodeMembership?.Enabled!=true)return;
        // 입장 시 미리 확보했으나 아직 한 번도 게시하지 않은 PQ 중간 맵도 해제한다.
        foreach(var fence in _nodeMembership.InstanceFences())
        {
            var location=fence.Location;
            var key=new MapInstanceKey(location.WorldId,location.ChannelId,location.MapId,location.InstanceId);
            if(CanRetireInstance(key))_nodeMembership.RequestRetire(fence);
        }
    }
    private void ApplyInstanceRetirements()
    {
        if(_nodeMembership?.Enabled!=true)return;
        while(_nodeMembership.TryTakeRetired(out var fence))
        {
            var location=fence!.Location;
            var key=new MapInstanceKey(location.WorldId,location.ChannelId,location.MapId,location.InstanceId);
            // 직후 새 owner/epoch가 입장했다면 과거 해제 알림으로 제거하지 않는다.
            if(_nodeMembership.Lease(location) is not null || !CanRetireInstance(key))continue;
            if(!_world.RetireEmptyInstance(key))continue;
            if(_combatMaps.Remove(key,out var map))foreach(var value in map.Mobs){_rewardRetry.Remove(value.Mob);_partyRewards.Remove(value.Mob);}
            _abilityMapResources.Remove(key);
            _reactorMaps.Remove(key);
            ForgetEventMobs(key);
            SynchronizeTopology();
        }
    }
}
