namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    private void ValidateDialoguePredicate(NpcDialoguePredicate predicate, int depth)
    {
        Require(depth <= 8 && predicate.Kind is "all" or "any" or "not" or "level" or "job" or "job-family" or "map-id" or "position-x" or "position-y" or "mesos" or "item" or "quest-status" or "quest-record" or "gender" or "buddy-capacity" or "inventory-free-slots",
            "invalid_npc_predicate");
        if (predicate.Kind is "all" or "any" or "not")
        {
            Require(predicate.Children is not null && predicate.Children.Length is >= 1 and <= 16 &&
                (predicate.Kind != "not" || predicate.Children.Length == 1), "invalid_npc_predicate_children");
            foreach (var child in predicate.Children!) { Require(child is not null, "invalid_npc_predicate"); ValidateDialoguePredicate(child, depth + 1); }
        }
        else
        {
            Require((predicate.Children is null || predicate.Children.Length == 0) &&
                predicate.Comparison is "equal" or "not-equal" or "less" or "less-equal" or "greater" or "greater-equal" &&
                (predicate.Kind is "item" or "quest-status" or "quest-record" ? predicate.SubjectId > 0 : predicate.Kind == "inventory-free-slots"
                    ? predicate.SubjectId is >= 1 and <= 5 : predicate.SubjectId == 0), "invalid_npc_predicate_comparison");
            if (predicate.Kind == "item") _ = items.Definition(predicate.SubjectId);
        }
        Require(predicate.Text is not null && (predicate.Kind == "quest-record"
            ? (predicate.Comparison is "equal" or "not-equal") && predicate.Value == 0 && predicate.Text.Length <= 2048 &&
                System.Text.Encoding.UTF8.GetByteCount(predicate.Text) <= 4096 : predicate.Text.Length == 0), "invalid_npc_predicate_text");
    }
    private static bool EvaluateDialoguePredicate(NpcDialoguePredicate predicate, NpcCharacterState character)
    {
        if (predicate.Kind == "all") return predicate.Children!.All(child => EvaluateDialoguePredicate(child, character));
        if (predicate.Kind == "any") return predicate.Children!.Any(child => EvaluateDialoguePredicate(child, character));
        if (predicate.Kind == "not") return !EvaluateDialoguePredicate(predicate.Children![0], character);
        if (predicate.Kind == "quest-record")
        {
            var record = character.Quests.Quests.SingleOrDefault(quest => quest.QuestId == predicate.SubjectId)?.Record ?? "";
            bool equal = string.Equals(record, predicate.Text, StringComparison.Ordinal);
            return predicate.Comparison == "equal" ? equal : !equal;
        }
        long current = predicate.Kind switch
        {
            "level" => character.BaseStats.Level, "job" => character.BaseStats.Job, "mesos" => character.Mesos,
            "job-family" => character.BaseStats.Job / 100 % 10, "map-id" => character.MapId,
            "position-x" => character.PositionX, "position-y" => character.PositionY,
            "buddy-capacity" => character.Social?.BuddyCapacity ?? 20,
            "gender" => character.Appearance.Gender, "item" => Count(character.Inventory, predicate.SubjectId),
            "quest-status" => character.Quests.Quests.SingleOrDefault(quest => quest.QuestId == predicate.SubjectId)?.Status ?? 0,
            "inventory-free-slots" => FreeInventorySlots(character.Inventory, predicate.SubjectId),
            _ => throw new NpcException("invalid_npc_predicate")
        };
        return predicate.Comparison switch
        {
            "equal" => current == predicate.Value, "not-equal" => current != predicate.Value,
            "less" => current < predicate.Value, "less-equal" => current <= predicate.Value,
            "greater" => current > predicate.Value, "greater-equal" => current >= predicate.Value,
            _ => throw new NpcException("invalid_npc_predicate_comparison")
        };
    }
    private static int FreeInventorySlots(InventorySnapshot inventory, int category) =>
        inventory.Capacity.For(category) - inventory.Items.Count(item => item.Category == category && item.Slot > 0);
    private static string DialogueOpeningNode(NpcDefinition definition, NpcCharacterState character)
    {
        string? key = definition.Dialogue!.Start;
        if (key == "") return "";
        for (var index = 0; key is not null && index < 128; index++)
        {
            var node = DialogueNode(definition, key);
            if (node.Kind == "branch") key = EvaluateDialoguePredicate(node.Predicate!, character) ? node.True : node.False;
            else
            {
                return key;
            }
        }
        Require(key is null, "npc_dialogue_transition_limit"); return "";
    }
    private static IEnumerable<string> DialogueLinks(NpcDialogueNode node)
    {
        if (node.Next is not null) yield return node.Next;
        foreach (var choice in node.Choices) if (choice.Next is not null) yield return choice.Next;
        if (node.True is not null) yield return node.True;
        if (node.False is not null) yield return node.False;
        if (node.Style?.Success is { } success) yield return success;
        if (node.Style?.Failure is { } failure) yield return failure;
        if (node.Grant?.Success is { } grantSuccess) yield return grantSuccess;
        if (node.Grant?.Failure is { } grantFailure) yield return grantFailure;
        if (node.Exchange?.Success is { } exchangeSuccess) yield return exchangeSuccess;
        if (node.Exchange?.Failure is { } exchangeFailure) yield return exchangeFailure;
    }
    private static void ValidateDialogueAcyclic(NpcDefinition definition)
    {
        var visiting = new HashSet<string>(StringComparer.Ordinal); var done = new HashSet<string>(StringComparer.Ordinal);
        void Visit(string key)
        {
            if (done.Contains(key)) return;
            Require(visiting.Add(key), "invalid_npc_dialogue_cycle");
            foreach (var link in DialogueLinks(DialogueNode(definition, key))) Visit(link);
            visiting.Remove(key); done.Add(key);
        }
        foreach (var node in definition.Dialogue!.Nodes) Visit(node.Key);
    }
    private int[] PotentialDialogueWarpMaps(NpcConversation conversation, NpcIntent intent)
    {
        if (conversation.ConversationId != intent.ConversationId || conversation.StepId != intent.ExpectedStepId ||
            conversation.State != NpcConversationStatus.Active || intent.Action is NpcAction.Cancel or NpcAction.Back) return [];
        var definition = Definition(conversation.NpcId);
        var first = DialogueDestination(DialogueNode(definition, conversation.NodeKey), intent);
        var stack = new Stack<string>(); var visited = new HashSet<string>(StringComparer.Ordinal); var destinations = new HashSet<int>();
        if (first is not null) stack.Push(first);
        while (stack.TryPop(out var key))
        {
            if (!visited.Add(key)) continue;
            var node = DialogueNode(definition, key);
            if (node.Kind == "warp") {destinations.Add(node.MapId);foreach(var link in DialogueLinks(node))stack.Push(link);}
            else if (node.Kind is "branch" or "assets" or "grant" or "exchange") foreach (var link in DialogueLinks(node)) stack.Push(link);
        }
        return destinations.Order().ToArray();
    }
}
