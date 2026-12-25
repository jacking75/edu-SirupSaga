using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable, GenerateTypeScript]
public partial class InventoryIntent
{
    public Guid OperationId { get; set; }
    [WireRange(0, long.MaxValue)] public long ExpectedRevision { get; set; }
    [WireRange(0, 6)] public int Action { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(-20, 255)] public int TargetSlot { get; set; }
    [WireRange(0, 32767)] public int Quantity { get; set; }
    public Guid TargetInstanceId { get; set; }
    [WireRange(0, long.MaxValue)] public long MesosAmount { get; set; }
}
[MemoryPackable, GenerateTypeScript]
public partial class ItemStatsView
{
    [WireRange(0, 32767)] public int Strength { get; set; }
    [WireRange(0, 32767)] public int Dexterity { get; set; }
    [WireRange(0, 32767)] public int Intelligence { get; set; }
    [WireRange(0, 32767)] public int Luck { get; set; }
    [WireRange(0, 32767)] public int MaxHp { get; set; }
    [WireRange(0, 32767)] public int MaxMp { get; set; }
    [WireRange(0, 32767)] public int WeaponAttack { get; set; }
    [WireRange(0, 32767)] public int MagicAttack { get; set; }
    [WireRange(0, 32767)] public int PhysicalDefense { get; set; }
    [WireRange(0, 32767)] public int MagicDefense { get; set; }
    [WireRange(0, 32767)] public int Accuracy { get; set; }
    [WireRange(0, 32767)] public int Avoidability { get; set; }
    [WireRange(0, 32767)] public int Hands { get; set; }
    [WireRange(0, 32767)] public int Speed { get; set; }
    [WireRange(0, 32767)] public int Jump { get; set; }
}
[MemoryPackable, GenerateTypeScript]
public partial class InventoryCapacityView
{
    [WireRange(1, 255)] public int Equipment { get; set; } = 24;
    [WireRange(1, 255)] public int Use { get; set; } = 24;
    [WireRange(1, 255)] public int Setup { get; set; } = 24;
    [WireRange(1, 255)] public int Etc { get; set; } = 24;
    [WireRange(1, 255)] public int Cash { get; set; } = 24;
}
[MemoryPackable, GenerateTypeScript]
public partial class InventoryItemView
{
    public Guid InstanceId { get; set; }
    [WireRange(1, int.MaxValue)] public int ItemId { get; set; }
    [WireRange(1, 5)] public int Category { get; set; }
    [WireRange(-20, 255)] public int Slot { get; set; }
    [WireRange(1, 32767)] public int Quantity { get; set; }
    [WireRange(0, 32767)] public int Flags { get; set; }
    [WireRange(0, long.MaxValue)] public long ExpiresAt { get; set; }
    [WireRange(0, 255)] public int UpgradeSlots { get; set; }
    [WireRange(0, 255)] public int ScrollLevel { get; set; }
    public ItemStatsView Stats { get; set; } = new();
}
[MemoryPackable, GenerateTypeScript]
public partial class ActorEquipment
{
    [WireRange(-20, -1)] public int Slot { get; set; }
    [WireRange(1, int.MaxValue)] public int ItemId { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(27, true)]
public partial class InventoryUse
{
    public InventoryIntent Intent { get; set; } = new();
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(28, false)]
public partial class InventoryResult
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; }
    [WireRange(0, 6)] public int Action { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public string Status { get; set; } = "";
    [WireRange(0, long.MaxValue)] public long InventoryRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long StatsRevision { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(29, false)]
public partial class InventoryFull
{
    [WireRange(0, long.MaxValue)] public long SkillRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long EffectRevision { get; set; }
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; }
    public Guid SnapshotId { get; set; }
    [WireRange(0, 10)] public int ChunkIndex { get; set; }
    [WireRange(1, 11)] public int ChunkCount { get; set; }
    [WireRange(0, 1310)] public int TotalItems { get; set; }
    [WireRange(0, long.MaxValue)] public long Revision { get; set; }
    public InventoryCapacityView Capacity { get; set; } = new();
    public GrowthState Stats { get; set; } = new();
    public InventoryItemView[] Items { get; set; } = [];
}
[MemoryPackable, GenerateTypeScript, WirePacket(30, false)]
public partial class InventoryDelta
{
    [WireRange(0, long.MaxValue)] public long SkillRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long EffectRevision { get; set; }
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; }
    [WireRange(0, long.MaxValue)] public long FromRevision { get; set; }
    [WireRange(1, long.MaxValue)] public long ToRevision { get; set; }
    public InventoryCapacityView Capacity { get; set; } = new();
    public GrowthState Stats { get; set; } = new();
    public InventoryItemView[] Upserts { get; set; } = [];
    public Guid[] Removes { get; set; } = [];
}
[MemoryPackable, GenerateTypeScript, WirePacket(31, true)]
public partial class InventoryQuery
{
    public InventoryIntent Intent { get; set; } = new();
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(32, true)]
public partial class InventoryRequest
{
    [WireRange(0, long.MaxValue)] public long Revision { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(33, true)]
public partial class PickupQuery
{
    public Guid OperationId { get; set; }
    public Guid DropId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}
