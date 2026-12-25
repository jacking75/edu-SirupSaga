using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record CombatOwner(string CharacterId, string AdmissionId, string NodeId, long OwnerEpoch);
public sealed record CombatLocation(int WorldId, int ChannelId, int MapId, Guid InstanceId);
public sealed record CombatParticipant(CombatOwner Owner, long Experience, int CurrentHp, int CurrentMp, long ExpectedStatsRevision);
public sealed record CombatDropGrant(Guid DropId, string OwnerCharacterId, int ItemId, bool IsMesos, long Quantity, int X, int Y, int LifetimeMs = 60_000, int OwnerLifetimeMs = 30_000);
public sealed record PartyRewardFence(Guid PartyId, long MembershipRevision, Guid[] CharacterIds);
public sealed record KillRewardCommand(Guid KillRewardId, Guid AttackId, CombatLocation Location, int MobId,
    CombatParticipant[] Participants, CombatDropGrant[] Drops, PartyRewardFence? Party = null, WorldRewardRates? Rates = null,Guid AdminSpawnId=default,Guid SackSpawnId=default);
public sealed record CombatCharacter(string CharacterId, CharacterState State, CombatStats Stats, long StatsRevision, InventorySnapshot? Inventory = null, AbilitySnapshot? Abilities = null);
public sealed record CombatDrop(Guid DropId, Guid KillRewardId, string OwnerCharacterId, CombatLocation Location,
    int ItemId, bool IsMesos, long Quantity, int X, int Y, long OwnerUntil, long ExpiresAt, string? PickedBy, InventoryItem? Item = null);
public sealed record QuestRewardUpdate(string CharacterId, NpcQuestSnapshot Quests);
public sealed record KillRewardReceipt(Guid KillRewardId, Guid AttackId, CombatCharacter[] Characters, CombatDrop[] Drops, QuestRewardUpdate[]? QuestUpdates = null);
public sealed record PetPickupProof(Guid InstanceId,long Generation);
public sealed record DropPickupCommand(Guid OperationId, Guid DropId, CombatOwner Owner, CombatLocation Location, int X, int Y,
    int CurrentHp, int CurrentMp, long ExpectedStatsRevision,PetPickupProof? Pet=null);
public sealed record DropPickupReceipt(Guid OperationId, Guid DropId, CombatCharacter Character, int ItemId, bool IsMesos, long Quantity, long ItemBalance);
public sealed record ReviveCombatCommand(Guid IntentId, CombatOwner Owner, CombatLocation Location, long ExpectedStatsRevision,
    int CurrentHp, int CurrentMp, int ReturnMapId, int X, int Y);
public sealed record ReviveCombatReceipt(Guid IntentId, CombatCharacter Character);
public sealed record DeathCombatCommand(Guid DeathId, CombatOwner Owner, CombatLocation Location, int CurrentHp, int CurrentMp, long ExpectedStatsRevision);
public sealed record DeathCombatReceipt(Guid DeathId, CombatCharacter Character, long LostExperience);
