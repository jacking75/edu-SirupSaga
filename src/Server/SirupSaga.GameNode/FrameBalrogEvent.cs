using SirupSaga.Content;
using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private readonly HashSet<(Guid EventId,long Generation)> _balrogSpawned=[];
    private void AdminBalrogEvents()
    {
        _balrogSpawned.RemoveWhere(identity=>!_world.MapKeys().Any(key=>key.InstanceId==identity.EventId));
        foreach(var requester in _sessions.Values.ToArray())
        {
            var checkpoint=EventState(requester).Checkpoint;
            if(checkpoint is null||checkpoint.State.Kind!=PartyEventKind.ShadowLordEasy||checkpoint.Status!="Active"||checkpoint.State.Finished||
                checkpoint.InstanceOwner.Owner!=_nodeMembership!.Identity||checkpoint.State.LeaderId!=requester.Binding.CharacterId||
                requester.Closing||requester.Fighter?.MapKey.InstanceId!=checkpoint.State.EventId||
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()>=checkpoint.State.Deadline)continue;
            var members=EventMembers(checkpoint);
            if(members.Length!=checkpoint.State.Members.Length||members.Any(member=>member.Closing||EventBusy(member)||
                member.Fighter!.MapKey.MapId!=BalrogEventRules.BattleMap))continue;
            var key=requester.Fighter.MapKey;
            if(!_combatMaps.TryGetValue(key,out var map)||map.Loading)continue;
            var identity=(checkpoint.State.EventId,checkpoint.State.Generation);
            Guid source=EventSystemOperation(checkpoint,Guid.Empty,"shadow-lord-boss");
            if(!_balrogSpawned.Contains(identity))
            {
                if(!_content.Preview().Actors.Any(actor=>actor.ContentId=="mob:"+BalrogEventRules.MobId))continue;
                SpawnEventMob(key,BalrogEventRules.MobId,300,300,source,0,"shadow-lord");
                _balrogSpawned.Add(identity);continue;
            }
            var defeated=_eventMobSources.FirstOrDefault(value=>value.Value==source&&value.Key.MapKey==key&&
                value.Key.Rule.MobId==BalrogEventRules.MobId&&value.Key.RewardCommitted&&value.Key.KillResolved&&value.Key.Retired).Key;
            if(defeated?.Kill is not {} kill)continue;
            Guid id=EventSystemOperation(checkpoint,Guid.Empty,"shadow-lord-complete");
            if(_assetOperations.ContainsKey(id))continue;
            var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
            var semantic=new EventSemantic(id,13,(int)PartyEventKind.ShadowLordEasy,checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision,0,0,0);
            var fence=new PartyEventFence(checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision);
            long partyRevision=SocialState(requester).Projection?.Revision??0;
            ReserveEvent(new(semantic,requester,checkpoint.State.EventId,false),members,async()=>
                await _repository.QueryEventOperationAsync(id)??await _repository.CompleteBalrogEventAsync(
                    new(id,await EventCoordinator(checkpoint.State.WorldId),checkpoint.InstanceOwner,fence,partyRevision,checkpoint.State.LeaderId,kill.RewardId,actors),_content.Combat));
        }
    }
}
