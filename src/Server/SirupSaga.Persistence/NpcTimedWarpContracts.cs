using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record NpcTimedWarp(Guid EntryOperationId, Guid TransferId, string CharacterId,
    int WorldId, int ChannelId, int TransitMapId, long CreatedAt, long Deadline,
    NpcWarp Destination, string Status, long OwnerEpoch);
public sealed record NpcTimedWarpSnapshot(NpcTimedWarp? Warp, long ServerNow);
public sealed record NpcTimedWarpCommand(Guid EntryOperationId, CombatOwner Owner,
    CombatLocation Location, MapLeaseFence? MapOwner, CharacterVitals Vitals, long ExpectedStatsRevision);
public sealed record NpcTimedWarpExecution(NpcTimedWarp Warp, AssetCharacterSnapshot Character);
