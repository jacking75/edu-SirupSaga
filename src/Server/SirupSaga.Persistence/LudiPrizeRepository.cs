using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // WorldNpc caller already owns World -> current character. Completion,
    // inventory, once-per-event reward row and the NPC receipt use the same TX.
    private async Task<WorldNpcPlan> PlanLudiPrize(DbSession s,DbTransaction tx,WorldNpcCommand command,
        NpcCharacterState state,StableInventoryRandom random,long now,CancellationToken ct)
    {
        Require(command.NpcId==9103003&&command.Actor.Location.MapId==922011100&&state.Vitals.Hp>0,"event_prize_location");
        string cid=command.Actor.Owner.CharacterId;
        var rows=await ReadAsync(s,"SELECT e.*,m.Status AS MemberStatus FROM PartyEventMembers m JOIN PartyEvents e ON e.EventId=m.EventId AND e.Generation=m.Generation JOIN PartyEventSlots slot ON slot.EventId=e.EventId AND slot.LatestGeneration=e.Generation WHERE m.CharacterId=@cid ORDER BY e.UpdatedAt DESC,e.EventId DESC LIMIT 1",new{cid},tx,ct);
        Require(rows.Count==1,"event_prize_completion_required");
        var completed=EventOf(rows[0]);
        Require(rows[0].Text("MemberStatus")=="Exited"&&completed.Status=="TimedOut"&&completed.State.Finished&&
            completed.State.Kind==PartyEventKind.ToyCastle&&completed.State.BonusStarted&&completed.State.ClearedMaps.Contains(922010900)&&
            completed.State.WorldId==command.Actor.Location.WorldId&&completed.State.ChannelId==command.Actor.Location.ChannelId,
            "event_prize_completion_required");
        string id=completed.State.EventId.ToString("N");long generation=completed.State.Generation;
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM PartyEventExits WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid AND MapId=922011100 AND Acknowledged=1",new{id,generation,cid},tx,ct)==1,"event_prize_exit_required");
        const string kind=nameof(EventPersonalRewardKind.ToyCastlePrize);
        var prior=await ReadAsync(s,"SELECT OperationId FROM PartyEventPersonalRewards WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid AND Kind=@kind",new{id,generation,cid,kind},tx,ct);
        if(prior.Count>0)return new(state,null,"LudiPrizeAlreadyClaimed");
        foreach(int category in new[]{1,2})Require(state.Inventory.Items.Count(item=>item.Category==category&&item.Slot>0)<state.Inventory.Capacity.For(category),"inventory_full");
        var (item,quantity)=LudiPrizeRules.Draw(random.Next(251));
        var cleaned=state.Inventory with{Items=state.Inventory.Items.Where(value=>value.ItemId is not(4001022 or 4001023)).ToArray()};
        var inventory=Items.PlanGrant(cleaned,item,quantity,random.NewId,random.Next,now).Snapshot with{Revision=checked(state.Inventory.Revision+1)};
        await ExecuteAsync(s,"INSERT INTO PartyEventPersonalRewards(EventId,Generation,CharacterId,Kind,OperationId,ItemId,Quantity,DestinationMapId,CreatedAt) VALUES(@id,@generation,@cid,@kind,@operation,@item,@quantity,221024500,@now)",
            new{id,generation,cid,kind,operation=command.OperationId.ToString("N"),item,quantity,now},tx,ct);
        return new(state with{Inventory=inventory},new(221024500,0,300),"LudiPrizeClaimed");
    }
}
