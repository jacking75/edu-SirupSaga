using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<EventCheckpoint?> PendingNormalEvent(DbSession s,DbTransaction tx,string cid,int world,int channel,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT e.* FROM PartyEventMembers m JOIN PartyEvents e ON e.EventId=m.EventId AND e.Generation=m.Generation JOIN PartyEventSlots slot ON slot.EventId=e.EventId AND slot.LatestGeneration=e.Generation WHERE m.CharacterId=@cid AND m.Status IN('Active','ExitPending') ORDER BY e.UpdatedAt DESC LIMIT 1",new{cid},tx,ct);
        if(rows.Count==0)return null;var checkpoint=EventOf(rows[0]);
        Require(checkpoint.State.WorldId==world&&checkpoint.State.ChannelId==channel,"event_reentry_channel_mismatch");return checkpoint;
    }
    private static async Task<int> NormalEventExitMap(DbSession s,DbTransaction tx,EventCheckpoint checkpoint,string cid,CancellationToken ct)
    {
        var pending=await ReadAsync(s,"SELECT MapId FROM PartyEventExits WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid AND Acknowledged=0",new{id=checkpoint.State.EventId.ToString("N"),generation=checkpoint.State.Generation,cid},tx,ct);
        if(pending.Count>0)return pending[0].Int("MapId");
        var transition=EventRulesOf(()=>EventRules.Leave(checkpoint.State,new(checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision),checkpoint.State.LeaderId));
        var exit=transition.Exits.SingleOrDefault(e=>e.CharacterId==Guid.Parse(cid));Require(exit is not null,"event_exit_missing");return exit!.MapId;
    }
    private static async Task PrepareNormalEventAdmission(DbSession s,DbTransaction tx,long now,string cid,int world,int channel,CancellationToken ct)
    {
        var checkpoint=await PendingNormalEvent(s,tx,cid,world,channel,ct);if(checkpoint is null)return;
        int map=await NormalEventExitMap(s,tx,checkpoint,cid,ct);
        await RememberMapChange(s,tx,cid,map,ct);
        Require(await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=0,Y=300,FixedX=NULL,FixedY=NULL,Revision=Revision+1 WHERE CharacterId=@cid AND EXISTS(SELECT 1 FROM CharacterLeases l WHERE l.CharacterId=@cid AND l.LeaseUntil<=@now)",new{cid,map,now},tx,ct)==1,"character_active");
    }
    private static async Task ValidateNormalEventAdmission(DbSession s,DbTransaction tx,string cid,int world,int channel,MapLeaseFence? map,CancellationToken ct)
    {
        var checkpoint=await PendingNormalEvent(s,tx,cid,world,channel,ct);if(checkpoint is null)return;
        int exit=await NormalEventExitMap(s,tx,checkpoint,cid,ct);
        Require(map is not null&&map.Location.WorldId==world&&map.Location.ChannelId==channel&&map.Location.InstanceId==Guid.Empty&&map.Location.MapId==exit,"event_reentry_route_mismatch");
    }
    public Task<EventExecution> RecoverAbandonedEventAsync(EventAbandonedCloseCommand command,CancellationToken ct=default)=>
        EventOperation(command.OperationId,command.EventId,command.Generation,command.Coordinator,"AbandonedClose",
            new{command.InstanceOwner,command.CharacterId,command.CurrentActors},async(s,tx,now,token)=>
        {
            var before=await ReadEvent(s,tx,command.EventId,command.Generation,token);
            if(before.State.Finished)return(before,"AlreadyClosed",Array.Empty<Guid>());
            Require(before.State.Members.Contains(command.CharacterId),"event_member_missing");
            await EventFence(s,tx,now,before,command.InstanceOwner,new(command.EventId,command.Generation,before.State.Revision),token,deadline:false);
            var captures=command.CurrentActors??[];
            Require(captures.Select(a=>Id(a.Owner.CharacterId)).Distinct().Count()==captures.Length&&captures.All(a=>
                before.State.Members.Contains(Guid.Parse(a.Owner.CharacterId))&&a.Location.WorldId==before.State.WorldId&&a.Location.ChannelId==before.State.ChannelId),"event_actor_set_changed");
            foreach(var id in before.State.Members.OrderBy(id=>id.ToString("N"),StringComparer.Ordinal))
            {
                var capture=captures.SingleOrDefault(a=>Guid.Parse(a.Owner.CharacterId)==id);
                if(capture is null)Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@cid",new{cid=id.ToString("N")},tx,token)==1,"character_not_found");
                else
                {
                    await LockCombatOwner(s,tx,now,Normalize(capture.Owner),capture.Location,token);
                    var asset=await LoadAssets(s,tx,id.ToString("N"),false,token);
                    Require(asset.BaseState.StatsRevision==capture.ExpectedStatsRevision&&asset.Inventory.Revision==capture.ExpectedInventoryRevision,"event_asset_revision_changed");
                    _=Effective(AbilityState(asset,capture.CurrentVitals));
                }
            }
            var present=await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterLeases l JOIN CharacterRoutes r ON r.CharacterId=l.CharacterId WHERE l.CharacterId=@cid AND l.LeaseUntil>@now AND r.WorldId=@world AND r.ChannelId=@channel AND r.InstanceId=@instance",
                new{cid=command.CharacterId.ToString("N"),now,world=before.State.WorldId,channel=before.State.ChannelId,instance=command.EventId.ToString("N")},tx,token);
            Require(present==0,"event_member_still_present");
            var transfers=await ReadAsync(s,"SELECT t.* FROM CharacterTransfers t WHERE t.CharacterId=@cid AND t.State IN('Prepared','TargetReady','OwnerTransferred') AND t.ExpiresAt>@now AND NOT EXISTS(SELECT 1 FROM CharacterTransferSupersessions supersession WHERE supersession.TransferId=t.TransferId)",new{cid=command.CharacterId.ToString("N"),now},tx,token);
            Require(!transfers.Select(Transfer).Any(transfer=>transfer.TargetMap.Location.InstanceId==command.EventId),"event_member_transfer_pending");
            // 멤버의 재입장은 명시 선택 채널을 유지한다. 전체 PQ를 종료해 남은 actor의 timeout/leave가 빠진 멤버를 기다리지 않는다.
            var transition=EventRulesOf(()=>EventRules.Leave(before.State,new(command.EventId,command.Generation,before.State.Revision),before.State.LeaderId));
            var after=await CloseEvent(s,tx,before,transition,"Closed",now,captures,token);
            return(after,"AbandonedClosed",Array.Empty<Guid>());
        },ct);
}
