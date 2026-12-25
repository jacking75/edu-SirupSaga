using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    public static async Task LudiBonus(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,ItemRules items)
    {
        var node=new NodeIdentity("ludi-bonus-node",Guid.NewGuid());
        var coordinatorNode=new NodeIdentity("ludi-bonus-coordinator",Guid.NewGuid());
        await repo.RegisterNodeAsync(new(node,"127.0.0.1",6601,"http://127.0.0.1:6602"));
        await repo.RegisterNodeAsync(new(coordinatorNode,"127.0.0.1",6603,"http://127.0.0.1:6603",false));
        var coordinator=(await repo.AcquireCoordinatorLeaseAsync(1,coordinatorNode)).Fence;
        var eventId=Guid.NewGuid();var outside=await repo.AcquireMapLeaseAsync(node,new(1,1,922010000,Guid.Empty));
        var entry=await repo.AcquireMapLeaseAsync(node,new(1,1,922010100,eventId));
        var final=await repo.AcquireMapLeaseAsync(node,new(1,1,922010900,eventId));
        var bonus=await repo.AcquireMapLeaseAsync(node,new(1,1,922011000,eventId));
        var maps=new[]{outside,entry,final,bonus};
        var owners=new Dictionary<Guid,CombatOwner>();var locations=new Dictionary<Guid,CombatLocation>();
        for(int i=0;i<6;i++)
        {
            var name="lb"+Guid.NewGuid().ToString("N")[..12];var password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());var id=Guid.Parse(character.CharacterId);
            await Sql(sessions,"UPDATE Characters SET MapId=922010000,Level=40,Hp=40,StatsRevision=1 WHERE CharacterId=@id",new{id=id.ToString("N")});
            await Fresh();
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var activation=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,outside.Fence);
            owners.Add(id,new(character.CharacterId,ticket.AdmissionId,node.OwnerId,activation.Lease.OwnerEpoch));locations.Add(id,outside.Location);
        }
        var ids=owners.Keys.Order().ToArray();var leader=ids[0];var party=new SocialParty(Guid.NewGuid(),leader,ids);
        await Sql(sessions,"UPDATE SocialWorldState SET Revision=5,StateJson=@json WHERE WorldId=1",new{json=JsonSerializer.Serialize(new SocialState(5,[],[party],[]))});
        async Task<EventActor[]> Capture()=>await Task.WhenAll(ids.Select(async id=>
        {var asset=await repo.LoadAssetCharacterAsync(id.ToString("D"));return new EventActor(owners[id],locations[id],asset.BaseState.StatsRevision,asset.Inventory.Revision,new(asset.BaseState.Hp,asset.BaseState.Mp));}));
        async Task Fresh()
        {
            await repo.RenewNodeAsync(node);await repo.RenewNodeAsync(coordinatorNode);await repo.RenewCoordinatorLeaseAsync(coordinator);
            foreach(var map in maps)await repo.RenewMapLeaseAsync(map.Fence);
            foreach(var owner in owners.Values)await repo.RenewLeaseAsync(owner.CharacterId,node.OwnerId,owner.OwnerEpoch);
        }
        async Task Move(Guid id,MapLeaseView destination)
        {
            await Fresh();var source=await repo.ResolveMapRouteAsync(locations[id]);var asset=await repo.LoadAssetCharacterAsync(id.ToString("D"));
            var prepare=new TransferPrepareCommand(Guid.NewGuid(),coordinator,owners[id],source.Fence,destination.Fence,asset.BaseState,asset.Inventory.Revision,0,300,1,1,new string('a',64));
            await repo.PrepareTransferAsync(prepare);await repo.MarkTransferTargetReadyAsync(new(prepare.TransferId,coordinator,node));
            var transferred=await repo.CommitTransferAsync(new(prepare.TransferId,coordinator,node));await repo.LoadTransferredCharacterAsync(prepare.TransferId,node);await repo.ActivateTransferAsync(new(prepare.TransferId,coordinator,node));
            owners[id]=new(id.ToString("D"),transferred.TargetAdmissionId,node.OwnerId,transferred.TargetOwnerEpoch);locations[id]=destination.Location;
        }
        await Fresh();
        var started=await repo.StartEventAsync(new(Guid.NewGuid(),coordinator,entry.Fence,eventId,1,PartyEventKind.ToyCastle,party.PartyId,5,leader,await Capture()));
        Check(started.Checkpoint.Questions.Length==0,"ludi_does_not_assign_kerning_coupon_questions");
        foreach(var id in ids)await Move(id,final);
        var key=items.CreateItem(4001023,1,Guid.NewGuid(),_=>0) with{Slot=1};
        await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@item,@category,1,1,@flags,@expires,@upgrades,@scroll,@stats)",
            new{id=key.InstanceId.ToString("N"),cid=leader.ToString("N"),item=key.ItemId,category=key.Category,flags=key.Flags,expires=key.ExpiresAt,upgrades=key.UpgradeSlots,scroll=key.ScrollLevel,stats=JsonSerializer.Serialize(key.Stats)});
        await Sql(sessions,"UPDATE InventoryState SET Revision=Revision+1 WHERE CharacterId=@id",new{id=leader.ToString("N")});
        var checkpoint=started.Checkpoint;
        PartyEventFence Fence()=>new(eventId,1,checkpoint.State.Revision);
        await Move(ids[^1],entry);
        var operation=Guid.NewGuid();var command=new EventStageCommand(operation,coordinator,entry.Fence,Fence(),5,leader,922010900,await Capture(),[]);
        await Reject(()=>repo.ClearEventStageAsync(command,content.Combat),"event_puzzle_member_location");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards",scalar:true)==0 &&
            await Sql(sessions,"SELECT SUM(Quantity) FROM InventoryItems WHERE ItemId=4001023",scalar:true)==1,"ludi_wrong_member_location_assets_atomic");
        await Move(ids[^1],final);await Fresh();command=command with{Actors=await Capture()};
        var cleared=await repo.ClearEventStageAsync(command,content.Combat);checkpoint=cleared.Checkpoint;
        Check(cleared.Receipt.Code=="StageCleared" && checkpoint.State.BonusStarted && checkpoint.State.TimerToken==2 &&
            checkpoint.State.ClearedMaps.Contains(922010900) && checkpoint.State.Revision==3 &&
            checkpoint.State.Deadline<started.Checkpoint.State.Deadline,"ludi_stage9_and_bonus_checkpoint_atomic");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards WHERE MapId=922010900 AND Experience=27200",scalar:true)==6 &&
            cleared.Characters.All(character=>character.Assets.BaseState.Exp==27200) &&
            cleared.Characters.Single(character=>character.CharacterId==leader).Assets.Inventory.Items.All(item=>item.ItemId!=4001023),"ludi_stage9_each_exp_key_once");
        var before=cleared.Characters.Select(character=>(character.CharacterId,character.Assets.BaseState.StatsRevision,character.Assets.Inventory.Revision)).ToArray();
        await repo.ClearEventStageAsync(command,content.Combat);
        var queried=await repo.QueryEventOperationAsync(operation)??throw new PersistenceException("ludi_query_missing");
        var repeated=await repo.ClearEventStageAsync(command with{OperationId=Guid.NewGuid(),Fence=Fence(),Actors=await Capture()},content.Combat);
        Check(repeated.Receipt.Code=="StageAlreadyCleared" && repeated.Checkpoint.State.Deadline==checkpoint.State.Deadline &&
            queried.Checkpoint.State.TimerToken==checkpoint.State.TimerToken &&
            repeated.Characters.Select(character=>(character.CharacterId,character.Assets.BaseState.StatsRevision,character.Assets.Inventory.Revision)).SequenceEqual(before),"ludi_replay_and_query_no_reward_or_timer_reset");
        foreach(var id in ids.Take(3))await Move(id,bonus);
        var partial=await repo.QueryEventOperationAsync(operation)??throw new PersistenceException("ludi_partial_query_missing");
        Check(partial.Checkpoint.State.BonusStarted && partial.Checkpoint.State.Deadline==checkpoint.State.Deadline &&
            await Sql(sessions,"SELECT COUNT(*) FROM CharacterRoutes WHERE MapId=922011000",scalar:true)==3 &&
            await Sql(sessions,"SELECT COUNT(*) FROM CharacterRoutes WHERE MapId=922010900",scalar:true)==3 &&
            partial.Characters.All(character=>character.Assets.BaseState.Exp==27200),"ludi_partial_handoff_keeps_durable_bonus_intent_and_assets");
        await Reject(async()=>await repo.PortalEventAsync(new(Guid.NewGuid(),coordinator,entry.Fence,Fence(),5,leader,922011000,922010900,await Capture())),"event_portal_locked");
        await Reject(async()=>await repo.TimeoutEventAsync(new(Guid.NewGuid(),coordinator,entry.Fence,new(eventId,1,1),await Capture())),"event_timer_changed");
        var ended=await repo.LeaveEventAsync(new(Guid.NewGuid(),coordinator,entry.Fence,Fence(),leader,await Capture()));
        Check(ended.Checkpoint.State.Finished && ended.Exits.Length==6 && ended.Exits.All(exit=>exit.MapId==922010000),"ludi_partial_handoff_leave_closes_whole_party");
    }
}
