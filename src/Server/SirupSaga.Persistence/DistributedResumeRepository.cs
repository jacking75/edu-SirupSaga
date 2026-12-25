using System.Data.Common;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public Task<TransferReceipt> LoadOwnedTransferAsync(string accountId, Guid transferId, int selectedChannel, CancellationToken ct = default)
    {
        accountId = Id(accountId); Require(selectedChannel > 0, "channel_required");
        return TransactionAsync(async (s, tx, now, token) =>
        {
            var rows = await ReadAsync(s, "SELECT t.*,EXISTS(SELECT 1 FROM CharacterTransferSupersessions supersession WHERE supersession.TransferId=t.TransferId) AS Superseded FROM CharacterTransfers t JOIN Characters c ON c.CharacterId=t.CharacterId WHERE t.TransferId=@id AND c.AccountId=@account", new { id = transferId.ToString("N"), account = accountId }, tx, token);
            Require(rows.Count == 1, "transfer_not_found"); var r = Transfer(rows[0]);
            Require(r.State!="Superseded","transfer_superseded");
            Require(r.TargetMap.Location.ChannelId == selectedChannel, "transfer_recovery_channel_mismatch");
            Require(await ScalarAsync(s, "SELECT COUNT(*) FROM AuthSessions auth JOIN Accounts a ON a.AccountId=auth.AccountId WHERE a.AccountId=@account AND auth.AuthRevision=a.AuthRevision AND auth.ExpiresAt>@now", new { account = accountId, now }, tx, token) == 1, "session_invalid");
            return r;
        }, ct);
    }
    public async Task<TransferResumeTicket> IssueTransferResumeTicketAsync(string accountId, Guid transferId, int selectedChannel, CancellationToken ct = default)
    {
        var initial = await LoadOwnedTransferAsync(accountId, transferId, selectedChannel, ct); accountId = Id(accountId);
        return await TransactionAsync(async (s, tx, now, token) =>
        {
            await LockSocialWorld(s, tx, initial.TargetMap.Location.WorldId, token); now = await NowAsync(s, tx, token);
            var rows = await ReadTransfer(s, tx, transferId, token); Require(rows.Count == 1, "transfer_not_found"); var r = Transfer(rows[0]);
            Require(r.State!="Superseded","transfer_superseded");
            Require(r.State is "OwnerTransferred" or "Activated" && r.TargetMap.Location.ChannelId == selectedChannel, "transfer_state_invalid");
            var cid = Id(r.CharacterId); var aid = Id(r.TargetAdmissionId);
            await ValidateMapLease(s, tx, now, r.TargetMap, false, token);
            await LockCombatOwner(s, tx, now, new(cid, aid, r.TargetMap.Owner.OwnerId, r.TargetOwnerEpoch), r.TargetMap.Location, token);
            var admissions = await ReadAsync(s, "SELECT a.* FROM ChannelAdmissions a JOIN Characters c ON c.CharacterId=a.CharacterId AND c.AdmissionId=a.AdmissionId WHERE a.AdmissionId=@aid AND c.AccountId=@account", new { aid, account = accountId }, tx, token);
            Require(admissions.Count == 1, "transfer_not_found");
            var claims = await ReadAsync(s, "SELECT OwnerEpoch FROM TransferResumeClaims WHERE CharacterId=@cid", new { cid }, tx, token);
            Require(claims.Count == 0 || claims[0].Long("OwnerEpoch") < r.TargetOwnerEpoch, "resume_owner_already_claimed");
            string secret = Secret(); long until = now + 30_000;
            await ExecuteAsync(s, "DELETE FROM TransferResumeTickets WHERE ExpiresAt<=@now", new { now }, tx, token);
            await ExecuteAsync(s, "INSERT INTO TransferResumeTickets(TokenHash,AccountId,CharacterId,AdmissionId,TransferId,WorldId,ChannelId,OwnerEpoch,RouteEpoch,AuthRevision,ExpiresAt) VALUES(@hash,@account,@cid,@aid,@transfer,@world,@channel,@owner,@route,@auth,@until)",
                new { hash = SecretHash(secret), account = accountId, cid, aid, transfer = transferId.ToString("N"), world = r.TargetMap.Location.WorldId, channel = selectedChannel, owner = r.TargetOwnerEpoch, route = r.RouteEpoch, auth = admissions[0].Long("AuthRevision"), until }, tx, token);
            return new TransferResumeTicket(secret, transferId, r.CharacterId, r.TargetAdmissionId, r.TargetMap.Location.WorldId, selectedChannel, r.TargetOwnerEpoch, r.RouteEpoch, until);
        }, ct);
    }
    public Task<ConsumedTicket?> ConsumeTransferResumeTicketAsync(string ticket, TransferAttachClaim claim, int? expectedChannel = null, CancellationToken ct = default)
    {
        var hash = SecretHash(ticket);
        return TransactionAsync<ConsumedTicket?>(async (s, tx, now, token) =>
        {
            var first = await ReadAsync(s, "SELECT * FROM TransferResumeTickets WHERE TokenHash=@hash", new { hash }, tx, token);
            if (first.Count == 0) return null;
            Require(claim.GatewayId != Guid.Empty && claim.SessionId != Guid.Empty && claim.SessionGeneration > 0, "transfer_resume_claim_invalid");
            await LockSocialWorld(s, tx, first[0].Int("WorldId"), token); now = await NowAsync(s, tx, token);
            var rows = await ReadAsync(s, "SELECT * FROM TransferResumeTickets WHERE TokenHash=@hash", new { hash }, tx, token); Require(rows.Count == 1, "transfer_resume_expired"); var t = rows[0];
            Require(t.Long("ExpiresAt") > now && (expectedChannel is null || expectedChannel == t.Int("ChannelId")), "transfer_resume_expired_or_channel_mismatch");
            var transferId = Guid.Parse(t.Text("TransferId")); var r = Transfer((await ReadTransfer(s, tx, transferId, token)).Single());
            Require(r.State!="Superseded","transfer_superseded");
            Require(r.TargetOwnerEpoch == t.Long("OwnerEpoch") && r.RouteEpoch == t.Long("RouteEpoch") && Id(r.TargetAdmissionId) == t.Text("AdmissionId") && r.State is "OwnerTransferred" or "Activated", "transfer_resume_stale_owner");
            await LockCombatOwner(s, tx, now, new(t.Text("CharacterId"), t.Text("AdmissionId"), r.TargetMap.Owner.OwnerId, r.TargetOwnerEpoch), r.TargetMap.Location, token);
            Require(await ScalarAsync(s, "SELECT COUNT(*) FROM ChannelAdmissions WHERE AdmissionId=@aid AND AccountId=@account AND AuthRevision=@auth AND State='active'", new { aid = t.Text("AdmissionId"), account = t.Text("AccountId"), auth = t.Long("AuthRevision") }, tx, token) == 1, "session_invalid");
            var claims = await ReadAsync(s, "SELECT * FROM TransferResumeClaims WHERE CharacterId=@cid", new { cid = t.Text("CharacterId") }, tx, token);
            var args = new { cid = t.Text("CharacterId"), transfer = t.Text("TransferId"), aid = t.Text("AdmissionId"), owner = r.TargetOwnerEpoch, route = r.RouteEpoch, gateway = claim.GatewayId.ToString("N"), session = claim.SessionId.ToString("N"), generation = claim.SessionGeneration, hash, now };
            if (!t.Null("ConsumedAt"))
                Require(claims.Count == 1 && ClaimMatches(claims[0], claim, r) && claims[0].Text("TokenHash") == hash, "transfer_resume_already_consumed");
            else
            {
                Require(claims.Count == 0 || claims[0].Long("OwnerEpoch") < r.TargetOwnerEpoch, "resume_owner_already_claimed");
                if (claims.Count == 0) await ExecuteAsync(s, "INSERT INTO TransferResumeClaims(CharacterId,TransferId,AdmissionId,OwnerEpoch,RouteEpoch,GatewayId,SessionId,SessionGeneration,TokenHash,ClaimedAt) VALUES(@cid,@transfer,@aid,@owner,@route,@gateway,@session,@generation,@hash,@now)", args, tx, token);
                else await ExecuteAsync(s, "UPDATE TransferResumeClaims SET TransferId=@transfer,AdmissionId=@aid,OwnerEpoch=@owner,RouteEpoch=@route,GatewayId=@gateway,SessionId=@session,SessionGeneration=@generation,TokenHash=@hash,ClaimedAt=@now WHERE CharacterId=@cid", args, tx, token);
                Require(await ExecuteAsync(s, "UPDATE TransferResumeTickets SET ConsumedAt=@now WHERE TokenHash=@hash AND ConsumedAt IS NULL AND ExpiresAt>@now", new { now, hash }, tx, token) == 1, "transfer_resume_already_consumed");
            }
            return new(PublicId(t.Text("AdmissionId")), PublicId(t.Text("AccountId")), t.Int("WorldId"), t.Int("ChannelId"), PublicId(t.Text("CharacterId")), t.Long("ExpiresAt"), transferId, r.TargetOwnerEpoch, r.RouteEpoch);
        }, ct);
    }
    private static bool ClaimMatches(Row claim, TransferAttachClaim binding, TransferReceipt receipt) =>
        claim.Text("TransferId") == receipt.TransferId.ToString("N") && claim.Text("AdmissionId") == Id(receipt.TargetAdmissionId) && claim.Long("OwnerEpoch") == receipt.TargetOwnerEpoch && claim.Long("RouteEpoch") == receipt.RouteEpoch &&
        claim.Text("GatewayId") == binding.GatewayId.ToString("N") && claim.Text("SessionId") == binding.SessionId.ToString("N") && claim.Long("SessionGeneration") == binding.SessionGeneration;
    public Task<TransferActivation> LoadTransferForAttachAsync(Guid transferId, NodeIdentity target, TransferAttachClaim binding, CancellationToken ct = default)
        => LoadTransferredCharacterCoreAsync(transferId, target, binding, ct);
}
