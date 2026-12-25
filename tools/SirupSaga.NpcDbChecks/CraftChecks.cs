using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class CraftChecks
{
    internal static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,NpcRules rules)
    {
        var player=await Checks.NewPlayer(repo);string id=Checks.Id(player.Character.CharacterId);
        var material=items.CreateItem(4000018,10,Guid.NewGuid(),_=>0) with{Slot=1};
        await Checks.SetItems(sessions,player.Character.CharacterId,[material]);
        await Checks.Exec(sessions,"UPDATE InventoryState SET Etc=1 WHERE CharacterId=@id",new{id});
        await Checks.Exec(sessions,"UPDATE Characters SET Mesos=10000 WHERE CharacterId=@id",new{id});
        var dialog=(await Checks.Open(repo,player,rules,1022004)).Snapshot;
        dialog=(await repo.ExecuteNpcAsync(Checks.Work(player,dialog,NpcAction.Choose,choice:2),rules)).Snapshot;
        dialog=(await repo.ExecuteNpcAsync(Checks.Work(player,dialog,NpcAction.Choose,choice:1),rules)).Snapshot;
        var numbers=dialog;
        var invalid=await repo.ExecuteNpcAsync(Checks.Work(player,numbers,NpcAction.Number,number:101),rules);
        Checks.Ensure(!invalid.Accepted&&invalid.Code=="npc_number_invalid"&&invalid.Snapshot.Conversation.StepId==numbers.Conversation.StepId&&
            invalid.Snapshot.Character.Assets.Inventory.Items.Single()==material,"craft_number_bounds_no_effect");
        dialog=(await repo.ExecuteNpcAsync(Checks.Work(player,numbers,NpcAction.Number,number:1),rules)).Snapshot;
        var failed=await repo.ExecuteNpcAsync(Checks.Work(player,dialog,NpcAction.Yes),rules);
        Checks.Ensure(!failed.Accepted&&failed.Code=="inventory_full"&&failed.Snapshot.Conversation.StepId==dialog.Conversation.StepId&&
            failed.Snapshot.Character.Assets.Inventory.Items.Single()==material&&failed.Snapshot.Character.Assets.Inventory.Revision==0&&
            failed.Snapshot.Character.Assets.BaseState is{Mesos:10000,StatsRevision:0},"craft_remove_five_then_grant_fail_rolls_back_original_ten");
        var back=await repo.ExecuteNpcAsync(Checks.Work(player,failed.Snapshot,NpcAction.Back),rules);
        Checks.Ensure(back.Accepted&&back.Snapshot.Conversation.NodeKey=="quantity"&&back.Snapshot.Conversation.StepId>dialog.Conversation.StepId,"craft_back_issues_new_step");
        var stale=await repo.ExecuteNpcAsync(Checks.Work(player,numbers,NpcAction.Number,number:2),rules);
        Checks.Ensure(!stale.Accepted&&stale.Code=="npc_step_conflict","craft_old_numeric_step_cannot_be_reused");
        dialog=(await repo.ExecuteNpcAsync(Checks.Work(player,back.Snapshot,NpcAction.Number,number:2),rules)).Snapshot;
        var work=Checks.Work(player,dialog,NpcAction.Yes);
        var crafted=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteNpcAsync(work,rules)));
        Checks.Ensure(crafted.All(r=>r.Accepted&&r.Snapshot.Conversation.State==NpcConversationStatus.Closed&&
            r.Snapshot.Character.Assets.Inventory.Revision==1&&r.Snapshot.Character.Assets.Inventory.Items.Single() is{ItemId:4003001,Quantity:2}&&
            r.Snapshot.Character.Assets.BaseState is{Mesos:10000,StatsRevision:1}),"craft_two_quantity_same_id_four_retries_effect_once");
        var current=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
        Checks.Ensure(current.Inventory.Items.Single() is{ItemId:4003001,Quantity:2}&&current.Inventory.Items.Single().InstanceId==crafted[0].Snapshot.Character.Assets.Inventory.Items.Single().InstanceId,
            "craft_durable_materials_zero_output_two_identity_preserved");
    }
}
