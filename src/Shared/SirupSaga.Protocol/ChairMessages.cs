using MemoryPack;
namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript,WirePacket(82,true)]
public partial class ChairUse
{
    public Guid OperationId{get;set;}
    [WireRange(1,2)]public int Action{get;set;}
    public Guid ItemInstanceId{get;set;}
    [WireRange(0,long.MaxValue)]public long ExpectedRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long InventoryRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long StatsRevision{get;set;}
    public bool ReadOnly{get;set;}
    public bool RequestFull{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(83,false)]
public partial class ChairResult
{
    public Guid OperationId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public string Status{get;set;}="";
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(84,false)]
public partial class ChairFull
{
    [WireRange(1,int.MaxValue)]public int WorldId{get;set;}
    [WireRange(1,int.MaxValue)]public int ChannelId{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    public Guid InstanceId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
    [WireRange(0,long.MaxValue)]public long Revision{get;set;}
    public Guid ItemInstanceId{get;set;}
    [WireRange(0,int.MaxValue)]public int ItemId{get;set;}
    [WireRange(-32768,32768)]public int X{get;set;}
    [WireRange(-32768,32768)]public int Y{get;set;}
    [WireRange(0,long.MaxValue)]public long NextHealAt{get;set;}
    [WireRange(0,long.MaxValue)]public long HealSequence{get;set;}
    [WireRange(0,long.MaxValue)]public long ServerTick{get;set;}
}
