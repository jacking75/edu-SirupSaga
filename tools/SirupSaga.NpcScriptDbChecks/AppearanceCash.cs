using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    private static async Task<CashPetCommand> AppearanceCashCommand(GameRepository repository,Player player,CashPetAction action,int sn=0,Guid instance=default)
    {
        var snapshot=await repository.LoadCashPetAsync(player.Owner,Location);
        var asset=await repository.LoadAssetCharacterAsync(player.Character.CharacterId);
        return new(new(Guid.NewGuid(),action,snapshot.AccountRevision,snapshot.PetRevision,asset.Inventory.Revision,
            CashPetRules.Version,sn,0,instance,"",0,0),player.Owner,Location,
            new(asset.EffectiveStats.Hp,asset.EffectiveStats.Mp),asset.BaseState.StatsRevision);
    }
    private static async Task<Guid> BuyAppearanceCoupon(GameRepository repository,IDbSessionFactory sessions,Player player,CashProduct product)
    {
        Ensure(product.Price==100&&product.Count==1&&product.PeriodDays==0,"appearance_q03_product_price_count_period");
        await repository.LoadCashPetAsync(player.Owner,Location);
        await Execute(sessions,"UPDATE CashAccounts SET Nx=1000 WHERE AccountId=(SELECT AccountId FROM Characters WHERE CharacterId=@id)",
            new{id=Guid.Parse(player.Character.CharacterId).ToString("N")});
        var purchase=await AppearanceCashCommand(repository,player,CashPetAction.Purchase,product.Sn);
        var receipts=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repository.ExecuteCashPetAsync(purchase)));
        var first=receipts[0];var coupon=first.CashPet.Locker.Single(value=>value.Sn==product.Sn);
        Ensure(receipts.All(result=>result.Accepted&&result.CashPet.Nx==900&&result.CashPet.AccountRevision==first.CashPet.AccountRevision&&
            result.CashPet.Locker.Single().InstanceId==coupon.InstanceId&&coupon.ItemId==product.ItemId),
            "appearance_cash_parallel_purchase_one_charge_one_identity_"+product.ItemId);
        var query=await repository.FindCashPetAsync(purchase);
        Ensure(query is{Replayed:true}&&query.CashPet.Nx==900&&query.CashPet.Locker.Single().InstanceId==coupon.InstanceId,
            "appearance_cash_original_purchase_query_no_charge_"+product.ItemId);
        var withdraw=await AppearanceCashCommand(repository,player,CashPetAction.Withdraw,instance:coupon.InstanceId);
        var withdrawn=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repository.ExecuteCashPetAsync(withdraw)));
        Ensure(withdrawn.All(result=>result.Accepted&&result.CashPet.Nx==900&&result.CashPet.Locker.Length==0&&
            result.Character.Inventory.Items.Single(value=>value.InstanceId==coupon.InstanceId) is {Quantity:1}&&
            result.Character.Inventory.Revision==withdrawn[0].Character.Inventory.Revision),
            "appearance_cash_withdraw_original_identity_once_"+product.ItemId);
        var current=await repository.FindCashPetAsync(withdraw);
        Ensure(current is{Replayed:true}&&current.Character.Inventory.Revision==withdrawn[0].Character.Inventory.Revision,
            "appearance_cash_withdraw_query_no_inventory_mutation_"+product.ItemId);
        return coupon.InstanceId;
    }
    internal static async Task AppearanceCash(GameRepository repository,IDbSessionFactory sessions,ContentCatalog content)
    {
        var definitions=content.Npcs.Definitions.Where(value=>value.Kind=="dialogue-appearance").OrderBy(value=>value.NpcId).ToArray();
        Ensure(definitions.Length==19,"appearance_cash_source19_required");
        foreach(var definition in definitions)
        {
            var representative=definition.Dialogue!.Nodes.First(node=>node.Style is not null&&AppearancePath(definition,node.Key,0).Length>0);
            var product=CashPetRules.AvailableProducts(content.Items).Single(value=>value.ItemId==representative.Style!.CouponId);
            var player=await NewPlayer(repository);await HoldLease(sessions,player);
            var coupon=await BuyAppearanceCoupon(repository,sessions,player,product);
            var snapshot=await Open(repository,player,content,definition.NpcId);
            var before=snapshot.Character;
            NpcOperationCommand? command=null;
            foreach(var step in AppearancePath(definition,representative.Key,0))
            {
                Ensure(snapshot.Conversation.NodeKey==step.Key,"appearance_cash_source_branch_"+definition.NpcId);
                command=Work(player,snapshot,step.Action,step.Action==NpcAction.Choose?step.Choice:0);
                var result=await repository.ExecuteNpcAsync(command,content.Npcs);Ensure(result.Accepted,"appearance_cash_confirmed_source_path");snapshot=result.Snapshot;
            }
            Ensure(snapshot.Character.Appearance.Revision==before.Appearance.Revision+1&&
                snapshot.Character.Assets.Inventory.Items.All(value=>value.InstanceId!=coupon),
                "appearance_cash_purchase_withdraw_npc_consume_once_"+definition.NpcId);
            var replay=await repository.ExecuteNpcAsync(command!,content.Npcs);
            var query=await repository.QueryNpcAsync(new(player.Owner,Location,1,1,Intent:command!.Intent),content.Npcs);
            Ensure(replay.Snapshot.Character.Appearance==snapshot.Character.Appearance&&query.Character.Appearance==snapshot.Character.Appearance&&
                query.Character.Assets.Inventory.Revision==snapshot.Character.Assets.Inventory.Revision&&
                (await repository.LoadCashPetAsync(player.Owner,Location)).Nx==900,
                "appearance_cash_npc_original_receipt_no_additional_cost_"+definition.NpcId);
        }
        Console.WriteLine("Appearance 19 purchase/withdraw/NPC consume receipt chain PASS");
    }
}
