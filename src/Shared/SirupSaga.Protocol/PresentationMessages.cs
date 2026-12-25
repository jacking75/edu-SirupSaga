using MemoryPack;

namespace SirupSaga.Protocol;

// CL03 표현용 계약이다. ActorEffectBatch와 DropEventBatch는 연출 전용이며
// 재전송·순서를 보장하지 않는다. HP는 ActorDelta, 드롭은 CombatFull, 성장은
// CombatFull.Stats가 권위다. 수신자는 baseline·map instance·actor generation이
// 현재 설치 상태와 다르면 항목을 버린다.

[MemoryPackable, GenerateTypeScript]
public partial class ActorEffectTarget
{
    [WireRange(1, int.MaxValue)] public int Slot { get; set; }
    [WireRange(1, int.MaxValue)] public int Generation { get; set; }
    // 타격 줄별 피해다. Miss이면 빈 배열이다. 서버는 줄 수를 15개로 제한한다.
    public int[] Damages { get; set; } = [];
    // Damages의 같은 위치 비트가 1이면 치명타다.
    [WireRange(0, int.MaxValue)] public int CriticalMask { get; set; }
    public bool Miss { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class ActorEffectView
{
    // 기본 공격은 AttackUse.AttackId, 스킬은 능력 operation ID다. 자기 AttackResult와 같은 ID는 중복 연출하지 않는다.
    public Guid AttackId { get; set; }
    [WireRange(1, int.MaxValue)] public int SourceSlot { get; set; }
    [WireRange(1, int.MaxValue)] public int SourceGeneration { get; set; }
    // 1 기본 공격, 2 스킬, 3 레벨업, 4 전직, 5 표정, 6 아이템 사용, 7 상한 초과 피해 합계다.
    [WireRange(1, 7)] public int Kind { get; set; }
    // 공격 자세 계열이다. 0 근접, 1 원거리다. 공격이 아닌 효과는 0이다.
    [WireRange(0, 1)] public int Stance { get; set; }
    [WireRange(-1, 1)] public int Direction { get; set; }
    [WireRange(0, int.MaxValue)] public int SkillId { get; set; }
    // 레벨업은 새 레벨, 전직은 새 직업, 표정은 1~7, 아이템 사용은 아이템 ID다. 그 외는 0이다.
    [WireRange(0, int.MaxValue)] public int Value { get; set; }
    public ActorEffectTarget[] Targets { get; set; } = [];
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(85, false)]
public partial class ActorEffectBatch
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public ActorEffectView[] Effects { get; set; } = [];
}

[MemoryPackable, GenerateTypeScript]
public partial class DropEventView
{
    public Guid DropId { get; set; }
    // 1 생성, 2 획득, 3 만료·소멸이다.
    [WireRange(1, 3)] public int Phase { get; set; }
    public int FromX { get; set; }
    public int FromY { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
    // 획득한 actor다. 생성·만료이거나 수신자에게 보이지 않으면 0/0이다.
    [WireRange(0, int.MaxValue)] public int PickerSlot { get; set; }
    [WireRange(0, int.MaxValue)] public int PickerGeneration { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(86, false)]
public partial class DropEventBatch
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public DropEventView[] Events { get; set; } = [];
}

[MemoryPackable, GenerateTypeScript, WirePacket(87, true)]
public partial class EmotionUse
{
    [WireRange(1, 7)] public int Emotion { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(88, true)]
public partial class CharacterInfoQuery
{
    public Guid QueryId { get; set; }
    [WireRange(1, int.MaxValue)] public int TargetSlot { get; set; }
    [WireRange(1, int.MaxValue)] public int TargetGeneration { get; set; }
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(89, false)]
public partial class CharacterInfoView
{
    public Guid QueryId { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(0, int.MaxValue)] public int TargetSlot { get; set; }
    [WireRange(0, int.MaxValue)] public int TargetGeneration { get; set; }
    public string Name { get; set; } = "";
    [WireRange(0, 200)] public int Level { get; set; }
    [WireRange(0, int.MaxValue)] public int Job { get; set; }
    public int Fame { get; set; }
    public string GuildName { get; set; } = "";
    public ActorEquipment[] Equipment { get; set; } = [];
}
