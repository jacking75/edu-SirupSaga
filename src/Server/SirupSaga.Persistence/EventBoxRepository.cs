using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static object EventBoxSemantic(EventBoxCommand command)=>new{command.InstanceOwner,command.Fence,command.PartyRevision,command.CharacterId,command.PortalId,command.X,command.Y,command.Actors};
    public Task<EventExecution?> QueryEventBoxAsync(EventBoxCommand command,CancellationToken ct=default)=>TransactionAsync<EventExecution?>(async(s,tx,now,token)=>
    {
        var rows=await ReadAsync(s,"SELECT RequestHash,ResultJson FROM PartyEventOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,token);
        if(rows.Count==0)return null;
        var hash=CombatHash(new{eventId=command.Fence.EventId,generation=command.Fence.Generation,action="BoxPortal",semantic=EventBoxSemantic(command)});
        Require(rows[0].Text("RequestHash")==hash,"event_payload_conflict");
        var receipt=System.Text.Json.JsonSerializer.Deserialize<EventReceipt>(rows[0].Text("ResultJson"))!;
        return await EventResult(s,tx,receipt,await ReadEvent(s,tx,receipt.EventId,receipt.Generation,token),token);
    },ct);
    public Task<EventExecution> UseEventBoxAsync(EventBoxCommand command,CancellationToken ct=default)=>EventOperation(
        command.OperationId,command.Fence.EventId,command.Fence.Generation,command.Coordinator,"BoxPortal",
        EventBoxSemantic(command),async(s,tx,now,token)=>
        {
            var before=await ReadEvent(s,tx,command.Fence.EventId,command.Fence.Generation,token);
            await EventFence(s,tx,now,before,command.InstanceOwner,command.Fence,token);
            Require(before.State.Kind==PartyEventKind.ToyCastle&&!before.State.BonusStarted,"event_box_stage_required");
            await EventParty(s,tx,before,command.PartyRevision,token);
            await EventActors(s,tx,now,before,command.Actors,token,true);
            Require(command.Actors.Any(actor=>Guid.Parse(actor.Owner.CharacterId)==command.CharacterId&&actor.Location.MapId==LudiBoxRules.MapId&&actor.CurrentVitals.Hp>0),"event_box_stage_required");
            var target=EventRulesOf(()=>LudiBoxRules.Resolve(command.PortalId,command.X,command.Y));
            // 다른 맵은 기존 인계가 저장한다. 같은 맵은 영수증과 좌표를 한 트랜잭션에서 확정한다.
            if(target.MapId==LudiBoxRules.MapId)
                Require(await ExecuteAsync(s,"UPDATE Characters SET X=@x,Y=@y,FixedX=NULL,FixedY=NULL,Revision=Revision+1 WHERE CharacterId=@id",new{id=command.CharacterId.ToString("N"),x=target.X,y=target.Y},tx,token)==1,"character_not_found");
            var after=before;
            if(target.MapId==922010700)
            {
                // 마지막 상자 확정과 인계 사이의 중단은 원래 transfer ID로 이어 간다.
                after=before with{State=before.State with{Revision=checked(before.State.Revision+1)},
                    BoxExits=[..(before.BoxExits??[]).Where(exit=>exit.CharacterId!=command.CharacterId),new(command.CharacterId,command.OperationId)]};
                await WriteEvent(s,tx,before,after,now,token);
            }
            now=await NowAsync(s,tx,token);
            await ValidateMapLease(s,tx,now,command.InstanceOwner,false,token);
            foreach(var actor in command.Actors)await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);
            return(after,"BoxPortalAllowed",Array.Empty<Guid>());
        },ct);
}
