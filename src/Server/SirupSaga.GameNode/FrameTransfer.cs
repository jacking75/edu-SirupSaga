using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class TransferSession
    {
        public TransferUse? Intent;
        public TransferDestination? Destination;
        public Guid? Token;
        public TransferReceipt? Receipt;
        public long RetryAt;
        public bool Attached;
        public bool ActivationReply;
        public bool ResumeAuth;
        public bool FlushSourceOutputs;
        public ulong AuthRequest;
    }
    private sealed record TransferDestination(int MapId,int X,int Y,Guid InstanceId);
    private sealed record TransferOutcome(TransferReceipt? Receipt,string Code);
    private readonly Dictionary<RuntimeSession,TransferSession> _transfers=[];
    private readonly ServiceClient _coordinatorClient;
    private string _coordinatorBase="http://127.0.0.1:25048";
    private bool HasTransferPending(RuntimeSession session)=>_transfers.TryGetValue(session,out var state) && (state.Intent is not null || state.Attached);
    private bool TransferCommitted(RuntimeSession session)=>_transfers.TryGetValue(session,out var state) && state.Intent is not null && !state.Attached && state.Receipt?.State is "OwnerTransferred" or "Activated";
    private bool SourceHandoffPending(RuntimeSession session)=>session.TransferFrozen && _transfers.TryGetValue(session,out var state) && state.Intent is not null && !state.Attached;
    private void TransferReply(RuntimeSession session,Guid id,bool accepted,string code,string state,TransferReceipt? receipt=null)
    {
        session.Results.Add((PacketId.TransferResult,0,new TransferResult{TransferId=id,Accepted=accepted,Code=code,State=state,
            WorldId=receipt?.TargetMap.Location.WorldId??session.Binding.WorldId,ChannelId=receipt?.TargetMap.Location.ChannelId??session.Binding.ChannelId,
            MapId=receipt?.TargetMap.Location.MapId??session.Character?.MapId??0,InstanceId=receipt?.TargetMap.Location.InstanceId??Guid.Empty,
            AdmissionId=receipt is null?session.Binding.AdmissionId:Guid.Parse(receipt.TargetAdmissionId),OwnerEpoch=receipt?.TargetOwnerEpoch??session.Lease?.OwnerEpoch??0,
            RouteEpoch=receipt?.RouteEpoch??session.Binding.RouteEpoch,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration}));
    }
    // D 페이즈에서 새 baseline을 먼저 계산하고 활성화 결과를 그 snapshot 앞에 보낸다.
    private void CollectTransferOutputs(RuntimeSession session)
    {
        if (!_transfers.TryGetValue(session, out var state) || !state.ActivationReply || state.Receipt is not {} receipt || session.Projection?.NeedsBaseline != false) return;
        state.ActivationReply = false;
        TransferReply(session, receipt.TransferId, true, "Activated", "Activated", receipt);
        var result = session.Results[^1]; session.Results.RemoveAt(session.Results.Count - 1); session.Results.Insert(0, result);
        if (state.ResumeAuth)
        {
            state.ResumeAuth = false;
            session.Results.Insert(0, (PacketId.AuthResult, state.AuthRequest, new AuthResult { Accepted = true, Code = "active_distributed", CharacterId = session.Binding.CharacterId, WorldId = session.Binding.WorldId, ChannelId = session.Binding.ChannelId, AdmissionId = session.Binding.AdmissionId, OwnerEpoch = session.Lease!.OwnerEpoch, SessionGeneration = session.Binding.SessionGeneration }));
        }
    }
    // 서버 순간이동을 시작한 틱에는 출발 노드가 아직 소유자다. 이동을 일으킨 작업의 결과(NpcResult, ReviveResult 등)는
    // 기능별 응답 큐에 있으므로, 이번 D에서 한 번 내보내지 않으면 클라이언트에 영영 도착하지 않는다.
    private bool TakeSourceOutputs(RuntimeSession session)
    {
        if(!_transfers.TryGetValue(session,out var state) || !state.FlushSourceOutputs)return false;
        state.FlushSourceOutputs=false;return true;
    }
    private bool BeginAssetTransfer(RuntimeSession session, Guid operationId, int mapId, int x, int y,Guid instanceId=default)
    {
        if (_nodeMembership?.Enabled != true || session.Projection is not {} source || session.WorldBaseline<=0 ||
            mapId == source.Key.MapId && instanceId==source.Key.InstanceId) return false;
        var intent = new TransferUse { TransferId = operationId, TargetChannelId = session.Binding.ChannelId, TargetMapId = mapId, PortalId = "", MapId = source.Key.MapId, BaselineId = session.WorldBaseline, SessionGeneration = session.Binding.SessionGeneration, OwnerEpoch = session.Lease!.OwnerEpoch };
        // 비용·부활은 이미 SQL에서 확정됐다. 인계 실패 뒤 저장도 그 목적지를 보존한다.
        _transfers[session] = new() { Intent = intent, Destination = new(mapId, x, y,instanceId), FlushSourceOutputs = true };
        session.Character = session.Character! with { MapId = source.Key.MapId };
        session.TransferFrozen = true; session.Fighter!.Active = false; session.Fighter.Attack = null;
        session.Results.Add((PacketId.TransferResult,0,new TransferResult { TransferId = operationId, Accepted = false, Code = "ServerWarp", State = "Pending", WorldId = source.Key.WorldId, ChannelId = source.Key.ChannelId, MapId = mapId, InstanceId = instanceId, AdmissionId = session.Binding.AdmissionId, OwnerEpoch = session.Lease.OwnerEpoch, RouteEpoch = session.Binding.RouteEpoch, BaselineId = session.WorldBaseline, SessionGeneration = session.Binding.SessionGeneration }));
        return true;
    }
    private CharacterState ClosingTransferSnapshot(RuntimeSession session)
    {
        var value = session.Character!;
        return _transfers.TryGetValue(session, out var state) && state.Destination is {} target ? value with { MapId = target.MapId, X = target.X, Y = target.Y, FixedX = null, FixedY = null } : value;
    }
    private void AcceptTransfer(RuntimeSession session,TransferUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        if(_nodeMembership?.Enabled!=true){TransferReply(session,request.TransferId,false,"distributed_disabled","Rejected");return;}
        if(request.TransferId==Guid.Empty || session.Fighter!.Dead){TransferReply(session,request.TransferId,false,"transfer_invalid","Rejected");return;}
        if(request.TargetChannelId!=session.Binding.ChannelId && BoatState(session).Passenger?.Status is "Boarded" or "Flying")
        {TransferReply(session,request.TransferId,false,"boat_channel_change_forbidden","Rejected");return;}
        if(TimedNpcChannelLocked(session) && request.TargetChannelId!=session.Binding.ChannelId)
        {TransferReply(session,request.TransferId,false,"timed_npc_channel_change_forbidden","Rejected");return;}
        if(session.Projection!.Key.InstanceId!=Guid.Empty && request.TargetChannelId!=session.Binding.ChannelId)
        {TransferReply(session,request.TransferId,false,"instance_channel_change_forbidden","Rejected");return;}
        if(_transfers.TryGetValue(session,out var current) && current.Intent is {} old)
        {
            bool same=old.TransferId==request.TransferId && old.TargetChannelId==request.TargetChannelId && old.TargetMapId==request.TargetMapId && old.PortalId==request.PortalId;
            TransferReply(session,request.TransferId,false,same?"Pending":"transfer_payload_conflict","Pending");return;
        }
        if(request.PortalId.Length==0 && (request.TargetChannelId==session.Binding.ChannelId || request.TargetMapId!=0 && request.TargetMapId!=session.Character!.MapId))
        {TransferReply(session,request.TransferId,false,"transfer_destination_invalid","Rejected");return;}
        if(request.PortalId.Length>0&&!WorldAdminPortalEnabled(session,request.PortalId))
        {TransferReply(session,request.TransferId,false,"portal_disabled","Rejected");return;}
        if(request.PortalId.Length>0 && TryEventPortal(session,request))return;
        _transfers[session]=new(){Intent=request};
        TransferReply(session,request.TransferId,false,"Pending","Pending");
    }
    private void AdminTransfers()
    {
        foreach(var (session,state) in _transfers.ToArray())
        {
            if(state.Token is not null || Environment.TickCount64<state.RetryAt || TransferCommitted(session))continue;
            if(state.Attached)
            {
                if(session.Lease is null || state.Receipt is null)continue;
                var receipt=state.Receipt;var target=_nodeMembership!.Identity;
                var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,session.Lease.OwnerEpoch,Guid.NewGuid());
                state.Token=context.RequestToken;
                if(!_io.Begin(context,async()=>
                {
                    var fence=await _coordinatorClient.PostAsync<CoordinatorFence>(_coordinatorBase,"/internal/coordinator/fence",new{worldId=receipt.TargetMap.Location.WorldId})??throw new IOException("coordinator_fence_missing");
                    return await _repository.ActivateTransferAsync(new(receipt.TransferId,fence,target));
                },completion=>
                {
                    if(state.Token!=completion.Context.RequestToken)return;state.Token=null;
                    if(!SocialCurrent(session,completion.Context))return;
                    if(completion.Result is TransferReceipt activated)
                    {state.Receipt=activated;state.Attached=false;state.Intent=null;session.TransferFrozen=false;state.ActivationReply=true;}
                    else state.RetryAt=Environment.TickCount64+1000;
                }))state.Token=null;
                continue;
            }
            if (session.Closing && state.Intent is {} closingIntent && session.Lease is not null)
            {
                var closeContext = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, session.Lease.OwnerEpoch, Guid.NewGuid());
                int closingWorld = session.Binding.WorldId;
                state.Token = closeContext.RequestToken;
                if (!_io.Begin(closeContext, async () =>
                {
                    var known = await _repository.QueryTransferAsync(closingIntent.TransferId);
                    if (known?.State is "Prepared" or "TargetReady")
                    {
                        var fence = await _coordinatorClient.PostAsync<CoordinatorFence>(_coordinatorBase, "/internal/coordinator/fence", new { worldId = closingWorld }) ?? throw new IOException("coordinator_fence_missing");
                        known = await _repository.CancelTransferAsync(new(closingIntent.TransferId, fence, known.SourceMap.Owner));
                    }
                    return new TransferOutcome(known, "closing");
                }, completion =>
                {
                    if (state.Token != completion.Context.RequestToken) return; state.Token = null;
                    if (completion.Result is not TransferOutcome outcome) { state.RetryAt = Environment.TickCount64 + 1000; return; }
                    state.Receipt = outcome.Receipt;
                    if (outcome.Receipt?.State is not ("OwnerTransferred" or "Activated")) { state.Intent = null; session.TransferFrozen = false; }
                })) state.Token = null;
                continue;
            }
            if(state.Intent is not {} intent || session.Lease is null || session.Fighter is not {} fighter || session.AssetOperation is not null ||
                session.PendingIo is not null || fighter.AbilityContact is not null || fighter.AbilityHitRecovery is not null || fighter.AbilityComboHit is not null || fighter.AbilityDropHit is not null || HasUnresolvedKill(fighter) || HasSocialPending(session) || HasRoomPending(session) || HasCommunityPending(session) || HasNpcClose(session) || NpcTransitionPending(session))continue;
            var sourceMap=_nodeMembership!.Lease(Location(fighter.MapKey));
            if(sourceMap is null){state.Intent=null;session.TransferFrozen=false;TransferReply(session,intent.TransferId,false,"map_lease_lost","Rejected");continue;}
            var source=_content.Preview().Maps.Single(m=>m.MapId==fighter.MapKey.MapId);
            int mapId=source.MapId,x=session.Character!.X,y=session.Character.Y;
            ScriptPortalBinding? script=null;
            if (state.Destination is {} assigned) { mapId = assigned.MapId; x = assigned.X; y = assigned.Y; }
            else if(intent.PortalId.Length>0)
            {
                if(!WorldAdminPortalEnabled(session,intent.PortalId)){state.Intent=null;TransferReply(session,intent.TransferId,false,"portal_disabled","Rejected");continue;}
                var portal=source.Portals.SingleOrDefault(p=>p.Id==intent.PortalId);
                bool scripted=portal?.Kind=="script";
                if(portal is null || intent.TargetChannelId!=session.Binding.ChannelId || !scripted&&intent.TargetMapId!=0 && intent.TargetMapId!=portal.TargetMapId ||
                    Math.Abs((long)x-portal.X)>(scripted?100:48) || Math.Abs((long)y-portal.Y)>(scripted?100:96))
                {state.Intent=null;TransferReply(session,intent.TransferId,false,"portal_destination_invalid","Rejected");continue;}
                if(scripted)script=new(portal.Id,portal.X,portal.Y);
                else
                {
                    var target=_content.Preview().Maps.SingleOrDefault(m=>m.MapId==portal.TargetMapId);
                    var destination=target?.Portals.SingleOrDefault(p=>p.Id==portal.TargetPortal);
                    if(destination is null){state.Intent=null;TransferReply(session,intent.TransferId,false,"target_portal_missing","Rejected");continue;}
                    mapId=portal.TargetMapId;x=destination.X;y=destination.Y;
                }
            }
            session.TransferFrozen=true;fighter.Active=false;fighter.Attack=null;
            var owner=Owner(session);var checkpoint=session.Character!;long inventory=fighter.Inventory!.Revision,baseline=session.WorldBaseline,generation=session.Binding.SessionGeneration;
            var targetLocation=new CombatLocation(session.Binding.WorldId,intent.TargetChannelId,mapId,state.Destination?.InstanceId??session.Projection!.Key.InstanceId);string hash=_content.Preview().ContentHash;
            var io=new IoContext(session.Binding.SessionId,generation,owner.OwnerEpoch,Guid.NewGuid());state.Token=io.RequestToken;
            if(!_io.Begin(io,()=>RunTransfer(intent.TransferId,owner,sourceMap.Fence,targetLocation,checkpoint,inventory,x,y,generation,baseline,hash,script,intent.PortalId),completion=>
            {
                if(state.Token!=completion.Context.RequestToken)return;state.Token=null;
                if(!SocialCurrent(session,completion.Context))return;
                if(completion.Result is not TransferOutcome outcome){state.RetryAt=Environment.TickCount64+1000;return;}
                if(outcome.Code=="AlreadyCommitted")
                {state.Intent=null;session.TransferFrozen=false;TransferReply(session,intent.TransferId,true,"AlreadyCommitted","Resolved");return;}
                if(outcome.Receipt?.State is "OwnerTransferred" or "Activated")
                {state.Receipt=outcome.Receipt;TransferReply(session,intent.TransferId,true,"OwnerTransferred","OwnerTransferred",outcome.Receipt);return;}
                state.Intent=null;session.TransferFrozen=false;TransferReply(session,intent.TransferId,false,outcome.Code,outcome.Receipt?.State??"Rejected");
                if (state.Destination is not null) { session.Closing = true; CloseSocketSession(session); }
            }))state.Token=null;
        }
    }
    private async Task<TransferOutcome> RunTransfer(Guid id,CombatOwner owner,MapLeaseFence source,CombatLocation target,CharacterState checkpoint,long inventory,int x,int y,long generation,long baseline,string hash,ScriptPortalBinding? script=null,string portalId="")
    {
        var fence=await _coordinatorClient.PostAsync<CoordinatorFence>(_coordinatorBase,"/internal/coordinator/fence",new{worldId=source.Location.WorldId})??throw new IOException("coordinator_fence_missing");
        var known=await _repository.QueryTransferAsync(id);
        if(known is not null && Guid.Parse(known.CharacterId)!=Guid.Parse(owner.CharacterId))return new(null,"transfer_payload_conflict");
        if(known?.State is "OwnerTransferred" or "Activated")return new(known,known.SourceOwnerEpoch==owner.OwnerEpoch?"OwnerTransferred":"AlreadyCommitted");
        if(known?.State=="Cancelled")return new(known,"transfer_cancelled");
        try
        {
            if(script is not null)
            {
                var destination=await _repository.ResolveScriptPortalAsync(owner,source.Location,script,checkpoint.X,checkpoint.Y);
                var map=_content.Preview().Maps.SingleOrDefault(m=>m.MapId==destination.MapId);
                var arrival=map?.Portals.SingleOrDefault(p=>p.Id==destination.PortalId);
                if(arrival is null)throw new PersistenceException("target_portal_missing");
                target=target with{MapId=map!.MapId};x=arrival.X;y=arrival.Y;
            }
            var route=await _repository.ResolveMapRouteAsync(target);
            var prepared=await _repository.PrepareTransferAsync(new(id,fence,owner,source,route.Fence,checkpoint,inventory,x,y,generation,baseline,hash,script,portalId));
            var ready=await _coordinatorClient.PostAsync<TransferReadinessResult>(route.Node.HttpBase,"/internal/transfers/ready",new TransferReadinessRequest(id,hash));
            if(ready?.Ready!=true)throw new PersistenceException("target_not_ready");
            await _repository.MarkTransferTargetReadyAsync(new(id,fence,prepared.TargetMap.Owner));
            return new(await _coordinatorClient.PostAsync<TransferReceipt>(_coordinatorBase,"/internal/transfers/commit",new TransferStepCommand(id,fence,source.Owner))??throw new IOException("transfer_commit_response_missing"),"OwnerTransferred");
        }
        catch(Exception error)when(error is PersistenceException or ServiceResponseException)
        {
            known=await _repository.QueryTransferAsync(id);
            if(known?.State is "OwnerTransferred" or "Activated")return new(known,"OwnerTransferred");
            var code=error is PersistenceException p?p.Code:((ServiceResponseException)error).Code;
            if(code is "service_unavailable" or "coordinator_lease_lost")throw;
            if(known?.State is "Prepared" or "TargetReady")known=await _repository.CancelTransferAsync(new(id,fence,source.Owner));
            return new(known,code);
        }
    }
    private void AcceptTransferAttach(RuntimeSession session,TransferAttach request,NodeEnvelope envelope)
    {
        if(_nodeMembership?.Enabled!=true || session.Lease is not null || session.PendingIo is not null)return;
        if (envelope.CharacterId == Guid.Empty || envelope.AdmissionId == Guid.Empty || envelope.CharacterOwnerEpoch <= 0 || envelope.RouteEpoch <= 0) { CloseSocketSession(session); return; }
        session.Binding.CharacterId = envelope.CharacterId; session.Binding.AdmissionId = envelope.AdmissionId;
        session.Binding.WorldId = envelope.WorldId; session.Binding.ChannelId = envelope.ChannelId;
        session.Binding.CharacterOwnerEpoch = envelope.CharacterOwnerEpoch; session.Binding.RouteEpoch = envelope.RouteEpoch; session.Binding.AdmissionExpiresAt = envelope.AdmissionExpiresAt;
        var claim = new TransferAttachClaim(session.Binding.GatewayId, session.Binding.SessionId, session.Binding.SessionGeneration);
        ulong authRequest = PacketCodec.ReadHeader(envelope.Packet).RequestId;
        var target=_nodeMembership.Identity;long start=Environment.TickCount64;
        var io=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,0,Guid.NewGuid());session.PendingIo=io.RequestToken;
        if(!_io.Begin(io,()=>_repository.LoadTransferForAttachAsync(request.TransferId,target,claim),completion=>
        {
            if(!Current(session,completion))return;session.PendingIo=null;
            if(completion.Result is not TransferActivation loaded){_log.LogWarning("Transfer attach load rejected: {Reason}",ErrorCode(completion.Error));CloseSocketSession(session);DeleteSession(session.Binding.SessionId);return;}
            var receipt=loaded.Transfer;var activation=loaded.Activation;
            if(Guid.Parse(receipt.CharacterId)!=session.Binding.CharacterId || Guid.Parse(receipt.TargetAdmissionId)!=session.Binding.AdmissionId ||
                (!loaded.Resumed && receipt.SessionGeneration!=session.Binding.SessionGeneration) || receipt.TargetMap.Owner!=target || receipt.ContentHash!=_content.Preview().ContentHash ||
                receipt.TargetOwnerEpoch!=session.Binding.CharacterOwnerEpoch || receipt.RouteEpoch!=session.Binding.RouteEpoch)
            {_log.LogWarning("Transfer attach binding rejected");CloseSocketSession(session);DeleteSession(session.Binding.SessionId);return;}
            session.Lease=activation.Lease;session.Character=activation.Character.State;session.InitialAssets=activation.Assets;
            session.LeaseDeadline=start+9000;session.NextHeartbeat=Environment.TickCount64+2000;session.TransferFrozen=true;session.WorldBaseline=receipt.BaselineId;
            RegisterWorld(session,activation.Character.Name,receipt.TargetMap.Location.InstanceId);RegisterNpc(session,activation.Npc);
            _transfers[session]=new(){Receipt=receipt,Attached=true,ResumeAuth=loaded.Resumed,AuthRequest=authRequest};
        })){session.PendingIo=null;CloseSocketSession(session);}
    }
    private void ForgetTransfer(RuntimeSession session)=>_transfers.Remove(session);
}
