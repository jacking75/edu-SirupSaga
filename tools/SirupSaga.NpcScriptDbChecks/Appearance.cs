using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    private sealed record AppearanceStep(string Key, NpcAction Action, int Choice);
    private static AppearanceStep[] AppearancePath(NpcDefinition definition, string target, int gender, int job = 0)
    {
        AppearanceStep[]? Find(string? key, List<AppearanceStep> path)
        {
            if(key is null)return null;if(key==target)return path.ToArray();
            var node=definition.Dialogue!.Nodes.Single(value=>value.Key==key);
            if(node.Kind=="branch")
            {
                var condition=node.Predicate!;
                long current=condition.Kind=="gender"?gender:condition.Kind=="job"?job:throw new PersistenceException("appearance_fixture_unexpected_predicate");
                if(condition.Comparison!="less")throw new PersistenceException("appearance_fixture_unexpected_comparison");
                return Find(current<condition.Value?node.True:node.False,path);
            }
            if(node.Kind=="message")return node.CanNext?Find(node.Next,[..path,new(key,NpcAction.Next,0)]):null;
            if(node.Kind is "selection" or "confirm")foreach(var choice in node.Choices)
            {
                var result=Find(choice.Next,[..path,new(key,node.Kind=="selection"?NpcAction.Choose:choice.Id==1?NpcAction.Yes:NpcAction.No,choice.Id)]);
                if(result is not null)return result;
            }
            return null;
        }
        return Find(definition.Dialogue!.Start,[])??[];
    }
    internal static async Task Appearance(GameRepository repository, IDbSessionFactory sessions, ContentCatalog content, int gender = 0, int job = 0)
    {
        var definitions=content.Npcs.Definitions.Where(value=>value.Kind=="dialogue-appearance").OrderBy(value=>value.NpcId).ToArray();
        Ensure(definitions.Length==19,"appearance_all19_required");
        int verified=0;
        foreach(var definition in definitions.Where(value=>job==0||value.NpcId==9120100))
        foreach(var group in definition.Dialogue!.Nodes.Where(node=>node.Style is not null)
            .GroupBy(node=>(node.Style!.CouponId,node.Style.Transform)))
        {
            var representative=group.FirstOrDefault(node=>AppearancePath(definition,node.Key,gender,job).Length>0);
            Ensure(representative is not null,"appearance_source_branch_reachable_"+definition.NpcId);
            var style=representative!.Style!;
            var path=AppearancePath(definition,representative.Key,gender,job);
            Ensure(path.Length>0,"appearance_style_has_confirmed_source_path_"+definition.NpcId);
            foreach(bool grant in new[]{false,true})
            {
                var player=await NewPlayer(repository);await HoldLease(sessions,player);
                string id=Guid.Parse(player.Character.CharacterId).ToString("N");
                await Execute(sessions,"UPDATE Characters SET Gender=@gender,Job=@job,Hair=30007,Face=20721 WHERE CharacterId=@id",new{id,gender,job});
                InventoryItem? coupon=null;
                if(grant)
                {
                    coupon=content.Items.CreateItem(style.CouponId,1,Guid.NewGuid(),_=>0) with{Slot=1};
                    await Execute(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,@category,1,1,0,0,@slots,0,@stats)",
                        new{instance=coupon.InstanceId.ToString("N"),id,item=coupon.ItemId,category=coupon.Category,slots=coupon.UpgradeSlots,stats=JsonSerializer.Serialize(coupon.Stats)});
                }
                var snapshot=await Open(repository,player,content,definition.NpcId);
                NpcOperationCommand? mutation=null;
                for(int index=0;index<path.Length;index++)
                {
                    var step=path[index];Ensure(snapshot.Conversation.NodeKey==step.Key,"appearance_source_steps_"+definition.NpcId);
                    mutation=Work(player,snapshot,step.Action,step.Action==NpcAction.Choose?step.Choice:0);
                    if(index+1<path.Length)
                    {var intermediate=await repository.ExecuteNpcAsync(mutation,content.Npcs);Ensure(intermediate.Accepted,"appearance_prefix_accepted");snapshot=intermediate.Snapshot;}
                }
                var before=snapshot.Character;
                var results=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repository.ExecuteNpcAsync(mutation!,content.Npcs)));
                var applied=results[0];Ensure(results.All(result=>result.Accepted),"appearance_original_id_accepted_"+definition.NpcId);
                if(!grant)
                    Ensure(results.All(result=>result.Snapshot.Character.Appearance==before.Appearance&&
                        result.Snapshot.Character.Assets.Inventory.Revision==before.Assets.Inventory.Revision),"appearance_missing_coupon_no_effect_"+definition.NpcId);
                else
                {
                    var appearance=applied.Snapshot.Character.Appearance;
                    int actual=style.Field=="hair"?appearance.Hair:appearance.Face;
                    var values=style.RandomValues??[style.Value];
                    var expected=values.Select(value=>style.Transform switch{
                        "fixed"=>value,"keep-hair-color"=>value+7,"hair-color-base"=>30000+value,
                        "keep-face-variant"=>value+721,"keep-face-color"=>value+700,
                        "lens-base"=>value+21+(gender==0?20000:21000),"lens-base-male"=>value+20021,
                        _=>throw new PersistenceException("appearance_modifier_unexpected")}).ToArray();
                    Ensure(expected.Contains(actual)&&appearance.Revision==before.Appearance.Revision+1,
                        "appearance_source_modifier_or_random_once_"+definition.NpcId);
                    Ensure(results.All(result=>result.Snapshot.Character.Appearance==appearance&&
                        result.Snapshot.Character.Assets.Inventory.Items.All(item=>item.InstanceId!=coupon!.InstanceId)),
                        "appearance_parallel_original_id_one_coupon_one_value_"+definition.NpcId);
                    var back=await repository.ExecuteNpcAsync(Work(player,applied.Snapshot,NpcAction.Back),content.Npcs);
                    Ensure(!back.Accepted&&back.Code=="npc_action_forbidden","appearance_effect_prefix_no_back");
                }
                var current=await repository.QueryNpcAsync(new(player.Owner,Location,1,1,Intent:mutation!.Intent),content.Npcs);
                Ensure(current.Status=="Committed"&&current.Character.Appearance==applied.Snapshot.Character.Appearance&&
                    current.Character.Assets.Inventory.Revision==applied.Snapshot.Character.Assets.Inventory.Revision,
                    "appearance_readonly_current_query_no_coupon_or_rng_"+definition.NpcId);
                var historical=await new GameRepository(sessions,content.Items,content.Abilities).FindNpcOperationAsync(mutation.Intent.OperationId);
                Ensure(historical!.Snapshot.Character.Appearance==applied.Snapshot.Character.Appearance,
                    "appearance_restart_original_receipt_value_preserved_"+definition.NpcId);
            }
            verified++;
        }
        Console.WriteLine("Appearance gender="+gender+" job="+job+" / "+verified+" coupon-modifier paths PASS");
    }
}
