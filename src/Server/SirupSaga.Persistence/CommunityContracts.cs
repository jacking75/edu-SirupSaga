using SirupSaga.Content;

namespace SirupSaga.Persistence;

public enum CommunityAction { CreateWindow, InviteWindow, JoinWindow, RejectWindow, LeaveWindow, WindowChat, RefreshAppearance, FameUp, FameDown }
public sealed record CommunityCommand(Guid OperationId, CommunityAction Action, Guid WindowId, long ExpectedRevision,
    Guid TargetId=default,string TargetName="",string Text="");
public sealed record CommunicationMember(Guid CharacterId,string Name,int ChannelId,Appearance Appearance,InventoryItem[] Equipment);
public sealed record CommunicationState(Guid WindowId,long Revision,bool Closed,Guid[] Members,Guid[] Invitees,Guid[] Blocked,RoomChat[] Chats);
public sealed record CommunicationView(Guid WindowId,long Revision,CommunicationMember[] Members,Guid[] Invitees,RoomChat[] Chats);
public sealed record FameView(Guid CharacterId,string Name,int Fame,long Revision);
public sealed record CommunityReceipt(Guid OperationId,bool Accepted,string Code,Guid WindowId,long Revision,int Fame=0);
public sealed record CommunityProjection(long Revision,CommunicationView[] Windows,RoomInvitation[] Invitations,FameView[] Fame);
public sealed record CommunityExecution(CommunityReceipt Receipt,CommunityProjection Current,bool Replayed);
