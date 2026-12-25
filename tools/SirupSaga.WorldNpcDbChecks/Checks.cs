using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    static void Check(bool value,string code){if(!value)throw new PersistenceException("world_npc_check_"+code);}
    static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException error)when(error.Code==code){return;}catch(InventoryException error)when(error.Code==code){return;}throw new PersistenceException("world_npc_expected_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string query,object? parameters=null,bool scalar=false)
    {
        await using var session=await sessions.OpenAsync(CancellationToken.None);await using var command=session.Connection.CreateCommand();command.CommandText=query;
        if(parameters is not null)foreach(var property in parameters.GetType().GetProperties())
        {var parameter=command.CreateParameter();parameter.ParameterName="@"+property.Name;parameter.Value=property.GetValue(parameters)??DBNull.Value;command.Parameters.Add(parameter);}
        return scalar?Convert.ToInt64(await command.ExecuteScalarAsync()):await command.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content)
    {
        var node=new NodeIdentity("world-npc-check",Guid.NewGuid());await repo.RegisterNodeAsync(new(node,"127.0.0.1",6971,"http://127.0.0.1:6972"));
        var maps=new Dictionary<int,MapLeaseFence>();foreach(int id in new[]{211042300,280020000,220080000,220050300,922011100,221024500})maps.Add(id,(await repo.AcquireMapLeaseAsync(node,new(1,1,id,Guid.Empty))).Fence);
        var current=maps[211042300];string name="wn"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
        string cid=Guid.Parse(character.CharacterId).ToString("N");await Sql(sessions,"UPDATE Characters SET MapId=211042300,Level=50 WHERE CharacterId=@cid",new{cid});
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,cid,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);var active=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,current);
        var owner=new CombatOwner(cid,ticket.AdmissionId,node.OwnerId,active.Lease.OwnerEpoch);
        async Task Move(int map){current=maps[map];await Sql(sessions,"UPDATE CharacterRoutes SET MapId=@map,MapOwnerEpoch=@epoch,RouteEpoch=RouteEpoch+1 WHERE CharacterId=@cid",new{cid,map,epoch=current.OwnerEpoch});await Sql(sessions,"UPDATE Characters SET MapId=@map WHERE CharacterId=@cid",new{cid,map});}
        async Task<WorldNpcCommand> Command(int npc,WorldNpcAction action,Guid? id=null)
        {var asset=await repo.LoadAssetCharacterAsync(cid);return new(id??Guid.NewGuid(),current,new(owner,current.Location,asset.BaseState.StatsRevision,asset.Inventory.Revision,new(17,asset.BaseState.Mp)),npc,action);}
        Task<WorldNpcExecution> Run(WorldNpcCommand command)=>repo.ExecuteWorldNpcAsync(command,content.Combat,content.Abilities);
        async Task Grant(int item,int quantity)
        {
            var inventory=(await repo.LoadAssetCharacterAsync(cid)).Inventory;int category=content.Items.Definition(item).Category;
            int slot=Enumerable.Range(1,inventory.Capacity.For(category)).First(slot=>inventory.Items.All(value=>value.Category!=category||value.Slot!=slot));
            var value=content.Items.CreateItem(item,quantity,Guid.NewGuid(),_=>0) with{Slot=slot};
            await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@item,@category,@slot,@quantity,0,0,0,0,@stats)",
                new{id=value.InstanceId.ToString("N"),cid,item,category,slot,quantity,stats=JsonSerializer.Serialize(value.Stats)});
            await Sql(sessions,"UPDATE InventoryState SET Revision=Revision+1 WHERE CharacterId=@cid",new{cid});
        }
        await Sql(sessions,"UPDATE Characters SET Level=49 WHERE CharacterId=@cid",new{cid});await Reject(async()=>await Run(await Command(2030008,WorldNpcAction.JumpEnter)),"world_npc_level_required");
        await Sql(sessions,"UPDATE Characters SET Level=50 WHERE CharacterId=@cid",new{cid});var entered=await Run(await Command(2030008,WorldNpcAction.JumpEnter));
        Check(entered.Character.Assets.BaseState.Hp==17 && entered.Receipt.Warp?.MapId==280020000,"pure_warp_preserves_runtime_hp");await Move(280020000);
        await Sql(sessions,"UPDATE InventoryState SET Etc=1 WHERE CharacterId=@cid",new{cid});await Grant(4001007,1);var before=await repo.LoadNpcCharacterAsync(cid);var reward=await Command(2032003,WorldNpcAction.JumpReward);
        await Reject(()=>Run(reward),"inventory_full");var failed=await repo.LoadNpcCharacterAsync(cid);
        Check(failed.Assets.BaseState.Exp==before.Assets.BaseState.Exp && failed.Quests.Revision==before.Quests.Revision &&
            !failed.Quests.Quests.Any(quest=>quest.QuestId==7001) && await Sql(sessions,"SELECT COUNT(*) FROM WorldNpcOperations WHERE OperationId=@id",new{id=reward.OperationId.ToString("N")},true)==0,"full_jump_no_partial_exp_quest_receipt");
        await Sql(sessions,"UPDATE InventoryState SET Etc=24 WHERE CharacterId=@cid",new{cid});var results=await Task.WhenAll(Run(reward),Run(reward));
        Check(results.Count(value=>value.Replayed)==1 && results.All(value=>value.Character.Assets.Inventory.Items.Single(item=>item.ItemId==4031062).Quantity==1 && value.Character.Assets.BaseState.Exp==before.Assets.BaseState.Exp+15000 && value.Character.Quests.Quests.Single(quest=>quest.QuestId==7001).Record=="end"),"jump_concurrent_one_reward");
        var already=await Run(await Command(2032003,WorldNpcAction.JumpReward));Check(already.Receipt.Code=="JumpAlreadyRewarded" && already.Character.Assets.BaseState.Exp==before.Assets.BaseState.Exp+15000,"different_jump_id_with_breath_no_repeat");
        await Move(211042300);await Grant(4031061,1);await Grant(4000082,29);var exchange=await Command(2030008,WorldNpcAction.EyeExchange);
        await Reject(()=>Run(exchange),"world_npc_items_missing");Check(!(await repo.LoadAssetCharacterAsync(cid)).Inventory.Items.Any(item=>item.ItemId==4001017),"missing_tooth_no_eyes");
        await Sql(sessions,"UPDATE InventoryItems SET Quantity=30 WHERE CharacterId=@cid AND ItemId=4000082",new{cid});var eyes=await Run(exchange);
        Check(eyes.Character.Assets.Inventory.Items.Single(item=>item.ItemId==4001017).Quantity==5 && !eyes.Character.Assets.Inventory.Items.Any(item=>item.ItemId is 4031061 or 4031062 or 4000082) && eyes.Character.Quests.Quests.Single(quest=>quest.QuestId==7002).Record=="end","eye_atomic_all_three_consumed");
        var replay=await Run(exchange with{Actor=(await Command(2030008,WorldNpcAction.EyeExchange)).Actor});Check(replay.Replayed && replay.Character.Assets.Inventory.Items.Single(item=>item.ItemId==4001017).Quantity==5,"exchange_replay_current_assets");
        await Move(220080000);await Reject(async()=>await Run(await Command(2041024,WorldNpcAction.PapRequest)),"world_npc_level_required");await Sql(sessions,"UPDATE Characters SET Level=60 WHERE CharacterId=@cid",new{cid});
        var start=await Run(await Command(2041024,WorldNpcAction.PapRequest));Check(start.Character.Quests.Quests.Single(quest=>quest.QuestId==7100).Status==1 && !start.Character.Assets.Inventory.Items.Any(item=>item.ItemId==4031179),"pap_start_not_free_crack");
        await Reject(async()=>await Run(await Command(2041024,WorldNpcAction.PapRequest)),"world_npc_quest_prerequisite");
        await Sql(sessions,"INSERT INTO CharacterQuests(CharacterId,QuestId,Status,Record,Generation,CompletedAt) VALUES(@cid,7106,2,'end',1,1)",new{cid});var piece=await Run(await Command(2041024,WorldNpcAction.PapRequest));
        Check(piece.Character.Quests.Quests.Single(quest=>quest.QuestId==7107).Status==1 && piece.Receipt.Warp?.MapId==220050300,"pap_prerequisite_starts_piece");
        await Sql(sessions,"UPDATE CharacterQuests SET Status=2,Record='end',CompletedAt=1 WHERE CharacterId=@cid AND QuestId=7107",new{cid});var restart=await Run(await Command(2041024,WorldNpcAction.PapRequest));
        Check(restart.Character.Quests.Quests.Single(quest=>quest.QuestId==7107) is {Status:1,Generation:2,Record:"",CompletedAt:0},"pap_repeat_resets_quest_generation");
        var query=await repo.QueryWorldNpcAsync(reward.OperationId,owner,current.Location);Check(query!.Replayed && query.Character.Assets.Inventory.Items.Single(item=>item.ItemId==4001017).Quantity==5,"old_jump_query_current_assets_no_effect");
        await Reject(()=>repo.QueryWorldNpcAsync(reward.OperationId,owner with{OwnerEpoch=owner.OwnerEpoch+1},current.Location),"lease_lost");
        await Reject(async()=>await Run((await Command(2041024,WorldNpcAction.PapRequest)) with{MapOwner=current with{OwnerEpoch=999}}),"map_lease_lost");
        await Move(922011100);await Grant(4001022,7);await Grant(4001023,3);var bonusCommand=await Command(2040045,WorldNpcAction.LudiBonusExit);var bonus=await Run(bonusCommand);
        Check(bonus.Receipt.Warp?.MapId==221024500 && bonus.Character.Assets.Inventory.Items.All(item=>item.ItemId is not(4001022 or 4001023)) && bonus.Character.Assets.Inventory.Items.Single(item=>item.ItemId==4001017).Quantity==5,"ludi_bonus_exit_atomic_cleanup_preserves_other_items");
        await Move(221024500);var oldBonus=await repo.QueryWorldNpcAsync(bonusCommand.OperationId,owner,current.Location);
        Check(oldBonus!.Replayed && oldBonus.Character.Assets.BaseState.MapId==221024500 && oldBonus.Character.Assets.Inventory.Items.All(item=>item.ItemId is not(4001022 or 4001023)),"ludi_bonus_exit_current_receipt");
    }
}
