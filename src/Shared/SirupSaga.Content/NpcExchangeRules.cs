namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    private void ValidateDialogueExchange(NpcDefinition definition, NpcDialogueNode node, HashSet<string> keys)
    {
        var exchange = node.Exchange;
        Require(definition.Kind == "dialogue-exchange" && exchange is not null && node.Next is null &&
            exchange.Costs is not null && exchange.Costs.Length <= 32 && exchange.Rewards is not null &&
            exchange.Rewards.Length is >= 1 and <= 4096 && exchange.TicketIds is not null &&
            exchange.TicketIds.Length is 0 or 2 && exchange.MesosCost is >= 0 and <= int.MaxValue &&
            exchange.PrimaryTicketMapId >= 0 && (exchange.Success is null || keys.Contains(exchange.Success)) &&
            (exchange.Failure is null || keys.Contains(exchange.Failure)), "invalid_npc_dialogue_exchange");
        Require(exchange!.Costs.All(value => value.Quantity is >= 1 and <= 32767 && value.ItemId > 0) &&
            exchange.Rewards.All(value => value.Quantity is >= 1 and <= 32767 && value.ItemId > 0) &&
            exchange.Costs.Select(value => value.ItemId).Distinct().Count() == exchange.Costs.Length &&
            exchange.TicketIds.All(value => value > 0) && exchange.TicketIds.Distinct().Count() == exchange.TicketIds.Length &&
            (exchange.TicketIds.Length != 0 || exchange.PrimaryTicketMapId == 0), "invalid_npc_exchange_items");
        foreach (var itemId in exchange.Costs.Concat(exchange.Rewards).Select(value => value.ItemId).Concat(exchange.TicketIds))
            _ = items.Definition(itemId);
    }

    private NpcCharacterState PlanDialogueExchange(NpcDialogueExchange exchange, NpcCharacterState state,
        long now, Func<Guid> newId, Func<int, int> random)
    {
        Require(state.Mesos >= exchange.MesosCost, "insufficient_mesos");
        var inventory = state.Inventory;
        foreach (var cost in exchange.Costs) inventory = RemoveById(inventory, cost.ItemId, cost.Quantity, now);
        if (exchange.TicketIds.Length != 0)
        {
            bool primary = Count(inventory, exchange.TicketIds[0]) > 0 &&
                (exchange.PrimaryTicketMapId == 0 || state.MapId == exchange.PrimaryTicketMapId);
            inventory = RemoveById(inventory, exchange.TicketIds[primary ? 0 : 1], 1, now);
        }
        // 배열의 중복 원소는 원본 가중치다. 같은 operation의 SQL RNG가 한 번 선택한다.
        int index = exchange.Rewards.Length == 1 ? 0 : random(exchange.Rewards.Length);
        Require(index >= 0 && index < exchange.Rewards.Length, "npc_exchange_random_invalid");
        var reward = exchange.Rewards[index];
        inventory = items.PlanGrant(inventory, reward.ItemId, reward.Quantity, newId, random, now).Snapshot;
        return state with { Inventory = inventory, Mesos = state.Mesos - exchange.MesosCost };
    }
}
