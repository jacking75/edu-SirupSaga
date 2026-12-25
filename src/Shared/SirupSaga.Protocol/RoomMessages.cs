using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript]
public partial class RoomIntent
{
    public Guid OperationId{get;set;}
    [WireRange(0,21)] public int Action{get;set;}
    public Guid RoomId{get;set;}
    [WireRange(0,long.MaxValue)] public long Generation{get;set;}
    [WireRange(0,long.MaxValue)] public long ExpectedRevision{get;set;}
    [WireRange(0,1)] public int Kind{get;set;}
    [WireRange(0,7)] public int BoardType{get;set;}
    public string Title{get;set;}="";
    public string Password{get;set;}="";
    public Guid TargetId{get;set;}
    public string TargetName{get;set;}="";
    public int X{get;set;}
    public int Y{get;set;}
    public int Card{get;set;}
    public bool Accept{get;set;}
    public string Text{get;set;}="";
}
[MemoryPackable,GenerateTypeScript,WirePacket(72,true)]
public partial class RoomUse
{
    public RoomIntent Intent{get;set;}=new();
    public bool ReadOnly{get;set;}
    public bool RequestFull{get;set;}
    [WireRange(1,int.MaxValue)] public int MapId{get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class RoomSeatView
{
    public Guid CharacterId{get;set;}
    public string Name{get;set;}="";
    public bool Ready{get;set;}
    public bool ExitRequested{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class MiniGameRow{ public int[] Cells{get;set;}=[]; }
[MemoryPackable,GenerateTypeScript]
public partial class RoomChatView
{
    public Guid MessageId{get;set;}
    public Guid CharacterId{get;set;}
    public string Name{get;set;}="";
    public string Text{get;set;}="";
}
[MemoryPackable,GenerateTypeScript]
public partial class RoomInvitationView
{
    public Guid RoomId{get;set;}
    public long Generation{get;set;}
    public Guid FromId{get;set;}
    public string FromName{get;set;}="";
    public string Title{get;set;}="";
}
[MemoryPackable,GenerateTypeScript]
public partial class MiniGameRoomView
{
    public Guid RoomId{get;set;}
    public long Generation{get;set;}
    public long Revision{get;set;}
    public int Kind{get;set;}
    public int BoardType{get;set;}
    public string Title{get;set;}="";
    public bool HasPassword{get;set;}
    public RoomSeatView[] Players{get;set;}=[];
    public Guid[] Observers{get;set;}=[];
    public bool Active{get;set;}
    public int Turn{get;set;}
    public int Winner{get;set;}
    public bool Draw{get;set;}
    public int TieRequester{get;set;}
    public int UndoRequester{get;set;}
    public MiniGameRow[] Board{get;set;}=[];
    public int[] Cards{get;set;}=[];
    public int[] Matched{get;set;}=[];
    public int FirstCard{get;set;}
    public int[] Scores{get;set;}=[];
    public RoomChatView[] Chats{get;set;}=[];
}
[MemoryPackable,GenerateTypeScript,WirePacket(73,false)]
public partial class RoomFull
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
    public MiniGameRoomView[] Rooms{get;set;}=[];
    public RoomInvitationView[] Invitations{get;set;}=[];
    public int Wins{get;set;}
    public int Losses{get;set;}
    public int Draws{get;set;}
    public int Rating{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(74,false)]
public partial class RoomResult
{
    public Guid OperationId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public Guid RoomId{get;set;}
    public long Generation{get;set;}
    public long Revision{get;set;}
    public bool Replayed{get;set;}
    public long BaselineId{get;set;}
    public long SessionGeneration{get;set;}
    public long OwnerEpoch{get;set;}
}
