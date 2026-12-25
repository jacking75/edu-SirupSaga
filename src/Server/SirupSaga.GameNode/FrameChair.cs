using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class ChairSession
    {
        public ChairAuthority? Authority;
        public bool Initialized,StandWanted;
        public long SentRevision=-1,SentBaseline,RetryAt;
    }
    private sealed record ChairWork(RuntimeSession Session,ChairCommand Command,bool Query,bool Initialize);
    private readonly Dictionary<RuntimeSession,ChairSession> _chairs=[];
    private readonly Dictionary<Guid,ChairWork> _chairWorks=[];
    private ChairSession ChairState(RuntimeSession session)
    {if(!_chairs.TryGetValue(session,out var value))_chairs.Add(session,value=new());return value;}
    private static bool ChairIdle(RuntimeSession session)=>session.Movement?.State is{FootholdId:>0,Vx:0,Vy:0,ClimbingId:null}
        && session.Fighter is{Dead:false,Attack:null};
    private static bool ChairBusy(RuntimeSession session)=>session.Closing||session.TransferFrozen||session.LeaseFailed||session.Lease is null||
        session.AssetOperation is not null||session.Fighter is not{} fighter||fighter.DeathId is not null||fighter.AbilityContact is not null||
        fighter.AbilityHitRecovery is not null||fighter.AbilityComboHit is not null||fighter.AbilityDropHit is not null;
    private ChairCommand ChairCapture(RuntimeSession session,ChairAction action,Guid operation,long revision,Guid item=default)
    {
        var fighter=session.Fighter!;var pose=ChairState(session).Authority?.Posture??ChairPosture.Empty;
        return new(operation,action,Owner(session),Location(fighter.MapKey),revision,item,fighter.Inventory!.Revision,fighter.StatsRevision,
            new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.X,fighter.Y,ChairIdle(session),pose.NextHealAt,pose.HealSequence);
    }
    private void ChairReply(RuntimeSession session,Guid operation,bool accepted,string code,string status)
    {
        session.Results.Add(((PacketId)83,0,new ChairResult{OperationId=operation,Accepted=accepted,Code=code,Status=status,
            MapId=session.Fighter!.MapKey.MapId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease!.OwnerEpoch}));
    }
    private void QueueChair(RuntimeSession session,ChairCommand command,bool query=false,bool initialize=false)
    {
        _chairWorks.Add(command.OperationId,new(session,command,query,initialize));
        Reserve(new(command.OperationId,"chair",[Participant(session)],
            async()=>query?(object)await _repository.QueryChairAsync(command):await _repository.ExecuteChairAsync(command),
            async()=>{var current=await _repository.QueryChairAsync(command);return current.Receipt is null?null:current;}){Map=session.Fighter!.MapKey});
    }
    private void AcceptChair(RuntimeSession session,ChairUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var state=ChairState(session);
        if(request.RequestFull&&state.Initialized){state.SentRevision=-1;return;}
        if(ChairBusy(session)){ChairReply(session,request.OperationId,false,"AssetBusy","Pending");return;}
        if(!state.Initialized)
        {QueueChair(session,ChairCapture(session,ChairAction.ResetAdmission,Guid.NewGuid(),0),initialize:true);ChairReply(session,request.OperationId,false,"ChairInitializing","Pending");return;}
        if(request.OperationId==Guid.Empty||request.Action is not(1 or 2))
        {ChairReply(session,request.OperationId,false,"chair_intent_invalid","Rejected");return;}
        var command=ChairCapture(session,(ChairAction)request.Action,request.OperationId,request.ExpectedRevision,request.ItemInstanceId) with
            {InventoryRevision=request.InventoryRevision,StatsRevision=request.StatsRevision,CapturedNextHealAt=0,CapturedHealSequence=0};
        QueueChair(session,command,request.ReadOnly);
    }
    private void AdminChairs()
    {
        long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach(var (session,state) in _chairs)
        {
            if(!state.Initialized||ChairBusy(session)||Environment.TickCount64<state.RetryAt||state.Authority is not{} authority)continue;
            var fighter=session.Fighter!;var pose=authority.Posture;
            if(authority.OwnerEpoch!=session.Lease!.OwnerEpoch||authority.Location!=Location(fighter.MapKey))
            {QueueChair(session,ChairCapture(session,ChairAction.ResetAdmission,Guid.NewGuid(),0),initialize:true);continue;}
            if(!pose.Sitting)continue;
            bool invalid=state.StandWanted||!ChairIdle(session)||fighter.X!=pose.X||fighter.Y!=pose.Y||
                !fighter.Inventory!.Items.Any(item=>item.InstanceId==pose.ItemInstanceId&&item.ItemId==pose.ItemId&&item.Category==3&&item.Slot>0&&item.Quantity>0&&(item.ExpiresAt==0||item.ExpiresAt>now));
            if(invalid){state.StandWanted=true;QueueChair(session,ChairCapture(session,ChairAction.Stand,Guid.NewGuid(),pose.Revision));continue;}
            if(now>=pose.NextHealAt)QueueChair(session,ChairCapture(session,ChairAction.Recover,Guid.NewGuid(),pose.Revision));
        }
    }
    private void RejectChair(AssetOperation operation,string code)
    {
        if(!_chairWorks.Remove(operation.Id,out var work)||!Matching(operation.Participants[0],operation.Id))return;
        var state=ChairState(work.Session);state.RetryAt=Environment.TickCount64+1000;
        ChairReply(work.Session,operation.Id,false,code,"Rejected");
    }
    private bool ApplyChair(AssetOperation operation,object value)
    {
        if(operation.Kind!="chair")return false;
        if(!_chairWorks.Remove(operation.Id,out var work)||!Matching(operation.Participants[0],operation.Id))return true;
        ChairReceipt? receipt=value as ChairReceipt;
        var authority=receipt?.Chair;var assets=receipt?.Character;
        if(value is ChairQuery query){receipt=query.Receipt;authority=query.Chair;assets=query.Character;}
        if(authority is null||assets is null)return true;
        var state=ChairState(work.Session);state.Authority=authority;state.Initialized=true;state.RetryAt=0;state.SentRevision=-1;
        if(!authority.Posture.Sitting)state.StandWanted=false;
        ApplyAssetCharacter(work.Session,assets,operation.Id,"chair");
        ChairReply(work.Session,operation.Id,receipt is not null,receipt is null?"NotFound":work.Query||receipt.Replayed?"Replay":receipt.Code,receipt is null?"NotFound":"Committed");
        return true;
    }
    private string ChairActionFor(RuntimeSession session,string action)
    {
        if(_chairs.TryGetValue(session,out var state)&&state.Initialized&&!state.StandWanted&&state.Authority?.Posture is{Sitting:true} pose&&ChairIdle(session)&&
            session.Fighter!.X==pose.X&&session.Fighter.Y==pose.Y)return "chair:"+pose.ItemId;
        return action;
    }
    private void CollectChairOutputs(RuntimeSession session)
    {
        if(!_chairs.TryGetValue(session,out var state)||!state.Initialized||state.Authority is not{} authority||session.Closing||session.Lease is null)return;
        var pose=authority.Posture;var key=session.Fighter!.MapKey;
        if(authority.OwnerEpoch!=session.Lease.OwnerEpoch||authority.Location!=Location(key))return;
        if(state.SentRevision==pose.Revision&&state.SentBaseline==session.WorldBaseline)return;
        state.SentRevision=pose.Revision;state.SentBaseline=session.WorldBaseline;
        session.Results.Add(((PacketId)84,0,new ChairFull{WorldId=key.WorldId,ChannelId=key.ChannelId,MapId=key.MapId,InstanceId=key.InstanceId,
            BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease.OwnerEpoch,Revision=pose.Revision,
            ItemInstanceId=pose.ItemInstanceId,ItemId=pose.ItemId,X=pose.X,Y=pose.Y,NextHealAt=pose.NextHealAt,HealSequence=pose.HealSequence,ServerTick=_tick}));
    }
    private void ForgetChair(RuntimeSession session)=>_chairs.Remove(session);
}
