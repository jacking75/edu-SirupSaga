using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class CommunityRuntime
    {
        public Guid? WriteToken,PollToken;
        public CommunityCommand? Pending,Uncertain;
        public CommunityProjection? Projection;
        public long NextPoll,NextInput,NextRequest,SentBaseline;
        public Guid LastOperation;
        public bool SendFull;
        public readonly List<CommunityResult> Replies=[];
    }
    private readonly Dictionary<RuntimeSession,CommunityRuntime> _community=[];
    private CommunityRuntime Community(RuntimeSession session){if(!_community.TryGetValue(session,out var state))_community.Add(session,state=new());return state;}
    private bool HasCommunityPending(RuntimeSession session)=>_community.TryGetValue(session,out var state)&&state.WriteToken is not null;
    private void AcceptCommunity(RuntimeSession session,CommunityUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var state=Community(session);if(request.RequestFull){if(Environment.TickCount64>=state.NextRequest){state.NextPoll=0;state.SendFull=true;state.NextRequest=Environment.TickCount64+250;}return;}
        var i=request.Intent;var command=new CommunityCommand(i.OperationId,(CommunityAction)i.Action,i.WindowId,i.ExpectedRevision,i.TargetId,i.TargetName,i.Text);
        void Reply(string code,bool accepted=false,CommunityReceipt? receipt=null,bool replayed=false)=>state.Replies.Add(new(){OperationId=i.OperationId,Accepted=accepted,Code=code,WindowId=receipt?.WindowId??i.WindowId,Revision=receipt?.Revision??0,Fame=receipt?.Fame??0,Replayed=replayed});
        if(state.Replies.Count>=8)return;if(i.OperationId==Guid.Empty){Reply("invalid_operation");return;}
        if(state.WriteToken is not null){Reply(state.Pending==command?"Pending":state.Pending?.OperationId==command.OperationId?"p14_payload_conflict":"community_busy");return;}
        if(state.Uncertain is{} unknown && (!request.ReadOnly || unknown.OperationId!=command.OperationId)){Reply(unknown.OperationId==command.OperationId&&unknown!=command?"p14_payload_conflict":"Pending");return;}
        if(Environment.TickCount64<state.NextInput){Reply("community_rate_limited");return;}state.NextInput=Environment.TickCount64+100;
        var owner=Owner(session);var location=Location(session.Fighter!.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());state.WriteToken=context.RequestToken;state.Pending=command;
        if(!_io.Begin(context,async()=>
        {
            if(request.ReadOnly)return await _repository.QueryCommunityOperationAsync(command.OperationId,owner,location);
            try{return await _repository.ExecuteCommunityAsync(owner,location,command);}
            catch {var known=await _repository.QueryCommunityOperationAsync(command.OperationId,owner,location);if(known is not null)return known;throw;}
        },completion=>
        {
            if(state.WriteToken!=completion.Context.RequestToken)return;state.WriteToken=null;state.Pending=null;if(!SocialCurrent(session,completion.Context))return;
            if(completion.Result is CommunityExecution result){state.Uncertain=null;state.Projection=result.Current;state.LastOperation=command.OperationId;Reply(result.Receipt.Code,result.Receipt.Accepted,result.Receipt,result.Replayed);}
            else if(completion.Error is null && request.ReadOnly){state.Uncertain=null;state.LastOperation=command.OperationId;Reply("NotFound");}
            else if(completion.Error is PersistenceException error){state.Uncertain=null;Reply(error.Code);}
            else{state.Uncertain=command;Reply("Pending");}
            state.NextPoll=0;state.SendFull=true;
            foreach(var peer in _sessions.Values.Where(p=>p.Binding.WorldId==location.WorldId))if(_community.TryGetValue(peer,out var cache))cache.NextPoll=0;
        })){state.WriteToken=null;state.Pending=null;Reply("community_io_busy");}
    }
    private void AdminCommunity()
    {
        foreach(var session in _sessions.Values)
        {
            if(session.Closing || session.TransferFrozen || session.Lease is null || session.LeaseFailed || session.Fighter is null)continue;
            var state=Community(session);if(state.WriteToken is not null || state.PollToken is not null || Environment.TickCount64<state.NextPoll)continue;
            var owner=Owner(session);var location=Location(session.Fighter.MapKey);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());state.PollToken=context.RequestToken;state.NextPoll=Environment.TickCount64+(state.Projection?.Windows.Length>0||state.Projection?.Invitations.Length>0?1000:5000);
            if(!_io.Begin(context,()=>_repository.LoadCommunityAsync(owner,location),completion=>
            {
                if(state.PollToken!=completion.Context.RequestToken)return;state.PollToken=null;if(!SocialCurrent(session,completion.Context))return;
                if(completion.Result is CommunityProjection projection){state.SendFull=true;state.Projection=projection;}
            }))state.PollToken=null;
        }
    }
    private void CollectCommunityOutputs(RuntimeSession session)
    {
        if(!_community.TryGetValue(session,out var state) || session.Lease is null || session.Projection is null)return;
        if(state.Projection is{} projection && (state.SendFull || state.SentBaseline!=session.WorldBaseline))
        {
            var full=new CommunityFull{WorldId=session.Binding.WorldId,ChannelId=session.Binding.ChannelId,MapId=session.Projection.Key.MapId,InstanceId=session.Projection.Key.InstanceId,CharacterId=session.Binding.CharacterId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease.OwnerEpoch,Revision=projection.Revision,LastOperationId=state.LastOperation,
                Windows=projection.Windows.Select(w=>new CommunicationWindowView{WindowId=w.WindowId,Revision=w.Revision,Members=w.Members.Select(m=>new CommunicationMemberView{CharacterId=m.CharacterId,Name=m.Name,ChannelId=m.ChannelId,Skin=m.Appearance.Skin,Face=m.Appearance.Face,Hair=m.Appearance.Hair,Gender=m.Appearance.Gender,EquipmentIds=m.Equipment.Select(e=>e.ItemId).ToArray()}).ToArray(),Invitees=w.Invitees,Chats=w.Chats.Select(RoomChatDto).ToArray()}).ToArray(),Invitations=projection.Invitations.Take(32).Select(RoomInviteDto).ToArray(),Fame=projection.Fame.Take(128).Select(f=>new SirupSaga.Protocol.FameView{CharacterId=f.CharacterId,Name=f.Name,Fame=f.Fame,Revision=f.Revision}).ToArray()};
            session.Results.Add((PacketId.CommunityFull,0,full));state.SendFull=false;state.SentBaseline=session.WorldBaseline;
        }
        foreach(var reply in state.Replies){reply.BaselineId=session.WorldBaseline;reply.SessionGeneration=session.Binding.SessionGeneration;reply.OwnerEpoch=session.Lease.OwnerEpoch;session.Results.Add((PacketId.CommunityResult,0,reply));}state.Replies.Clear();
    }
    private void ForgetCommunity(RuntimeSession session)=>_community.Remove(session);
}
