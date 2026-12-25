using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable, GenerateTypeScript, WirePacket(90, true)]
public partial class SyrupUse
{
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1, 2)] public int SlotId { get; set; }
    [WireRange(0, 2)] public int ExpectedActiveSlotId { get; set; }
}

[MemoryPackable, GenerateTypeScript]
public partial class SyrupSlot
{
    public int Id { get; set; }
    public int FootholdId { get; set; }
    public int X1 { get; set; }
    public int X2 { get; set; }
    public int Y { get; set; }
    public int LeftBankId { get; set; }
    public int RightBankId { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(91, false)]
public partial class SyrupView
{
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(0, long.MaxValue)] public long ServerTick { get; set; }
    public SyrupSlot[] Slots { get; set; } = [];
    [WireRange(1, 2)] public int FlowSlotId { get; set; }
    [WireRange(0, 2)] public int ActiveSlotId { get; set; }
    [WireRange(0, 2)] public int CartPhase { get; set; }
    public int CartX { get; set; }
    public int CartY { get; set; }
    public string Mode { get; set; } = "";
    public bool TutorialCompleted { get; set; }
    [WireRange(0, 2)] public int FirstRouteId { get; set; }
    [WireRange(0, 3)] public int VisitStage { get; set; }
    public bool CanRevisit { get; set; }
    [WireRange(0, 2)] public int SelectedRouteId { get; set; }
    [WireRange(0, 2)] public int ReadyCount { get; set; }
    [WireRange(0, 2)] public int MemberCount { get; set; }
    public bool SelfReady { get; set; }
    public string[] MemberNames { get; set; } = [];
    public int BugX { get; set; }
    public int BugY { get; set; }
    public bool BugBlocking { get; set; }
    [WireRange(0, 3)] public int BugMotion { get; set; }
    public bool Saving { get; set; }
    public string ResultCode { get; set; } = "";
}

[MemoryPackable, GenerateTypeScript, WirePacket(92, true)]
public partial class SyrupEpisodeUse
{
    [WireRange(1, int.MaxValue)] public int MapId { get; set; }
    [WireRange(1, long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1, long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(1, long.MaxValue)] public long SessionGeneration { get; set; }
    public string Action { get; set; } = "";
    [WireRange(0, 2)] public int RouteId { get; set; }
}
