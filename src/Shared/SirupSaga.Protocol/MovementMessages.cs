using MemoryPack;

namespace SirupSaga.Protocol;

// Coordinates and velocity use the shared physics algorithm's 1/256 pixel
// fixed units. ActorView remains a render projection in integer pixels.
[MemoryPackable, GenerateTypeScript]
public partial class PhysicsFrame
{
    public int X { get; set; }
    public int Y { get; set; }
    public int Vx { get; set; }
    public int Vy { get; set; }
    public int FootholdId { get; set; }
    public string? ClimbingId { get; set; }
    [WireRange(0, int.MaxValue)] public int DropRemaining { get; set; }
    public int DroppedFootholdId { get; set; }
    public bool JumpHeld { get; set; }
    public bool DropHeld { get; set; }
    public string Action { get; set; } = "idle";
    // fixed-6 발판 끝 유예(coyote time) 남은 substep. 예측 재실행이 서버와 같은 결과를 내려면 함께 보내야 한다.
    [WireRange(0, 8)] public int CoyoteRemaining { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(16, true)]
public partial class MoveInput
{
    [WireRange(1, 9_000_000_000_000)] public long InputSequence { get; set; }
    [WireRange(0, 9_000_000_000_000)] public long ClientTick { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(-1, 1)] public int Horizontal { get; set; }
    [WireRange(-1, 1)] public int Vertical { get; set; }
    public bool Jump { get; set; }
    public bool DropThrough { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class MovementClockOrigin
{
    [WireRange(0, 9_000_000_000_000)] public long ClientTick { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(17, false)]
public partial class MoveAck
{
    [WireRange(1, 140)] public int SpeedPercent { get; set; } = 100;
    [WireRange(1, 123)] public int JumpPercent { get; set; } = 100;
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
    [WireRange(0, 9_000_000_000_000)] public long LastAcceptedInput { get; set; }
    public string PhysicsVersion { get; set; } = "";
    public string ContentHash { get; set; } = "";
    public PhysicsFrame State { get; set; } = new();
    // 최초 입력을 실제 수락한 시점이다. 최초 수락 ACK의 게시 tick과 구분한다.
    public MovementClockOrigin? InputOrigin { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(18, true)]
public partial class PortalUse
{
    public Guid IntentId { get; set; }
    public string PortalId { get; set; } = "";
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(19, false)]
public partial class PortalResult
{
    [WireRange(1, 140)] public int SpeedPercent { get; set; } = 100;
    [WireRange(1, 123)] public int JumpPercent { get; set; } = 100;
    [WireRange(0, long.MaxValue)] public long SkillRevision { get; set; }
    [WireRange(0, long.MaxValue)] public long EffectRevision { get; set; }
    public Guid IntentId { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public PhysicsFrame State { get; set; } = new();
}
