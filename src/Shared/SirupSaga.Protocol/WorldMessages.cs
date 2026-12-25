using MemoryPack;

namespace SirupSaga.Protocol;

[AttributeUsage(AttributeTargets.Property)]
public sealed class WireRangeAttribute(long minimum, long maximum) : Attribute
{
    public long Minimum { get; } = minimum;
    public long Maximum { get; } = maximum;
}

[MemoryPackable, GenerateTypeScript]
public partial class ActorView
{
    public NpcAppearanceView? Appearance { get; set; }
    public ActorEquipment[] Equipment { get; set; } = [];
    [WireRange(1, int.MaxValue)] public int Slot { get; set; }
    [WireRange(1, int.MaxValue)] public int Generation { get; set; }
    [WireRange(1, 5)] public int Kind { get; set; }
    public string ContentId { get; set; } = "";
    public string Name { get; set; } = "";
    public int X { get; set; }
    public int Y { get; set; }
    [WireRange(1, long.MaxValue)] public long Revision { get; set; }
    [WireRange(0, int.MaxValue)] public int Hp { get; set; }
    [WireRange(0, int.MaxValue)] public int MaxHp { get; set; }
    public string Action { get; set; } = "idle";
    // 바라보는 방향이다. -1은 왼쪽, 1은 오른쪽이며 0은 의미 검사에서 쓰지 않는다.
    [WireRange(-1, 1)] public int Facing { get; set; } = -1;
}

[MemoryPackable, GenerateTypeScript, WirePacket(10, false)]
public partial class MapEnter
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, int.MaxValue)] public int SelfSlot { get; set; }
    [WireRange(1, int.MaxValue)] public int SelfGeneration { get; set; }
    public string ContentHash { get; set; } = "";
    public long ServerTick { get; set; }
    public Guid SnapshotId { get; set; }
    [WireRange(1, 64)] public int ChunkCount { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(11, false)]
public partial class SnapshotChunk
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    public Guid SnapshotId { get; set; }
    public string ContentHash { get; set; } = "";
    [WireRange(0, 63)] public int ChunkIndex { get; set; }
    [WireRange(1, 64)] public int ChunkCount { get; set; }
    public ActorView[] Actors { get; set; } = [];
}

[MemoryPackable, GenerateTypeScript, WirePacket(12, false)]
public partial class ActorSpawn
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    public ActorView Actor { get; set; } = new();
}

[MemoryPackable, GenerateTypeScript, WirePacket(13, false)]
public partial class ActorDelta
{
    public NpcAppearanceView? Appearance { get; set; }
    public ActorEquipment[] Equipment { get; set; } = [];
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, int.MaxValue)] public int Slot { get; set; }
    [WireRange(1, int.MaxValue)] public int Generation { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
    [WireRange(1, long.MaxValue)] public long FromRevision { get; set; }
    [WireRange(1, long.MaxValue)] public long ToRevision { get; set; }
    [WireRange(0, int.MaxValue)] public int Hp { get; set; }
    [WireRange(0, int.MaxValue)] public int MaxHp { get; set; }
    public string Action { get; set; } = "idle";
    [WireRange(-1, 1)] public int Facing { get; set; } = -1;
}

[MemoryPackable, GenerateTypeScript, WirePacket(81, false)]
public partial class ActorDeltaBatch
{
    public ActorDelta[] Deltas { get; set; } = [];
}

[MemoryPackable, GenerateTypeScript, WirePacket(14, false)]
public partial class ActorDespawn
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, int.MaxValue)] public int Slot { get; set; }
    [WireRange(1, int.MaxValue)] public int Generation { get; set; }
    [WireRange(1, 2)] public int Reason { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(15, true)]
public partial class BaselineRequest
{
    [WireRange(0, long.MaxValue)] public long BaselineId { get; set; }
}
