using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public Task<long> RenewLeaseAsync(string characterId, string nodeId, long ownerEpoch, CancellationToken ct = default)
    {
        characterId = Id(characterId);
        return TransactionAsync(async (session, tx, now, token) =>
        {
            await ValidateDistributedCharacter(session, tx, now, characterId, nodeId, null, token);
            var leaseUntil = now + 10_000;
            Require(await ExecuteAsync(session, "UPDATE CharacterLeases SET LeaseUntil=@leaseUntil,Revision=Revision+1 WHERE CharacterId=@characterId AND OwnerNodeId=@nodeId AND OwnerEpoch=@ownerEpoch AND LeaseUntil>@now AND EXISTS(SELECT 1 FROM ChannelAdmissions a JOIN Accounts account ON account.AccountId=a.AccountId JOIN AuthSessions s ON s.AccountId=a.AccountId WHERE a.CharacterId=@characterId AND a.State='active' AND a.AuthRevision=account.AuthRevision AND s.AuthRevision=account.AuthRevision AND s.ExpiresAt>@now)",
                new { leaseUntil, characterId, nodeId, ownerEpoch, now }, tx, token) == 1, "lease_lost");
            Require(await ExecuteAsync(session, "UPDATE ChannelAdmissions SET ExpiresAt=@leaseUntil WHERE CharacterId=@characterId AND State='active' AND AdmissionId IN(SELECT AdmissionId FROM Characters WHERE CharacterId=@characterId)", new { leaseUntil, characterId }, tx, token) == 1, "admission_missing");
            return leaseUntil;
        }, ct);
    }

    public Task SaveAndReleaseAsync(string characterId, long ownerEpoch, CharacterState state, string saveId, CancellationToken ct = default)
        => SaveAsync(characterId, ownerEpoch, state, saveId, true, ct);
    public Task SaveCheckpointAsync(string characterId, long ownerEpoch, CharacterState state, string saveId, CancellationToken ct = default)
        => SaveAsync(characterId, ownerEpoch, state, saveId, false, ct);

    private Task SaveAsync(string characterId, long ownerEpoch, CharacterState state, string saveId, bool release, CancellationToken ct)
    {
        characterId = Id(characterId); saveId = Id(saveId);
        Require(state.MaxHp is > 0 and <= 32767 && state.MaxMp is >= 0 and <= 32767 && state.Hp is >= 0 and <= 32767 && state.Mp is >= 0 and <= 32767
            && state.Exp >= 0 && state.Mesos >= 0 && state.Level is >= 1 and <= 200 && state.Job >= 0 && state.Ap >= 0 && state.Sp >= 0 &&
            state.Strength is >= 1 and <= 32767 && state.Dexterity is >= 1 and <= 32767 && state.Intelligence is >= 1 and <= 32767 && state.Luck is >= 1 and <= 32767 && state.StatsRevision >= 0, "invalid_character_state");
        Require(state.X is >= -32768 and <= 32768 && state.Y is >= -32768 and <= 32768 &&
            state.FixedX.HasValue == state.FixedY.HasValue &&
            (state.FixedX is null || state.FixedX.Value / 256 == state.X && state.FixedY!.Value / 256 == state.Y &&
             state.FixedX.Value is >= -8388608 and <= 8388608 && state.FixedY.Value is >= -8388608 and <= 8388608), "invalid_character_position");
        var payloadHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { characterId, ownerEpoch, state, release }))));
        return TransactionAsync(async (session, tx, now, token) =>
        {
            var receipts = await SelectAsync(session, new Query("SaveReceipts").Where("SaveId", saveId), tx, token);
            if (receipts.Count > 0)
            {
                Require(receipts[0].Text("PayloadHash") == payloadHash, "save_payload_conflict");
                return true;
            }
            // 같은 character의 두 저장이 모두 receipt 없음으로 읽은 경우를 직렬화한다.
            // MySQL READ COMMITTED에서는 이 row lock 다음 조회가 상대 커밋 receipt를 본다.
            Require(await ExecuteAsync(session, "UPDATE Characters SET Revision=Revision WHERE CharacterId=@characterId", new { characterId }, tx, token) == 1, "character_not_found");
            receipts = await SelectAsync(session, new Query("SaveReceipts").Where("SaveId", saveId), tx, token);
            if (receipts.Count > 0)
            {
                Require(receipts[0].Text("PayloadHash") == payloadHash, "save_payload_conflict");
                return true;
            }
            // Character locking may wait longer than the owner lease. A stale
            // snapshot can still save position, but cannot undo durable rewards.
            now = await NowAsync(session, tx, token);
            await ValidateDistributedCharacter(session, tx, now, characterId, null, null, token);
            Require(await ScalarAsync(session, "SELECT COUNT(*) FROM CharacterTransfers WHERE CharacterId=@characterId AND State IN('Prepared','TargetReady') AND "+UnsupersededTransfer, new { characterId }, tx, token) == 0, "character_transferring");
            var character = (await SelectAsync(session, new Query("Characters").Where("CharacterId", characterId), tx, token)).Single();
            var routeRows = await ReadAsync(session, "SELECT MapId FROM CharacterRoutes WHERE CharacterId=@characterId", new { characterId }, tx, token);
            Require(routeRows.Count == 0 || routeRows[0].Int("MapId") == state.MapId, "character_route_mismatch");
            var asset=await LoadAssets(session,tx,characterId,false,token);
            var expiryVitals=state.StatsRevision==asset.BaseState.StatsRevision?Vitals(state):Vitals(asset.BaseState);
            (asset,_)=await ExpireAssets(session,tx,characterId,asset,expiryVitals,await NowAsync(session,tx,token),token);
            character=(await SelectAsync(session,new Query("Characters").Where("CharacterId",characterId),tx,token)).Single();
            Require(state.StatsRevision <= character.Long("StatsRevision"), "stats_revision_conflict");
            if(state.StatsRevision==character.Long("StatsRevision"))
                _=Effective(AbilityState(asset,Vitals(state)) with{BaseStats=BaseStats(state)});
            now=await NowAsync(session,tx,token);
            string assets = string.Join(",", new[] { "Hp", "Mp", "MaxHp", "MaxMp", "Level", "Job", "Exp", "Mesos", "Ap", "Sp", "Strength", "Dexterity", "Intelligence", "Luck" }
                .Select(field => field + "=CASE WHEN StatsRevision=@statsRevision THEN @" + char.ToLowerInvariant(field[0]) + field[1..] + " ELSE " + field + " END"));
            await WritePreviousMap(session,tx,characterId,character.Int("MapId"),state.MapId,token);
            Require(await ExecuteAsync(session,
                "UPDATE Characters SET MapId=@mapId,X=@x,Y=@y,FixedX=@fixedX,FixedY=@fixedY," + assets + ",Revision=Revision+1 WHERE CharacterId=@characterId AND AdmissionId IS NOT NULL AND EXISTS(SELECT 1 FROM CharacterLeases WHERE CharacterId=@characterId AND OwnerEpoch=@ownerEpoch AND LeaseUntil>@now)",
                new { characterId, ownerEpoch, now, mapId = state.MapId, x = state.X, y = state.Y, fixedX = state.FixedX, fixedY = state.FixedY, hp = state.Hp, mp = state.Mp, maxHp = state.MaxHp, maxMp = state.MaxMp, level = state.Level, job = state.Job, exp = state.Exp, mesos = state.Mesos,
                    ap = state.Ap, sp = state.Sp, strength = state.Strength, dexterity = state.Dexterity, intelligence = state.Intelligence, luck = state.Luck, statsRevision = state.StatsRevision }, tx, token) == 1, "lease_lost");
            await ExecuteAsync(session, "INSERT INTO SaveReceipts(SaveId,CharacterId,PayloadHash,OwnerEpoch,SavedAt) VALUES(@saveId,@characterId,@payloadHash,@ownerEpoch,@now)", new { saveId, characterId, payloadHash, ownerEpoch, now }, tx, token);
            now=await NowAsync(session,tx,token);
            Require(await ScalarAsync(session,"SELECT COUNT(*) FROM CharacterLeases WHERE CharacterId=@characterId AND OwnerEpoch=@ownerEpoch AND LeaseUntil>@now",new{characterId,ownerEpoch,now},tx,token)==1,"lease_lost");
            if (release)
            {
                await ExecuteAsync(session,"UPDATE MysticDoors SET Active=0 WHERE OwnerCharacterId=@characterId",new{characterId},tx,token);
                Require(await ExecuteAsync(session, "UPDATE CharacterLeases SET LeaseUntil=0,Revision=Revision+1 WHERE CharacterId=@characterId AND OwnerEpoch=@ownerEpoch AND LeaseUntil>@now", new { characterId, ownerEpoch, now }, tx, token) == 1, "lease_lost");
                var admissions = await SelectAsync(session, new Query("ChannelAdmissions").Where("CharacterId", characterId).Where("State", "active"), tx, token);
                Require(admissions.Count == 1, "admission_missing");
                await ReleaseAsync(session, tx, admissions[0], now, token);
            }
            return true;
        }, ct);
    }
}
