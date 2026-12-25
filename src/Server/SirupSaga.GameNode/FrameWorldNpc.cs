using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed record WorldNpcSemantic(Guid OperationId,int Slot,int ActorGeneration,int Branch);
    private readonly Dictionary<Guid,(RuntimeSession Session,WorldNpcSemantic Semantic)> _worldNpcWorks=[];
    private void AdminJumpFalls()
    {
        foreach(var session in _sessions.Values.Where(session=>!session.Closing && !session.TransferFrozen && session.Fighter is {Dead:false} fighter &&
            fighter.MapKey.MapId==280020000 && fighter.MapKey.InstanceId==Guid.Empty && fighter.Y>=390 && !EventBusy(session)))
        {
            session.Movement!.ResetForTransition(280020000,0,300);
            session.Character=session.Character! with{X=0,Y=300,FixedX=0,FixedY=300*256};
            session.Projection!.NeedsBaseline=true;
        }
    }
    private void AcceptWorldNpc(RuntimeSession session,EventIntent intent)
    {
        if(intent.OperationId==Guid.Empty || intent.Kind!=0 || intent.EventId!=Guid.Empty || intent.InstanceGeneration!=0 ||
            intent.StageRevision!=0 || intent.RouteId.Length!=0 || intent.DropId!=Guid.Empty || intent.ItemId!=0 || intent.Quantity!=0 ||
            intent.Answer is <0 or >6 || session.Fighter!.MapKey.InstanceId!=Guid.Empty ||
            !NpcCurrentActor(session,intent.ActorSlot,intent.ActorGeneration,out int npc) ||
            _nodeMembership!.Lease(Location(session.Fighter.MapKey)) is not {} lease)
        {EventReply(session,intent.OperationId,false,"world_npc_unavailable");return;}
        var semantic=new WorldNpcSemantic(intent.OperationId,intent.ActorSlot,intent.ActorGeneration,intent.Answer);
        if(_assetOperations.ContainsKey(intent.OperationId))
        {EventReply(session,intent.OperationId,false,_worldNpcWorks.TryGetValue(intent.OperationId,out var pending)&&pending.Semantic==semantic?"Pending":"world_npc_payload_conflict");return;}
        if(EventBusy(session)){EventReply(session,intent.OperationId,false,"event_busy");return;}
        var command=new WorldNpcCommand(intent.OperationId,lease.Fence,CaptureEventActor(this,session),npc,(WorldNpcAction)intent.Answer);
        _worldNpcWorks.Add(intent.OperationId,(session,semantic));
        Reserve(new(intent.OperationId,"world-npc",[Participant(session)],
            async()=>await _repository.ExecuteWorldNpcAsync(command,_content.Combat,_content.Abilities),
            async()=>await _repository.QueryWorldNpcAsync(intent.OperationId,command.Actor.Owner,command.Actor.Location)){Map=session.Fighter.MapKey});
    }
    private bool ApplyWorldNpc(AssetOperation operation,object result)
    {
        if(result is not WorldNpcExecution execution)return false;
        foreach(var participant in operation.Participants.Where(participant=>Matching(participant,operation.Id)))
        {
            var session=participant.Session;InstallNpcCharacter(session,execution.Character,operation.Id);
            var npc=NpcState(session);npc.NeedsFull=true;npc.OperationId=operation.Id;
            var events=EventState(session);events.LastOperationId=operation.Id;events.NeedsFull=true;
            session.InventoryOperationId=operation.Id;session.InventoryNeedsFull=true;
            AbilityState(session).OperationId=operation.Id;AbilityState(session).NeedsFull=true;
            // 원래 ID의 읽기 조회는 과거 이동을 실행하지 않는다.
            if(operation.Kind=="world-npc" && execution.Receipt.Warp is {} warp &&
                execution.Receipt.Source==Location(participant.Fighter.MapKey) && execution.Character.Assets.BaseState.MapId==warp.MapId)
                BeginAssetTransfer(session,operation.Id,warp.MapId,warp.X,warp.Y);
            EventReply(session,operation.Id,true,execution.Receipt.Code,events.Checkpoint);
        }
        return true;
    }
    private void RejectWorldNpc(AssetOperation operation,string code)
    {if(_worldNpcWorks.TryGetValue(operation.Id,out var work))EventReply(work.Session,operation.Id,false,code,EventState(work.Session).Checkpoint);}
}
