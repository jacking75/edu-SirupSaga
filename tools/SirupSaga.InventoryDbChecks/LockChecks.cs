using System.Data;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class LockChecks
{
    private static void Ensure(bool condition,string code){if(!condition)throw new PersistenceException("check_"+code);}
    private static async Task ExpectLease(Task task)
    {try{await task;}catch(PersistenceException e)when(e.Code=="lease_lost"){return;}throw new PersistenceException("expected_lease_lost");}
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,CombatLocation location,
        (CharacterView Character,CombatOwner Owner,string Password) player)
    {
        string id=Guid.Parse(player.Character.CharacterId).ToString("N");
        var asset=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
        var source=asset.Inventory.Items.First();
        var work=new InventoryOperationCommand(new(Guid.NewGuid(),0,InventoryAction.Unequip,source.InstanceId,1,0,Guid.Empty,0),player.Owner,location,new(40,40),0,Guid.NewGuid(),0,300);
        // A BEFORE INSERT delay makes the lease expire after the initial fence,
        // during real placement writes. A final fence must roll back everything.
        await Checks.Exec(sessions,"CREATE TRIGGER inventory_write_delay BEFORE INSERT ON InventoryItems FOR EACH ROW DO SLEEP(0.12)");
        try
        {
            // An item can expire during the same placement writes even while
            // its owner lease remains valid. Its operation must have no effect.
            await Checks.Exec(sessions,"UPDATE InventoryItems SET ExpiresAt=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+300 WHERE InstanceId=@instance",new{instance=source.InstanceId.ToString("N")});
            try{await repo.ExecuteInventoryAsync(work);}catch(PersistenceException e)when(e.Code=="item_expired"){}
            var untouched=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
            Ensure(untouched.Inventory.Revision==0 && untouched.BaseState.StatsRevision==0,"item_expiry_during_writes_rolls_back");
            await Checks.Exec(sessions,"UPDATE InventoryItems SET ExpiresAt=0 WHERE InstanceId=@instance",new{instance=source.InstanceId.ToString("N")});
            await Checks.Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+300 WHERE CharacterId=@id",new{id});
            await ExpectLease(repo.ExecuteInventoryAsync(work));
            var after=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
            Ensure(after.Inventory.Revision==0 && after.BaseState is{StatsRevision:0,Hp:50} && after.Inventory.Items.Single(i=>i.InstanceId==source.InstanceId).Slot==source.Slot,"expiry_during_placement_writes_rolls_back_items_vitals_and_receipt");
        }
        finally{await Checks.Exec(sessions,"DROP TRIGGER inventory_write_delay");}
        await Checks.Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+10000 WHERE CharacterId=@id",new{id});
        var query=await repo.QueryInventoryAsync(new(work.Intent,player.Owner,location));Ensure(query.Status=="NotFound","expired_write_did_not_leave_false_commit_receipt");
        var current=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
        await using var locked=await sessions.OpenAsync(CancellationToken.None);await using var tx=await locked.Connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        await using var command=locked.Connection.CreateCommand();command.Transaction=tx;command.CommandText="UPDATE Characters SET Revision=Revision WHERE CharacterId=@id";
        var parameter=command.CreateParameter();parameter.ParameterName="@id";parameter.Value=id;command.Parameters.Add(parameter);await command.ExecuteNonQueryAsync();
        await Checks.Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE CharacterId=@id",new{id});
        var delayed=repo.ExecuteInventoryAsync(work with{Intent=work.Intent with{OperationId=Guid.NewGuid()},CurrentVitals=new(30,20)});
        await Task.Delay(800);await tx.CommitAsync();await ExpectLease(delayed);
        Ensure((await repo.LoadAssetCharacterAsync(player.Character.CharacterId)).Inventory.Revision==current.Inventory.Revision,"lock_wait_fresh_lease_blocks_operation");
    }
}
