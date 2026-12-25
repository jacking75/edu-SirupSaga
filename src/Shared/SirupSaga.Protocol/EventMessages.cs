using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript]
public partial class EventIntent
{
    public Guid OperationId{get;set;}
    [WireRange(0,8)]public int Action{get;set;}
    [WireRange(0,3)]public int Kind{get;set;}
    public Guid EventId{get;set;}
    [WireRange(0,long.MaxValue)]public long InstanceGeneration{get;set;}
    [WireRange(0,long.MaxValue)]public long StageRevision{get;set;}
    [WireRange(0,int.MaxValue)]public int ActorSlot{get;set;}
    [WireRange(0,int.MaxValue)]public int ActorGeneration{get;set;}
    [WireRange(0,int.MaxValue)]public int Answer{get;set;}
    public Guid DropId{get;set;}
    [WireRange(0,int.MaxValue)]public int ItemId{get;set;}
    [WireRange(0,32767)]public int Quantity{get;set;}
    public string RouteId{get;set;}="";
}
[MemoryPackable,GenerateTypeScript,WirePacket(62,true)]
public partial class EventUse
{
    public EventIntent Intent{get;set;}=new();
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(63,true)]
public partial class EventRequest
{
    public Guid PendingOperationId{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class EventParticipantView
{
    public Guid CharacterId{get;set;}
    public string Name{get;set;}="";
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    public bool Present{get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class EventReactorView
{
    [WireRange(1,int.MaxValue)]public int Slot{get;set;}
    [WireRange(1,int.MaxValue)]public int ActorGeneration{get;set;}
    [WireRange(1,int.MaxValue)]public int TemplateId{get;set;}
    [WireRange(0,255)]public int State{get;set;}
    [WireRange(1,long.MaxValue)]public long Revision{get;set;}
    public bool Retired{get;set;}
    public int X{get;set;}
    public int Y{get;set;}
    [WireRange(0,int.MaxValue)]public int RequiredItemId{get;set;}
    [WireRange(0,32767)]public int RequiredQuantity{get;set;}
    [WireRange(1,4096)]public int InteractionRange{get;set;}=96;
}
[MemoryPackable,GenerateTypeScript]
public partial class EventBoatView
{
    public string RouteId{get;set;}="";
    public string State{get;set;}="";
    [WireRange(0,long.MaxValue)]public long CycleId{get;set;}
    [WireRange(0,long.MaxValue)]public long NextDeparture{get;set;}
    public bool BoardingAllowed{get;set;}
    public bool Invasion{get;set;}
    [WireRange(0,int.MaxValue)]public int TicketId{get;set;}
    [WireRange(0,long.MaxValue)]public long TicketPrice{get;set;}
    [WireRange(0,int.MaxValue)]public int BoardingNpcSlot{get;set;}
    [WireRange(0,int.MaxValue)]public int BoardingNpcGeneration{get;set;}
    [WireRange(0,int.MaxValue)]public int TicketNpcSlot{get;set;}
    [WireRange(0,int.MaxValue)]public int TicketNpcGeneration{get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(64,false)]
public partial class EventFull
{
    public Guid LastOperationId{get;set;}
    [WireRange(1,int.MaxValue)]public int WorldId{get;set;}
    [WireRange(1,int.MaxValue)]public int ChannelId{get;set;}
    [WireRange(1,int.MaxValue)]public int MapId{get;set;}
    public Guid InstanceId{get;set;}
    [WireRange(1,long.MaxValue)]public long BaselineId{get;set;}
    [WireRange(1,long.MaxValue)]public long OwnerEpoch{get;set;}
    [WireRange(1,long.MaxValue)]public long SessionGeneration{get;set;}
    public Guid EventId{get;set;}
    [WireRange(0,long.MaxValue)]public long InstanceGeneration{get;set;}
    [WireRange(0,long.MaxValue)]public long StageRevision{get;set;}
    [WireRange(0,3)]public int Kind{get;set;}
    public string Status{get;set;}="";
    [WireRange(0,long.MaxValue)]public long Deadline{get;set;}
    [WireRange(0,long.MaxValue)]public long TimerToken{get;set;}
    public Guid LeaderCharacterId{get;set;}
    public int[] ClearedMaps{get;set;}=[];
    public string Question{get;set;}="";
    public bool QuestionCompleted{get;set;}
    public EventParticipantView[] Participants{get;set;}=[];
    public EventReactorView[] Reactors{get;set;}=[];
    public EventBoatView[] Boats{get;set;}=[];
}
[MemoryPackable,GenerateTypeScript,WirePacket(65,false)]
public partial class EventResult
{
    public Guid OperationId{get;set;}
    public bool Accepted{get;set;}
    public string Code{get;set;}="";
    public Guid EventId{get;set;}
    [WireRange(0,long.MaxValue)]public long InstanceGeneration{get;set;}
    [WireRange(0,long.MaxValue)]public long StageRevision{get;set;}
}
