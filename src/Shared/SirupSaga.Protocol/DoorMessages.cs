using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript,WirePacket(66,true)]
public partial class DoorUse
{
    public Guid OperationId{get;set;}
    public Guid DoorInstanceId{get;set;}
    [WireRange(0,2)]public int Action{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class DoorView
{
    public Guid InstanceId{get;set;}
    public Guid OwnerCharacterId{get;set;}
    public bool CanUse{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(-32768,32768)]public int X{get;set;}
    [WireRange(-32768,32768)]public int Y{get;set;}
    [WireRange(1,int.MaxValue)]public int TargetMapId{get;set;}
    [WireRange(1,long.MaxValue)]public long ExpiresAt{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(67,false)]
public partial class DoorFull
{
    public DoorView[] Doors{get;set;}=[];
    [WireRange(1,int.MaxValue)]public int WorldId{get;set;}
    [WireRange(1,int.MaxValue)]public int ChannelId{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    public Guid InstanceId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
    [WireRange(0,long.MaxValue)]public long ServerTick{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(68,false)]
public partial class DoorResult
{
    public Guid OperationId{get;set;}
    public Guid DoorInstanceId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public string Status{get;set;}="";
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
    [WireRange(0,long.MaxValue)]public long ServerTick{get;set;}
}
