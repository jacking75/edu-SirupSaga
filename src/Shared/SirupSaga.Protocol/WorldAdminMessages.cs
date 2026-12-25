using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript]
public partial class WorldAdminIntent
{
    public Guid OperationId{get;set;}
    public string Name{get;set;}="";
    public string Arguments{get;set;}="";
    public Guid TargetId{get;set;}
    public string TargetName{get;set;}="";
    public long ExpectedSettingsVersion{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(78,true)]
public partial class WorldAdminUse
{
    public WorldAdminIntent Intent{get;set;}=new();
    public bool ReadOnly{get;set;}
    public bool RequestFull{get;set;}
    [WireRange(1,int.MaxValue)] public int MapId{get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class WorldNoticeView
{
    public Guid NoticeId{get;set;}
    public int ChannelId{get;set;}
    public string Kind{get;set;}="";
    public string Text{get;set;}="";
    public long CreatedAt{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class SanctionView
{
    public Guid SanctionId{get;set;}
    public Guid CharacterId{get;set;}
    public string Name{get;set;}="";
    public string Reason{get;set;}="";
    public long StartedAt{get;set;}
    public long ExpiresAt{get;set;}
    public long RevokedAt{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(79,false)]
public partial class WorldAdminFull
{
    public int WorldId{get;set;}
    public int ChannelId{get;set;}
    public int MapId{get;set;}
    public Guid InstanceId{get;set;}
    public Guid CharacterId{get;set;}
    public long BaselineId{get;set;}
    public long SessionGeneration{get;set;}
    public long OwnerEpoch{get;set;}
    public long SettingsVersion{get;set;}
    public int ExpPermille{get;set;}
    public int DropPermille{get;set;}
    public int MesosPermille{get;set;}
    public string Message{get;set;}="";
    public int Ribbon{get;set;}
    public bool Authorized{get;set;}
    public string[] Commands{get;set;}=[];
    public WorldNoticeView[] Notices{get;set;}=[];
    public SanctionView[] Sanctions{get;set;}=[];
    public Guid LastOperationId{get;set;}
    public WorldAdminMapView Map{get;set;}=new();
}
[MemoryPackable,GenerateTypeScript]
public partial class WorldAdminMapView
{
    public long Revision{get;set;}
    public string Bgm{get;set;}="";
    public bool TimerVisible{get;set;}=true;
    public string ScreenEffect{get;set;}="";
    public WorldAdminPortalView[] Portals{get;set;}=[];
    public WorldAdminPropertyView[] Properties{get;set;}=[];
}
[MemoryPackable,GenerateTypeScript]
public partial class WorldAdminPortalView
{
    public string Id{get;set;}="";
    public bool Enabled{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class WorldAdminPropertyView
{
    public string Key{get;set;}="";
    public string Value{get;set;}="";
}
[MemoryPackable,GenerateTypeScript,WirePacket(80,false)]
public partial class WorldAdminResult
{
    public Guid OperationId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public long SettingsVersion{get;set;}
    public string[] Lines{get;set;}=[];
    public bool Replayed{get;set;}
    public long BaselineId{get;set;}
    public long SessionGeneration{get;set;}
    public long OwnerEpoch{get;set;}
}
