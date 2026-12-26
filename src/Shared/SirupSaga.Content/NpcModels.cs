namespace SirupSaga.Content;

public enum NpcAction
{
    Next, Back, Yes, No, Choose, Number, Text, Buy, Sell, Recharge, StoreItem, WithdrawItem,
    StoreMesos, WithdrawMesos, Style, QuestStart, QuestComplete, QuestForfeit, Cancel
}
public enum NpcConversationStatus { Active, Closed }
public sealed record NpcIntent(Guid OperationId, Guid ConversationId, long ExpectedStepId, NpcAction Action,
    int Choice, long Number, string Text, Guid ItemInstanceId, int Quantity, long MesosAmount,
    long ExpectedInventoryRevision, long ExpectedStorageRevision);
public sealed record NpcHistoryEntry(string NodeKey, NpcAction Action, int Choice, long Number, string Text);
public sealed record NpcConversation(Guid ConversationId, int NpcId, string ScriptSha, string ScriptVersion,
    string ContentHash, string NodeKey, long StepId, NpcConversationStatus State,
    NpcHistoryEntry[] History, long ExpiresAt);
public sealed record NpcAppearance(int Skin, int Face, int Hair, int Gender, long Revision);
public sealed record QuestKillCount(int MobId, int Count);
public sealed record NpcQuestDefinition(int QuestId, int MinimumLevel, QuestKillCount[] RequiredKills,
    string EvidenceStatus, string[] Missing, string? Name = null, NpcCollectionGoal? Collection = null);
public sealed record NpcCollectionGoal(int NpcId, int ItemId, int Quantity, int RewardItemId, int RewardQuantity);
public sealed record NpcCraftMaterial(int ItemId, int Quantity);
public sealed record NpcCraftRecipe(int Group, int Index, int ItemId, int OutputQuantity, long Price,
    NpcCraftMaterial[] Materials, int MinimumQuantity, int MaximumQuantity, string EvidenceStatus);
public sealed record NpcQuestState(int QuestId, int Status, string Record, long Generation,
    long CompletedAt, QuestKillCount[] Kills);
public sealed record NpcQuestSnapshot(long Revision, NpcQuestState[] Quests);
public sealed record NpcCharacterState(CharacterBaseStats BaseStats, CharacterVitals Vitals,
    InventorySnapshot Inventory, long Mesos, NpcAppearance Appearance, NpcQuestSnapshot Quests,
    AbilitySnapshot? Abilities = null, NpcSocialContext? Social = null, NpcGuildContext? Guild = null,
    int MapId = 0, int PositionX = 0, int PositionY = 0, NpcPetContext? Pet = null,
    NpcMapPopulation[]? MapPopulation = null, NpcTrainingPartyContext? TrainingParty = null);
public sealed record NpcStorageSnapshot(Guid AccountId, long Revision, int Capacity, long Mesos, InventoryItem[] Items);
public sealed record NpcWarp(int MapId, int X, int Y, string? PortalName = null);
public sealed record NpcQuestChange(int QuestId, NpcQuestState State);
public sealed record NpcEffectPlan(NpcConversation NextConversation, NpcCharacterState Character,
    NpcStorageSnapshot? Storage, NpcWarp? Warp, NpcQuestChange[] QuestChanges, string Code, bool Accepted,
    NpcGuildMutation? GuildMutation = null, NpcPetMutation? PetMutation = null, NpcTimedWarpPlan? TimedWarp = null);
public sealed record NpcMarkupNode(string Kind, string Text = "", int Value = 0);
public sealed record NpcChoice(int Id, string Label, int Value = 0);
public sealed record NpcShopEntry(int ItemId, long Price, decimal? UnitPrice = null);
public sealed record NpcView(string Title, NpcMarkupNode[] Markup, NpcAction[] AllowedActions,
    NpcChoice[] Choices, long MinNumber, long MaxNumber, int MaxTextBytes,
    NpcShopEntry[] ShopEntries, NpcStorageSnapshot? Storage, NpcQuestSnapshot Quests, bool CanBack);
public sealed record NpcDefinition(int NpcId, string SourcePath, string SourceSha256, string Kind,
    string[] Apis, NpcShopEntry[] Shop, NpcDialogueGraph? Dialogue = null, NpcTaxiProgram? Taxi = null,
    NpcRepairProgram? Repair = null)
{
    public bool NeedsStorage => Kind == "storage";
    public bool NeedsPet => Kind == "pet-training";
    public bool NeedsSocial => Kind is "guild" or "training" or "training-partial" or "training-timed" || Dialogue?.Nodes.Any(node => node.Assets is { BuddyCapacityDelta: not 0 } || HasBuddyPredicate(node.Predicate)) == true;
    private static bool HasBuddyPredicate(NpcDialoguePredicate? value) => value is not null &&
        (value.Kind == "buddy-capacity" || value.Children?.Any(HasBuddyPredicate) == true);
}
public sealed record NpcDialogueGraph(string Start, NpcDialogueNode[] Nodes);
public sealed record NpcDialogueNode(string Key, string Text, string Kind, string? Next,
    NpcDialogueChoice[] Choices, bool CanBack = false, int MapId = 0, bool CanNext = true,
    NpcDialogueStyle? Style = null, NpcDialoguePredicate? Predicate = null, string? True = null, string? False = null,
    NpcDialogueAssets? Assets = null, NpcDialogueGrant? Grant = null, NpcDialogueExchange? Exchange = null,
    string? PortalName = null, int? WarpPortalId = null);
public sealed record NpcDialogueChoice(int Id, string Label, string? Next);
public sealed record NpcDialogueStyle(int CouponId, string Field, int Value, string? Success, string? Failure,
    string Transform = "fixed", int[]? RandomValues = null);
public sealed record NpcDialoguePredicate(string Kind, string Comparison = "equal", long Value = 0,
    int SubjectId = 0, NpcDialoguePredicate[]? Children = null, string Text = "");
public sealed record NpcSocialContext(int BuddyCapacity = 20, long Revision = 0);
public sealed record NpcDialogueAssets(long MesosDelta, NpcDialogueItemChange[] Items, int BuddyCapacityDelta = 0,
    long Experience = 0, int[]? QuestCompletions = null, int[]? RemoveAllItemIds = null);
public sealed record NpcDialogueItemChange(int ItemId, int Quantity);
public sealed record NpcDialogueGrant(int ItemId, int Quantity, string? Success, string? Failure, bool Consume = false);
public sealed record NpcDialogueExchange(NpcDialogueItemChange[] Costs, NpcDialogueItemChange[] Rewards,
    long MesosCost, int[] TicketIds, int PrimaryTicketMapId, string? Success, string? Failure);
public sealed record NpcTaxiProgram(int[] Destinations, int[] Prices, int BeginnerPricePercent,
    string Intro, string Menu, string Confirmation, string MissingMesos, string Declined);
public sealed record NpcOpenResult(NpcConversation Conversation, NpcView View,
    NpcCharacterState? Character = null, NpcWarp? Warp = null);
public sealed class NpcException(string code) : Exception(code)
{
    public string Code { get; } = code;
}
