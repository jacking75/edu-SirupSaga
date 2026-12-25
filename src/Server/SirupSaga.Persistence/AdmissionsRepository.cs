using System.Data.Common;
using Mmo.Data;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public async Task<TicketResult> IssueTicketAsync(string accountId, int worldId, string characterId, int? channelId, CancellationToken ct = default)
    {
        Require(channelId.HasValue && channelId.Value > 0, "channel_required");
        var selectedChannel = channelId ?? throw new PersistenceException("channel_required");
        accountId = Id(accountId); characterId = Id(characterId);
        await CleanupExpiredAsync(ct);
        var admissionId = NewId();
        var ticket = Secret();
        var ticketHash = SecretHash(ticket);
        return await TransactionAsync(async (session, tx, now, token) =>
        {
            Require(await ExecuteAsync(session, "UPDATE Accounts SET AuthRevision=AuthRevision WHERE AccountId=@accountId AND EXISTS(SELECT 1 FROM AuthSessions s WHERE s.AccountId=@accountId AND s.AuthRevision=Accounts.AuthRevision AND s.ExpiresAt>@now) AND NOT EXISTS(SELECT 1 FROM ChannelAdmissions a WHERE a.AccountId=@accountId AND a.State IN('pending','active'))", new { accountId, now }, tx, token) == 1, "account_active_or_session_invalid");
            var account = (await SelectAsync(session, new Query("Accounts").Where("AccountId", accountId), tx, token)).Single();
            await AssertNotBanned(session,tx,accountId,await NowAsync(session,tx,token),token);
            var rows = await SelectAsync(session, new Query("Characters").Where("CharacterId", characterId).Where("AccountId", accountId).Where("WorldId", worldId), tx, token);
            Require(rows.Count == 1, "character_not_found");
            await PrepareNormalEventAdmission(session,tx,now,characterId,worldId,selectedChannel,token);
            await PrepareNormalBoatAdmission(session,tx,now,characterId,worldId,selectedChannel,token);
            await PrepareNormalNpcTimedAdmission(session,tx,now,characterId,worldId,selectedChannel,token);
            await PrepareNormalAdminAdmission(session,tx,now,characterId,worldId,selectedChannel,token);
            Require(await ExecuteAsync(session, "UPDATE Characters SET AdmissionId=@admissionId WHERE CharacterId=@characterId AND AccountId=@accountId AND WorldId=@worldId AND AdmissionId IS NULL", new { admissionId, characterId, accountId, worldId }, tx, token) == 1, "character_active");
            var channelReserved = await ExecuteAsync(session,
                "UPDATE Channels SET Pending=Pending+1,Revision=Revision+1,UpdatedAt=@now WHERE WorldId=@worldId AND ChannelId=@channelId AND State='open' AND Pending+Active<Capacity AND EXISTS(SELECT 1 FROM Worlds WHERE WorldId=@worldId AND State='open')",
                new { worldId, channelId = selectedChannel, now }, tx, token);
            if (channelReserved != 1)
            {
                var channels = await SelectAsync(session, new Query("Channels").Where("WorldId", worldId).Where("ChannelId", selectedChannel), tx, token);
                throw new PersistenceException(channels.Count > 0 && channels[0].Text("State") == "open" ? "channel_full" : "channel_closed");
            }
            var expiresAt = now + 30_000;
            await ExecuteAsync(session, "INSERT INTO ChannelAdmissions(AdmissionId,AccountId,CharacterId,WorldId,ChannelId,AuthRevision,State,ExpiresAt) VALUES(@admissionId,@accountId,@characterId,@worldId,@channelId,@authRevision,'pending',@expiresAt)",
                new { admissionId, accountId, characterId, worldId, channelId = selectedChannel, authRevision = account.Long("AuthRevision"), expiresAt }, tx, token);
            await ExecuteAsync(session, "INSERT INTO GameTickets(TicketHash,AdmissionId,ExpiresAt) VALUES(@ticketHash,@admissionId,@expiresAt)", new { ticketHash, admissionId, expiresAt }, tx, token);
            return new TicketResult(ticket, PublicId(admissionId), worldId, selectedChannel, PublicId(characterId), expiresAt);
        }, ct);
    }

    public Task<ConsumedTicket> ConsumeTicketAsync(string ticket, int? expectedChannelId = null, CancellationToken ct = default)
    {
        var ticketHash = SecretHash(ticket);
        return TransactionAsync(async (session, tx, now, token) =>
        {
            Require(await ExecuteAsync(session, "UPDATE GameTickets SET ConsumedAt=@now WHERE TicketHash=@ticketHash AND ConsumedAt IS NULL AND ExpiresAt>@now AND AdmissionId IN (SELECT a.AdmissionId FROM ChannelAdmissions a JOIN Accounts account ON account.AccountId=a.AccountId WHERE a.State='pending' AND a.ExpiresAt>@now AND a.AuthRevision=account.AuthRevision AND (@channelId IS NULL OR a.ChannelId=@channelId))",
                new { now, ticketHash, channelId = expectedChannelId }, tx, token) == 1, "ticket_invalid_or_consumed");
            var row = (await ReadAsync(session, "SELECT a.* FROM GameTickets t JOIN ChannelAdmissions a ON a.AdmissionId=t.AdmissionId WHERE t.TicketHash=@ticketHash", new { ticketHash }, tx, token)).Single();
            return new ConsumedTicket(PublicId(row.Text("AdmissionId")), PublicId(row.Text("AccountId")), row.Int("WorldId"), row.Int("ChannelId"), PublicId(row.Text("CharacterId")), row.Long("ExpiresAt"));
        }, ct);
    }

    public async Task<CharacterLeaseView> ActivateAdmissionAsync(string admissionId, string nodeId, CancellationToken ct = default)
        => (await ActivateAndLoadAsync(admissionId, nodeId, ct)).Lease;

    public Task<AdmissionActivation> ActivateAndLoadAsync(string admissionId, string nodeId, CancellationToken ct = default)
        => ActivateAndLoadCoreAsync(admissionId, nodeId, null, ct);

    public Task<AdmissionActivation> ActivateDistributedAndLoadAsync(string admissionId, NodeIdentity node, MapLeaseFence map, CancellationToken ct = default)
    {
        Require(map.Owner == node, "map_owner_mismatch");
        return ActivateAndLoadCoreAsync(admissionId, node.OwnerId, map, ct);
    }

    private Task<AdmissionActivation> ActivateAndLoadCoreAsync(string admissionId, string nodeId, MapLeaseFence? map, CancellationToken ct)
    {
        admissionId = Id(admissionId);
        Require(nodeId.Length is >= 1 and <= 80, "invalid_node");
        return TransactionAsync(async (session, tx, now, token) =>
        {
            if (map is not null)
            {
                await LockSocialWorld(session, tx, map.Location.WorldId, token);
                now = await NowAsync(session, tx, token);
                await ValidateMapLease(session, tx, now, map, false, token);
            }
            var rows = await SelectAsync(session, new Query("ChannelAdmissions").Where("AdmissionId", admissionId), tx, token);
            Require(rows.Count == 1, "admission_missing");
            var row = rows[0];
            var characterId = row.Text("CharacterId");
            if (map is null)
            {
                var separator = nodeId.LastIndexOf(':');
                var stable = separator > 0 && Guid.TryParse(nodeId[(separator + 1)..], out _) ? nodeId[..separator] : nodeId;
                Require(await ScalarAsync(session, "SELECT COUNT(*) FROM GameNodes WHERE NodeId=@stable", new { stable }, tx, token) == 0 &&
                    await ScalarAsync(session, "SELECT COUNT(*) FROM CharacterRoutes WHERE CharacterId=@characterId", new { characterId }, tx, token) == 0, "distributed_map_fence_required");
            }
            if (map is not null)
                Require(row.Int("WorldId") == map.Location.WorldId && row.Int("ChannelId") == map.Location.ChannelId &&
                    await ScalarAsync(session, "SELECT COUNT(*) FROM Characters WHERE CharacterId=@characterId AND MapId=@map", new { characterId, map = map.Location.MapId }, tx, token) == 1, "admission_route_mismatch");
            Require(await ScalarAsync(session, "SELECT COUNT(*) FROM AuthSessions s JOIN Accounts account ON account.AccountId=s.AccountId WHERE s.AccountId=@accountId AND s.ExpiresAt>@now AND s.AuthRevision=@revision AND account.AuthRevision=@revision", new { accountId = row.Text("AccountId"), now, revision = row.Long("AuthRevision") }, tx, token) == 1, "session_invalid");
            if (row.Text("State") == "active")
            {
                var previous = (await SelectAsync(session, new Query("CharacterLeases").Where("CharacterId", characterId), tx, token)).Single();
                Require(previous.Text("OwnerNodeId") == nodeId && previous.Long("LeaseUntil") > now, "character_active");
                var routeEpoch = map is null ? 0 : await SetCharacterRoute(session, tx, characterId, map, null, false, token);
                var character = Character((await SelectAsync(session, new Query("Characters").Where("CharacterId", characterId), tx, token)).Single());
                Require(await ExecuteAsync(session,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@characterId",new{characterId},tx,token)==1,"character_not_found");
                var assets=await LoadAssets(session,tx,characterId,true,token);
                return new AdmissionActivation(Lease(previous, row), character with{State=assets.BaseState},assets,await ReadNpcCharacter(session,tx,characterId,token),routeEpoch,map?.Location.InstanceId??Guid.Empty);
            }
            Require(row.Text("State") == "pending" && row.Long("ExpiresAt") > now, "admission_expired");
            await ValidateNormalEventAdmission(session,tx,characterId,row.Int("WorldId"),row.Int("ChannelId"),map,token);
            await ValidateNormalAdminAdmission(session,tx,characterId,row.Int("WorldId"),row.Int("ChannelId"),map,token);
            Require(await ScalarAsync(session, "SELECT COUNT(*) FROM GameTickets WHERE AdmissionId=@admissionId AND ConsumedAt IS NOT NULL AND ExpiresAt>@now", new { admissionId, now }, tx, token) == 1, "ticket_not_consumed");
            var leaseUntil = now + 10_000;
            Require(await ExecuteAsync(session, "UPDATE CharacterLeases SET OwnerNodeId=@nodeId,OwnerEpoch=OwnerEpoch+1,LeaseUntil=@leaseUntil,Revision=Revision+1 WHERE CharacterId=@characterId AND LeaseUntil<=@now AND EXISTS(SELECT 1 FROM Characters WHERE CharacterId=@characterId AND AdmissionId=@admissionId)",
                new { nodeId, leaseUntil, characterId, now, admissionId }, tx, token) == 1, "character_active");
            Require(await ExecuteAsync(session, "UPDATE Channels SET Pending=Pending-1,Active=Active+1,Revision=Revision+1,UpdatedAt=@now WHERE WorldId=@worldId AND ChannelId=@channelId AND State='open' AND Pending>0",
                new { now, worldId = row.Int("WorldId"), channelId = row.Int("ChannelId") }, tx, token) == 1, "channel_closed");
            Require(await ExecuteAsync(session, "UPDATE ChannelAdmissions SET State='active',ExpiresAt=@leaseUntil WHERE AdmissionId=@admissionId AND State='pending' AND ExpiresAt>@now", new { leaseUntil, admissionId, now }, tx, token) == 1, "admission_expired");
            var current = (await SelectAsync(session, new Query("CharacterLeases").Where("CharacterId", characterId), tx, token)).Single();
            var currentRouteEpoch = map is null ? 0 : await SetCharacterRoute(session, tx, characterId, map, null, true, token);
            if(map is not null)await SupersedeExpiredTransfers(session,tx,now,characterId,admissionId,current.Long("OwnerEpoch"),currentRouteEpoch,token);
            var placement=await ReadAdminPlacement(session,tx,characterId,token);
            if(placement is not null){Require(map is not null&&placement.Location==map.Location,"admin_placement_destination_mismatch");await ExecuteAsync(session,"UPDATE WorldAdminPlacements SET CompletedAt=@now WHERE TargetCharacterId=@characterId AND OperationId=@operation AND CompletedAt IS NULL",new{characterId,operation=placement.OperationId.ToString("N"),now},tx,token);}
            var loaded = Character((await SelectAsync(session, new Query("Characters").Where("CharacterId", characterId), tx, token)).Single());
            var currentAssets=await LoadAssets(session,tx,characterId,true,token);
            return new AdmissionActivation(Lease(current, row), loaded with{State=currentAssets.BaseState},currentAssets,await ReadNpcCharacter(session,tx,characterId,token),currentRouteEpoch,map?.Location.InstanceId??Guid.Empty);
        }, ct);
    }

    public Task CancelAdmissionAsync(string admissionId, CancellationToken ct = default)
    {
        admissionId = Id(admissionId);
        return TransactionAsync(async (session, tx, now, token) =>
        {
            var rows = await SelectAsync(session, new Query("ChannelAdmissions").Where("AdmissionId", admissionId), tx, token);
            if (rows.Count == 1)
            {
                Require(rows[0].Text("State") is "pending" or "released", "character_active");
                await ReleaseAsync(session, tx, rows[0], now, token);
            }
            return true;
        }, ct);
    }

    public Task CleanupExpiredAsync(CancellationToken ct = default) => TransactionAsync(async (session, tx, now, token) =>
    {
        var rows = await ReadAsync(session, "SELECT a.* FROM ChannelAdmissions a LEFT JOIN CharacterLeases l ON l.CharacterId=a.CharacterId JOIN Accounts account ON account.AccountId=a.AccountId WHERE (a.State='pending' AND (a.ExpiresAt<=@now OR a.AuthRevision<>account.AuthRevision)) OR (a.State='active' AND l.LeaseUntil<=@now)", new { now }, tx, token);
        foreach (var row in rows) await ReleaseAsync(session, tx, row, now, token);
        await ExecuteAsync(session, "DELETE FROM AuthSessions WHERE ExpiresAt<=@now", new { now }, tx, token);
        return true;
    }, ct);

    private static CharacterLeaseView Lease(Row lease, Row admission) => new(PublicId(lease.Text("CharacterId")), PublicId(admission.Text("AdmissionId")), lease.Text("OwnerNodeId"), lease.Long("OwnerEpoch"), lease.Long("LeaseUntil"), admission.Int("WorldId"), admission.Int("ChannelId"));

    private static async Task ReleaseAsync(DbSession session, DbTransaction transaction, Row admission, long now, CancellationToken ct)
    {
        var state = admission.Text("State");
        if (state == "released") return;
        var admissionId = admission.Text("AdmissionId");
        var characterId = admission.Text("CharacterId");
        // lease 갱신이 먼저 확정되었다면 오래된 cleanup 후보로 active admission을 해제하지 않는다.
        var affected = await ExecuteAsync(session, "UPDATE ChannelAdmissions SET State='released' WHERE AdmissionId=@admissionId AND State=@state AND (State='pending' OR NOT EXISTS(SELECT 1 FROM CharacterLeases WHERE CharacterId=@characterId AND LeaseUntil>@now))", new { admissionId, state, characterId, now }, transaction, ct);
        if (affected == 0) return;
        var column = state == "pending" ? "Pending" : "Active";
        Require(await ExecuteAsync(session, $"UPDATE Channels SET {column}={column}-1,Revision=Revision+1,UpdatedAt=@now WHERE WorldId=@worldId AND ChannelId=@channelId AND {column}>0",
            new { now, worldId = admission.Int("WorldId"), channelId = admission.Int("ChannelId") }, transaction, ct) == 1, "admission_counter_conflict");
        await ExecuteAsync(session, "UPDATE Characters SET AdmissionId=NULL WHERE CharacterId=@characterId AND AdmissionId=@admissionId", new { characterId, admissionId }, transaction, ct);
        await ExecuteAsync(session, "UPDATE CharacterLeases SET OwnerNodeId=NULL,LeaseUntil=0,Revision=Revision+1 WHERE CharacterId=@characterId AND LeaseUntil<=@now", new { characterId, now }, transaction, ct);
    }
}
