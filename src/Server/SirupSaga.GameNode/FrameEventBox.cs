using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private void ApplyEventBoxPlacement(RuntimeSession session,Guid operationId,TransferDestination target)
    {
        // IO 완료는 0페이즈 소유자가 적용한다. 같은 맵을 분산 transfer로 위장하지 않는다.
        if(session.Projection is not {} projection || session.Lease is null || session.LeaseFailed)return;
        QueueNpcClose(session);
        if(BeginAssetTransfer(session,operationId,target.MapId,target.X,target.Y,target.InstanceId))return;
        session.Movement!.ResetForTransition(target.MapId,target.X,target.Y);
        var physical=session.Movement.State;
        _world.Relocate(projection,target.MapId,physical.X/256,physical.Y/256,target.InstanceId);
        projection.NeedsBaseline=true;
        session.Character=session.Character! with{MapId=target.MapId,X=physical.X/256,Y=physical.Y/256,FixedX=physical.X,FixedY=physical.Y};
        session.Fighter!.ResetMap(projection.Handle,session.Character.X,session.Character.Y);session.Fighter.MapKey=projection.Key;
        SynchronizeTopology();SetSection(session,_world.Section(projection));
    }
    private void AcceptEventBox(RuntimeSession session,EventIntent intent)
    {
        var semantic=new EventSemantic(intent.OperationId,8,intent.Kind,intent.EventId,intent.InstanceGeneration,intent.StageRevision,0,0,0,intent.RouteId);
        if(intent.OperationId==Guid.Empty || intent.Kind!=1 || intent.ActorSlot!=0 || intent.ActorGeneration!=0 || intent.Answer!=0 ||
            intent.DropId!=Guid.Empty || intent.ItemId!=0 || intent.Quantity!=0)
        {EventReply(session,intent.OperationId,false,"event_input_invalid");return;}
        if(_assetOperations.ContainsKey(intent.OperationId))
        {EventReply(session,intent.OperationId,false,_eventWorks.TryGetValue(intent.OperationId,out var known)&&known.Semantic==semantic?"Pending":"event_payload_conflict");return;}
        if(!WorldAdminPortalEnabled(session,intent.RouteId)){EventReply(session,intent.OperationId,false,"portal_disabled");return;}
        var checkpoint=EventState(session).Checkpoint;
        if(checkpoint is null || checkpoint.State.Kind!=PartyEventKind.ToyCastle || checkpoint.State.EventId!=intent.EventId ||
            checkpoint.State.Generation!=intent.InstanceGeneration || checkpoint.State.Revision!=intent.StageRevision ||
            checkpoint.InstanceOwner.Owner!=_nodeMembership?.Identity || session.Fighter?.MapKey.MapId!=LudiBoxRules.MapId ||
            session.Fighter.MapKey.InstanceId!=checkpoint.State.EventId || !checkpoint.State.Members.Contains(session.Binding.CharacterId))
        {EventReply(session,intent.OperationId,false,"event_checkpoint_changed",checkpoint);return;}
        var members=EventMembers(checkpoint);
        if(members.Length!=checkpoint.State.Members.Length || members.Any(EventBusy) || session.Fighter.Dead)
        {EventReply(session,intent.OperationId,false,"event_members_busy",checkpoint);return;}
        int x=session.Fighter.X,y=session.Fighter.Y;
        if(session.Movement?.State is not {FootholdId:>0,ClimbingId:null})
        {EventReply(session,intent.OperationId,false,"event_box_out_of_range",checkpoint);return;}
        (int MapId,int X,int Y) target;
        try
        {
            if(!_content.Preview().Maps.Single(map=>map.MapId==LudiBoxRules.MapId).Portals.Any(portal=>portal.Id==intent.RouteId&&portal.Kind=="event-box"))
                throw new InvalidDataException("event_box_invalid");
            target=LudiBoxRules.Resolve(intent.RouteId,x,y);
        }
        catch(InvalidDataException error){EventReply(session,intent.OperationId,false,error.Message,checkpoint);return;}
        var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
        var fence=new PartyEventFence(checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision);
        long partyRevision=SocialState(session).Projection?.Revision??0;
        EventBoxCommand? command=null;
        bool? applyObserved=null;
        ReserveEvent(new(semantic,session,checkpoint.State.EventId,false,BoxDestination:new(target.MapId,target.X,target.Y,checkpoint.State.EventId)),members,
            async()=>
            {
                command=new(intent.OperationId,await EventCoordinator(session.Binding.WorldId),checkpoint.InstanceOwner,fence,
                    partyRevision,session.Binding.CharacterId,intent.RouteId,x,y,actors);
                var execution=await _repository.UseEventBoxAsync(command);applyObserved=execution.Applied;return execution;
            },async()=>command is not null && await _repository.QueryEventBoxAsync(command) is {} execution
                ?execution with{Applied=applyObserved!=false}:null);
    }
}
