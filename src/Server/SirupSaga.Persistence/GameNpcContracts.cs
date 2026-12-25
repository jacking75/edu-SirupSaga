using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record NpcOpenSemantic(Guid OperationId, int ActorSlot, int ActorGeneration);
public sealed record NpcConversationBinding(string CharacterId, CombatLocation Location, int ActorSlot,
    int ActorGeneration, long SessionGeneration, long OwnerEpoch, long BaselineId);
public sealed record NpcCharacterSnapshot(AssetCharacterSnapshot Assets, NpcAppearance Appearance,
    NpcQuestSnapshot Quests, NpcSocialContext? Social = null);
public sealed record NpcConversationSnapshot(NpcConversation Conversation, NpcConversationBinding Binding,
    NpcView View, NpcCharacterSnapshot Character, NpcStorageSnapshot? Storage);
public sealed record NpcOpenCommand(NpcOpenSemantic Intent, CombatOwner Owner, CombatLocation Location,
    long SessionGeneration, int NpcId, CharacterVitals CurrentVitals, long ExpectedStatsRevision,
    string ContentHash, long BaselineId, int PlayerX = 0, int PlayerY = 0);
public sealed record NpcOperationCommand(NpcIntent Intent, CombatOwner Owner, CombatLocation Location,
    long SessionGeneration, CharacterVitals CurrentVitals, long ExpectedStatsRevision, Guid RandomSeed, long BaselineId,
    int PlayerX = 0, int PlayerY = 0);
public sealed record NpcOperationReceipt(Guid OperationId, bool Accepted, string Code, string RequestHash,
    NpcConversationSnapshot Snapshot, NpcWarp? Warp = null);
public sealed record NpcOperationQuery(CombatOwner Owner, CombatLocation Location, long SessionGeneration, long BaselineId,
    NpcOpenSemantic? OpenIntent = null, NpcIntent? Intent = null);
public sealed record NpcQueryResult(string Status, NpcOperationReceipt? Receipt,
    NpcCharacterSnapshot Character, NpcConversationSnapshot? Snapshot);
public sealed record NpcConversationRequest(CombatOwner Owner, CombatLocation Location,
    long SessionGeneration, Guid ConversationId, long BaselineId);
// Internal automatic close only. ExpectedStepId is the captured minimum step;
// a pending effect may advance the same opening binding before close executes.
// Client Cancel continues to require an exact current step in NpcIntent.
public sealed record NpcCloseCommand(CombatOwner Owner, CombatLocation Location, long SessionGeneration,
    long BaselineId, Guid ConversationId, long ExpectedStepId);
