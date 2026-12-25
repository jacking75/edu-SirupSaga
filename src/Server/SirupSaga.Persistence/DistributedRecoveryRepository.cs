using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public Task<TransferReceipt> RecoverCommittedTransferAsync(TransferRecoveryCommand recovery, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        var (r, original) = await LockTransfer(s, tx, recovery.Coordinator, recovery.TransferId, token); now = await NowAsync(s, tx, token);
        Require(r.State is "OwnerTransferred" or "Activated", "transfer_state_invalid");
        Require(recovery.NewTarget.Location == r.TargetMap.Location, "transfer_recovery_location_mismatch");
        await ValidateMapLease(s, tx, now, recovery.NewTarget, false, token);
        var cid = Id(r.CharacterId); var aid = Id(r.TargetAdmissionId);
        Require(await ExecuteAsync(s, "UPDATE Characters SET Revision=Revision WHERE CharacterId=@cid", new { cid }, tx, token) == 1, "character_not_found");
        now = await NowAsync(s, tx, token);
        // 재전송은 새 owner가 살아 있으면 같은 영수증을 반환한다. 기존 live owner를 바꾸지는 않는다.
        if (r.TargetMap == recovery.NewTarget)
        {
            Require(r.TargetMap != original.TargetMap, "transfer_target_still_live");
            await ValidateDistributedCharacter(s, tx, now, cid, r.TargetMap.Owner.OwnerId, r.TargetMap.Location, token);
            Require(await ScalarAsync(s, "SELECT COUNT(*) FROM CharacterLeases WHERE CharacterId=@cid AND OwnerNodeId=@owner AND OwnerEpoch=@epoch AND LeaseUntil>@now", new { cid, owner = r.TargetMap.Owner.OwnerId, epoch = r.TargetOwnerEpoch, now }, tx, token) == 1, "lease_lost");
            return r;
        }
        bool oldNodeAlive = await ScalarAsync(s, "SELECT COUNT(*) FROM GameNodes WHERE NodeId=@node AND Incarnation=@inc AND HeartbeatUntil>@now", new { node = r.TargetMap.Owner.NodeId, inc = r.TargetMap.Owner.Incarnation.ToString("N"), now }, tx, token) == 1;
        bool oldMapAlive = await ScalarAsync(s, "SELECT COUNT(*) FROM MapLeases WHERE WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance AND OwnerNodeId=@node AND OwnerIncarnation=@inc AND OwnerEpoch=@epoch AND LeaseUntil>@now",
            new { world = r.TargetMap.Location.WorldId, channel = r.TargetMap.Location.ChannelId, map = r.TargetMap.Location.MapId, instance = r.TargetMap.Location.InstanceId.ToString("N"), node = r.TargetMap.Owner.NodeId, inc = r.TargetMap.Owner.Incarnation.ToString("N"), epoch = r.TargetMap.OwnerEpoch, now }, tx, token) == 1;
        Require(!oldNodeAlive || !oldMapAlive, "transfer_target_still_live");
        var routes = await ReadAsync(s, "SELECT * FROM CharacterRoutes WHERE CharacterId=@cid", new { cid }, tx, token);
        Require(routes.Count == 1 && routes[0].Text("TransferId") == r.TransferId.ToString("N") && routes[0].Long("RouteEpoch") == r.RouteEpoch && routes[0].Text("OwnerNodeId") == r.TargetMap.Owner.NodeId && routes[0].Text("OwnerIncarnation") == r.TargetMap.Owner.Incarnation.ToString("N"), "transfer_route_conflict");
        var leases = await ReadAsync(s, "SELECT * FROM CharacterLeases WHERE CharacterId=@cid", new { cid }, tx, token);
        var admissions = await ReadAsync(s, "SELECT a.*,account.AuthRevision AS CurrentAuthRevision FROM ChannelAdmissions a JOIN Accounts account ON account.AccountId=a.AccountId WHERE a.AdmissionId=@aid AND a.CharacterId=@cid", new { aid, cid }, tx, token);
        Require(leases.Count == 1 && admissions.Count == 1, "admission_missing");
        var lease = leases[0]; var admission = admissions[0];
        Require(lease.Long("OwnerEpoch") == r.TargetOwnerEpoch && (lease.Text("OwnerNodeId") == r.TargetMap.Owner.OwnerId || lease.Null("OwnerNodeId") && admission.Text("State") == "released" && lease.Long("LeaseUntil") == 0), "lease_lost");
        Require(admission.Long("AuthRevision") == admission.Long("CurrentAuthRevision") && await ScalarAsync(s, "SELECT COUNT(*) FROM AuthSessions WHERE AccountId=@account AND AuthRevision=@auth AND ExpiresAt>@now", new { account = admission.Text("AccountId"), auth = admission.Long("AuthRevision"), now }, tx, token) == 1, "session_invalid");
        long until = now + 10_000;
        if (admission.Text("State") == "released")
        {
            Require(await ExecuteAsync(s, "UPDATE Channels SET Active=Active+1,Revision=Revision+1,UpdatedAt=@now WHERE WorldId=@world AND ChannelId=@channel AND State='open' AND Pending+Active<Capacity", new { now, world = r.TargetMap.Location.WorldId, channel = r.TargetMap.Location.ChannelId }, tx, token) == 1, "channel_full");
            Require(await ExecuteAsync(s, "UPDATE Characters SET AdmissionId=@aid,Revision=Revision+1 WHERE CharacterId=@cid AND AdmissionId IS NULL", new { aid, cid }, tx, token) == 1, "character_active");
            Require(await ExecuteAsync(s, "UPDATE ChannelAdmissions SET State='active',ExpiresAt=@until WHERE AdmissionId=@aid AND State='released'", new { until, aid }, tx, token) == 1, "admission_missing");
        }
        else
        {
            Require(admission.Text("State") == "active", "admission_missing");
            Require(await ScalarAsync(s, "SELECT COUNT(*) FROM Characters WHERE CharacterId=@cid AND AdmissionId=@aid", new { cid, aid }, tx, token) == 1, "character_active");
            await ExecuteAsync(s, "UPDATE ChannelAdmissions SET ExpiresAt=@until WHERE AdmissionId=@aid AND State='active'", new { until, aid }, tx, token);
        }
        Require(await ExecuteAsync(s, "UPDATE CharacterLeases SET OwnerNodeId=@owner,OwnerEpoch=OwnerEpoch+1,LeaseUntil=@until,Revision=Revision+1 WHERE CharacterId=@cid AND OwnerEpoch=@epoch AND Revision=@revision", new { owner = recovery.NewTarget.Owner.OwnerId, until, cid, epoch = r.TargetOwnerEpoch, revision = lease.Long("Revision") }, tx, token) == 1, "lease_lost");
        var route = await SetCharacterRoute(s, tx, cid, recovery.NewTarget, r.TransferId, true, token);
        var fresh = await NowAsync(s, tx, token);
        await ValidateCoordinator(s, tx, fresh, recovery.Coordinator, token);
        await ValidateMapLease(s, tx, fresh, recovery.NewTarget, false, token);
        Require(until > fresh, "lease_lost");
        // 원 source checkpoint를 재적용하지 않는다. SQL 현재 위치·HP·내구 자산을 그대로 유지한다.
        return await StoreTransfer(s, tx, r with { TargetMap = recovery.NewTarget }, "OwnerTransferred", token, checked(r.TargetOwnerEpoch + 1), route, until);
    }, ct);
}
