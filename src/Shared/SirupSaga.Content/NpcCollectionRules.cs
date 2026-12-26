using System.Text.Json;

namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    // 제작 메뉴 0~2와 그 아래의 조합식 번호는 기존 계약대로 유지한다.
    private const int CollectionChoice = 3;
    private readonly NpcQuestDefinition? collection;

    private NpcQuestDefinition? LoadCollectionQuest()
    {
        if (!pack.TryGetProperty("quests", out var rows)) return null;
        var quests = rows.Deserialize<NpcQuestDefinition[]>(ContentCatalog.JsonOptions)!;
        var entries = quests.Where(q => q.Collection is not null).ToArray();
        if (entries.Length == 0) return null;
        Require(entries.Length == 1, "invalid_collection_quest");
        var quest = entries[0];
        var goal = quest.Collection!;
        Require(quest.QuestId > 0 && quests.Count(q => q.QuestId == quest.QuestId) == 1 &&
            quest.MinimumLevel >= 1 && !string.IsNullOrWhiteSpace(quest.Name) && quest.RequiredKills.Length == 0 &&
            Definition(goal.NpcId).Kind == "craft" && items.ContainsDefinition(goal.ItemId) &&
            items.ContainsDefinition(goal.RewardItemId) && goal.Quantity is > 0 and <= 32767 &&
            goal.RewardQuantity is > 0 and <= 32767, "invalid_collection_quest");
        return quest;
    }

    private NpcQuestState? CurrentCollection(NpcCharacterState state) =>
        state.Quests.Quests.SingleOrDefault(q => q.QuestId == collection!.QuestId);

    private bool CanOfferCollection(int npcId, NpcCharacterState state) =>
        collection?.Collection?.NpcId == npcId && state.BaseStats.Level >= collection.MinimumLevel &&
        CurrentCollection(state)?.Status != 2;

    private (string, NpcAction[]) RenderCollection(NpcCharacterState state)
    {
        var goal = collection!.Collection!;
        var held = Count(state.Inventory, goal.ItemId);
        string request = $"#e{collection.Name}#n\n#t{goal.ItemId}# {goal.Quantity}개를 가져다 주세요. " +
            $"지금 가방에 {held}개가 있어요.\n보상은 #t{goal.RewardItemId}# {goal.RewardQuantity}개예요.";
        if (CurrentCollection(state)?.Status != 1)
            return (request + "\n먼저 주운 것도 받아요. 보상은 한 번만 받아요.", [NpcAction.QuestStart]);
        if (held < goal.Quantity)
            return (request + $"\n{goal.Quantity - held}개를 더 모은 뒤 다시 와 주세요.", [NpcAction.QuestForfeit]);
        return (request + "\n완료를 누르면 재료를 건네고 보상을 받아요.",
            [NpcAction.QuestComplete, NpcAction.QuestForfeit]);
    }

    private (NpcConversation, NpcCharacterState, NpcQuestChange[], bool) AdvanceCollection(
        NpcConversation next, NpcIntent intent, NpcCharacterState state, Func<Guid> newId, Func<int,int> random, long now)
    {
        Require(CanOfferCollection(next.NpcId, state), "quest_start_invalid");
        if (next.NodeKey == "menu") return (next with { NodeKey = "collection" }, state, [], false);

        var current = CurrentCollection(state);
        var id = collection!.QuestId;
        NpcQuestState updated;
        switch (intent.Action)
        {
            case NpcAction.QuestStart:
                Require(current is null or { Status: 0 }, "quest_start_invalid");
                updated = new(id, 1, "collect", checked((current?.Generation ?? 0) + 1), 0, []);
                break;
            case NpcAction.QuestForfeit:
                Require(current?.Status == 1, "quest_not_active");
                updated = current with { Status = 0, Record = "", Generation = checked(current.Generation + 1) };
                break;
            case NpcAction.QuestComplete:
                var goal = collection.Collection!;
                Require(current?.Status == 1 && Count(state.Inventory, goal.ItemId) >= goal.Quantity, "quest_not_ready");
                var remaining = RemoveById(state.Inventory, goal.ItemId, goal.Quantity, now);
                var granted = items.PlanGrant(remaining, goal.RewardItemId, goal.RewardQuantity, newId, random, now);
                state = state with { Inventory = granted.Snapshot };
                updated = current with { Status = 2, Record = "end", CompletedAt = now };
                break;
            default:
                throw new NpcException("npc_action_forbidden");
        }
        return (next with { State = NpcConversationStatus.Closed }, SetQuest(state, updated), [new(id, updated)], true);
    }
}
