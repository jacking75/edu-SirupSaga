using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    private sealed record Player(CharacterView Character, CombatOwner Owner);
    private static readonly CombatLocation Location = new(1, 1, 100000000, Guid.Empty);
    private static void Ensure(bool condition, string code) { if (!condition) throw new PersistenceException("check_" + code); }
    private static async Task Execute(IDbSessionFactory sessions, string sql, object values)
    {
        await using var session = await sessions.OpenAsync(CancellationToken.None);
        await using var command = session.Connection.CreateCommand(); command.CommandText = sql;
        foreach (var property in values.GetType().GetProperties())
        { var parameter = command.CreateParameter(); parameter.ParameterName = "@" + property.Name; parameter.Value = property.GetValue(values) ?? DBNull.Value; command.Parameters.Add(parameter); }
        await command.ExecuteNonQueryAsync();
    }
    private static async Task<Player> NewPlayer(GameRepository repository)
    {
        var name = "nd" + Guid.NewGuid().ToString("N")[..10]; var password = Guid.NewGuid().ToString("N");
        var account = await repository.RegisterAsync(name, password, true); _ = await repository.LoginAsync(name, password);
        var character = await repository.CreateCharacterAsync(account.AccountId, name, 1, new());
        var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
        var consumed = await repository.ConsumeTicketAsync(ticket.Ticket, 1);
        var activation = await repository.ActivateAndLoadAsync(consumed.AdmissionId, "npc-script-check");
        return new(character, new(character.CharacterId, consumed.AdmissionId, activation.Lease.OwnerNodeId, activation.Lease.OwnerEpoch));
    }
    private static async Task<NpcConversationSnapshot> Open(GameRepository repository, Player player, ContentCatalog content, int npcId)
    {
        var asset = await repository.LoadAssetCharacterAsync(player.Character.CharacterId);
        var receipt = await repository.OpenNpcAsync(new(new(Guid.NewGuid(), 7, 1), player.Owner, Location, 1, npcId,
            new(asset.EffectiveStats.Hp, asset.EffectiveStats.Mp), asset.BaseState.StatsRevision, content.Hash, 1), content.Npcs);
        Ensure(receipt.Accepted, "open_" + npcId); return receipt.Snapshot;
    }
    private static NpcOperationCommand Work(Player player, NpcConversationSnapshot snapshot, NpcAction action, int choice = 0) =>
        new(new(Guid.NewGuid(), snapshot.Conversation.ConversationId, snapshot.Conversation.StepId, action, choice, 0, "", Guid.Empty, 0, 0,
            snapshot.Character.Assets.Inventory.Revision, 0), player.Owner, Location, 1,
            new(snapshot.Character.Assets.EffectiveStats.Hp, snapshot.Character.Assets.EffectiveStats.Mp),
            snapshot.Character.Assets.BaseState.StatsRevision, Guid.NewGuid(), 1);

    internal static async Task Run(GameRepository repository, IDbSessionFactory sessions, ContentCatalog content)
    {
        var rules = content.Npcs;
        var player = await NewPlayer(repository);
        var opened = await Open(repository, player, content, 12101);
        var first = Work(player, opened, NpcAction.Next);
        var next = await repository.ExecuteNpcAsync(first, rules);
        var back = await repository.ExecuteNpcAsync(Work(player, next.Snapshot, NpcAction.Back), rules);
        Ensure(back.Accepted && back.Snapshot.Conversation.StepId == 3 && back.Snapshot.Conversation.NodeKey == opened.Conversation.NodeKey,
            "original_back_reissues_step_without_effect");
        var stale = await repository.ExecuteNpcAsync(Work(player, opened, NpcAction.Next), rules);
        Ensure(!stale.Accepted && stale.Code == "npc_step_conflict", "old_step_cannot_advance_again");
        var historical = await repository.QueryNpcAsync(new(player.Owner, Location, 1, 1, Intent: first.Intent), rules);
        Ensure(historical.Status == "Committed" && historical.Snapshot!.Conversation.StepId == 3 &&
            historical.Character.Assets.BaseState.Exp == 0, "query_returns_current_step_without_replay");

        var menu = await Open(repository, player, content, 2003);
        var invalid = await repository.ExecuteNpcAsync(Work(player, menu, NpcAction.Choose, 99), rules);
        Ensure(!invalid.Accepted && invalid.Code == "npc_choice_invalid" && invalid.Snapshot.Conversation.StepId == menu.Conversation.StepId,
            "out_of_range_selection_no_step_effect");
        var selected = await repository.ExecuteNpcAsync(Work(player, menu, NpcAction.Choose, 2), rules);
        Ensure(selected.Accepted && string.Concat(selected.Snapshot.View.Markup.Select(node => node.Text)).Contains("NumPad", StringComparison.Ordinal),
            "source_selection_indexes_original_text");

        var removeMenu = await Open(repository, player, content, 9010000);
        var originalAssets = await repository.LoadAssetCharacterAsync(player.Character.CharacterId);
        var explained = await repository.ExecuteNpcAsync(Work(player, removeMenu, NpcAction.Choose), rules);
        Ensure(explained.Accepted && explained.Snapshot.Character.Assets.Inventory.Revision == originalAssets.Inventory.Revision &&
            explained.Snapshot.Character.Assets.Inventory.Items.SequenceEqual(originalAssets.Inventory.Items),
            "source_delete_label_has_no_invented_delete_effect");

        foreach (var answer in new[] { NpcAction.No, NpcAction.Yes })
        {
            var traveler = await NewPlayer(repository);
            var confirmation = await Open(repository, traveler, content, 1052011);
            var command = Work(traveler, confirmation, answer);
            var receipts = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.ExecuteNpcAsync(command, rules)));
            Ensure(receipts.All(receipt => receipt.Accepted && receipt.Warp?.MapId == 103020000 &&
                receipt.Snapshot.Character.Assets.BaseState.MapId == 103020000), "source_ignored_yes_no_result_preserved_" + answer);
            Ensure(receipts.All(receipt => receipt.Snapshot.Character.Assets.BaseState.StatsRevision ==
                confirmation.Character.Assets.BaseState.StatsRevision + 1), "pure_warp_has_fresh_completion_revision_" + answer);
            var currentWarp = await repository.LoadAssetCharacterAsync(traveler.Character.CharacterId);
            Ensure(currentWarp.BaseState.StatsRevision == confirmation.Character.Assets.BaseState.StatsRevision + 1,
                "pure_warp_same_id_updates_revision_once_" + answer);
            var restarted = new GameRepository(sessions, content.Items, content.Abilities);
            var receipt = await restarted.FindNpcOperationAsync(command.Intent.OperationId);
            Ensure(receipt!.Warp == receipts[0].Warp, "restart_preserves_original_warp_receipt");
        }

        foreach (var npcId in new[] { 1012105, 2012008, 2041013 })
        {
            if (rules.Definition(npcId).Kind != "dialogue")
            { Console.WriteLine("NPC skin pending dependency " + npcId); continue; }
            var stylist = await NewPlayer(repository);
            var graph = rules.Definition(npcId).Dialogue!;
            var style = graph.Nodes.First(node => node.Style is not null).Style!;
            var coupon = content.Items.CreateItem(style.CouponId, 2, Guid.NewGuid(), _ => 0) with { Slot = 1 };
            await Execute(sessions, "INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@owner,@item,@category,1,2,0,0,@slots,0,@stats)",
                new { id = coupon.InstanceId.ToString("N"), owner = Guid.Parse(stylist.Character.CharacterId).ToString("N"), item = coupon.ItemId,
                    category = coupon.Category, slots = coupon.UpgradeSlots, stats = JsonSerializer.Serialize(coupon.Stats) });
            var intro = await Open(repository, stylist, content, npcId);
            var choice = (await repository.ExecuteNpcAsync(Work(stylist, intro, NpcAction.Next), rules)).Snapshot;
            var mutation = Work(stylist, choice, NpcAction.Choose, 1);
            var outcomes = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.ExecuteNpcAsync(mutation, rules)));
            var applied = outcomes[0];
            Ensure(outcomes.All(result => result.Accepted && result.Snapshot.Character.Appearance is { Skin: 1, Revision: 1 } &&
                result.Snapshot.Character.Assets.Inventory.Items.Single(item => item.InstanceId == coupon.InstanceId).Quantity == 1),
                "skin_coupon_same_id_once_" + npcId);
            var rejectedBack = await repository.ExecuteNpcAsync(Work(stylist, applied.Snapshot, NpcAction.Back), rules);
            Ensure(!rejectedBack.Accepted && rejectedBack.Code == "npc_action_forbidden", "skin_effect_clears_replayable_prefix_" + npcId);
            var current = await repository.QueryNpcAsync(new(stylist.Owner, Location, 1, 1, Intent: mutation.Intent), rules);
            Ensure(current.Character.Appearance.Revision == 1 && current.Character.Assets.Inventory.Items.Single(item => item.InstanceId == coupon.InstanceId).Quantity == 1,
                "skin_readonly_query_no_consume_" + npcId);
        }
        foreach (var taxiId in new[] { 1002000, 1012000, 1022001, 1052016 })
        {
            var taxi = await NewPlayer(repository);
            await Execute(sessions, "UPDATE Characters SET Mesos=2000 WHERE CharacterId=@id", new { id = Guid.Parse(taxi.Character.CharacterId).ToString("N") });
            var route = await Open(repository, taxi, content, taxiId);
            route = (await repository.ExecuteNpcAsync(Work(taxi, route, NpcAction.Next), rules)).Snapshot;
            Ensure(!route.View.AllowedActions.Contains(NpcAction.Back), "source_regular_taxi_next_has_no_back_" + taxiId);
            route = (await repository.ExecuteNpcAsync(Work(taxi, route, NpcAction.Choose, 1), rules)).Snapshot;
            var confirm = Work(taxi, route, NpcAction.Yes) with { CurrentVitals = new(17, 20) };
            var replies = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.ExecuteNpcAsync(confirm, rules)));
            var program = rules.Definition(taxiId).Taxi!;
            var cost = program.Prices[1] / 10;
            Ensure(replies.All(result => result.Accepted && result.Warp?.MapId == program.Destinations[1] &&
                result.Snapshot.Character.Assets.BaseState is { Hp: 17, Mp: 20 } && result.Snapshot.Character.Assets.BaseState.Mesos == 2000 - cost),
                "source_regular_taxi_beginner_discount_atomic_once_" + taxiId);
        }
        var questReader = await NewPlayer(repository);
        var normalQuest = await Open(repository, questReader, content, 1040001);
        Ensure(!normalQuest.View.AllowedActions.Contains(NpcAction.Back), "quest_status_absent_selects_default_original_branch");
        await Execute(sessions, "INSERT INTO CharacterQuests(CharacterId,QuestId,Status,Record,Generation,CompletedAt) VALUES(@id,2048,1,'',1,0)",
            new { id = Guid.Parse(questReader.Character.CharacterId).ToString("N") });
        var activeQuest = await Open(repository, questReader, content, 1040001);
        Ensure(string.Concat(activeQuest.View.Markup.Select(node => node.Text)).Contains("Piece of Ice", StringComparison.Ordinal),
            "quest_status_active_selects_original_instruction_branch");
        var poor = await NewPlayer(repository);
        var premium = await Open(repository, poor, content, 1052012);
        premium = (await repository.ExecuteNpcAsync(Work(poor, premium, NpcAction.Next), rules)).Snapshot;
        var beforePoor = premium.Character.Assets;
        var deniedCost = await repository.ExecuteNpcAsync(Work(poor, premium, NpcAction.Yes), rules);
        Ensure(deniedCost.Accepted && deniedCost.Warp is null && deniedCost.Snapshot.Character.Assets.BaseState.Mesos == beforePoor.BaseState.Mesos &&
            deniedCost.Snapshot.Character.Assets.Inventory.Revision == beforePoor.Inventory.Revision,
            "source_money_predicate_insufficient_has_no_partial_cost_or_warp");
        var rich = await NewPlayer(repository);
        await Execute(sessions, "UPDATE Characters SET Mesos=1000017 WHERE CharacterId=@id", new { id = Guid.Parse(rich.Character.CharacterId).ToString("N") });
        premium = await Open(repository, rich, content, 1052012);
        premium = (await repository.ExecuteNpcAsync(Work(rich, premium, NpcAction.Next), rules)).Snapshot;
        var payment = Work(rich, premium, NpcAction.Yes);
        var paid = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.ExecuteNpcAsync(payment, rules)));
        Ensure(paid.All(result => result.Accepted && result.Warp?.MapId == 193000000 && result.Snapshot.Character.Assets.BaseState.Mesos == 17),
            "source_money_predicate_consume_and_warp_same_receipt_once");
        await BuddyCapacity(repository, sessions, content);
    }
}
