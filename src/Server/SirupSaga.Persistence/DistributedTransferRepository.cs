using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static TransferReceipt Transfer(Row row)
    {
        var receipt=JsonSerializer.Deserialize<TransferReceipt>(row.Text("ResultJson"))??throw new PersistenceException("transfer_receipt_invalid");
        return row.ContainsKey("Superseded")&&row.Int("Superseded")!=0?receipt with{State="Superseded"}:receipt;
    }
    private static TransferPrepareCommand TransferCommand(Row row) => JsonSerializer.Deserialize<TransferPrepareCommand>(row.Text("CommandJson")) ?? throw new PersistenceException("transfer_command_invalid");
    private static Task<List<Row>> ReadTransfer(DbSession s, DbTransaction? tx, Guid id, CancellationToken ct) => ReadAsync(s, "SELECT t.*,EXISTS(SELECT 1 FROM CharacterTransferSupersessions supersession WHERE supersession.TransferId=t.TransferId) AS Superseded FROM CharacterTransfers t WHERE t.TransferId=@id", new { id = id.ToString("N") }, tx, ct);
    public async Task<TransferReceipt?> QueryTransferAsync(Guid transferId, CancellationToken ct = default)
    {
        await using var s = await sessions.OpenAsync(ct); var rows = await ReadTransfer(s, null, transferId, ct); return rows.Count == 0 ? null : Transfer(rows[0]);
    }
    // 인계 상태: Prepared → TargetReady → OwnerTransferred → Activated. Prepared·TargetReady만 Cancelled로 갈 수 있다.
    // 각 단계는 한 트랜잭션이고 World 잠금 아래에서 coordinator·lease를 다시 확인한다.
    //  - 이미 지난 단계를 다시 부르면 저장된 영수증을 그대로 돌려준다(쓰기 없음).
    //  - 같은 TransferId의 다른 내용은 transfer_payload_conflict다.
    //  - 소유권을 옮기는 것은 CommitTransferAsync 하나다. 그 뒤의 취소는 transfer_commit_irreversible이다.
    // 응답을 잃은 호출자는 QueryTransferAsync로 상태를 읽은 뒤 그 다음 단계를 부른다.
    public Task<TransferReceipt> PrepareTransferAsync(TransferPrepareCommand command, CancellationToken ct = default)
    {
        command = command with { Source = Normalize(command.Source) };
        Require(command.TransferId != Guid.Empty && command.SourceMap.Location.WorldId == command.TargetMap.Location.WorldId && command.Coordinator.WorldId == command.SourceMap.Location.WorldId &&
            command.Source.NodeId == command.SourceMap.Owner.OwnerId && command.SourceMap.Location != command.TargetMap.Location && command.Checkpoint.MapId == command.SourceMap.Location.MapId &&
            command.InventoryRevision >= 0 && command.SessionGeneration > 0 && command.BaselineId > 0 && command.ContentHash.Length == 64 && command.ContentHash.All(char.IsAsciiHexDigit) &&
            command.TargetX is >= -32768 and <= 32768 && command.TargetY is >= -32768 and <= 32768, "transfer_invalid");
        var hashed=command with { Coordinator = new(command.Coordinator.WorldId, new("", Guid.Empty), 0) };
        // 031 이전 영수증은 optional Script 필드가 없던 JSON 순서를 보존한다.
        object semantic=hashed.Script is null&&hashed.PortalId.Length==0?new{hashed.TransferId,hashed.Coordinator,hashed.Source,hashed.SourceMap,hashed.TargetMap,
            hashed.Checkpoint,hashed.InventoryRevision,hashed.TargetX,hashed.TargetY,hashed.SessionGeneration,hashed.BaselineId,hashed.ContentHash}:hashed;
        var hash = CombatHash(semantic);
        return TransactionAsync(async (s, tx, now, token) =>
        {
            await LockSocialWorld(s, tx, command.Coordinator.WorldId, token); now = await NowAsync(s, tx, token); await ValidateCoordinator(s, tx, now, command.Coordinator, token);
            var old = await ReadTransfer(s, tx, command.TransferId, token);
            if (old.Count == 1) { Require(old[0].Text("PayloadHash") == hash, "transfer_payload_conflict"); return Transfer(old[0]); }
            await ValidateMapLease(s, tx, now, command.SourceMap, true, token); await ValidateMapLease(s, tx, now, command.TargetMap, false, token);
            await LockCombatOwner(s, tx, now, command.Source, command.SourceMap.Location, token);
            await ValidatePortalEnabled(s,tx,command.SourceMap.Location,command.Script?.PortalId??command.PortalId,token);
            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM BoatPassengers WHERE CharacterId=@character AND Status IN('Boarded','Flying') AND (WorldId<>@world OR ChannelId<>@channel)",
                new{character=command.Source.CharacterId,world=command.TargetMap.Location.WorldId,channel=command.TargetMap.Location.ChannelId},tx,token)==0,"boat_channel_change_forbidden");
            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM NpcTimedWarps WHERE CharacterId=@character AND Status IN('Pending','Ready') AND (WorldId<>@world OR ChannelId<>@channel)",
                new{character=command.Source.CharacterId,world=command.TargetMap.Location.WorldId,channel=command.TargetMap.Location.ChannelId},tx,token)==0,"npc_timed_channel_change_forbidden");
            Require(await ScalarAsync(s, "SELECT COUNT(*) FROM CharacterTransfers WHERE CharacterId=@character AND State IN('Prepared','TargetReady','OwnerTransferred') AND "+UnsupersededTransfer, new { character = command.Source.CharacterId }, tx, token) == 0, "character_transferring");
            var assets = await LoadAssets(s, tx, command.Source.CharacterId, false, token);
            Require(assets.BaseState.StatsRevision == command.Checkpoint.StatsRevision && assets.Inventory.Revision == command.InventoryRevision, "transfer_asset_revision_conflict");
            Require(command.Checkpoint.Hp >= 0 && command.Checkpoint.Hp <= assets.EffectiveStats.MaxHp && command.Checkpoint.Mp >= 0 && command.Checkpoint.Mp <= assets.EffectiveStats.MaxMp, "transfer_vitals_invalid");
            if(command.Script is{} script)
                await ValidateScriptPortal(s,tx,await NowAsync(s,tx,token),command.Source,command.SourceMap.Location,script,command.Checkpoint,command.TargetMap.Location,command.TransferId,token);
            var sourceAdmission = (await ReadAsync(s, "SELECT * FROM ChannelAdmissions WHERE AdmissionId=@admission", new { admission = command.Source.AdmissionId }, tx, token)).Single();
            var targetAdmission = command.Source.AdmissionId; long expires = now + 10_000;
            if (command.SourceMap.Location.ChannelId != command.TargetMap.Location.ChannelId)
            {
                targetAdmission = NewId();
                if(await ExecuteAsync(s, "UPDATE Channels SET Pending=Pending+1,Revision=Revision+1,UpdatedAt=@now WHERE WorldId=@world AND ChannelId=@channel AND State='open' AND Pending+Active<Capacity", new { now, world = command.TargetMap.Location.WorldId, channel = command.TargetMap.Location.ChannelId }, tx, token)!=1)
                {
                    var channels=await ReadAsync(s,"SELECT State FROM Channels WHERE WorldId=@world AND ChannelId=@channel",new{world=command.TargetMap.Location.WorldId,channel=command.TargetMap.Location.ChannelId},tx,token);
                    throw new PersistenceException(channels.Count==1&&channels[0].Text("State")=="open"?"channel_full":"channel_closed");
                }
                await ExecuteAsync(s, "INSERT INTO ChannelAdmissions(AdmissionId,AccountId,CharacterId,WorldId,ChannelId,AuthRevision,State,ExpiresAt) VALUES(@admission,@account,@character,@world,@channel,@auth,'pending',@expires)",
                    new { admission = targetAdmission, account = sourceAdmission.Text("AccountId"), character = command.Source.CharacterId, world = command.TargetMap.Location.WorldId, channel = command.TargetMap.Location.ChannelId, auth = sourceAdmission.Long("AuthRevision"), expires }, tx, token);
            }
            var routes = await ReadAsync(s, "SELECT RouteEpoch FROM CharacterRoutes WHERE CharacterId=@character", new { character = command.Source.CharacterId }, tx, token); Require(routes.Count == 1, "character_route_missing");
            var receipt = new TransferReceipt(command.TransferId, "Prepared", 1, PublicId(command.Source.CharacterId), PublicId(command.Source.AdmissionId), PublicId(targetAdmission), command.SourceMap, command.TargetMap,
                command.Source.OwnerEpoch, 0, routes[0].Long("RouteEpoch"), command.SessionGeneration, command.BaselineId, command.ContentHash, command.TargetX, command.TargetY, expires);
            var fresh = await NowAsync(s, tx, token);
            await ValidateCoordinator(s, tx, fresh, command.Coordinator, token);
            await ValidateMapLease(s, tx, fresh, command.SourceMap, true, token);
            await ValidateMapLease(s, tx, fresh, command.TargetMap, false, token);
            await ValidateCombatOwner(s, tx, fresh, command.Source, command.SourceMap.Location, token);
            Require(expires > fresh, "transfer_expired_or_state_invalid");
            await ExecuteAsync(s, "INSERT INTO CharacterTransfers(TransferId,WorldId,CharacterId,PayloadHash,CommandJson,ResultJson,State,Revision,ExpiresAt,CreatedAt) VALUES(@id,@world,@character,@hash,@command,@result,'Prepared',1,@expires,@now)",
                new { id = command.TransferId.ToString("N"), world = command.Coordinator.WorldId, character = command.Source.CharacterId, hash, command = JsonSerializer.Serialize(command), result = JsonSerializer.Serialize(receipt), expires, now }, tx, token);
            return receipt;
        }, ct);
    }
    private async Task<(TransferReceipt Receipt, TransferPrepareCommand Command)> LockTransfer(DbSession s, DbTransaction tx, CoordinatorFence coordinator, Guid id, CancellationToken ct)
    {
        await LockSocialWorld(s, tx, coordinator.WorldId, ct); var now = await NowAsync(s, tx, ct); await ValidateCoordinator(s, tx, now, coordinator, ct);
        var rows = await ReadTransfer(s, tx, id, ct); Require(rows.Count == 1 && rows[0].Int("WorldId") == coordinator.WorldId, "transfer_not_found");
        var receipt=Transfer(rows[0]);Require(receipt.State!="Superseded","transfer_superseded");
        return (receipt, TransferCommand(rows[0]));
    }
    private static async Task<TransferReceipt> StoreTransfer(DbSession s, DbTransaction tx, TransferReceipt previous, string state, CancellationToken ct, long? epoch = null, long? route = null, long? expires = null)
    {
        var next = previous with { State = state, Revision = checked(previous.Revision + 1), TargetOwnerEpoch = epoch ?? previous.TargetOwnerEpoch, RouteEpoch = route ?? previous.RouteEpoch, ExpiresAt = expires ?? previous.ExpiresAt };
        Require(await ExecuteAsync(s, "UPDATE CharacterTransfers SET State=@state,Revision=@revision,ResultJson=@json,ExpiresAt=@expires WHERE TransferId=@id AND Revision=@oldRevision", new { state, revision = next.Revision, json = JsonSerializer.Serialize(next), expires = next.ExpiresAt, id = next.TransferId.ToString("N"), oldRevision = previous.Revision }, tx, ct) == 1, "transfer_revision_conflict"); return next;
    }
    public Task<TransferReceipt> MarkTransferTargetReadyAsync(TransferStepCommand step, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        var (r, c) = await LockTransfer(s, tx, step.Coordinator, step.TransferId, token); now = await NowAsync(s, tx, token);
        Require(step.Node == r.TargetMap.Owner, "transfer_target_mismatch");
        if (r.State is "TargetReady" or "OwnerTransferred" or "Activated") return r;
        Require(r.State == "Prepared" && r.ExpiresAt > now, "transfer_expired_or_state_invalid");
        await ValidateMapLease(s, tx, now, r.TargetMap, false, token); await ValidateMapLease(s, tx, now, r.SourceMap, true, token);
        return await StoreTransfer(s, tx, r, "TargetReady", token);
    }, ct);
    public Task<TransferReceipt> CommitTransferAsync(TransferStepCommand step, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        var (r, c) = await LockTransfer(s, tx, step.Coordinator, step.TransferId, token); now = await NowAsync(s, tx, token);
        Require(step.Node == r.SourceMap.Owner, "transfer_source_mismatch");
        if (r.State is "OwnerTransferred" or "Activated") return r;
        Require(r.State == "TargetReady" && r.ExpiresAt > now, "transfer_expired_or_state_invalid");
        await ValidateMapLease(s, tx, now, r.SourceMap, true, token); await ValidateMapLease(s, tx, now, r.TargetMap, false, token);
        Require(await ExecuteAsync(s, "UPDATE Characters SET Revision=Revision WHERE CharacterId=@character", new { character = c.Source.CharacterId }, tx, token) == 1, "character_not_found");
        await ValidateCombatOwner(s, tx, await NowAsync(s, tx, token), c.Source, c.SourceMap.Location, token, allowTransfer: true);
        Require(await ScalarAsync(s, "SELECT COUNT(*) FROM CharacterLeases WHERE CharacterId=@character AND OwnerNodeId=@owner AND OwnerEpoch=@epoch AND LeaseUntil>@now", new { character = c.Source.CharacterId, owner = c.Source.NodeId, epoch = c.Source.OwnerEpoch, now }, tx, token) == 1, "lease_lost");
        var assets = await LoadAssets(s, tx, c.Source.CharacterId, false, token);
        Require(assets.BaseState.StatsRevision == c.Checkpoint.StatsRevision && assets.Inventory.Revision == c.InventoryRevision, "transfer_asset_revision_conflict");
        await ValidatePortalEnabled(s,tx,c.SourceMap.Location,c.Script?.PortalId??c.PortalId,token);
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM NpcTimedWarps WHERE CharacterId=@character AND Status IN('Pending','Ready') AND (WorldId<>@world OR ChannelId<>@channel)",
            new{character=c.Source.CharacterId,world=r.TargetMap.Location.WorldId,channel=r.TargetMap.Location.ChannelId},tx,token)==0,"npc_timed_channel_change_forbidden");
        if(c.Script is{} script)
            await ValidateScriptPortal(s,tx,await NowAsync(s,tx,token),c.Source,c.SourceMap.Location,script,c.Checkpoint,c.TargetMap.Location,c.TransferId,token);
        long leaseUntil = now + 10_000;
        if (r.SourceAdmissionId != r.TargetAdmissionId)
        {
            Require(await ExecuteAsync(s, "UPDATE ChannelAdmissions SET State='released' WHERE AdmissionId=@admission AND State='active'", new { admission = Id(r.SourceAdmissionId) }, tx, token) == 1, "admission_missing");
            Require(await ExecuteAsync(s, "UPDATE Channels SET Active=Active-1,Revision=Revision+1,UpdatedAt=@now WHERE WorldId=@world AND ChannelId=@channel AND Active>0", new { now, world = r.SourceMap.Location.WorldId, channel = r.SourceMap.Location.ChannelId }, tx, token) == 1, "admission_counter_conflict");
            Require(await ExecuteAsync(s, "UPDATE ChannelAdmissions SET State='active',ExpiresAt=@until WHERE AdmissionId=@admission AND State='pending' AND ExpiresAt>@now", new { until = leaseUntil, admission = Id(r.TargetAdmissionId), now }, tx, token) == 1, "admission_expired");
            Require(await ExecuteAsync(s, "UPDATE Channels SET Pending=Pending-1,Active=Active+1,Revision=Revision+1,UpdatedAt=@now WHERE WorldId=@world AND ChannelId=@channel AND State='open' AND Pending>0", new { now, world = r.TargetMap.Location.WorldId, channel = r.TargetMap.Location.ChannelId }, tx, token) == 1, "admission_counter_conflict");
        }
        else Require(await ExecuteAsync(s, "UPDATE ChannelAdmissions SET ExpiresAt=@until WHERE AdmissionId=@admission AND State='active'", new { until = leaseUntil, admission = Id(r.TargetAdmissionId) }, tx, token) == 1, "admission_missing");
        await WritePreviousMap(s,tx,c.Source.CharacterId,r.SourceMap.Location.MapId,r.TargetMap.Location.MapId,token);
        Require(await ExecuteAsync(s, "UPDATE Characters SET AdmissionId=@admission,MapId=@map,X=@x,Y=@y,FixedX=NULL,FixedY=NULL,Hp=@hp,Mp=@mp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@character AND AdmissionId=@sourceAdmission",
            new { admission = Id(r.TargetAdmissionId), map = r.TargetMap.Location.MapId, x = r.TargetX, y = r.TargetY, hp = c.Checkpoint.Hp, mp = c.Checkpoint.Mp, character = c.Source.CharacterId, sourceAdmission = c.Source.AdmissionId }, tx, token) == 1, "lease_lost");
        Require(await ExecuteAsync(s, "UPDATE CharacterLeases SET OwnerNodeId=@target,OwnerEpoch=OwnerEpoch+1,LeaseUntil=@until,Revision=Revision+1 WHERE CharacterId=@character AND OwnerNodeId=@source AND OwnerEpoch=@epoch AND LeaseUntil>@now", new { target = r.TargetMap.Owner.OwnerId, until = leaseUntil, character = c.Source.CharacterId, source = c.Source.NodeId, epoch = c.Source.OwnerEpoch, now }, tx, token) == 1, "lease_lost");
        // 정상 인계만 문 소유 epoch를 이어받는다. 채널 변경이나 crash 뒤 일반 로그인은 이전 문을 되살리지 않는다.
        if (r.SourceMap.Location.WorldId == r.TargetMap.Location.WorldId && r.SourceMap.Location.ChannelId == r.TargetMap.Location.ChannelId)
            await ExecuteAsync(s,"UPDATE MysticDoors SET OwnerEpoch=@targetEpoch WHERE OwnerCharacterId=@character AND OwnerEpoch=@sourceEpoch AND Active=1",
                new{targetEpoch=checked(c.Source.OwnerEpoch+1),character=c.Source.CharacterId,sourceEpoch=c.Source.OwnerEpoch},tx,token);
        else
            await ExecuteAsync(s,"UPDATE MysticDoors SET Active=0 WHERE OwnerCharacterId=@character AND OwnerEpoch=@sourceEpoch",
                new{character=c.Source.CharacterId,sourceEpoch=c.Source.OwnerEpoch},tx,token);
        var route = await SetCharacterRoute(s, tx, c.Source.CharacterId, r.TargetMap, r.TransferId, true, token);
        var fresh = await NowAsync(s, tx, token);
        await ValidateCoordinator(s, tx, fresh, step.Coordinator, token);
        await ValidateMapLease(s, tx, fresh, r.SourceMap, true, token);
        await ValidateMapLease(s, tx, fresh, r.TargetMap, false, token);
        Require(leaseUntil > fresh && r.ExpiresAt > fresh, "transfer_expired_or_state_invalid");
        return await StoreTransfer(s, tx, r, "OwnerTransferred", token, checked(c.Source.OwnerEpoch + 1), route, leaseUntil);
    }, ct);
    public Task<TransferReceipt> ActivateTransferAsync(TransferStepCommand step, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        var (r, _) = await LockTransfer(s, tx, step.Coordinator, step.TransferId, token); now = await NowAsync(s, tx, token);
        Require(step.Node == r.TargetMap.Owner, "transfer_target_mismatch");
        if (r.State == "Activated") return r;
        Require(r.State == "OwnerTransferred", "transfer_state_invalid");
        await ValidateMapLease(s, tx, now, r.TargetMap, true, token);
        await ValidateCombatOwner(s, tx, now, new(Id(r.CharacterId), Id(r.TargetAdmissionId), r.TargetMap.Owner.OwnerId, r.TargetOwnerEpoch), r.TargetMap.Location, token);
        var fresh = await NowAsync(s, tx, token);
        await ValidateCoordinator(s, tx, fresh, step.Coordinator, token);
        await ValidateCombatOwner(s, tx, fresh, new(Id(r.CharacterId), Id(r.TargetAdmissionId), r.TargetMap.Owner.OwnerId, r.TargetOwnerEpoch), r.TargetMap.Location, token);
        return await StoreTransfer(s, tx, r, "Activated", token);
    }, ct);
    public Task<TransferReceipt> CancelTransferAsync(TransferStepCommand step, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        var (r, _) = await LockTransfer(s, tx, step.Coordinator, step.TransferId, token);
        Require(step.Node == r.SourceMap.Owner, "transfer_source_mismatch");
        var cancelled = await CancelTransfer(s, tx, r, now, token);
        await ValidateCoordinator(s, tx, await NowAsync(s, tx, token), step.Coordinator, token);
        return cancelled;
    }, ct);
    private static async Task<TransferReceipt> CancelTransfer(DbSession s, DbTransaction tx, TransferReceipt r, long now, CancellationToken ct)
    {
        if (r.State == "Cancelled") return r;
        Require(r.State is "Prepared" or "TargetReady", "transfer_commit_irreversible");
        if (r.SourceAdmissionId != r.TargetAdmissionId)
        {
            var rows = await ReadAsync(s, "SELECT * FROM ChannelAdmissions WHERE AdmissionId=@admission", new { admission = Id(r.TargetAdmissionId) }, tx, ct);
            if (rows.Count == 1) await ReleaseAsync(s, tx, rows[0], now, ct);
        }
        return await StoreTransfer(s, tx, r, "Cancelled", ct);
    }
    public Task<TransferReceipt[]> RecoverTransfersAsync(CoordinatorFence coordinator, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        await LockSocialWorld(s, tx, coordinator.WorldId, token); now = await NowAsync(s, tx, token); await ValidateCoordinator(s, tx, now, coordinator, token);
        var rows = await ReadAsync(s, "SELECT * FROM CharacterTransfers WHERE WorldId=@world AND State IN('Prepared','TargetReady','OwnerTransferred') AND "+UnsupersededTransfer+" ORDER BY CreatedAt", new { world = coordinator.WorldId }, tx, token);
        var result = new List<TransferReceipt>();
        foreach (var row in rows)
        {
            var r = Transfer(row);
            if (r.State is "Prepared" or "TargetReady" && r.ExpiresAt <= now) r = await CancelTransfer(s, tx, r, now, token);
            result.Add(r);
        }
        await ValidateCoordinator(s, tx, await NowAsync(s, tx, token), coordinator, token);
        return result.ToArray();
    }, ct);
    public Task<TransferActivation> LoadTransferredCharacterAsync(Guid transferId, NodeIdentity target, CancellationToken ct = default)
        => LoadTransferredCharacterCoreAsync(transferId, target, null, ct);
    private Task<TransferActivation> LoadTransferredCharacterCoreAsync(Guid transferId, NodeIdentity target, TransferAttachClaim? binding, CancellationToken ct) => TransactionAsync(async (s, tx, now, token) =>
    {
        var rows = await ReadTransfer(s, tx, transferId, token); Require(rows.Count == 1, "transfer_not_found"); var r = Transfer(rows[0]);
        await LockSocialWorld(s, tx, r.TargetMap.Location.WorldId, token); now = await NowAsync(s, tx, token);
        rows = await ReadTransfer(s, tx, transferId, token); r = Transfer(rows[0]);
        Require(r.State!="Superseded","transfer_superseded");
        Require(r.State is "OwnerTransferred" or "Activated" && target == r.TargetMap.Owner, "transfer_target_mismatch");
        bool resumed = false;
        if (binding is not null)
        {
            Require(binding.GatewayId != Guid.Empty && binding.SessionId != Guid.Empty && binding.SessionGeneration > 0, "transfer_resume_claim_invalid");
            var claims = await ReadAsync(s, "SELECT * FROM TransferResumeClaims WHERE CharacterId=@cid AND OwnerEpoch=@epoch", new { cid = Id(r.CharacterId), epoch = r.TargetOwnerEpoch }, tx, token);
            if (claims.Count == 0) Require(r.SessionGeneration == binding.SessionGeneration, "transfer_session_generation_mismatch");
            else { Require(ClaimMatches(claims[0], binding, r), "transfer_resume_claim_mismatch"); resumed = true; }
        }
        var owner = new CombatOwner(Id(r.CharacterId), Id(r.TargetAdmissionId), target.OwnerId, r.TargetOwnerEpoch);
        await LockCombatOwner(s, tx, now, owner, r.TargetMap.Location, token);
        var character = Character((await ReadAsync(s, "SELECT * FROM Characters WHERE CharacterId=@character", new { character = owner.CharacterId }, tx, token)).Single());
        var lease = (await ReadAsync(s, "SELECT * FROM CharacterLeases WHERE CharacterId=@character", new { character = owner.CharacterId }, tx, token)).Single();
        var admission = (await ReadAsync(s, "SELECT * FROM ChannelAdmissions WHERE AdmissionId=@admission", new { admission = owner.AdmissionId }, tx, token)).Single();
        var assets = await LoadAssets(s, tx, owner.CharacterId, true, token);
        return new TransferActivation(r, new(Lease(lease, admission), character with { State = assets.BaseState }, assets, await ReadNpcCharacter(s, tx, owner.CharacterId, token),r.RouteEpoch), resumed);
    }, ct);
}
