using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript,WirePacket(59,true)]
public partial class TransferUse
{
    public Guid TransferId{get;set;}
    [WireRange(1,int.MaxValue)] public int TargetChannelId{get;set;}
    [WireRange(0,int.MaxValue)] public int TargetMapId{get;set;}
    public string PortalId{get;set;}="";
    [WireRange(1,int.MaxValue)] public int MapId{get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(60,false)]
public partial class TransferResult
{
    public Guid TransferId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public string State{get;set;}="";
    public int WorldId{get;set;}
    public int ChannelId{get;set;}
    public int MapId{get;set;}
    public Guid InstanceId{get;set;}
    public Guid AdmissionId{get;set;}
    public long OwnerEpoch{get;set;}
    public long RouteEpoch{get;set;}
    public long BaselineId{get;set;}
    public long SessionGeneration{get;set;}
}
// 내부 인증된 Gateway→target node 전용이며 외부 WS 허용 목록에는 넣지 않는다.
[MemoryPackable,GenerateTypeScript,WirePacket(61,true)]
public partial class TransferAttach
{
    public Guid TransferId{get;set;}
}
