using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript]
public partial class CommunityIntent
{
    public Guid OperationId{get;set;}
    [WireRange(0,8)] public int Action{get;set;}
    public Guid WindowId{get;set;}
    public long ExpectedRevision{get;set;}
    public Guid TargetId{get;set;}
    public string TargetName{get;set;}="";
    public string Text{get;set;}="";
}
[MemoryPackable,GenerateTypeScript,WirePacket(75,true)]
public partial class CommunityUse
{
    public CommunityIntent Intent{get;set;}=new();
    public bool ReadOnly{get;set;}
    public bool RequestFull{get;set;}
    [WireRange(1,int.MaxValue)] public int MapId{get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class CommunicationMemberView
{
    public Guid CharacterId{get;set;}
    public string Name{get;set;}="";
    public int ChannelId{get;set;}
    public int Skin{get;set;}
    public int Face{get;set;}
    public int Hair{get;set;}
    public int Gender{get;set;}
    public int[] EquipmentIds{get;set;}=[];
}
[MemoryPackable,GenerateTypeScript]
public partial class CommunicationWindowView
{
    public Guid WindowId{get;set;}
    public long Revision{get;set;}
    public CommunicationMemberView[] Members{get;set;}=[];
    public Guid[] Invitees{get;set;}=[];
    public RoomChatView[] Chats{get;set;}=[];
}
[MemoryPackable,GenerateTypeScript]
public partial class FameView
{
    public Guid CharacterId{get;set;}
    public string Name{get;set;}="";
    public int Fame{get;set;}
    public long Revision{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(76,false)]
public partial class CommunityFull
{
    public int WorldId{get;set;}
    public int ChannelId{get;set;}
    public int MapId{get;set;}
    public Guid InstanceId{get;set;}
    public Guid CharacterId{get;set;}
    public long BaselineId{get;set;}
    public long SessionGeneration{get;set;}
    public long OwnerEpoch{get;set;}
    public long Revision{get;set;}
    public Guid LastOperationId{get;set;}
    public CommunicationWindowView[] Windows{get;set;}=[];
    public RoomInvitationView[] Invitations{get;set;}=[];
    public FameView[] Fame{get;set;}=[];
}
[MemoryPackable,GenerateTypeScript,WirePacket(77,false)]
public partial class CommunityResult
{
    public Guid OperationId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public Guid WindowId{get;set;}
    public long Revision{get;set;}
    public int Fame{get;set;}
    public bool Replayed{get;set;}
    public long BaselineId{get;set;}
    public long SessionGeneration{get;set;}
    public long OwnerEpoch{get;set;}
}
