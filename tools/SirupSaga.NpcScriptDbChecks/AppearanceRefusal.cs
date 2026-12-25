using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    // 원본9200101의 No fallthrough 소비를 Q03 교정한 경계다.
    internal static async Task AppearanceRefusal(GameRepository repository, IDbSessionFactory sessions, ContentCatalog content)
    {
        foreach(var answer in new[]{NpcAction.No,NpcAction.Cancel})
        {
            var player=await NewPlayer(repository);await HoldLease(sessions,player);
            var product=CashPetRules.AvailableProducts(content.Items).Single(value=>value.ItemId==5152011);
            var coupon=await BuyAppearanceCoupon(repository,sessions,player,product);
            var opened=await Open(repository,player,content,9200101);
            var selection=Work(player,opened,NpcAction.Choose,0);
            var confirmation=await repository.ExecuteNpcAsync(selection,content.Npcs);
            Ensure(confirmation.Accepted&&confirmation.Snapshot.View.AllowedActions.Contains(NpcAction.Yes),"q03_9200101_reg_explicit_confirmation");
            var before=confirmation.Snapshot.Character;
            var refusal=Work(player,confirmation.Snapshot,answer);
            var results=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repository.ExecuteNpcAsync(refusal,content.Npcs)));
            Ensure(results.All(result=>result.Accepted&&result.Snapshot.Conversation.State==NpcConversationStatus.Closed&&
                result.Snapshot.Character.Appearance==before.Appearance&&
                result.Snapshot.Character.Assets.Inventory.Revision==before.Assets.Inventory.Revision&&
                result.Snapshot.Character.Assets.BaseState.Mesos==before.Assets.BaseState.Mesos&&
                result.Snapshot.Character.Assets.Inventory.Items.Single(value=>value.InstanceId==coupon).Quantity==1),
                "q03_9200101_"+answer+"_no_coupon_appearance_or_asset_mutation");
            var current=await repository.QueryNpcAsync(new(player.Owner,Location,1,1,Intent:refusal.Intent),content.Npcs);
            Ensure(current.Status=="Committed"&&current.Character.Appearance==before.Appearance&&
                current.Character.Assets.Inventory.Revision==before.Assets.Inventory.Revision,
                "q03_9200101_"+answer+"_original_id_query_keeps_refusal");
        }
        Console.WriteLine("Appearance 9200101 No/Cancel explicit refusal PASS");
    }
}
