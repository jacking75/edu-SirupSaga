using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    internal static void Ensure(bool condition,string code){if(!condition)throw new PersistenceException("check_"+code);}
    internal static string Id(string value)=>Guid.Parse(value).ToString("N");
    internal static async Task Exec(IDbSessionFactory sessions,string sql,object? args=null)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}
        await c.ExecuteNonQueryAsync();
    }
    internal static async Task<long> Count(IDbSessionFactory sessions,string sql)
    {await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;return Convert.ToInt64(await c.ExecuteScalarAsync());}
    internal static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException e)when(e.Code==code){return;}throw new PersistenceException("expected_"+code);}
    internal static async Task SetItems(IDbSessionFactory sessions,string characterId,IEnumerable<InventoryItem> items)
    {
        string owner=Id(characterId);await Exec(sessions,"DELETE FROM InventoryItems WHERE CharacterId=@owner",new{owner});
        foreach(var i in items)await Exec(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@owner,@itemId,@category,@slot,@quantity,@flags,@expires,@upgrades,@scroll,@stats)",
            new{id=i.InstanceId.ToString("N"),owner,itemId=i.ItemId,category=i.Category,slot=i.Slot,quantity=i.Quantity,flags=i.Flags,expires=i.ExpiresAt,upgrades=i.UpgradeSlots,scroll=i.ScrollLevel,stats=JsonSerializer.Serialize(i.Stats)});
    }
    internal sealed record Player(CharacterView Character,CombatOwner Owner);
    internal static readonly CombatLocation Location=new(1,1,100000000,Guid.Empty);
    internal static async Task<Player> NewPlayer(GameRepository repo)
    {
        string name="np"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);_=await repo.LoginAsync(name,password);
        var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());return await Activate(repo,character,1);
    }
    internal static async Task<Player> Activate(GameRepository repo,CharacterView character,int channel)
    {
        var ticket=await repo.IssueTicketAsync(character.AccountId,1,character.CharacterId,channel);var consumed=await repo.ConsumeTicketAsync(ticket.Ticket,channel);
        var active=await repo.ActivateAndLoadAsync(consumed.AdmissionId,"npc-db-check");
        return new(character,new(character.CharacterId,consumed.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch));
    }
    internal static async Task<NpcOperationReceipt> Open(GameRepository repo,Player player,NpcRules rules,int npcId,long generation=1,long baselineId=1)
    {
        var asset=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
        return await repo.OpenNpcAsync(new(new(Guid.NewGuid(),7,1),player.Owner,Location,generation,npcId,new(asset.EffectiveStats.Hp,asset.EffectiveStats.Mp),asset.BaseState.StatsRevision,new string('a',64),baselineId),rules);
    }
    internal static NpcOperationCommand Work(Player player,NpcConversationSnapshot snapshot,NpcAction action,int choice=0,Guid instance=default,int quantity=0,long mesos=0,long number=0)
        =>new(new(Guid.NewGuid(),snapshot.Conversation.ConversationId,snapshot.Conversation.StepId,action,choice,number,"",instance,quantity,mesos,snapshot.Character.Assets.Inventory.Revision,snapshot.Storage?.Revision??0),
            player.Owner,Location,snapshot.Binding.SessionGeneration,new(snapshot.Character.Assets.EffectiveStats.Hp,snapshot.Character.Assets.EffectiveStats.Mp),snapshot.Character.Assets.BaseState.StatsRevision,Guid.NewGuid(),snapshot.Binding.BaselineId);
    internal static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,NpcRules rules)
    {
        InventoryItem Item(int itemId,int qty,int slot)=>items.CreateItem(itemId,qty,Guid.NewGuid(),_=>0) with{Slot=slot};

        var full=await NewPlayer(repo);await SetItems(sessions,full.Character.CharacterId,Enumerable.Range(1,24).Select(slot=>Item(2000000,200,slot)));
        var dialog=(await Open(repo,full,rules,2000)).Snapshot;
        foreach(var action in new[]{NpcAction.Choose,NpcAction.Next,NpcAction.Next})dialog=(await repo.ExecuteNpcAsync(Work(full,dialog,action),rules)).Snapshot;
        var failedWork=Work(full,dialog,NpcAction.QuestStart);var failed=await repo.ExecuteNpcAsync(failedWork,rules);
        Ensure(!failed.Accepted&&failed.Code=="inventory_full"&&failed.Snapshot.Conversation.StepId==dialog.Conversation.StepId&&
            failed.Snapshot.Character.Quests.Quests.Length==0&&failed.Snapshot.Character.Assets.BaseState is{Hp:50,Exp:0,StatsRevision:0}&&
            failed.Snapshot.Character.Assets.Inventory.Revision==0,"fullbag_quest_no_hp_record_item_partial_effect");
        Ensure((await repo.QueryNpcAsync(new(full.Owner,Location,1,1,Intent:failedWork.Intent),rules)).Status=="Rejected","rejection_receipt_query");
        await SetItems(sessions,full.Character.CharacterId,[]);
        var started=await repo.ExecuteNpcAsync(Work(full,failed.Snapshot,NpcAction.QuestStart),rules);
        var apple=started.Snapshot.Character.Assets.Inventory.Items.Single();
        var eaten=await repo.ExecuteInventoryAsync(new(new(Guid.NewGuid(),1,InventoryAction.Use,apple.InstanceId,0,0,Guid.Empty,0),full.Owner,Location,new(25,50),1,Guid.NewGuid(),0,300));
        Ensure(eaten.Accepted,"roger_apple_consumed_before_reward");
        var reward=(await Open(repo,full,rules,2000)).Snapshot;
        foreach(var action in new[]{NpcAction.Choose,NpcAction.Next})reward=(await repo.ExecuteNpcAsync(Work(full,reward,action),rules)).Snapshot;
        await SetItems(sessions,full.Character.CharacterId,Enumerable.Range(1,24).Select(slot=>Item(2000000,200,slot)));
        var deniedReward=await repo.ExecuteNpcAsync(Work(full,reward,NpcAction.QuestComplete),rules);
        Ensure(!deniedReward.Accepted&&deniedReward.Code=="inventory_full"&&deniedReward.Snapshot.Character.Quests.Quests.Single() is{Status:1,Record:"1"}&&
            deniedReward.Snapshot.Character.Assets.BaseState is{Exp:0,StatsRevision:2}&&deniedReward.Snapshot.Character.Assets.Inventory.Revision==2&&
            deniedReward.Snapshot.Conversation.StepId==reward.Conversation.StepId,"fullbag_reward_no_completed_record_exp_partial_effect");
        await SetItems(sessions,full.Character.CharacterId,[]);
        var rewardWork=Work(full,deniedReward.Snapshot,NpcAction.QuestComplete);
        var rewarded=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteNpcAsync(rewardWork,rules)));
        Ensure(rewarded.All(r=>r.Accepted&&r.Snapshot.Character.Quests.Quests.Single() is{Status:2,Record:"end"}&&
            r.Snapshot.Character.Assets.BaseState is{Exp:10,StatsRevision:3}&&r.Snapshot.Character.Assets.Inventory.Items.Single().Quantity==3),"same_quest_reward_id_growth_items_once");

        var shop=await NewPlayer(repo);await Exec(sessions,"UPDATE Characters SET Mesos=500 WHERE CharacterId=@id",new{id=Id(shop.Character.CharacterId)});
        var shopOpen=await Open(repo,shop,rules,1001000);var buy=Work(shop,shopOpen.Snapshot,NpcAction.Buy,quantity:1) with{CurrentVitals=new(24,20)};
        var copies=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteNpcAsync(buy,rules)));
        Ensure(copies.All(r=>r.Accepted&&r.Snapshot.Conversation.StepId==2&&r.Snapshot.Character.Assets.BaseState is{Mesos:450,Hp:24,StatsRevision:1})&&
            copies[0].Snapshot.Character.Assets.Inventory.Items.Count(i=>i.ItemId==1302000)==2,"buy_same_id_once_captured_vitals_no_heal");
        await Reject(()=>repo.ExecuteNpcAsync(buy with{Intent=buy.Intent with{Choice=1}},rules),"npc_payload_conflict");
        var nextBuy=Work(shop,copies[0].Snapshot,NpcAction.Buy,quantity:1);var competing=nextBuy with{Intent=nextBuy.Intent with{OperationId=Guid.NewGuid()}};
        var race=await Task.WhenAll(repo.ExecuteNpcAsync(nextBuy,rules),repo.ExecuteNpcAsync(competing,rules));
        Ensure(race.Count(r=>r.Accepted)==1&&race.Count(r=>!r.Accepted&&r.Code is "npc_step_conflict" or "stats_revision_conflict")==1&&
            (await repo.LoadAssetCharacterAsync(shop.Character.CharacterId)).BaseState.Mesos==400,"two_ids_same_step_single_purchase");
        var staleGeneration=Work(shop,race.Single(r=>r.Accepted).Snapshot,NpcAction.Buy,quantity:1) with{SessionGeneration=2};
        Ensure(!(await repo.ExecuteNpcAsync(staleGeneration,rules)).Accepted,"new_generation_old_conversation_no_effect");

        var storagePlayer=await NewPlayer(repo);var rolled=Item(1002067,1,1) with{Stats=new(Strength:17,Luck:9,MaxHp:80),UpgradeSlots=3,ScrollLevel=2};
        await SetItems(sessions,storagePlayer.Character.CharacterId,[rolled]);var storeOpen=await Open(repo,storagePlayer,rules,1002005);
        var deposit=Work(storagePlayer,storeOpen.Snapshot,NpcAction.StoreItem,instance:rolled.InstanceId,quantity:1);
        var deposited=await repo.ExecuteNpcAsync(deposit,rules);var repeated=await repo.ExecuteNpcAsync(deposit,rules);
        Ensure(deposited.Accepted&&repeated.Snapshot.Storage!.Revision==1&&deposited.Snapshot.Storage!.Items.Single()==rolled with{Slot=1}&&
            deposited.Snapshot.Character.Assets.Inventory.Items.Length==0,"storage_deposit_preserves_rolled_identity_once");
        await repo.SaveAndReleaseAsync(storagePlayer.Character.CharacterId,storagePlayer.Owner.OwnerEpoch,deposited.Snapshot.Character.Assets.BaseState,Guid.NewGuid().ToString("D"));
        var secondCharacter=await repo.CreateCharacterAsync(storagePlayer.Character.AccountId,"ns"+Guid.NewGuid().ToString("N")[..10],1,new());
        var second=await Activate(repo,secondCharacter,1);var withdrawOpen=await Open(repo,second,rules,1002005);
        Ensure(withdrawOpen.Snapshot.Storage!.Items.Single().InstanceId==rolled.InstanceId,"account_storage_visible_to_second_character");
        var withdraw=Work(second,withdrawOpen.Snapshot,NpcAction.WithdrawItem,instance:rolled.InstanceId,quantity:1);
        var wRace=await Task.WhenAll(repo.ExecuteNpcAsync(withdraw,rules),repo.ExecuteNpcAsync(withdraw with{Intent=withdraw.Intent with{OperationId=Guid.NewGuid()}},rules));
        Ensure(wRace.Count(r=>r.Accepted)==1&&wRace.Single(r=>r.Accepted).Snapshot.Storage!.Items.Length==0&&
            wRace.Single(r=>r.Accepted).Snapshot.Character.Assets.Inventory.Items.Single(i=>i.InstanceId==rolled.InstanceId).Stats==rolled.Stats&&
            await Count(sessions,$"SELECT COUNT(*) FROM InventoryItems WHERE InstanceId='{rolled.InstanceId:N}'")==1&&
            await Count(sessions,$"SELECT COUNT(*) FROM AccountStorageItems WHERE InstanceId='{rolled.InstanceId:N}'")==0,"two_character_storage_total_identity_conserved");

        var stylist=await NewPlayer(repo);var coupon=Item(5150000,2,1);await SetItems(sessions,stylist.Character.CharacterId,[coupon]);
        var styleOpen=await Open(repo,stylist,rules,1012104);var styleWork=Work(stylist,styleOpen.Snapshot,NpcAction.Choose);
        var styled=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteNpcAsync(styleWork,rules)));
        Ensure(styled.All(r=>r.Accepted&&r.Snapshot.Character.Appearance==styled[0].Snapshot.Character.Appearance&&r.Snapshot.Character.Appearance.Revision==1&&
            r.Snapshot.Character.Assets.Inventory.Items.Single().Quantity==1&&r.Snapshot.Conversation.State==NpcConversationStatus.Closed),"style_coupon_once_rng_receipt_fixed");

        var taxi=await NewPlayer(repo);await Exec(sessions,"UPDATE Characters SET Mesos=1000 WHERE CharacterId=@id",new{id=Id(taxi.Character.CharacterId)});
        var taxiDialog=(await Open(repo,taxi,rules,1032000)).Snapshot;
        taxiDialog=(await repo.ExecuteNpcAsync(Work(taxi,taxiDialog,NpcAction.Next),rules)).Snapshot;
        taxiDialog=(await repo.ExecuteNpcAsync(Work(taxi,taxiDialog,NpcAction.Choose),rules)).Snapshot;
        var taxiWork=Work(taxi,taxiDialog,NpcAction.Yes);var taxied=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteNpcAsync(taxiWork,rules)));
        Ensure(taxied.All(r=>r.Accepted&&r.Warp?.MapId==104000000&&r.Snapshot.Character.Assets.BaseState is{Mesos:920,MapId:104000000,FixedX:0,FixedY:76800}),"taxi_cost_saved_map_one_commit");
        var restarted=new GameRepository(sessions,items,AbilityRules.Load("content/rules/abilities.json",items));Ensure((await restarted.FindNpcOperationAsync(taxiWork.Intent.OperationId))!.Warp==taxied[0].Warp,"restart_resolves_taxi_receipt");
        var current=await restarted.LoadAssetCharacterAsync(shop.Character.CharacterId);
        await restarted.SaveAndReleaseAsync(shop.Character.CharacterId,shop.Owner.OwnerEpoch,current.BaseState,Guid.NewGuid().ToString("D"));
        var reentry=await Activate(restarted,shop.Character,2);var resolved=await restarted.QueryNpcAsync(new(reentry.Owner,Location with{ChannelId=2},20,5,Intent:buy.Intent),rules);
        Ensure(resolved.Status=="Committed"&&resolved.Receipt!.Snapshot.Character.Assets.BaseState.Mesos==450&&resolved.Character.Assets.BaseState is{Mesos:400,Hp:24}&&resolved.Snapshot is null,
            "old_semantic_current_owner_query_receipt_and_fresh_assets");
        await Reject(()=>restarted.QueryNpcAsync(new(second.Owner,Location,1,1,Intent:buy.Intent),rules),"npc_payload_conflict");

        await CraftChecks.Run(repo,sessions,items,rules);
        await BindingChecks.Run(repo,sessions,rules);
        await QuestCreditChecks.Run(repo,sessions,items,rules);
        if(sessions.Provider.Name=="mysql")await FinalFenceChecks.Run(repo,sessions,items,rules);
    }
}
