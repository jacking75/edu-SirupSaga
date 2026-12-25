using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    static void Check(bool condition,string code){if(!condition)throw new PersistenceException("event_check_"+code);}
    static async Task Reject(Func<Task> action,string code){try{await action();}catch(PersistenceException e)when(e.Code==code){return;}catch(InventoryException e)when(e.Code==code){return;}throw new PersistenceException("event_expected_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}
        return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,ItemRules items)
    {
        var node=new NodeIdentity("event-node",Guid.NewGuid());var coordinatorNode=new NodeIdentity("event-coordinator",Guid.NewGuid());
        await repo.RegisterNodeAsync(new(node,"127.0.0.1",6601,"http://127.0.0.1:6602"));await repo.RegisterNodeAsync(new(coordinatorNode,"127.0.0.1",6603,"http://127.0.0.1:6603",false));
        var coordinator=(await repo.AcquireCoordinatorLeaseAsync(1,coordinatorNode)).Fence;var outside=await repo.AcquireMapLeaseAsync(node,new(1,1,103000000,Guid.Empty));var eventId=Guid.NewGuid();
        var instance=await repo.AcquireMapLeaseAsync(node,new(1,1,103000800,eventId));var owners=new Dictionary<Guid,CombatOwner>();var accounts=new Dictionary<Guid,string>();var locations=new Dictionary<Guid,CombatLocation>();var maps=new List<MapLeaseView>{outside,instance};
        for(int i=0;i<4;i++)
        {
            var name="eq"+Guid.NewGuid().ToString("N")[..12];var password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());var id=Guid.Parse(character.CharacterId);
            await Sql(sessions,"UPDATE Characters SET MapId=103000000,Level=25,Hp=40,Mesos=3333 WHERE CharacterId=@id",new{id=id.ToString("N")});
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);var activation=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,outside.Fence);
            owners.Add(id,new(character.CharacterId,ticket.AdmissionId,node.OwnerId,activation.Lease.OwnerEpoch));accounts.Add(id,account.AccountId);locations.Add(id,outside.Location);
        }
        var ids=owners.Keys.Order().ToArray();var leader=ids[0];var party=new SocialParty(Guid.NewGuid(),leader,ids);var social=new SocialState(5,[],[party],[]);
        await Sql(sessions,"UPDATE SocialWorldState SET Revision=5,StateJson=@json WHERE WorldId=1",new{json=JsonSerializer.Serialize(social)});
        async Task<EventActor[]> Capture()=>await Task.WhenAll(ids.Select(async id=>{var a=await repo.LoadAssetCharacterAsync(id.ToString("D"));return new EventActor(owners[id],locations[id],a.BaseState.StatsRevision,a.Inventory.Revision,new(a.BaseState.Hp,a.BaseState.Mp));}));
        async Task Fresh(){await repo.RenewNodeAsync(node);await repo.RenewNodeAsync(coordinatorNode);await repo.RenewCoordinatorLeaseAsync(coordinator);foreach(var map in maps)await repo.RenewMapLeaseAsync(map.Fence);foreach(var owner in owners.Values)await repo.RenewLeaseAsync(owner.CharacterId,node.OwnerId,owner.OwnerEpoch);}
        async Task Move(Guid id,MapLeaseView destination)
        {
            await Fresh();var source=await repo.ResolveMapRouteAsync(locations[id]);var asset=await repo.LoadAssetCharacterAsync(id.ToString("D"));var command=new TransferPrepareCommand(Guid.NewGuid(),coordinator,owners[id],source.Fence,destination.Fence,asset.BaseState,asset.Inventory.Revision,0,300,1,1,new string('a',64));
            await repo.PrepareTransferAsync(command);await repo.MarkTransferTargetReadyAsync(new(command.TransferId,coordinator,node));var transfer=await repo.CommitTransferAsync(new(command.TransferId,coordinator,node));await repo.LoadTransferredCharacterAsync(command.TransferId,node);await repo.ActivateTransferAsync(new(command.TransferId,coordinator,node));owners[id]=new(id.ToString("D"),transfer.TargetAdmissionId,node.OwnerId,transfer.TargetOwnerEpoch);locations[id]=destination.Location;
        }
        async Task Grant(Guid id,int item,int quantity)
        {
            await Fresh();
            var inventory=(await repo.LoadAssetCharacterAsync(id.ToString("D"))).Inventory;int category=items.Definition(item).Category;var slot=Enumerable.Range(1,inventory.Capacity.For(category)).First(value=>inventory.Items.All(i=>i.Category!=category||i.Slot!=value));var added=items.CreateItem(item,quantity,Guid.NewGuid(),_=>0) with{Slot=slot};
            await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,@category,@slot,@quantity,0,0,0,0,@stats)",new{instance=added.InstanceId.ToString("N"),id=id.ToString("N"),item,category,slot,quantity,stats=JsonSerializer.Serialize(added.Stats)});
            await Sql(sessions,"UPDATE InventoryState SET Revision=Revision+1 WHERE CharacterId=@id",new{id=id.ToString("N")});
        }
        var start=new EventStartCommand(Guid.NewGuid(),coordinator,instance.Fence,eventId,1,PartyEventKind.Alley,party.PartyId,5,leader,await Capture());
        await Reject(()=>repo.StartEventAsync(start with{PartyRevision=4}),"event_party_revision_changed");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEvents",scalar:true)==0,"failed_start_preserves_slot_membership");
        var entered=await repo.StartEventAsync(start);Check(entered.Checkpoint.Patterns.Length==3&&entered.Checkpoint.Questions.Length==3&&entered.Checkpoint.State.Members.Length==4,"durable_start_puzzles_members");
        await Reject(()=>repo.ReleaseEmptyMapLeaseAsync(instance.Fence),"map_event_pending");
        Check((await repo.StartEventAsync(start)).Receipt.OperationId==entered.Receipt.OperationId,"start_operation_replay");await Reject(()=>repo.StartEventAsync(start with{Kind=PartyEventKind.ToyCastle}),"event_payload_conflict");
        foreach(var id in ids)await Move(id,instance);
        PartyEventFence Fence(EventCheckpoint cp)=>new(eventId,cp.State.Generation,cp.State.Revision);
        var checkpoint=entered.Checkpoint;var actors=await Capture();var portal=new EventPortalCommand(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),5,leader,103000800,103000801,actors);
        await Reject(()=>repo.PortalEventAsync(portal),"event_portal_locked");
        foreach(var member in ids.Skip(1))
        {
            int coupons=checkpoint.Questions.Single(q=>q.CharacterId==member).Question.Answer;await Grant(member,4001007,coupons+1);
            if(member==ids[1])await Sql(sessions,"UPDATE InventoryState SET Etc=1 WHERE CharacterId=@id",new{id=member.ToString("N")});
            var actor=(await Capture()).Single(a=>Guid.Parse(a.Owner.CharacterId)==member);var personal=new EventPersonalRewardCommand(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),5,EventPersonalRewardKind.CouponPass,actor);
            if(member==ids[1])
            {
                await Reject(()=>repo.ClaimEventPersonalRewardAsync(personal),"inventory_full");
                Check((await repo.LoadAssetCharacterAsync(member.ToString("D"))).Inventory.Items.Single(i=>i.ItemId==4001007).Quantity==coupons+1&&await repo.FindEventOperationAsync(personal.OperationId)==null,"full_inventory_coupon_consumption_rollback");
                await Sql(sessions,"UPDATE InventoryState SET Etc=24 WHERE CharacterId=@id",new{id=member.ToString("N")});
            }
            var rewarded=await repo.ClaimEventPersonalRewardAsync(personal);checkpoint=rewarded.Checkpoint;
            Check(rewarded.PersonalRewards!.Any(r=>r.CharacterId==member&&r.ItemId==4001008&&r.Quantity==1)&&rewarded.Checkpoint.Questions.Single(q=>q.CharacterId==member).Completed,"personal_question_durable_pass");
            await repo.ClaimEventPersonalRewardAsync(personal);var replay=await repo.ClaimEventPersonalRewardAsync(personal with{OperationId=Guid.NewGuid()});
            Check(replay.Receipt.Code=="PersonalRewardAlreadyClaimed"&&(await repo.LoadAssetCharacterAsync(member.ToString("D"))).Inventory.Items.Single(i=>i.ItemId==4001008).Quantity==1,"personal_new_id_semantic_zero_additional_pass");
        }
        Check((await repo.QueryEventOperationAsync(start.OperationId))!.Checkpoint.State.Revision==checkpoint.State.Revision&&(await repo.LoadCharacterEventAsync(leader))!.State.EventId==eventId,"unknown_operation_current_checkpoint_and_membership");
        await Grant(leader,4001008,2);actors=await Capture();var stage=new EventStageCommand(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),5,leader,103000800,actors,[]);
        await Reject(()=>repo.ClearEventStageAsync(stage,content.Combat),"event_stage_items_missing");Check(await Sql(sessions,"SELECT SUM(Exp) FROM Characters",scalar:true)==0&&await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards",scalar:true)==0,"stage_item_failure_atomic");
        await Grant(leader,4001008,1);stage=stage with{Actors=await Capture()};var results=await Task.WhenAll(repo.ClearEventStageAsync(stage,content.Combat),repo.ClearEventStageAsync(stage with{OperationId=Guid.NewGuid()},content.Combat));
        Check(results.Count(r=>r.Receipt.Code=="StageCleared")==1&&results.Count(r=>r.Receipt.Code=="StageAlreadyCleared")==1,"stage_concurrent_semantic_single_clear");
        checkpoint=results[0].Checkpoint;Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards WHERE Experience=100",scalar:true)==4&&await Sql(sessions,"SELECT COUNT(*) FROM Characters WHERE Exp=100",scalar:true)==4,"party_full_exp_per_member");
        Check((await repo.LoadAssetCharacterAsync(leader.ToString("D"))).Inventory.Items.All(i=>i.ItemId!=4001008),"stage_pass_consumed_once");
        await repo.ClearEventStageAsync(stage,content.Combat);Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards",scalar:true)==4,"same_operation_replay_reward_zero");
        await Sql(sessions,"INSERT INTO AccountSkillAuthorities(AccountId,Revision,CanUseGmSkills,ExpiresAt) SELECT AccountId,1,1,@until FROM Characters WHERE CharacterId=@id",new{id=leader.ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000});
        var adminAssets=await repo.LoadAssetCharacterAsync(leader.ToString("D"));var adminActor=new AdminActor(owners[leader],locations[leader],new(adminAssets.BaseState.Hp,adminAssets.BaseState.Mp),adminAssets.BaseState.StatsRevision,adminAssets.Inventory.Revision,adminAssets.Abilities!.SkillRevision,adminAssets.Abilities.EffectRevision);
        var resetStage=new WorldAdminCommand(Guid.NewGuid(),"clearInstProps");var reset=await repo.ExecuteWorldAdminAsync(owners[leader],locations[leader],resetStage,[adminActor],content,mapCapture:new(instance.Fence,0,300,[],coordinator));
        checkpoint=(await repo.LoadEventAsync(eventId,1))!;Check(!checkpoint.State.ClearedMaps.Contains(103000800)&&reset.Receipt.Lines.Contains("event_stage_progress_reset_rewards_preserved"),"gm_current_stage_progress_reset");
        await Grant(leader,4001008,4);var reclear=await repo.ClearEventStageAsync(stage with{OperationId=Guid.NewGuid(),Actors=await Capture(),Fence=Fence(checkpoint)},content.Combat);checkpoint=reclear.Checkpoint;
        Check(reclear.Receipt.RewardedCharacters.Length==0&&await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards",scalar:true)==4&&await Sql(sessions,"SELECT COUNT(*) FROM Characters WHERE Exp=100",scalar:true)==4,"gm_reset_reclear_no_second_exp");
        var resetQuery=await repo.QueryWorldAdminOperationAsync(resetStage.OperationId,owners[leader],locations[leader]);Check(resetQuery is{Replayed:true}&&resetQuery.Current.Map!.Revision==reset.Current.Map!.Revision,"gm_reset_original_query_no_second_reset");
        Console.WriteLine("Event GM stage reset/reclear new ID semantic EXP once/original query PASS");
        var next=await repo.AcquireMapLeaseAsync(node,new(1,1,103000801,eventId));maps.Add(next);foreach(var id in ids)await Move(id,next);actors=await Capture();
        var answer=checkpoint.Patterns.Single(p=>p.MapId==103000801).Answer;var counts=answer.Select(ch=>ch=='1'?1:0).ToArray();var wrong=counts.ToArray();wrong[Array.FindIndex(wrong,v=>v==1)]=2;
        var puzzle=new EventStageCommand(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),5,leader,103000801,actors,wrong);await Reject(()=>repo.ClearEventStageAsync(puzzle,content.Combat),"event_puzzle_wrong");
        await Reject(()=>repo.ClearEventStageAsync(puzzle with{Fence=puzzle.Fence with{Revision=1}},content.Combat),"event_revision_changed");
        checkpoint=(await repo.ClearEventStageAsync(puzzle with{Occupants=counts},content.Combat)).Checkpoint;Check(await Sql(sessions,"SELECT COUNT(*) FROM Characters WHERE Exp=300",scalar:true)==4,"puzzle_full_party_reward");
        foreach(int stageMap in new[]{103000802,103000803,103000804})
        {
            var route=await repo.AcquireMapLeaseAsync(node,new(1,1,stageMap,eventId));maps.Add(route);foreach(var id in ids)await Move(id,route);
            if(stageMap==103000804)await Grant(leader,4001008,12);
            var occupants=checkpoint.Patterns.SingleOrDefault(p=>p.MapId==stageMap)?.Answer.Select(ch=>ch=='1'?1:0).ToArray()??[];
            checkpoint=(await repo.ClearEventStageAsync(new(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),5,leader,stageMap,await Capture(),occupants),content.Combat)).Checkpoint;
        }
        Check(await Sql(sessions,"SELECT COUNT(*) FROM Characters WHERE Exp=3000",scalar:true)==4&&(await repo.LoadAssetCharacterAsync(leader.ToString("D"))).Inventory.Items.All(i=>i.ItemId!=4001008),"all_original_stages_full_exp_and_final_pass_cleanup");
        foreach(var member in ids)
        {
            var actor=(await Capture()).Single(a=>Guid.Parse(a.Owner.CharacterId)==member);var personal=new EventPersonalRewardCommand(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),5,EventPersonalRewardKind.AlleyPrize,actor);
            var rewarded=await repo.ClaimEventPersonalRewardAsync(personal);var prize=rewarded.PersonalRewards!.Single(r=>r.CharacterId==member&&r.Kind==EventPersonalRewardKind.AlleyPrize);
            Check(prize.ItemId>0&&prize.Quantity>0&&prize.DestinationMapId==103000805,"kerning_original_prize_bonus_destination");
            var assetsBefore=(await repo.LoadAssetCharacterAsync(member.ToString("D"))).Inventory;
            await repo.ClaimEventPersonalRewardAsync(personal);await repo.ClaimEventPersonalRewardAsync(personal with{OperationId=Guid.NewGuid()});var assetsAfter=(await repo.LoadAssetCharacterAsync(member.ToString("D"))).Inventory;
            Check(assetsBefore.Revision==assetsAfter.Revision&&assetsBefore.Items.SequenceEqual(assetsAfter.Items),"final_prize_same_and_new_id_zero_additional_assets");
        }
        foreach(var id in ids)await Grant(id,4001007,5);actors=await Capture();var leave=new EventLeaveCommand(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),leader,actors);var ended=await repo.LeaveEventAsync(leave);
        Check(ended.Checkpoint.Status=="Closed"&&ended.Exits.Length==4&&ended.Exits.All(e=>!e.Acknowledged&&e.ChannelId==1&&e.MapId==103000890)&&await Sql(sessions,"SELECT COUNT(*) FROM InventoryItems WHERE ItemId=4001007",scalar:true)==0,"leader_close_cleanup_durable_selected_exit");
        Check((await repo.LeaveEventAsync(leave)).Receipt.OperationId==ended.Receipt.OperationId,"leader_leave_operation_replay");await Reject(async()=>await repo.StartEventAsync(start with{OperationId=Guid.NewGuid(),Generation=2,Members=await Capture()}),"event_slot_busy");
        var exitMap=await repo.AcquireMapLeaseAsync(node,new(1,1,103000890,Guid.Empty));maps.Add(exitMap);
        async Task Acknowledge(long generation)
        {foreach(var id in ids){if(locations[id]!=exitMap.Location)await Move(id,exitMap);var actor=(await Capture()).Single(a=>Guid.Parse(a.Owner.CharacterId)==id);await repo.AcknowledgeEventExitAsync(new(Guid.NewGuid(),coordinator,eventId,generation,actor));}}
        await Acknowledge(1);Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEventExits WHERE Acknowledged=1",scalar:true)==4,"exit_ack_after_real_SQL_transfer");
        checkpoint=(await repo.StartEventAsync(start with{OperationId=Guid.NewGuid(),Generation=2,Members=await Capture()})).Checkpoint;foreach(var id in ids)await Move(id,instance);
        await Reject(async()=>await repo.TimeoutEventAsync(new(Guid.NewGuid(),coordinator,instance.Fence,new(eventId,1,1),await Capture())),"event_generation_changed");
        var expired=checkpoint with{State=checkpoint.State with{Deadline=0}};await Sql(sessions,"UPDATE PartyEvents SET CheckpointJson=@json WHERE EventId=@id AND Generation=2",new{json=JsonSerializer.Serialize(expired),id=eventId.ToString("N")});
        var timed=await repo.TimeoutEventAsync(new(Guid.NewGuid(),coordinator,instance.Fence,new(eventId,2,checkpoint.State.TimerToken),await Capture()));Check(timed.Checkpoint.Status=="TimedOut"&&timed.Exits.Length==4,"durable_timeout_close");await Acknowledge(2);
        checkpoint=(await repo.StartEventAsync(start with{OperationId=Guid.NewGuid(),Generation=3,Members=await Capture()})).Checkpoint;
        var abandoned=ids[1];var missing=new EventAbandonedCloseCommand(Guid.NewGuid(),coordinator,instance.Fence,eventId,3,abandoned);
        await Fresh();var old=await repo.LoadAssetCharacterAsync(abandoned.ToString("D"));var inbound=new TransferPrepareCommand(Guid.NewGuid(),coordinator,owners[abandoned],exitMap.Fence,instance.Fence,old.BaseState,old.Inventory.Revision,0,300,1,1,new string('a',64));
        await repo.PrepareTransferAsync(inbound);await Reject(()=>repo.RecoverAbandonedEventAsync(missing),"event_member_transfer_pending");await repo.CancelTransferAsync(new(inbound.TransferId,coordinator,node));
        foreach(var id in ids)await Move(id,instance);await Reject(()=>repo.RecoverAbandonedEventAsync(missing),"event_member_still_present");
        await Fresh();await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@cid",new{cid=abandoned.ToString("N")});await Sql(sessions,"UPDATE ChannelAdmissions SET ExpiresAt=0 WHERE CharacterId=@cid AND State='active'",new{cid=abandoned.ToString("N")});
        await Reject(()=>repo.IssueTicketAsync(accounts[abandoned],1,abandoned.ToString("D"),2),"event_reentry_channel_mismatch");
        var reentry=await repo.IssueTicketAsync(accounts[abandoned],1,abandoned.ToString("D"),1);await repo.ConsumeTicketAsync(reentry.Ticket,1);
        await Reject(()=>repo.ActivateDistributedAndLoadAsync(reentry.AdmissionId,node,outside.Fence),"admission_route_mismatch");
        var returned=await repo.ActivateDistributedAndLoadAsync(reentry.AdmissionId,node,exitMap.Fence);owners[abandoned]=new(abandoned.ToString("D"),reentry.AdmissionId,node.OwnerId,returned.Lease.OwnerEpoch);locations[abandoned]=exitMap.Location;
        Check(returned.Character.State.MapId==103000890&&returned.Assets!.BaseState.Exp==3000&&returned.Assets.BaseState.Mesos==3333,"normal_reentry_original_channel_exit_map_current_assets");
        var current=(await Capture()).Select(a=>Guid.Parse(a.Owner.CharacterId)==abandoned?a with{CurrentVitals=new(17,50)}:a).ToArray();missing=missing with{CurrentActors=current};
        var closed=await repo.RecoverAbandonedEventAsync(missing);Check(closed.Receipt.Code=="AbandonedClosed"&&closed.Checkpoint.Status=="Closed"&&closed.Exits.Length==4&&closed.Exits.All(e=>e.ChannelId==1&&e.MapId==103000890)&&closed.Characters.Single(a=>a.CharacterId==abandoned).Assets.BaseState.Hp==17,"abandoned_closes_all_current_vitals_and_durable_exits");
        Check((await repo.QueryEventOperationAsync(missing.OperationId))!.Characters.Single(a=>a.CharacterId==abandoned).Assets.BaseState.Hp==17,"fixed_recovery_receipt_query_with_changed_capture_revisions");
        await Acknowledge(3);
        checkpoint=(await repo.StartEventAsync(start with{OperationId=Guid.NewGuid(),Generation=4,Members=await Capture()})).Checkpoint;foreach(var id in ids)await Move(id,instance);
        var crash=new EventCrashCloseCommand(Guid.NewGuid(),coordinator,eventId,4);await Reject(()=>repo.RecoverCloseEventAsync(crash),"event_owner_still_live");
        await Move(leader,exitMap);var currentActor=(await Capture()).Single(a=>Guid.Parse(a.Owner.CharacterId)==leader) with{CurrentVitals=new(17,50)};crash=crash with{CurrentActors=[currentActor]};
        await Sql(sessions,"UPDATE MapLeases SET LeaseUntil=0 WHERE InstanceId=@instance AND MapId=103000800",new{instance=eventId.ToString("N")});
        var crashed=await repo.RecoverCloseEventAsync(crash);Check(crashed.Checkpoint.Status=="CrashedClosed"&&crashed.Exits.Length==4&&crashed.Characters.All(a=>a.Assets.BaseState.Mesos==3333&&a.Assets.BaseState.Exp==3000)&&crashed.Characters.Single(a=>a.CharacterId==leader).Assets.BaseState.Hp==17,"crash_closes_current_assets_and_preserves_rewards");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards",scalar:true)==20,"closed_crash_no_reward_reexecution");
        Check((await repo.LoadCharacterPendingEventExitAsync(leader))!.MapId==103000890,"crash_pending_exit_exact_map");
        owners.Clear();locations.Clear();maps.Clear();eventId=Guid.NewGuid();outside=await repo.AcquireMapLeaseAsync(node,new(1,1,211042300,Guid.Empty));instance=await repo.AcquireMapLeaseAsync(node,new(1,1,280010000,eventId));maps.Add(outside);maps.Add(instance);
        for(int i=0;i<4;i++)
        {
            var name="zq"+Guid.NewGuid().ToString("N")[..12];var password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());var id=Guid.Parse(character.CharacterId);
            await Sql(sessions,"UPDATE Characters SET MapId=211042300,Level=55,Hp=40 WHERE CharacterId=@id",new{id=id.ToString("N")});var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);var activation=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,outside.Fence);owners.Add(id,new(character.CharacterId,ticket.AdmissionId,node.OwnerId,activation.Lease.OwnerEpoch));locations.Add(id,outside.Location);
        }
        ids=owners.Keys.Order().ToArray();leader=ids[0];party=new(Guid.NewGuid(),leader,ids);social=new(6,[],[party],[]);await Sql(sessions,"UPDATE SocialWorldState SET Revision=6,StateJson=@json WHERE WorldId=1",new{json=JsonSerializer.Serialize(social)});
        checkpoint=(await repo.StartEventAsync(new(Guid.NewGuid(),coordinator,instance.Fence,eventId,1,PartyEventKind.AbandonedMine,party.PartyId,6,leader,await Capture()))).Checkpoint;foreach(var id in ids)await Move(id,instance);
        await Grant(leader,4001015,32);await Grant(leader,4001016,7);
        foreach(var kind in new[]{EventPersonalRewardKind.MineDocuments,EventPersonalRewardKind.MineKeys})
        {
            var captures=await Capture();var actor=captures.Single(a=>Guid.Parse(a.Owner.CharacterId)==leader);var reward=new EventPersonalRewardCommand(Guid.NewGuid(),coordinator,instance.Fence,Fence(checkpoint),6,kind,actor,kind==EventPersonalRewardKind.MineKeys?captures:null);var claimed=await repo.ClaimEventPersonalRewardAsync(reward);
            var view=claimed.PersonalRewards!.Single(p=>p.CharacterId==leader&&p.Kind==kind);Check(view.ItemId==(kind==EventPersonalRewardKind.MineKeys?4031061:2030007)&&view.Quantity==(kind==EventPersonalRewardKind.MineKeys?1:5),"zakum_original_exchange_reward");
            var before=(await repo.LoadAssetCharacterAsync(leader.ToString("D"))).Inventory;
            if(kind==EventPersonalRewardKind.MineKeys){Check(claimed.Checkpoint.Status=="Closed"&&claimed.Exits.Length==4,"zakum_keys_leave_cleanup_exit_atomic");await repo.ClaimEventPersonalRewardAsync(reward);await Reject(()=>repo.ClaimEventPersonalRewardAsync(reward with{OperationId=Guid.NewGuid()}),"event_closed");}
            else
            {
                await repo.ClaimEventPersonalRewardAsync(reward);
                var documentActor=(await Capture()).Single(a=>Guid.Parse(a.Owner.CharacterId)==leader);
                await Reject(()=>repo.ClaimEventPersonalRewardAsync(reward with{OperationId=Guid.NewGuid(),Actor=documentActor}),"event_stage_items_missing");
                Check((await repo.LoadAssetCharacterAsync(leader.ToString("D"))).Inventory.Revision==before.Revision,"zakum_documents_original_id_and_missing_material_zero");
                await Grant(leader,4001015,32);
                documentActor=(await Capture()).Single(a=>Guid.Parse(a.Owner.CharacterId)==leader);
                await repo.ClaimEventPersonalRewardAsync(reward with{OperationId=Guid.NewGuid(),Actor=documentActor});
                var repeated=(await repo.LoadAssetCharacterAsync(leader.ToString("D"))).Inventory;
                Check(repeated.Items.Where(item=>item.ItemId==2030007).Sum(item=>item.Quantity)==10&&!repeated.Items.Any(item=>item.ItemId==4001015),"zakum_documents_new_material_repeat_exact_cost");
            }
            if(kind==EventPersonalRewardKind.MineKeys)Check((await repo.LoadAssetCharacterAsync(leader.ToString("D"))).Inventory.Revision==before.Revision,"zakum_exchange_semantic_dedup");
        }
        Check(await Sql(sessions,"SELECT COUNT(*) FROM CharacterQuests WHERE CharacterId=@id AND QuestId=7000 AND Status=2 AND Record='end'",new{id=leader.ToString("N")},true)==1&&(await repo.LoadAssetCharacterAsync(leader.ToString("D"))).Inventory.Items.All(i=>i.ItemId is not (4001015 or 4001016)),"zakum_items_and_quest_atomic");
        Console.WriteLine("Event checkpoint: SQL transfer entry/4-member EXP/item failure rollback/semantic race/puzzle occupancy/leader leave/exit acknowledgements/generation reuse/stale timer/timeout/crash current assets");
    }
}
