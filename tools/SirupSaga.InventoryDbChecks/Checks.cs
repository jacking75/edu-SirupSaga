using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    private static void Ensure(bool condition,string code){if(!condition)throw new PersistenceException("check_"+code);}
    private static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException e)when(e.Code==code){return;}catch(InventoryException e)when(e.Code==code){return;}throw new PersistenceException("expected_"+code);}
    private static string Id(string id)=>Guid.Parse(id).ToString("N");
    internal static async Task Exec(IDbSessionFactory sessions,string sql,object? args=null)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)Bind(c,args);
        await c.ExecuteNonQueryAsync();
    }
    private static void Bind(DbCommand command,object args)
    {
        foreach(var p in args.GetType().GetProperties()){var v=command.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;command.Parameters.Add(v);}
    }
    private static async Task<long> Count(IDbSessionFactory sessions,string sql)
    {await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;return Convert.ToInt64(await c.ExecuteScalarAsync());}
    private static async Task SetItems(IDbSessionFactory sessions,string characterId,IEnumerable<InventoryItem> items)
    {
        // 큰 가방은 천 행이 넘는다. 행마다 커밋하면 MySQL에서 준비만으로 검사 캐릭터의 lease(15초)를 넘길 수 있어 한 번에 커밋한다.
        string owner=Id(characterId);
        await using var session=await sessions.OpenAsync(CancellationToken.None);
        await using var transaction=await session.Connection.BeginTransactionAsync();
        async Task Run(string sql,object args)
        {
            await using var command=session.Connection.CreateCommand();command.Transaction=transaction;command.CommandText=sql;
            Bind(command,args);await command.ExecuteNonQueryAsync();
        }
        await Run("DELETE FROM InventoryItems WHERE CharacterId=@owner",new{owner});
        foreach(var item in items)
            await Run("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@owner,@itemId,@category,@slot,@quantity,@flags,@expires,@upgrades,@scroll,@stats)",
                new{id=item.InstanceId.ToString("N"),owner,itemId=item.ItemId,category=item.Category,slot=item.Slot,quantity=item.Quantity,flags=item.Flags,expires=item.ExpiresAt,upgrades=item.UpgradeSlots,scroll=item.ScrollLevel,stats=JsonSerializer.Serialize(item.Stats)});
        await transaction.CommitAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,CombatRules combat)
    {
        var location=new CombatLocation(1,1,100000000,Guid.Empty);
        async Task<(CharacterView Character,CombatOwner Owner,string Password)> Player(string prefix)
        {
            string name=prefix+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);_ =await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var consumed=await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var active=await repo.ActivateAndLoadAsync(consumed.AdmissionId,"inventory-check");
            Ensure(active.Assets is not null && active.Assets.Inventory.Items.Length==4 && active.Assets.Inventory.Items.All(i=>i.Slot<0),"only_verified_starter4");
            return(character,new(character.CharacterId,consumed.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch),password);
        }
        InventoryItem Item(int id,int qty,int slot,ItemStats? stats=null)=>items.CreateItem(id,qty,Guid.NewGuid(),_=>0) with{Slot=slot,Stats=stats??items.Definition(id).Stats};
        InventoryOperationCommand Work(CombatOwner owner,InventorySnapshot snapshot,long stats,InventoryAction action,Guid source=default,int target=0,int qty=0,Guid other=default,long mesos=0,CharacterVitals? vitals=null)
            =>new(new(Guid.NewGuid(),snapshot.Revision,action,source,target,qty,other,mesos),owner,location,vitals??new(40,40),stats,Guid.NewGuid(),0,300);

        var imported=await Player("im"); string importedId=Id(imported.Character.CharacterId);
        await SetItems(sessions,imported.Character.CharacterId,[]);await Exec(sessions,"UPDATE InventoryState SET Imported=0 WHERE CharacterId=@id",new{id=importedId});
        await Exec(sessions,"INSERT INTO CombatItemBalances(CharacterId,ItemId,Quantity) VALUES(@id,2000000,500),(@id,4000019,650)",new{id=importedId});
        var migrated=await repo.LoadAssetCharacterAsync(imported.Character.CharacterId);
        Ensure(migrated.Inventory.Items.Where(i=>i.ItemId==2000000).Sum(i=>i.Quantity)==500 && migrated.Inventory.Items.Where(i=>i.ItemId==4000019).Sum(i=>i.Quantity)==650 &&
            migrated.Inventory.Items.Select(i=>i.InstanceId).Distinct().Count()==7 && migrated.Inventory.Items.Select(i=>(i.Category,i.Slot)).Distinct().Count()==7,"batch_import_conserves_unique_500_650");
        Ensure((await repo.LoadAssetCharacterAsync(imported.Character.CharacterId)).Inventory.Revision==migrated.Inventory.Revision && await Count(sessions,"SELECT COUNT(*) FROM CombatItemBalances")==0,"import_once");
        foreach(var sample in new[]{(2000000,5000L,"inventory_full"),(2999999,1L,"item_definition_missing")})
        {
            var bad=await Player("ib");string owner=Id(bad.Character.CharacterId);await SetItems(sessions,bad.Character.CharacterId,[]);
            await Exec(sessions,"UPDATE InventoryState SET Imported=0 WHERE CharacterId=@owner",new{owner});
            await Exec(sessions,"INSERT INTO CombatItemBalances(CharacterId,ItemId,Quantity) VALUES(@owner,@item,@quantity)",new{owner,item=sample.Item1,quantity=sample.Item2});
            await Reject(()=>repo.LoadAssetCharacterAsync(bad.Character.CharacterId),sample.Item3);
            Ensure(await Count(sessions,$"SELECT COUNT(*) FROM InventoryItems WHERE CharacterId='{owner}'")==0 && await Count(sessions,$"SELECT Quantity FROM CombatItemBalances WHERE CharacterId='{owner}'")==sample.Item2 &&
                await Count(sessions,$"SELECT Imported FROM InventoryState WHERE CharacterId='{owner}'")==0,"failed_import_rollback_preserves_legacy");
        }

        var gear=await Player("ig");var hat=Item(1002067,1,1,new(Strength:20,Luck:80,MaxHp:100,MaxMp:80));var potion=Item(2000000,3,1);
        await SetItems(sessions,gear.Character.CharacterId,[hat,potion]);
        var baseAsset=await repo.LoadAssetCharacterAsync(gear.Character.CharacterId);
        var equip=await repo.ExecuteInventoryAsync(Work(gear.Owner,baseAsset.Inventory,0,InventoryAction.Equip,hat.InstanceId,-1));
        Ensure(equip.Accepted && equip.Character.BaseState is{MaxHp:50,Strength:12,Luck:4} && equip.Character.EffectiveStats is{MaxHp:150,Strength:32,Luck:84},"gear_preserves_base_and_recalculates_effective");
        var use=Work(gear.Owner,equip.Character.Inventory,1,InventoryAction.Use,potion.InstanceId,vitals:new(140,100));
        var uses=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteInventoryAsync(use)));
        Ensure(uses.All(v=>v.Accepted && v.Character.EffectiveStats.Hp==150 && v.Character.Inventory.Items.Single(i=>i.InstanceId==potion.InstanceId).Quantity==2),"same_potion_id_consumes_once_effectivecap");
        await repo.SaveCheckpointAsync(gear.Character.CharacterId,gear.Owner.OwnerEpoch,uses[0].Character.BaseState with{Hp=24,Mp=90},Guid.NewGuid().ToString("D"));
        var query=await repo.QueryInventoryAsync(new(use.Intent,gear.Owner,location));
        Ensure(query.Status=="Committed" && query.Receipt!.Character.EffectiveStats.Hp==150 && query.Character.EffectiveStats.Hp==24,"query_current_vitals_does_not_reapply_old_potion");
        await Reject(()=>repo.ExecuteInventoryAsync(use with{Intent=use.Intent with{TargetSlot=3}}),"invalid_inventory_intent");
        var unequip=await repo.ExecuteInventoryAsync(Work(gear.Owner,query.Character.Inventory,2,InventoryAction.Unequip,hat.InstanceId,2,vitals:new(140,100)));
        Ensure(unequip.Accepted && unequip.Character.BaseState is{Hp:50,Mp:50,MaxHp:50,MaxMp:50} && unequip.Character.EffectiveStats is{Strength:12,Luck:4},"unequip_clamps_without_cumulative_base_stats");
        var raceA=Work(gear.Owner,unequip.Character.Inventory,3,InventoryAction.Move,potion.InstanceId,2,1);
        var raceB=Work(gear.Owner,unequip.Character.Inventory,3,InventoryAction.Move,potion.InstanceId,3,1);
        var raced=await Task.WhenAll(repo.ExecuteInventoryAsync(raceA),repo.ExecuteInventoryAsync(raceB));
        Ensure(raced.Count(r=>r.Accepted)==1 && raced.Count(r=>!r.Accepted && r.Code=="inventory_revision_conflict")==1,"two_operations_same_revision_one_wins");
        var failed=raced.Single(r=>!r.Accepted);var failedQuery=await repo.QueryInventoryAsync(new((failed.OperationId==raceA.Intent.OperationId?raceA:raceB).Intent,gear.Owner,location));
        Ensure(failedQuery.Status=="Rejected","durable_rejection_query");

        var scrollPlayer=await Player("is");var scroll=Item(2040002,2,1);var targetHat=Item(1002067,1,1,new(MaxHp:100));
        await SetItems(sessions,scrollPlayer.Character.CharacterId,[scroll,targetHat]);
        var scrolling=await repo.LoadAssetCharacterAsync(scrollPlayer.Character.CharacterId);
        var scrollWork=Work(scrollPlayer.Owner,scrolling.Inventory,0,InventoryAction.Scroll,scroll.InstanceId,other:targetHat.InstanceId);
        var scrollResults=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteInventoryAsync(scrollWork)));
        var rolled=scrollResults[0];Ensure(rolled.Accepted && scrollResults.All(r=>r.Code==rolled.Code && r.Character.Inventory.Revision==1) &&
            rolled.Character.Inventory.Items.Single(i=>i.InstanceId==scroll.InstanceId).Quantity==1 && rolled.Character.Inventory.Items.Single(i=>i.InstanceId==targetHat.InstanceId).UpgradeSlots==targetHat.UpgradeSlots-1,"same_scroll_result_no_reroll_or_second_slot");
        var dropping=await repo.ExecuteInventoryAsync(Work(scrollPlayer.Owner,rolled.Character.Inventory,1,InventoryAction.DropItem,targetHat.InstanceId,qty:1));
        Ensure(dropping.Accepted && dropping.Drop!.Item!.Stats==rolled.Character.Inventory.Items.Single(i=>i.InstanceId==targetHat.InstanceId).Stats,"drop_preserves_rolled_equipment");
        var picked=await repo.PickupCombatDropAsync(new(Guid.NewGuid(),dropping.Drop!.DropId,scrollPlayer.Owner,location,0,300,35,30,2));
        Ensure(picked.Character.Inventory!.Items.Single(i=>i.InstanceId==targetHat.InstanceId).Stats==dropping.Drop.Item!.Stats && picked.Character.Inventory.Revision==3,"equipment_pickup_preserves_identity_stats");
        var pickupQuery=await repo.QueryPickupAsync(new(picked.OperationId,picked.DropId,scrollPlayer.Owner,location));
        Ensure(pickupQuery.Status=="Committed" && pickupQuery.Character.Inventory.Revision==3,"pickup_query_current_inventory");
        await Reject(()=>repo.QueryPickupAsync(new(picked.OperationId,Guid.NewGuid(),scrollPlayer.Owner,location)),"pickup_query_conflict");

        var full=await Player("if");var stacks=Enumerable.Range(1,24).Select(slot=>Item(2000000,slot==1?150:200,slot)).ToArray();await SetItems(sessions,full.Character.CharacterId,stacks);
        var fullDrop=Guid.NewGuid();_ =await repo.CommitKillRewardAsync(new(Guid.NewGuid(),Guid.NewGuid(),location,100100,[new(full.Owner,0,40,40,0)],[new(fullDrop,full.Character.CharacterId,2000000,false,51,0,300)]),combat);
        await Reject(()=>repo.PickupCombatDropAsync(new(Guid.NewGuid(),fullDrop,full.Owner,location,0,300,30,30,1)),"inventory_full");
        var afterFull=await repo.LoadAssetCharacterAsync(full.Character.CharacterId);
        Ensure(afterFull.Inventory.Items.Single(i=>i.Slot==1).Quantity==150 && afterFull.Inventory.Revision==0 && afterFull.BaseState is{Hp:40,StatsRevision:1} &&
            (await repo.LoadCombatDropsAsync(location)).Any(d=>d.DropId==fullDrop),"fullbag_partial_stack_and_drop_claim_entire_rollback");

        var expiry=await Player("ie");var expiredHat=Item(1002067,1,-1,new(MaxHp:100)) with{ExpiresAt=1};var expiredPotion=Item(2000000,1,1);await SetItems(sessions,expiry.Character.CharacterId,[expiredHat,expiredPotion]);
        var expiring=await repo.LoadAssetCharacterAsync(expiry.Character.CharacterId);
        var expiryWork=Work(expiry.Owner,expiring.Inventory,0,InventoryAction.Use,expiredPotion.InstanceId,vitals:new(24,20));
        var expiryResult=await repo.ExecuteInventoryAsync(expiryWork);
        Ensure(!expiryResult.Accepted && expiryResult.Code=="inventory_revision_conflict" && expiryResult.Character.BaseState.Hp==24 && expiryResult.Character.Inventory.Revision==1 &&
            !expiryResult.Character.Inventory.Items.Any(i=>i.InstanceId==expiredHat.InstanceId) && expiryResult.Character.Inventory.Items.Single().Quantity==1,"expiry_commits_even_when_original_revision_rejects_no_free_heal");
        var expiredQuery=await repo.QueryInventoryAsync(new(expiryWork.Intent,expiry.Owner,location));Ensure(expiredQuery.Status=="Rejected" && expiredQuery.Character.BaseState.Hp==24,"expiry_rejection_receipt");

        // Combat captures one immutable revision/hash. Expiry must not commit
        // ahead of that command and turn every retry into a revision conflict.
        foreach(string kind in new[]{"kill","death","revive","pickup"})
        {
            var player=await Player("iec");
            long expected=0;var operation=Guid.NewGuid();var drop=Guid.NewGuid();
            if(kind=="pickup")
            {
                _=await repo.CommitKillRewardAsync(new(Guid.NewGuid(),Guid.NewGuid(),location,100100,[new(player.Owner,0,40,40,0)],
                    [new(drop,player.Character.CharacterId,0,true,7,0,300)]),combat);
                expected=1;
            }
            await SetItems(sessions,player.Character.CharacterId,[Item(1002067,1,-1,new(MaxHp:100,MaxMp:100)) with{ExpiresAt=1}]);
            if(kind=="death")await Exec(sessions,"UPDATE Characters SET Level=10,Exp=200 WHERE CharacterId=@id",new{id=Id(player.Character.CharacterId)});
            CombatCharacter[] results;
            if(kind=="kill")
            {
                var command=new KillRewardCommand(operation,Guid.NewGuid(),location,100100,[new(player.Owner,3,140,100,expected)],[]);
                results=(await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.CommitKillRewardAsync(command,combat)))).Select(r=>r.Characters.Single()).ToArray();
                Ensure(results.All(r=>r.State.Exp==3),"expired_gear_kill_same_id_growth_once");
            }
            else if(kind=="death")
            {
                var command=new DeathCombatCommand(operation,player.Owner,location,0,100,expected);
                var receipts=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.DeathCombatAsync(command,combat)));
                Ensure(receipts.All(r=>r.LostExperience==20 && r.Character.State.Exp==180),"expired_gear_death_same_id_penalty_once");
                results=receipts.Select(r=>r.Character).ToArray();
            }
            else if(kind=="revive")
            {
                var command=new ReviveCombatCommand(operation,player.Owner,location,expected,0,100,100000000,0,300);
                results=(await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ReviveCombatAsync(command)))).Select(r=>r.Character).ToArray();
            }
            else
            {
                var command=new DropPickupCommand(operation,drop,player.Owner,location,0,300,140,100,expected);
                results=(await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.PickupCombatDropAsync(command)))).Select(r=>r.Character).ToArray();
                Ensure(results.All(r=>r.State.Mesos==7 && r.Inventory!.Revision==2),"expired_gear_pickup_same_id_wallet_once");
            }
            Ensure(results.All(r=>r.StatsRevision==expected+2 && r.State.Mp==50 && r.State.Hp==(kind=="death"?0:50) &&
                r.Inventory!.Items.Length==0 && r.Inventory.Revision==(kind=="pickup"?2:1)),"expired_gear_combat_atomic_revision_clamped_vitals_"+kind);
        }

        var expireParticipant=await Player("ier");var staleParticipant=await Player("ies");
        if(string.CompareOrdinal(Id(expireParticipant.Character.CharacterId),Id(staleParticipant.Character.CharacterId))>0)
            (expireParticipant,staleParticipant)=(staleParticipant,expireParticipant);
        var rollbackHat=Item(1002067,1,-1,new(MaxHp:100)) with{ExpiresAt=1};
        await SetItems(sessions,expireParticipant.Character.CharacterId,[rollbackHat]);
        await Exec(sessions,"UPDATE Characters SET StatsRevision=1 WHERE CharacterId=@id",new{id=Id(staleParticipant.Character.CharacterId)});
        var rollbackCommand=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),location,100100,
            [new(expireParticipant.Owner,3,140,40,0),new(staleParticipant.Owner,3,40,40,0)],[]);
        await Reject(()=>repo.CommitKillRewardAsync(rollbackCommand,combat),"stats_revision_conflict");
        var rolledBack=await repo.LoadAssetCharacterAsync(expireParticipant.Character.CharacterId);
        Ensure(rolledBack.Inventory.Items.Single().InstanceId==rollbackHat.InstanceId && rolledBack.Inventory.Revision==0 &&
            rolledBack.BaseState.StatsRevision==0 && await repo.FindKillRewardAsync(rollbackCommand.KillRewardId) is null,"other_participant_conflict_rolls_back_expiry_and_reward");
        var resolvedCommand=rollbackCommand with{Participants=[new(expireParticipant.Owner,3,140,40,0),new(staleParticipant.Owner,3,40,40,1)]};
        var resolved=await repo.CommitKillRewardAsync(resolvedCommand,combat);
        Ensure(resolved.Characters.All(r=>r.StatsRevision==2 && r.State.Exp==3),"rolled_back_expiry_original_owner_revision_can_progress");

        var death=await Player("id");var luckHat=Item(1002067,1,-1,new(Luck:80,MaxMp:100));await SetItems(sessions,death.Character.CharacterId,[luckHat]);
        await Exec(sessions,"UPDATE Characters SET Level=10,Exp=200 WHERE CharacterId=@id",new{id=Id(death.Character.CharacterId)});
        var dead=await repo.DeathCombatAsync(new(Guid.NewGuid(),death.Owner,location,0,100,0),combat);
        Ensure(dead.LostExperience==20 && dead.Character.State.Luck==4 && dead.Character.Stats.Luck==84 && dead.Character.State.Mp==100,"death_uses_base_luck_allows_effective_mp");

        var growthPlayer=await Player("ix");await SetItems(sessions,growthPlayer.Character.CharacterId,[Item(1002067,1,-1,new(MaxHp:100,MaxMp:80))]);
        var noLevel=await repo.CommitKillRewardAsync(new(Guid.NewGuid(),Guid.NewGuid(),location,100100,[new(growthPlayer.Owner,0,140,100,0)],[]),combat);
        Ensure(noLevel.Characters[0].State is{Hp:140,Mp:100,MaxHp:50,MaxMp:50} && noLevel.Characters[0].Stats.MaxHp==150,"nonlevel_reward_preserves_gear_vitals_and_base");
        var levelUp=await repo.CommitKillRewardAsync(new(Guid.NewGuid(),Guid.NewGuid(),location,100100,[new(growthPlayer.Owner,combat.ExpToNext(1),140,100,1)],[]),combat);
        Ensure(levelUp.Characters[0].State.Level==2 && levelUp.Characters[0].State.Hp==levelUp.Characters[0].State.MaxHp &&
            levelUp.Characters[0].Stats.MaxHp==levelUp.Characters[0].State.MaxHp+100,"levelup_heals_new_base_max_without_gear_compounding");

        var money=await Player("imn");await Exec(sessions,"UPDATE Characters SET Mesos=100 WHERE CharacterId=@id",new{id=Id(money.Character.CharacterId)});
        var moneyAsset=await repo.LoadAssetCharacterAsync(money.Character.CharacterId);
        var moneyDrop=await repo.ExecuteInventoryAsync(Work(money.Owner,moneyAsset.Inventory,0,InventoryAction.DropMesos,mesos:60));
        Ensure(moneyDrop.Accepted && moneyDrop.Character.BaseState.Mesos==40 && moneyDrop.Drop is{IsMesos:true,Quantity:60},"mesos_drop_wallet_and_world_atomic");
        var moneyPickup=await repo.PickupCombatDropAsync(new(Guid.NewGuid(),moneyDrop.Drop!.DropId,money.Owner,location,0,300,30,20,1));
        Ensure(moneyPickup.Character.State.Mesos==100 && moneyPickup.Character.Inventory!.Revision==2,"mesos_pickup_inventory_revision_and_wallet");
        var nearExpiry=await Player("ied");var expiringItem=Item(1002067,1,1) with{ExpiresAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+60_000};
        await SetItems(sessions,nearExpiry.Character.CharacterId,[expiringItem]);var nearAsset=await repo.LoadAssetCharacterAsync(nearExpiry.Character.CharacterId);
        var nearDrop=await repo.ExecuteInventoryAsync(Work(nearExpiry.Owner,nearAsset.Inventory,0,InventoryAction.DropItem,expiringItem.InstanceId,qty:1));
        Ensure(nearDrop.Drop!.ExpiresAt==expiringItem.ExpiresAt && nearDrop.Drop.OwnerUntil<=nearDrop.Drop.ExpiresAt,"world_drop_cannot_outlive_item_expiry");

        var restart=new GameRepository(sessions,items,AbilityRules.Load("content/rules/abilities.json",items));var current=await restart.LoadAssetCharacterAsync(scrollPlayer.Character.CharacterId);
        await repo.SaveAndReleaseAsync(scrollPlayer.Character.CharacterId,scrollPlayer.Owner.OwnerEpoch,current.BaseState,Guid.NewGuid().ToString("D"));
        var newTicket=await restart.IssueTicketAsync(scrollPlayer.Character.AccountId,1,scrollPlayer.Character.CharacterId,2);var consumedTicket=await restart.ConsumeTicketAsync(newTicket.Ticket,2);
        var reentered=await restart.ActivateAndLoadAsync(consumedTicket.AdmissionId,"inventory-check-restart");
        Ensure(reentered.Assets!.Inventory.Items.Single(i=>i.InstanceId==targetHat.InstanceId).Stats==dropping.Drop.Item!.Stats && reentered.Assets.Inventory.Revision==3,"restart_channel_reentry_preserves_rolled_assets");
        var newOwner=new CombatOwner(scrollPlayer.Character.CharacterId,consumedTicket.AdmissionId,reentered.Lease.OwnerNodeId,reentered.Lease.OwnerEpoch);
        var oldQuery=await restart.QueryInventoryAsync(new(scrollWork.Intent,newOwner,location with{ChannelId=2}));
        Ensure(oldQuery.Status=="Committed" && oldQuery.Character.Inventory.Revision==3,"unknown_commit_old_semantic_new_owner_current_full");
        await Reject(()=>restart.QueryInventoryAsync(new(scrollWork.Intent,gear.Owner,location)),"inventory_payload_conflict");

        var large=await Player("iz");var largeId=Id(large.Character.CharacterId);
        await Exec(sessions,"UPDATE InventoryState SET Equipment=255,UseCapacity=255,Setup=255,Etc=255,Cash=255 WHERE CharacterId=@id",new{id=largeId});
        var largeItems=new List<InventoryItem>();
        foreach(var pair in new[]{(1,1002067),(2,2000000),(3,3010001),(4,4000019),(5,5220000)})
            for(int slot=1;slot<=255;slot++)largeItems.Add(Item(pair.Item2,1,slot));
        foreach(var equipSlot in items.Definitions.SelectMany(d=>d.EquipSlots.Select(slot=>(Definition:d,Slot:slot))).GroupBy(v=>v.Slot).Select(g=>g.First()))
            largeItems.Add(Item(equipSlot.Definition.ItemId,1,equipSlot.Slot));
        await SetItems(sessions,large.Character.CharacterId,largeItems);
        var largeBefore=await repo.LoadAssetCharacterAsync(large.Character.CharacterId);
        Ensure(largeBefore.Inventory.Items.Length>1280,"large_inventory_requires11_wirechunks");
        var largeReceipt=await repo.ExecuteInventoryAsync(Work(large.Owner,largeBefore.Inventory,0,InventoryAction.Move,largeItems[0].InstanceId,255,1));
        Ensure(largeReceipt.Accepted && JsonSerializer.SerializeToUtf8Bytes(largeReceipt).Length>65535 &&
            (await repo.QueryInventoryAsync(new(new InventorySemantic(largeReceipt.OperationId,0,InventoryAction.Move,largeItems[0].InstanceId,255,1,Guid.Empty,0),large.Owner,location))).Status=="Committed","large_inventory_receipt_not_truncated_to_mysql_text");

        if(sessions.Provider.Name=="mysql") await LockChecks.Run(repo,sessions,items,location,await Player("il"));
    }
}
