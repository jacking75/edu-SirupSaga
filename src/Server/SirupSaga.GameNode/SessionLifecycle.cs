using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private void AuthenticateSession(RuntimeSession session, NodeEnvelope envelope, ulong request)
    {
        if (session.Lease is not null || envelope.AdmissionId == Guid.Empty || envelope.CharacterId == Guid.Empty ||
            envelope.WorldId <= 0 || envelope.ChannelId <= 0)
        {
            session.Results.Add((PacketId.AuthResult, request, Rejected(session, "ticket_rejected"))); return;
        }
        Guid admissionId = envelope.AdmissionId;
        Guid characterId = envelope.CharacterId;
        int worldId = envelope.WorldId, channelId = envelope.ChannelId;
        long start = Environment.TickCount64;
        var context = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, 0, Guid.NewGuid());
        session.PendingIo = context.RequestToken;
        if (!_io.Begin(context, async () =>
        {
            async Task<AdmissionActivation> Activate()
            {
                if(_nodeMembership?.Enabled!=true)return await _repository.ActivateAndLoadAsync(admissionId.ToString("D"),_nodeId);
                var route=await _repository.ResolveAdmissionRouteAsync(admissionId.ToString("D"));
                _nodeMembership.Track(route);
                return await _repository.ActivateDistributedAndLoadAsync(admissionId.ToString("D"),_nodeMembership.Identity,route.Fence);
            }
            try { return await Activate(); }
            catch
            {
                try { await _repository.CancelAdmissionAsync(admissionId.ToString("D")); }
                catch (PersistenceException error) when (error.Code == "character_active")
                {
                    // Resolve an ambiguous activation commit through the same
                    // admission and owner, rather than generating a new request.
                    return await Activate();
                }
                throw;
            }
        }, completion =>
        {
            if (!Current(session, completion)) return;
            session.PendingIo = null;
            if (completion.Error is not null || completion.Result is not AdmissionActivation activation)
            {
                session.Results.Add((PacketId.AuthResult, request, Rejected(session, ErrorCode(completion.Error))));
                if (session.Closing) DeleteSession(session.Binding.SessionId);
                return;
            }
            session.Lease = activation.Lease; session.Character = activation.Character.State;
            session.InitialAssets = activation.Assets;
            session.Binding.CharacterId = characterId; session.Binding.AdmissionId = admissionId;
            session.Binding.WorldId = worldId; session.Binding.ChannelId = channelId;
            session.Binding.CharacterOwnerEpoch = activation.Lease.OwnerEpoch;
            session.Binding.RouteEpoch = activation.RouteEpoch;
            session.Binding.AdmissionExpiresAt = activation.Lease.LeaseUntil;
            session.LeaseDeadline = start + 9000;
            session.NextHeartbeat = Environment.TickCount64 + 2000;
            if (Guid.Parse(activation.Character.CharacterId) != characterId || activation.Lease.WorldId != worldId || activation.Lease.ChannelId != channelId ||
                Environment.TickCount64 >= session.LeaseDeadline) session.Closing = true;
            if (!session.Closing)
            {
                try { RegisterWorld(session, activation.Character.Name,activation.InstanceId); }
                catch (Exception error) when (error is ProtocolViolationException or SirupSaga.Physics.PhysicsException)
                { session.Closing = true; CloseSocketSession(session); return; }
                RegisterNpc(session,activation.Npc);
                session.Results.Add((PacketId.AuthResult, request, new AuthResult
                {
                    Accepted = true, Code = _nodeMembership?.Enabled == true ? "active_distributed" : "active", CharacterId = characterId, WorldId = worldId, ChannelId = channelId,
                    AdmissionId = admissionId, OwnerEpoch = activation.Lease.OwnerEpoch, SessionGeneration = session.Binding.SessionGeneration
                }));
            }
        }))
        {
            session.PendingIo = null;
            session.Results.Add((PacketId.AuthResult, request, Rejected(session, "io_busy")));
        }
    }
    private void MaintainSessions()
    {
        long now = Environment.TickCount64;
        foreach (var session in _sessions.Values.ToArray())
        {
            if (session.Peer.Stop.IsCancellationRequested) session.Closing = true;
            if(session.LeaseFailed && !SourceHandoffPending(session))session.Closing=true;
            if (session.Lease is not null && now >= session.LeaseDeadline) { session.Closing = true; session.LeaseFailed = true; }
            if (session.Closing) UnregisterWorld(session);
            if (session.PendingIo is not null) continue;
            if(TransferCommitted(session)){if(session.Closing)DeleteSession(session.Binding.SessionId);continue;}
            if(HasTransferPending(session)) {if(!session.LeaseFailed && session.Lease is not null && now>=session.NextHeartbeat)BeginHeartbeat(session);continue;}
            if (session.AssetOperation is not null || HasSocialPending(session) || HasRoomPending(session) || HasCommunityPending(session) || HasNpcClose(session) || NpcTransitionPending(session) || session.Fighter is { } fighter && (HasUnresolvedKill(fighter) || fighter.AbilityContact is not null || fighter.AbilityHitRecovery is not null || fighter.AbilityComboHit is not null || fighter.AbilityDropHit is not null))
            {
                if (session.Lease is not null && now >= session.NextHeartbeat) BeginHeartbeat(session);
                continue;
            }
            if (session.Closing)
            {
                if (session.Lease is null || session.Character is null) { DeleteSession(session.Binding.SessionId); continue; }
                if (now >= session.NextSaveRetry && EnsureRoomLeave(session) && EnsureEventLeave(session) && EnsureEconomyLeave(session)) BeginFinalSave(session);
            }
            else if (session.Lease is not null && now >= session.NextHeartbeat) BeginHeartbeat(session);
        }
    }
    private void BeginHeartbeat(RuntimeSession session)
    {
        var lease = session.Lease!;
        long start = Environment.TickCount64;
        var context = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, lease.OwnerEpoch, Guid.NewGuid());
        session.PendingIo = context.RequestToken;
        if (!_io.Begin(context, () => _repository.RenewLeaseAsync(lease.CharacterId, _nodeId, lease.OwnerEpoch), completion =>
        {
            if (!Current(session, completion)) return;
            session.PendingIo = null;
            if (completion.Error is not null)
            {
                // SQL 인계 commit 뒤 old heartbeat가 먼저 완료될 수 있다.
                // 계산은 동결한 채 같은 TransferId의 commit/query 결과를 기다린다.
                // 현재 보수적인 lease deadline은 연장하지 않는다.
                if(OwnerFenceLost(completion.Error) && SourceHandoffPending(session))
                {++_sourceHeartbeatDeferrals;session.LeaseFailed=true;session.NextHeartbeat=long.MaxValue;return;}
                if (OwnerFenceLost(completion.Error)) session.LeaseFailed = true;
                session.Closing = true; CloseSocketSession(session);
            }
            else
            {
                session.LeaseDeadline = start + 9000; session.NextHeartbeat = Environment.TickCount64 + 2000;
                session.Lease = lease with { LeaseUntil = (long)completion.Result! };
            }
        })) { session.PendingIo = null; session.NextHeartbeat = start + 100; }
    }
    private void BeginFinalSave(RuntimeSession session)
    {
        var lease = session.Lease!;
        session.CloseSaveId ??= Guid.NewGuid(); session.CloseSnapshot ??= ClosingTransferSnapshot(session);
        string saveId = session.CloseSaveId.Value.ToString("D");
        CharacterState snapshot = session.CloseSnapshot;
        var context = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, lease.OwnerEpoch, Guid.NewGuid());
        session.PendingIo = context.RequestToken;
        if (!_io.Begin(context, async () =>
        {
            await _repository.SaveAndReleaseAsync(lease.CharacterId, lease.OwnerEpoch, snapshot, saveId);
            return true;
        }, completion =>
        {
            if (!Current(session, completion)) return;
            session.PendingIo = null;
            if (OwnerFenceLost(completion.Error))
            { CloseSocketSession(session); DeleteSession(session.Binding.SessionId); return; }
            if (completion.Error is not null)
            { session.NextSaveRetry = Environment.TickCount64 + 1000; return; }
            if (session.LeaveRequested && !session.Peer.Stop.IsCancellationRequested)
            {
                UnregisterWorld(session);
                session.Results.Add((PacketId.LeaveResult, session.LeaveRequestId, new LeaveResult { Saved = true }));
                session.Lease = null; session.Character = null; session.Closing = false; session.LeaveRequested = false;
                session.Movement = null; session.PortalRejections.Clear();
                ForgetTransfer(session); ForgetEvent(session); ForgetEconomy(session); ForgetSocial(session); ForgetRoom(session); ForgetCommunity(session); ForgetChair(session); ForgetWorldAdmin(session); ForgetAbility(session); ForgetNpc(session); ForgetCombat(session);
                session.Binding.CharacterId = Guid.Empty; session.Binding.AdmissionId = Guid.Empty; session.Binding.CharacterOwnerEpoch = 0;
                session.CloseSaveId = null; session.CloseSnapshot = null;
            }
            else DeleteSession(session.Binding.SessionId);
        })) { session.PendingIo = null; session.NextSaveRetry = Environment.TickCount64 + 100; }
    }
    private bool Current(RuntimeSession session, IoCompletion completion) =>
        _sessions.TryGetValue(completion.Context.SessionId, out var current) && ReferenceEquals(current, session) &&
        session.Binding.SessionGeneration == completion.Context.Generation && session.PendingIo == completion.Context.RequestToken &&
        (completion.Context.OwnerEpoch == 0 || session.Lease?.OwnerEpoch == completion.Context.OwnerEpoch);
    private static bool OwnerFenceLost(Exception? error) => error is PersistenceException p &&
        p.Code is "lease_lost" or "node_lease_lost" or "map_lease_lost" or "character_route_conflict" or "character_route_mismatch";
    private static string ErrorCode(Exception? error) => error is PersistenceException known ? known.Code : "activation_failed";
    private static AuthResult Rejected(RuntimeSession session, string code) => new()
    { Accepted = false, Code = code, SessionGeneration = session.Binding.SessionGeneration };
    private static void CloseSocketSession(RuntimeSession session)
    {
        if (!session.Peer.Outbound.TryWrite(new NodeEnvelope
        {
            SessionId = session.Binding.SessionId, GatewayId = session.Binding.GatewayId,
            SessionGeneration = session.Binding.SessionGeneration, CharacterOwnerEpoch = session.Binding.CharacterOwnerEpoch,
            RouteEpoch = session.Binding.RouteEpoch, Packet = []
        })) session.Peer.Abort();
    }
}
