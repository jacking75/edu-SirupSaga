using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class FinalFenceChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,NpcRules rules)
    {
        var player=await Checks.NewPlayer(repo);string id=Checks.Id(player.Character.CharacterId);
        var coupon=items.CreateItem(5150000,2,Guid.NewGuid(),_=>0) with{Slot=1};await Checks.SetItems(sessions,player.Character.CharacterId,[coupon]);
        var opened=await Checks.Open(repo,player,rules,1012104);var work=Checks.Work(player,opened.Snapshot,NpcAction.Choose);
        // Delay the actual receipt insert after character/items/appearance writes.
        // A real rollback must erase every effect, including an RNG result.
        await Checks.Exec(sessions,"CREATE TRIGGER npc_commit_delay BEFORE INSERT ON NpcOperations FOR EACH ROW DO SLEEP(0.4)");
        try
        {
            await Checks.Exec(sessions,"UPDATE InventoryItems SET ExpiresAt=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE InstanceId=@instance",new{instance=coupon.InstanceId.ToString("N")});
            await Checks.Reject(()=>repo.ExecuteNpcAsync(work,rules),"item_expired");
            var unchanged=await repo.LoadNpcCharacterAsync(player.Character.CharacterId);
            Checks.Ensure(unchanged.Assets.Inventory.Items.Single().Quantity==2&&unchanged.Assets.Inventory.Revision==0&&unchanged.Assets.BaseState.StatsRevision==0&&
                unchanged.Appearance.Revision==0&&await repo.FindNpcOperationAsync(work.Intent.OperationId) is null,"coupon_expiry_after_writes_rolls_back_rng_assets_receipt");
            await Checks.Exec(sessions,"UPDATE InventoryItems SET ExpiresAt=0 WHERE InstanceId=@instance",new{instance=coupon.InstanceId.ToString("N")});
            await Checks.Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE CharacterId=@id",new{id});
            await Checks.Reject(()=>repo.ExecuteNpcAsync(work,rules),"lease_lost");
            unchanged=await repo.LoadNpcCharacterAsync(player.Character.CharacterId);
            Checks.Ensure(unchanged.Assets.Inventory.Items.Single().Quantity==2&&unchanged.Appearance.Revision==0&&unchanged.Assets.BaseState.StatsRevision==0&&
                await repo.FindNpcOperationAsync(work.Intent.OperationId) is null,"lease_expiry_after_writes_rolls_back_every_effect");
        }
        finally{await Checks.Exec(sessions,"DROP TRIGGER npc_commit_delay");}
        await Checks.Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+10000 WHERE CharacterId=@id",new{id});
        Checks.Ensure((await repo.QueryNpcAsync(new(player.Owner,Checks.Location,1,1,Intent:work.Intent),rules)).Status=="NotFound","failed_tx_receipt_query_not_found");
        Checks.Ensure((await repo.ExecuteNpcAsync(work,rules)).Accepted,"same_id_after_rolled_back_tx_eventually_commits");

        var storage=await Checks.NewPlayer(repo);var hat=items.CreateItem(1002067,1,Guid.NewGuid(),_=>0) with{Slot=1};await Checks.SetItems(sessions,storage.Character.CharacterId,[hat]);
        var depositOpen=await Checks.Open(repo,storage,rules,1002005);var deposited=await repo.ExecuteNpcAsync(Checks.Work(storage,depositOpen.Snapshot,NpcAction.StoreItem,instance:hat.InstanceId,quantity:1),rules);
        var withdraw=Checks.Work(storage,deposited.Snapshot,NpcAction.WithdrawItem,instance:hat.InstanceId,quantity:1);
        await Checks.Exec(sessions,"CREATE TRIGGER npc_commit_delay BEFORE INSERT ON NpcOperations FOR EACH ROW DO SLEEP(0.4)");
        try
        {
            await Checks.Exec(sessions,"UPDATE AccountStorageItems SET ExpiresAt=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE InstanceId=@instance",new{instance=hat.InstanceId.ToString("N")});
            await Checks.Reject(()=>repo.ExecuteNpcAsync(withdraw,rules),"item_expired");
            var result=await repo.LoadNpcConversationAsync(new(storage.Owner,Checks.Location,1,deposited.Snapshot.Conversation.ConversationId,1),rules);
            Checks.Ensure(result!.Storage!.Revision==1&&result.Storage.Items.Single().InstanceId==hat.InstanceId&&result.Character.Assets.Inventory.Items.Length==0&&
                await repo.FindNpcOperationAsync(withdraw.Intent.OperationId) is null,"withdraw_original_storage_item_expiry_rolls_back_transfer");
        }
        finally{await Checks.Exec(sessions,"DROP TRIGGER npc_commit_delay");}
    }
}
