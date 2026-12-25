using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class LockChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,AbilityRules rules,CombatLocation location,
        (CharacterView Character,CombatOwner Owner) player)
    {
        string id=Checks.Id(player.Character.CharacterId);
        await Checks.Exec(sessions,"UPDATE Characters SET Ap=1 WHERE CharacterId=@id",new{id});
        var command=new AbilityOperationCommand(new(Guid.NewGuid(),AbilityAction.AllocateAp,AbilityStat.Strength,0,1,0,0,[],Guid.Empty,0,0,0,0),
            player.Owner,location,1,1,new(40,40),Guid.NewGuid(),new('a',64),rules.Version);
        await Checks.Exec(sessions,"CREATE TRIGGER ability_receipt_delay BEFORE INSERT ON AbilityOperations FOR EACH ROW DO SLEEP(0.45)");
        try
        {
            await Checks.Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE CharacterId=@id",new{id});
            await Checks.Reject(()=>repo.ExecuteAbilityAsync(command),"lease_lost");
        }
        finally{await Checks.Exec(sessions,"DROP TRIGGER ability_receipt_delay");}
        await Checks.Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+10000 WHERE CharacterId=@id",new{id});
        var query=await repo.QueryAbilityAsync(new(command.Intent,player.Owner,location,1,1));
        Checks.Ensure(query.Status=="NotFound" && query.Character.Assets.BaseState is{Strength:12,Ap:1,StatsRevision:0,Hp:50},
            "lease_expired_after_receipt_write_rolls_back_all_assets_and_receipt");
        var weapon=query.Character.Assets.Inventory.Items.First(i=>i.Slot<0);var itemWork=command with{WeaponInstanceId=weapon.InstanceId};
        await Checks.Exec(sessions,"CREATE TRIGGER ability_item_delay BEFORE INSERT ON AbilityOperations FOR EACH ROW DO SLEEP(0.45)");
        try
        {
            await Checks.Exec(sessions,"UPDATE InventoryItems SET ExpiresAt=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE InstanceId=@id",new{id=weapon.InstanceId.ToString("N")});
            await Checks.Reject(()=>repo.ExecuteAbilityAsync(itemWork),"item_expired");
        }
        finally{await Checks.Exec(sessions,"DROP TRIGGER ability_item_delay");}
        var untouched=await repo.QueryAbilityAsync(new(command.Intent,player.Owner,location,1,1));
        Checks.Ensure(untouched.Status=="NotFound" && untouched.Character.Assets.BaseState is{Ap:1,Strength:12,StatsRevision:0},
            "item_expired_during_receipt_write_rolls_back_ap_and_receipt");
    }
}
