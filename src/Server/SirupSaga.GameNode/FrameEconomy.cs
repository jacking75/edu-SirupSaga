using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class EconomySession
    {
        public Guid? PollToken;
        public long NextPoll, NextRequest;
        public EconomyProjection? Projection;
        public bool Publish, LeaveCancelled;
        public readonly List<EconomyResult> Replies = [];
    }
    private readonly Dictionary<RuntimeSession, EconomySession> _economy = [];
    private readonly Dictionary<Guid,(RuntimeSession Source, EconomyIntent Intent)> _economyWork = [];
    private readonly Dictionary<int,long> _economyRecovery = [];
    private EconomySession EconomyState(RuntimeSession session)
    {
        if (!_economy.TryGetValue(session,out var value)) _economy.Add(session,value=new());
        return value;
    }
    private void EconomyReply(RuntimeSession session,Guid id,bool accepted,string code,string status,long revision,Guid[]? changed=null)
    {
        var state=EconomyState(session); if(state.Replies.Count<8)state.Replies.Add(new(){OperationId=id,Accepted=accepted,Code=code,Status=status,Revision=revision,ChangedCharacterIds=changed??[]});
        state.NextPoll=0;
    }
    private void AcceptEconomy(RuntimeSession session,EconomyUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var value=request.Intent;var state=EconomyState(session);
        var intent=new EconomyIntent(value.OperationId,(EconomyAction)value.Action,value.GroupId,value.TargetCharacterId,value.TargetName,value.ItemInstanceId,
            value.Quantity,value.Mesos,value.InvitationId,value.Role,value.Text,value.EmblemBackground,value.EmblemSymbol,value.EmblemColor,value.ExpectedRevision);
        if(_assetOperations.ContainsKey(intent.OperationId))
        {
            bool same=_economyWork.TryGetValue(intent.OperationId,out var old) && ReferenceEquals(old.Source,session) && old.Intent==intent;
            EconomyReply(session,intent.OperationId,false,same?"Pending":"economy_payload_conflict",same?"Pending":"Rejected",state.Projection?.Revision??0);return;
        }
        var ids=new HashSet<Guid>{session.Binding.CharacterId};
        if(intent.TargetCharacterId!=Guid.Empty)ids.Add(intent.TargetCharacterId);
        if(intent.TargetName.Length>0)
            foreach(var peer in _sessions.Values.Where(p=>p.Lease is not null && p.Projection is not null && p.Binding.WorldId==session.Binding.WorldId))
                if(string.Equals(_world.FindActor(peer.Projection!.Key,peer.Projection.Handle)?.Name,intent.TargetName,StringComparison.OrdinalIgnoreCase))ids.Add(peer.Binding.CharacterId);
        if(state.Projection?.Trades.FirstOrDefault(t=>t.TradeId==intent.GroupId) is {} trade){ids.Add(trade.A);ids.Add(trade.B);}
        if(state.Projection?.Listings.FirstOrDefault(l=>l.ListingId==intent.GroupId) is {} listing)ids.Add(listing.SellerId);
        if(intent.Action==EconomyAction.GuildAccept&&state.Projection?.Invitations.FirstOrDefault(i=>i.InvitationId==intent.InvitationId) is {} guildInvitation)
            ids.Add(guildInvitation.FromId);
        var live=_sessions.Values.Where(p=>p.Lease is not null && !p.Closing && !p.LeaseFailed && p.Fighter is not null && ids.Contains(p.Binding.CharacterId)).ToArray();
        if(intent.OperationId==Guid.Empty || live.Length==0 || live.Any(p=>p.AssetOperation is not null || p.Fighter!.Dead || p.Fighter.AbilityContact is not null || p.Fighter.AbilityHitRecovery is not null || p.Fighter.AbilityComboHit is not null || p.Fighter.AbilityDropHit is not null || NpcTransitionPending(p)))
        {EconomyReply(session,intent.OperationId,false,"economy_asset_busy","Rejected",state.Projection?.Revision??0);return;}
        var participants=live.Select(p=>new EconomyActor(Owner(p),Location(p.Fighter!.MapKey),new(p.Fighter.Stats.Hp,p.Fighter.Stats.Mp),p.Fighter.StatsRevision,p.Fighter.Inventory!.Revision)).ToArray();
        var owner=Owner(session);var location=Location(session.Fighter!.MapKey);
        _economyWork[intent.OperationId]=(session,intent);
        Reserve(new(intent.OperationId,"economy",live.Select(Participant).ToArray(),
            async()=>await _repository.ExecuteEconomyAndLoadAsync(owner,location,intent,participants),
            async()=>await _repository.QueryEconomyAndLoadAsync(owner,location,intent,participants)){Map=session.Fighter.MapKey});
    }
    private void AcceptEconomyRequest(RuntimeSession session,EconomyRequest request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var state=EconomyState(session);if(Environment.TickCount64<state.NextRequest)return;
        state.NextRequest=Environment.TickCount64+1000;state.NextPoll=0;
    }
    private void AdminEconomy()
    {
        foreach(var session in _sessions.Values)
        {
            if(session.Closing || session.TransferFrozen || session.Lease is null || session.LeaseFailed || session.Fighter is null)continue;
            var state=EconomyState(session);if(state.PollToken is not null || Environment.TickCount64<state.NextPoll)continue;
            var owner=Owner(session);var location=Location(session.Fighter.MapKey);long baseline=session.WorldBaseline;
            var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());
            state.PollToken=context.RequestToken;state.NextPoll=NextPollAt(session.Binding.SessionId,Environment.TickCount64,1000);
            bool recover=Environment.TickCount64>=_economyRecovery.GetValueOrDefault(location.WorldId);
            if(recover)_economyRecovery[location.WorldId]=Environment.TickCount64+5000;
            if(!_io.Begin(context,async()=>
            {
                if(recover)await _repository.RecoverEconomyAsync(location.WorldId);
                return await _repository.LoadEconomyAsync(owner,location,acknowledgeOutbox:true);
            },completion=>
            {
                if(state.PollToken!=completion.Context.RequestToken)return;state.PollToken=null;
                if(!SocialCurrent(session,completion.Context) || session.Closing || session.WorldBaseline!=baseline || completion.Result is not EconomyProjection projection)return;
                state.Projection=projection;state.Publish=true;
            }))state.PollToken=null;
        }
    }
    private bool ApplyEconomyReceipt(AssetOperation operation,object receipt)
    {
        if(operation.Kind!="economy")return false;
        var execution=(EconomyExecution)receipt;
        foreach(var participant in operation.Participants.Where(p=>Matching(p,operation.Id)))
        {
            var asset=execution.Characters.FirstOrDefault(a=>a.CharacterId==participant.Session.Binding.CharacterId);
            if(asset is not null)ApplyAssetCharacter(participant.Session,asset.Assets,operation.Id,"economy");
            participant.Session.InventoryNeedsFull=true;EconomyState(participant.Session).NextPoll=0;
        }
        if(_economyWork.Remove(operation.Id,out var work))EconomyReply(work.Source,operation.Id,execution.Receipt.Accepted,execution.Receipt.Code,
            execution.Receipt.Accepted?"Committed":"Rejected",execution.Receipt.Revision,execution.Receipt.ChangedCharacterIds);
        return true;
    }
    private void RejectEconomy(AssetOperation operation,string code)
    {
        if(_economyWork.Remove(operation.Id,out var work))EconomyReply(work.Source,operation.Id,false,code,"Rejected",EconomyState(work.Source).Projection?.Revision??0);
    }
    private bool EnsureEconomyLeave(RuntimeSession session)
    {
        var state=EconomyState(session);if(state.LeaveCancelled || session.Lease is null || session.Fighter is null)return true;
        var owner=Owner(session);var location=Location(session.Fighter.MapKey);
        var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,owner.OwnerEpoch,Guid.NewGuid());session.PendingIo=context.RequestToken;
        if(!_io.Begin(context,async()=>{await _repository.CancelEconomyOnLeaveAsync(owner,location);return true;},completion=>
        {
            if(!Current(session,completion))return;session.PendingIo=null;
            if(completion.Error is null || OwnerFenceLost(completion.Error))state.LeaveCancelled=true;
            else session.NextSaveRetry=Environment.TickCount64+1000;
        }))session.PendingIo=null;
        return false;
    }
    private void ForgetEconomy(RuntimeSession session)=>_economy.Remove(session);
    private void CollectEconomyOutputs(RuntimeSession session)
    {
        if(session.Closing || session.Lease is null || session.Projection is not {} map || !_economy.TryGetValue(session,out var state))return;
        foreach(var reply in state.Replies)
        {
            reply.BaselineId=session.WorldBaseline;reply.SessionGeneration=session.Binding.SessionGeneration;reply.OwnerEpoch=session.Lease.OwnerEpoch;
            session.Results.Add((PacketId.EconomyResult,0,reply));
        }
        state.Replies.Clear();
        if(!state.Publish || state.Projection is not {} projection)return;
        state.Publish=false;
        var snapshot=Guid.NewGuid();
        int count=Math.Max(1,Math.Max(Math.Max((projection.Players.Length+31)/32,(projection.Invitations.Length+31)/32),Math.Max(projection.Trades.Length,Math.Max(projection.Listings.Length,Math.Max(projection.Returns.Length,projection.BalanceReturns.Length)))));
        for(int i=0;i<count;i++)
        {
            session.Results.Add((PacketId.EconomyFull,0,new EconomyFull
            {
                WorldId=map.Key.WorldId,ChannelId=map.Key.ChannelId,MapId=map.Key.MapId,InstanceId=map.Key.InstanceId,
                CharacterId=session.Binding.CharacterId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease.OwnerEpoch,
                Revision=projection.Revision,SnapshotId=snapshot,ChunkIndex=i,ChunkCount=count,TotalTrades=projection.Trades.Length,TotalListings=projection.Listings.Length,TotalReturns=projection.Returns.Length,
                Trades=projection.Trades.Skip(i).Take(1).Select(t=>new EconomyTradeView{TradeId=t.TradeId,A=t.A,B=t.B,State=t.State,Revision=t.Revision,OfferRevision=t.OfferRevision,
                    Offers=t.Offers.Select(o=>new EconomyOfferView{CharacterId=o.CharacterId,Mesos=o.Mesos,Items=o.Items.Select(ItemView).ToArray(),Locked=o.Locked,Confirmed=o.Confirmed}).ToArray()}).ToArray(),
                Listings=projection.Listings.Skip(i).Take(1).Select(l=>new EconomyListingView{ListingId=l.ListingId,SellerId=l.SellerId,Item=ItemView(l.Item),Price=l.Price,Revision=l.Revision,State=l.State}).ToArray(),
                Guild=i==0 && projection.Guild is {} g?new EconomyGuildView{GuildId=g.GuildId,Name=g.Name,Revision=g.Revision,LeaderId=g.LeaderId,Members=g.Members.Select(m=>new EconomyGuildMemberView{CharacterId=m.CharacterId,Role=m.Role}).ToArray(),Notice=g.Notice,Titles=g.Titles,EmblemBackground=g.EmblemBackground,EmblemSymbol=g.EmblemSymbol,EmblemColor=g.EmblemColor,Points=g.Points}:null,
                Invitations=projection.Invitations.Skip(i*32).Take(32).Select(v=>new EconomyGuildInvitationView{InvitationId=v.InvitationId,GuildId=v.GuildId,FromId=v.FromId,ToId=v.ToId,ExpiresAt=v.ExpiresAt,
                    Name=v.Name,CreationContract=v.CreationContract,SignedCount=v.SignedCount,RequiredSignatures=v.RequiredSignatures}).ToArray(),
                Players=projection.Players.Skip(i*32).Take(32).Select(p=>new SocialMemberView{CharacterId=p.CharacterId,Name=p.Name,Online=p.Online,ChannelId=p.ChannelId,MapId=p.MapId,InstanceId=p.InstanceId,Hp=p.Hp,MaxHp=p.MaxHp,Level=p.Level,Job=p.Job}).ToArray(),
                Returns=projection.Returns.Skip(i).Take(1).Select(r=>new EconomyReturnView{ReturnId=r.ReturnId,Item=ItemView(r.Item)}).ToArray(),
                BalanceReturns=projection.BalanceReturns.Skip(i).Take(1).Select(r=>new EconomyBalanceReturnView{ReturnId=r.ReturnId,Mesos=r.Mesos}).ToArray()
            }));
        }
    }
}
