using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable, GenerateTypeScript]
public partial class NpcOpenIntent
{
    public Guid OperationId { get; set; }
    [WireRange(0, int.MaxValue)] public int ActorSlot { get; set; }
    [WireRange(1, int.MaxValue)] public int ActorGeneration { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class NpcInputIntent
{
    public Guid OperationId { get; set; }
    public Guid ConversationId { get; set; }
    [WireRange(1, long.MaxValue)] public long ExpectedStepId { get; set; }
    [WireRange(0, 18)] public int Action { get; set; }
    [WireRange(0, int.MaxValue)] public int Choice { get; set; }
    [WireRange(0, int.MaxValue)] public long Number { get; set; }
    public string Text { get; set; } = "";
    public Guid ItemInstanceId { get; set; }
    [WireRange(0, 32767)] public int Quantity { get; set; }
    [WireRange(0, int.MaxValue)] public long MesosAmount { get; set; }
    [WireRange(0, long.MaxValue)] public long ExpectedInventoryRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long ExpectedStorageRevision { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class NpcMarkupView
{
    public string Kind { get; set; } = "";
    public string Text { get; set; } = "";
    public int Value { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class NpcChoiceView
{
    [WireRange(0, int.MaxValue)] public int Id { get; set; }
    public string Label { get; set; } = "";
    public int Value { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class NpcShopEntryView
{
    [WireRange(1, int.MaxValue)] public int ItemId { get; set; }
    [WireRange(0, long.MaxValue)] public long Price { get; set; }
    public bool CanSell { get; set; }
    [WireRange(0, long.MaxValue)] public long SellPrice { get; set; }
    public bool CanRecharge { get; set; }
    [WireRange(0, long.MaxValue)] public long RechargeUnitPriceMillionths { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class NpcAppearanceView
{
    [WireRange(0, 255)] public int Skin { get; set; }
    [WireRange(1, int.MaxValue)] public int Face { get; set; }
    [WireRange(1, int.MaxValue)] public int Hair { get; set; }
    [WireRange(0, 1)] public int Gender { get; set; }
    [WireRange(0, long.MaxValue)] public long Revision { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class QuestKillView
{
    [WireRange(1, int.MaxValue)] public int MobId { get; set; }
    [WireRange(0, int.MaxValue)] public int Count { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class QuestStateView
{
    [WireRange(1, int.MaxValue)] public int QuestId { get; set; }
    [WireRange(0, 2)] public int Status { get; set; }
    public string Record { get; set; } = "";
    [WireRange(1, long.MaxValue)] public long Generation { get; set; }
    [WireRange(0, long.MaxValue)] public long CompletedAt { get; set; }
    public QuestKillView[] Kills { get; set; } = [];
}

[MemoryPackable, GenerateTypeScript]
public partial class NpcDialogView
{
    public string Title { get; set; } = "";
    public NpcMarkupView[] Markup { get; set; } = [];
    public int[] AllowedActions { get; set; } = [];
    public NpcChoiceView[] Choices { get; set; } = [];
    public long MinNumber { get; set; }
    public long MaxNumber { get; set; }
    [WireRange(0, 256)] public int MaxTextBytes { get; set; }
    public NpcShopEntryView[] ShopEntries { get; set; } = [];
    public bool CanBack { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class NpcConversationView
{
    public Guid ConversationId { get; set; }
    [WireRange(1, int.MaxValue)] public int NpcId { get; set; }
    public string ScriptSha { get; set; } = "";
    public string ScriptVersion { get; set; } = "";
    public string NodeKey { get; set; } = "";
    [WireRange(1, long.MaxValue)] public long StepId { get; set; }
    [WireRange(0, 1)] public int State { get; set; }
    [WireRange(0, long.MaxValue)] public long ExpiresAt { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(34, true)]
public partial class NpcOpen
{
    public NpcOpenIntent Intent { get; set; } = new();
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }

}

[MemoryPackable, GenerateTypeScript, WirePacket(35, true)]
public partial class NpcUse
{
    public NpcInputIntent Intent { get; set; } = new();
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }

}

[MemoryPackable, GenerateTypeScript, WirePacket(36, true)]
public partial class NpcQuery
{
    public NpcOpenIntent? OpenIntent { get; set; }
    public NpcInputIntent? Intent { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }

}

[MemoryPackable, GenerateTypeScript, WirePacket(37, true)]
public partial class NpcRequest
{
    public Guid ConversationId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }

}

[MemoryPackable, GenerateTypeScript, WirePacket(38, false)]
public partial class NpcFull
{
    [WireRange(1, int.MaxValue)] public int WorldId { get; set; }
    [WireRange(1, int.MaxValue)] public int ChannelId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; }
    public NpcConversationView? Conversation { get; set; }
    public NpcDialogView? View { get; set; }
    public NpcAppearanceView Appearance { get; set; } = new();
    [WireRange(0, long.MaxValue)] public long InventoryRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long StatsRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long QuestRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long StorageRevision { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(39, false)]
public partial class NpcResult
{
    [WireRange(1, int.MaxValue)] public int WorldId { get; set; }
    [WireRange(1, int.MaxValue)] public int ChannelId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; }
    public Guid ConversationId { get; set; }
    [WireRange(0, long.MaxValue)] public long StepId { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public string Status { get; set; } = "";
    [WireRange(0, long.MaxValue)] public long InventoryRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long StatsRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long QuestRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long AppearanceRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long StorageRevision { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(40, false)]
public partial class StorageFull
{
    [WireRange(1, int.MaxValue)] public int WorldId { get; set; }
    [WireRange(1, int.MaxValue)] public int ChannelId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; }
    public Guid SnapshotId { get; set; }
    [WireRange(0, 1)] public int ChunkIndex { get; set; }
    [WireRange(1, 2)] public int ChunkCount { get; set; }
    [WireRange(0, 255)] public int TotalItems { get; set; }
    [WireRange(0, long.MaxValue)] public long Revision { get; set; }
    [WireRange(1, 255)] public int Capacity { get; set; }
    [WireRange(0, long.MaxValue)] public long Mesos { get; set; }
    public InventoryItemView[] Items { get; set; } = [];
}

[MemoryPackable, GenerateTypeScript, WirePacket(41, false)]
public partial class QuestFull
{
    [WireRange(1, int.MaxValue)] public int WorldId { get; set; }
    [WireRange(1, int.MaxValue)] public int ChannelId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; }
    public Guid SnapshotId { get; set; }
    [WireRange(0, 1023)] public int ChunkIndex { get; set; }
    [WireRange(1, 1024)] public int ChunkCount { get; set; }
    [WireRange(0, 4096)] public int TotalQuests { get; set; }
    [WireRange(0, long.MaxValue)] public long Revision { get; set; }
    public QuestStateView[] Quests { get; set; } = [];
}
