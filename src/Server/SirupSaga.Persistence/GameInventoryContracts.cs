using SirupSaga.Content;

namespace SirupSaga.Persistence;

/// <summary>State의 성장 수치는 기본치이며 EffectiveStats는 현재 장착 목록의 합계다.</summary>
public sealed record AssetCharacterSnapshot(CharacterState BaseState, CombatStats EffectiveStats, InventorySnapshot Inventory, AbilitySnapshot? Abilities = null);
public sealed record InventorySemantic(Guid OperationId, long ExpectedRevision, InventoryAction Action, Guid InstanceId,
    int TargetSlot, int Quantity, Guid TargetInstanceId, long MesosAmount);
public sealed record InventoryOperationCommand(InventorySemantic Intent, CombatOwner Owner, CombatLocation Location,
    CharacterVitals CurrentVitals, long ExpectedStatsRevision, Guid RandomSeed, int X, int Y,
    MapLeaseFence? SackMapFence = null, int SackLiveMobCount = 0);
public sealed record InventoryOperationReceipt(Guid OperationId, InventoryAction Action, bool Accepted, string Code,
    string RequestHash, AssetCharacterSnapshot Character, CombatDrop? Drop = null,
    SackSpawnReceipt? Sack = null, bool Replayed = false);
public sealed record InventoryOperationQuery(InventorySemantic Intent, CombatOwner Owner, CombatLocation Location);
public sealed record InventoryQueryResult(string Status, InventoryOperationReceipt? Receipt, AssetCharacterSnapshot Character);
public sealed record InventoryExpireCommand(CombatOwner Owner, CombatLocation Location, CharacterVitals CurrentVitals, long ExpectedStatsRevision);
public sealed record PickupOperationQuery(Guid OperationId, Guid DropId, CombatOwner Owner, CombatLocation Location);
public sealed record PickupQueryResult(string Status, DropPickupReceipt? Receipt, AssetCharacterSnapshot Character);
