// ProtocolTool에서 DTO/manifest/TypeScript 계약을 함께 생성한다.
using MemoryPack;
namespace SirupSaga.Protocol;

// ActorView/ActorDelta에도 Hp/MaxHp/Action을 추가한다. 체력/행동 변화는
// actor Revision을 증가시키며 동일 baseline의 Delta에 전체 세 필드를 넣는다.
[MemoryPackable, GenerateTypeScript]
public partial class GrowthState
{
    [WireRange(1, 200)] public int Level { get; set; }
    [WireRange(0, int.MaxValue)] public int Job { get; set; }
    [WireRange(0, long.MaxValue)] public long Exp { get; set; }
    [WireRange(0, long.MaxValue)] public long ExpToNext { get; set; }
    [WireRange(0, long.MaxValue)] public long Mesos { get; set; }
    [WireRange(0, 32767)] public int Hp { get; set; }
    [WireRange(0, 32767)] public int Mp { get; set; }
    [WireRange(1, 32767)] public int MaxHp { get; set; }
    [WireRange(0, 32767)] public int MaxMp { get; set; }
    [WireRange(0, int.MaxValue)] public int Ap { get; set; }
    [WireRange(0, int.MaxValue)] public int Sp { get; set; }
    [WireRange(1, 32767)] public int Strength { get; set; }
    [WireRange(1, 32767)] public int Dexterity { get; set; }
    [WireRange(1, 32767)] public int Intelligence { get; set; }
    [WireRange(1, 32767)] public int Luck { get; set; }
    [WireRange(0, long.MaxValue)] public long StatsRevision { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class WorldDropView
{
    public Guid DropId { get; set; }
    public Guid OwnerCharacterId { get; set; }
    public bool IsMesos { get; set; }
    [WireRange(0, int.MaxValue)] public int ItemId { get; set; }
    [WireRange(1, long.MaxValue)] public long Quantity { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
    [WireRange(0, long.MaxValue)] public long OwnerUntil { get; set; }
    [WireRange(1, long.MaxValue)] public long ExpiresAt { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(20, true)]
public partial class AttackUse
{
    public Guid AttackId { get; set; }
    [WireRange(1, 9_000_000_000_000)] public long AttackSequence { get; set; }
    // 0/0은 대상 없는 헛스윙이다. 한쪽만 0이면 의미 검사에서 거절한다.
    [WireRange(0, int.MaxValue)] public int TargetSlot { get; set; }
    [WireRange(0, int.MaxValue)] public int TargetGeneration { get; set; }
    [WireRange(-1, 1)] public int Direction { get; set; } // 0은 의미 검사에서 거절한다.
    [WireRange(0, 1)] public int Kind { get; set; } // 0 근접 / 1 기본 원거리다.
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(21, false)]
public partial class AttackResult
{
    public Guid AttackId { get; set; }
    [WireRange(0, 2)] public int Kind { get; set; }
    [WireRange(-1, 1)] public int Direction { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    public long ServerTick { get; set; }
    public int SourceSlot { get; set; }
    public int SourceGeneration { get; set; }
    public int TargetSlot { get; set; }
    public int TargetGeneration { get; set; }
    [WireRange(0, int.MaxValue)] public int Damage { get; set; }
    [WireRange(0, int.MaxValue)] public int TargetHp { get; set; }
    public bool Killed { get; set; }
    public Guid KillRewardId { get; set; }
    // 표시 전용 플래그다. 피해량 권위는 Damage와 TargetHp이며 Miss이면 Damage는 0이다.
    public bool Critical { get; set; }
    public bool Miss { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(22, false)]
public partial class CombatFull
{
    [WireRange(0, long.MaxValue)] public long SkillRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long EffectRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long InventoryRevision { get; set; }
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    public long ServerTick { get; set; }
    public Guid CharacterId { get; set; }
    public string ContentHash { get; set; } = "";
    public Guid OperationId { get; set; } // kill/pickup/revive 확정과 matching callback 식별자다.
    public string Reason { get; set; } = "full";
    public GrowthState Stats { get; set; } = new();
    public Guid DropSnapshotId { get; set; }
    [WireRange(0, 63)] public int DropChunkIndex { get; set; }
    [WireRange(1, 64)] public int DropChunkCount { get; set; }
    // 모든 chunk의 StatsRevision/serverTick/map/baseline/epoch/generation이
    // 일치할 때만 드롭을 원자 설치한다. 누락은 BaselineRequest로 복구한다.
    public WorldDropView[] Drops { get; set; } = [];
}

[MemoryPackable, GenerateTypeScript, WirePacket(23, true)]
public partial class DropPickup
{
    public Guid OperationId { get; set; }
    public Guid DropId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(24, false)]
public partial class PickupResult
{
    public string Status { get; set; } = "";
    public Guid OperationId { get; set; }
    public Guid DropId { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    public long ServerTick { get; set; }
    public bool IsMesos { get; set; }
    public int ItemId { get; set; }
    public long Quantity { get; set; }
    public long ItemBalance { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(25, true)]
public partial class ReviveUse
{
    public Guid IntentId { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(26, false)]
public partial class ReviveResult
{
    public Guid IntentId { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    public long ServerTick { get; set; }
}
