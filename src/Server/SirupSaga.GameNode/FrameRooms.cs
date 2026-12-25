using SirupSaga.Persistence;
using SirupSaga.Protocol;
using MemoryPack;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class RoomRuntime
    {
        public Guid? WriteToken,PollToken,CloseToken;
        public RoomCommand? Pending,Uncertain;
        public RoomProjection? Projection;
        public long NextPoll,NextInput,NextRequest,SentBaseline;
        public Guid LastOperation,CloseOperation=Guid.NewGuid();
        public bool SendFull,Closed;
        public readonly List<RoomResult> Replies=[];
    }
    private readonly Dictionary<RuntimeSession,RoomRuntime> _rooms=[];
    private RoomRuntime Rooms(RuntimeSession session){if(!_rooms.TryGetValue(session,out var state))_rooms.Add(session,state=new());return state;}
    private bool HasRoomPending(RuntimeSession session)=>_rooms.TryGetValue(session,out var state)&&(state.WriteToken is not null || state.CloseToken is not null);
    private void AcceptRoom(RuntimeSession session,RoomUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var state=Rooms(session);if(request.RequestFull){if(Environment.TickCount64>=state.NextRequest){state.NextPoll=0;state.SendFull=true;state.NextRequest=Environment.TickCount64+250;}return;}
        var i=request.Intent;var command=new RoomCommand(i.OperationId,(RoomAction)i.Action,i.RoomId,i.Generation,i.ExpectedRevision,(MiniGameKind)i.Kind,i.BoardType,i.Title,i.Password,i.TargetId,i.TargetName,i.X,i.Y,i.Card,i.Accept,i.Text);
        void Reply(string code,bool accepted=false,RoomOperationReceipt? receipt=null,bool replayed=false)=>state.Replies.Add(new(){OperationId=i.OperationId,Accepted=accepted,Code=code,RoomId=receipt?.RoomId??i.RoomId,Generation=receipt?.Generation??i.Generation,Revision=receipt?.Revision??0,Replayed=replayed});
        if(state.Replies.Count>=8)return;
        if(i.OperationId==Guid.Empty){Reply("invalid_operation");return;}
        if(state.WriteToken is not null){Reply(state.Pending==command?"Pending":state.Pending?.OperationId==command.OperationId?"p14_payload_conflict":"room_busy");return;}
        if(state.Uncertain is{} unknown && (!request.ReadOnly || unknown.OperationId!=command.OperationId)) {Reply(unknown.OperationId==command.OperationId&&unknown!=command?"p14_payload_conflict":"Pending");return;}
        if(Environment.TickCount64<state.NextInput){Reply("room_rate_limited");return;}state.NextInput=Environment.TickCount64+75;
        var owner=Owner(session);var location=Location(session.Fighter!.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());
        state.WriteToken=context.RequestToken;state.Pending=command;state.Closed=false;
        if(!_io.Begin(context,async()=>
        {
            if(request.ReadOnly)return await _repository.QueryRoomOperationAsync(command.OperationId,owner,location);
            try{return await _repository.ExecuteRoomAsync(owner,location,command);}
            catch {var known=await _repository.QueryRoomOperationAsync(command.OperationId,owner,location);if(known is not null)return known;throw;}
        },completion=>
        {
            if(state.WriteToken!=completion.Context.RequestToken)return;state.WriteToken=null;state.Pending=null;
            if(!SocialCurrent(session,completion.Context))return;
            if(completion.Result is RoomExecution result){state.Uncertain=null;state.Projection=result.Current;state.SendFull=true;state.LastOperation=command.OperationId;Reply(result.Receipt.Code,result.Receipt.Accepted,result.Receipt,result.Replayed);}
            else if(completion.Error is null && request.ReadOnly){state.Uncertain=null;Reply("NotFound");state.LastOperation=command.OperationId;}
            else if(completion.Error is PersistenceException error){state.Uncertain=null;Reply(error.Code);}
            else{state.Uncertain=command;Reply("Pending");}
            state.NextPoll=0;state.SendFull=true;
            foreach(var peer in _sessions.Values.Where(p=>p.Binding.WorldId==location.WorldId))if(_rooms.TryGetValue(peer,out var cache))cache.NextPoll=0;
        })){state.WriteToken=null;state.Pending=null;Reply("room_io_busy");}
    }
    private bool EnsureRoomLeave(RuntimeSession session)
    {
        if(session.Lease is null || session.Fighter is null)return true;
        if(session.LeaseFailed)return true;var state=Rooms(session);if(state.Closed)return true;
        if(state.CloseToken is not null || state.WriteToken is not null)return false;
        var owner=Owner(session);var location=Location(session.Fighter!.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());state.CloseToken=context.RequestToken;
        if(!_io.Begin(context,()=>_repository.CloseP14MembershipAsync(state.CloseOperation,owner,location),completion=>
        {
            if(state.CloseToken!=completion.Context.RequestToken)return;state.CloseToken=null;
            if(!SocialCurrent(session,completion.Context))return;
            if(completion.Error is null)state.Closed=true;
            else if(completion.Error is PersistenceException error && error.Code=="lease_lost"){session.LeaseFailed=true;session.Closing=true;}
        }))state.CloseToken=null;
        return false;
    }
    private void AdminRooms()
    {
        foreach(var session in _sessions.Values)
        {
            if(session.Lease is null || session.LeaseFailed || session.Fighter is null || session.TransferFrozen)continue;
            var state=Rooms(session);if(session.Closing){EnsureRoomLeave(session);continue;}
            if(state.WriteToken is not null || state.PollToken is not null || Environment.TickCount64<state.NextPoll)continue;
            var owner=Owner(session);var location=Location(session.Fighter.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());state.PollToken=context.RequestToken;
            bool active=state.Projection?.Invitations.Length>0 || state.Projection?.Rooms.Any(r=>r.Players.Any(p=>p.CharacterId==session.Binding.CharacterId)||r.Observers.Contains(session.Binding.CharacterId))==true;
            state.NextPoll=Environment.TickCount64+(active?500:5000);
            if(!_io.Begin(context,()=>_repository.LoadRoomsAsync(owner,location),completion=>
            {
                if(state.PollToken!=completion.Context.RequestToken)return;state.PollToken=null;if(!SocialCurrent(session,completion.Context))return;
                if(completion.Result is RoomProjection projection){state.SendFull|=state.Projection is null || state.Projection.Revision!=projection.Revision;state.Projection=projection;}
            }))state.PollToken=null;
        }
    }
    private static RoomChatView RoomChatDto(RoomChat chat)=>new(){MessageId=chat.MessageId,CharacterId=chat.CharacterId,Name=chat.Name,Text=chat.Text};
    private static RoomInvitationView RoomInviteDto(RoomInvitation invite)=>new(){RoomId=invite.RoomId,Generation=invite.Generation,FromId=invite.FromId,FromName=invite.FromName,Title=invite.Title};
    private static void BoundRoomFull(RoomFull full,Guid actor)
    {
        bool member(MiniGameRoomView room)=>room.Players.Any(player=>player.CharacterId==actor)||room.Observers.Contains(actor);
        while(MemoryPackSerializer.Serialize(full).Length+ProtocolContract.HeaderSize>ProtocolContract.MaxPacketSize)
        {
            var invited=full.Invitations.Select(invite=>invite.RoomId).ToHashSet();
            int optional=Array.FindLastIndex(full.Rooms,room=>!member(room)&&!invited.Contains(room.RoomId));
            if(optional>=0){full.Rooms=full.Rooms.Where((_,index)=>index!=optional).ToArray();continue;}
            var chatRoom=full.Rooms.FirstOrDefault(room=>room.Chats.Length>0);
            if(chatRoom is not null){chatRoom.Chats=chatRoom.Chats.TakeLast(chatRoom.Chats.Length/2).ToArray();continue;}
            if(full.Invitations.Length>0){full.Invitations=full.Invitations[..^1];continue;}
            throw new ProtocolViolationException("최소 미니게임 상태가 패킷 상한을 초과한다.");
        }
    }
    private void CollectRoomOutputs(RuntimeSession session)
    {
        if(!_rooms.TryGetValue(session,out var state) || session.Lease is null || session.Projection is null)return;
        if(state.Projection is{} projection && (state.SendFull || state.SentBaseline!=session.WorldBaseline))
        {
            var invitations=projection.Invitations.Take(32).ToArray();
            var invitedRooms=invitations.Select(i=>i.RoomId).ToHashSet();
            // 표시한 초대의 현재 revision을 함께 보낸다. 로비가 커져도 거절 요청이 revision=0으로 떨어지지 않아야 한다.
            var rooms=projection.Rooms.OrderByDescending(r=>r.Players.Any(p=>p.CharacterId==session.Binding.CharacterId)||r.Observers.Contains(session.Binding.CharacterId))
                .ThenByDescending(r=>invitedRooms.Contains(r.RoomId)).Take(64).Select(r=>
            {
                bool member=r.Players.Any(p=>p.CharacterId==session.Binding.CharacterId)||r.Observers.Contains(session.Binding.CharacterId);
                return new MiniGameRoomView{RoomId=r.RoomId,Generation=r.Generation,Revision=r.Revision,Kind=(int)r.Kind,BoardType=r.BoardType,Title=r.Title,HasPassword=r.HasPassword,Players=r.Players.Select(p=>new RoomSeatView{CharacterId=p.CharacterId,Name=p.Name,Ready=p.Ready,ExitRequested=p.ExitRequested}).ToArray(),Observers=r.Observers,Active=r.Active,Turn=r.Turn,Winner=r.Winner,Draw=r.Draw,TieRequester=r.TieRequester,UndoRequester=r.UndoRequester,Board=member?Enumerable.Range(0,15).Select(y=>new MiniGameRow{Cells=r.Board.Skip(y*15).Take(15).ToArray()}).ToArray():[],Cards=member?r.Cards:[],Matched=member?r.Matched:[],FirstCard=member?r.FirstCard:-1,Scores=r.Scores,Chats=member?r.Chats.Select(RoomChatDto).ToArray():[]};
            }).ToArray();
            var full=new RoomFull{WorldId=session.Binding.WorldId,ChannelId=session.Binding.ChannelId,MapId=session.Projection.Key.MapId,InstanceId=session.Projection.Key.InstanceId,CharacterId=session.Binding.CharacterId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease.OwnerEpoch,Revision=projection.Revision,LastOperationId=state.LastOperation,Rooms=rooms,Invitations=invitations.Select(RoomInviteDto).ToArray(),Wins=projection.Record.Wins,Losses=projection.Record.Losses,Draws=projection.Record.Draws,Rating=projection.Record.Rating};
            BoundRoomFull(full,session.Binding.CharacterId);
            session.Results.Add((PacketId.RoomFull,0,full));state.SendFull=false;state.SentBaseline=session.WorldBaseline;
        }
        foreach(var reply in state.Replies){reply.BaselineId=session.WorldBaseline;reply.SessionGeneration=session.Binding.SessionGeneration;reply.OwnerEpoch=session.Lease.OwnerEpoch;session.Results.Add((PacketId.RoomResult,0,reply));}state.Replies.Clear();
    }
    private void ForgetRoom(RuntimeSession session)=>_rooms.Remove(session);
}
