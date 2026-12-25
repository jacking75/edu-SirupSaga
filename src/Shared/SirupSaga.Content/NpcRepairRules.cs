namespace SirupSaga.Content;

public sealed record NpcRepairProgram(string Prompt, string Declined, string? FirstPrompt = null);

public sealed partial class NpcRules
{
    private static void ValidateRepairProgram(NpcDefinition definition)
    {
        Require(definition.Repair is not null && definition.Repair.Prompt.Length is > 0 and <= 4096 &&
            definition.Repair.Declined.Length is > 0 and <= 4096 &&
            (definition.Repair.FirstPrompt is null || definition.Repair.FirstPrompt.Length is > 0 and <= 4096),
            "npc_repair_program_invalid");
        Require(definition.Kind != "repair-shop" || definition.Shop.Length == 1 &&
            definition.Shop[0].ItemId == 1000000 && definition.Shop[0].Price == 0, "npc_repair_shop_source_changed");
    }

    private static string OpenRepair(NpcDefinition definition) =>
        definition.Repair!.FirstPrompt is null ? "repair-confirm" : "repair-first-confirm";

    private static (string Text, NpcAction[] Actions, NpcChoice[] Choices) RenderRepair(NpcDefinition definition, NpcConversation conversation)
        => conversation.NodeKey switch
        {
            "repair-first-confirm" => (definition.Repair!.FirstPrompt!, [NpcAction.Yes, NpcAction.No], []),
            "repair-confirm" => (definition.Repair!.Prompt, [NpcAction.Yes, NpcAction.No], []),
            "repair-declined" => (definition.Repair!.Declined, [NpcAction.Next], []),
            "repair-shop" when definition.Kind == "repair-shop" => ("상점 상품과 수량을 선택한다.", [NpcAction.Buy], []),
            _ => throw new NpcException("npc_repair_node_invalid")
        };

    private (NpcConversation Conversation, NpcCharacterState Character, bool Effect) AdvanceRepair(
        NpcDefinition definition, NpcConversation next, NpcIntent intent, NpcCharacterState state,
        Func<Guid> newId, Func<int,int> random, long now)
    {
        if (next.NodeKey == "repair-first-confirm") return (next with { NodeKey = "repair-confirm" }, state, false);
        if (next.NodeKey == "repair-confirm")
        {
            if (intent.Action == NpcAction.No) return (next with { NodeKey = "repair-declined" }, state, false);
            if (definition.Kind == "repair-noop") return (next with { State = NpcConversationStatus.Closed }, state, false);
            Require(definition.Kind == "repair-shop", "npc_original_api_missing");
            return (next with { NodeKey = "repair-shop" }, state, false);
        }
        if (next.NodeKey == "repair-shop") return (next, Shop(definition, intent, state, newId, random, now), true);
        return (next with { State = NpcConversationStatus.Closed }, state, false);
    }
}
