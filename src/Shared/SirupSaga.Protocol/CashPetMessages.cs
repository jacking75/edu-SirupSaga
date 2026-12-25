using MemoryPack;
namespace SirupSaga.Protocol;
[MemoryPackable,GenerateTypeScript,WirePacket(69,true)]
public partial class CashPetUse
{
    public Guid OperationId{get;set;}
    public bool Query{get;set;}
    [WireRange(0,13)]public int Action{get;set;}
    [WireRange(0,long.MaxValue)]public long AccountRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long PetRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long InventoryRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long TeleportRevision{get;set;}
    public string ProductVersion{get;set;}="";
    [WireRange(0,int.MaxValue)]public int Sn{get;set;}
    [WireRange(0,1)]public int Currency{get;set;}
    public Guid InstanceId{get;set;}
    public string Text{get;set;}="";
    [WireRange(0,int.MaxValue)]public int Value{get;set;}
    [WireRange(0,int.MaxValue)]public int TargetValue{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class CashProductView
{
    public int Sn{get;set;}
    public int ItemId{get;set;}
    public string Name{get;set;}="";
    public int Price{get;set;}
    public int Count{get;set;}
    public int PeriodDays{get;set;}
    public int[] PackageItems{get;set;}=[];
}
[MemoryPackable,GenerateTypeScript]
public partial class CashLockerView
{
    public Guid InstanceId{get;set;}
    public int Sn{get;set;}
    public int ItemId{get;set;}
    public int Quantity{get;set;}
    public long ExpiresAt{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class PetActorView
{
    public Guid OwnerCharacterId{get;set;}
    [WireRange(0,int.MaxValue)]public int OwnerSlot{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerGeneration{get;set;}
    public Guid InstanceId{get;set;}
    [WireRange(1,long.MaxValue)]public long Generation{get;set;}
    public string Name{get;set;}="";
    public int ItemId{get;set;}
    public int Level{get;set;}
    public int Closeness{get;set;}
    public int Fullness{get;set;}
    public long ExpiresAt{get;set;}
    [WireRange(-32768,32768)]public int X{get;set;}
    [WireRange(-32768,32768)]public int Y{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(70,false)]
public partial class CashPetFull
{
    [WireRange(0,long.MaxValue)]public long TeleportRevision{get;set;}
    public int[] RegularTeleportMaps{get;set;}=[];
    public int[] VipTeleportMaps{get;set;}=[];
    public string ProductVersion{get;set;}="";
    public CashProductView[] Products{get;set;}=[];
    public CashLockerView[] Locker{get;set;}=[];
    public PetActorView[] Pets{get;set;}=[];
    public CashEffectView[] Effects{get;set;}=[];
    public Guid EquippedPetId{get;set;}
    [WireRange(0,long.MaxValue)]public long AccountRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long PetRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long InventoryRevision{get;set;}
    [WireRange(0,long.MaxValue)]public long Nx{get;set;}
    [WireRange(0,long.MaxValue)]public long SyrupPoints{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    public Guid InstanceId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
    [WireRange(0,long.MaxValue)]public long ServerTick{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class CashEffectView
{
    public Guid OperationId{get;set;}
    public int ItemId{get;set;}
    public string Text{get;set;}="";
    public string SourceName{get;set;}="";
    public long ExpiresAt{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(71,false)]
public partial class CashPetResult
{
    public Guid OperationId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public string Status{get;set;}="";
    public int EffectItemId{get;set;}
    public string EffectText{get;set;}="";
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
    [WireRange(0,long.MaxValue)]public long ServerTick{get;set;}
}
