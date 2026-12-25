using System.Runtime.CompilerServices;
using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class TimedNpcState
    {
        public NpcTimedWarpSnapshot? Snapshot;
        public Guid? Token;
        public long NextPoll,ReceivedAt;
    }
    private readonly ConditionalWeakTable<RuntimeSession,TimedNpcState> _timedNpc=new();
    private TimedNpcState TimedNpc(RuntimeSession session)=>_timedNpc.GetValue(session,_=>new());
    private bool TimedNpcChannelLocked(RuntimeSession session)=>_timedNpc.TryGetValue(session,out var state)&&
        state.Snapshot?.Warp is {Status:"Pending" or "Ready"};
    private void AdminTimedNpc()
    {
        long now=Environment.TickCount64;
        foreach(var session in _sessions.Values.Where(value=>!value.Closing&&!value.TransferFrozen&&!value.LeaseFailed&&
            value.Lease is not null&&value.Fighter is not null&&value.Projection is not null&&value.WorldBaseline>0).ToArray())
        {
            if(session.AssetOperation is not null||HasTransferPending(session))continue;
            var location=Location(session.Fighter!.MapKey);
            if(!_timedNpc.TryGetValue(session,out var state))
            {
                if(location.MapId is not (103020010 or 103020020))continue;
                state=TimedNpc(session);
            }
            // 일반 맵의 모든 접속자에게 매초 DB 조회를 추가하지 않는다.
            if(location.MapId is not (103020010 or 103020020)&&state.Snapshot?.Warp is not {Status:"Pending" or "Ready"})continue;
            if(state.Token is null&&now>=state.NextPoll)
            {
                var owner=Owner(session);var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,session.Lease!.OwnerEpoch,Guid.NewGuid());
                state.Token=context.RequestToken;state.NextPoll=now+1000;
                if(!_io.Begin(context,()=>_repository.LoadNpcTimedWarpAsync(owner,location),completion=>
                {
                    if(state.Token!=completion.Context.RequestToken)return;state.Token=null;
                    if(!SocialCurrent(session,completion.Context)||completion.Error is not null)return;
                    state.Snapshot=completion.Result as NpcTimedWarpSnapshot;state.ReceivedAt=Environment.TickCount64;
                }))state.Token=null;
            }
            if(state.Snapshot is not {Warp:{Status:"Pending" or "Ready"} warp} snapshot||warp.WorldId!=location.WorldId||
                warp.ChannelId!=location.ChannelId||warp.TransitMapId!=location.MapId||location.InstanceId!=Guid.Empty||
                snapshot.ServerNow+Math.Max(0,now-state.ReceivedAt)<warp.Deadline||_assetOperations.ContainsKey(warp.TransferId)||
                !NpcWarpAvailable(warp.Destination.MapId,warp.Destination.X,warp.Destination.Y))continue;
            var lease=_nodeMembership?.Lease(location);
            if(_nodeMembership?.Enabled==true&&lease is null)continue;
            // SQL도 기한을 다시 검사한다. 로컬 외삽은 IO 예약 시점 힌트로만 사용한다.
            var command=new NpcTimedWarpCommand(warp.EntryOperationId,Owner(session),location,lease?.Fence,
                new(session.Fighter.Stats.Hp,session.Fighter.Stats.Mp),session.Fighter.StatsRevision);
            Reserve(new(warp.TransferId,"timed-npc",[Participant(session)],async()=>await _repository.CompleteNpcTimedWarpAsync(command),
                async()=>await _repository.QueryNpcTimedWarpAsync(command)){Map=session.Fighter.MapKey});
        }
    }
    private bool ApplyTimedNpc(AssetOperation operation,object result)
    {
        if(operation.Kind!="timed-npc"||result is not NpcTimedWarpExecution value)return false;
        foreach(var participant in operation.Participants.Where(value=>Matching(value,operation.Id)))
        {
            var session=participant.Session;var state=TimedNpc(session);
            ApplyAssetCharacter(session,value.Character,operation.Id,"timed-npc");
            state.Snapshot=new(value.Warp,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());state.NextPoll=0;
            if(value.Warp.TransferId==operation.Id&&value.Warp.TransitMapId==participant.Fighter.MapKey.MapId&&
                value.Character.BaseState.MapId==value.Warp.Destination.MapId)
            {
                // 기존 C 페이즈 게시기는 분산 인계와 단일 노드의 권위 relocation을 모두 처리한다.
                operation.RetryAt=long.MaxValue;
                _npcWarps.Add(new(operation,participant,value.Warp.Destination));
            }
        }
        return true;
    }
    private void RejectTimedNpc(AssetOperation operation,string code)
    {
        foreach(var participant in operation.Participants.Where(value=>Matching(value,operation.Id)))
        {
            var session=participant.Session;var state=TimedNpc(session);state.Snapshot=null;state.NextPoll=Environment.TickCount64+500;
            if(code=="lease_lost"){session.LeaseFailed=true;session.Closing=true;CloseSocketSession(session);}
        }
    }
}
