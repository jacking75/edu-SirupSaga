using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public async Task<WorldView[]> GetWorldsAsync(CancellationToken ct = default)
    {
        await using var session = await sessions.OpenAsync(ct);
        return (await SelectAsync(session, new Query("Worlds").OrderBy("WorldId"), null, ct))
            .Select(row => new WorldView(row.Int("WorldId"), row.Text("Name"), row.Text("State"))).ToArray();
    }

    public async Task<ChannelView[]> GetChannelsAsync(int worldId, CancellationToken ct = default)
    {
        await CleanupExpiredAsync(ct);
        await using var session = await sessions.OpenAsync(ct);
        return (await SelectAsync(session, new Query("Channels").Where("WorldId", worldId).OrderBy("ChannelId"), null, ct))
            .Select(row => new ChannelView(row.Int("WorldId"), row.Int("ChannelId"), row.Int("Capacity"), row.Int("Pending"), row.Int("Active"), row.Text("State"), row.Long("Revision"), row.Long("UpdatedAt"))).ToArray();
    }

    public async Task<CharacterView[]> GetCharactersAsync(string accountId, CancellationToken ct = default)
    {
        await CleanupExpiredAsync(ct);
        await using var session = await sessions.OpenAsync(ct);
        return (await SelectAsync(session, new Query("Characters").Where("AccountId", Id(accountId)).OrderBy("NameKey"), null, ct)).Select(Character).ToArray();
    }

    public async Task<CharacterView?> GetCharacterAsync(string characterId, CancellationToken ct = default)
    {
        await using var session = await sessions.OpenAsync(ct);
        var rows = await SelectAsync(session, new Query("Characters").Where("CharacterId", Id(characterId)), null, ct);
        return rows.Count == 0 ? null : Character(rows[0]);
    }

    public async Task<CharacterView> CreateCharacterAsync(string accountId, string name, int worldId, Appearance appearance, CancellationToken ct = default)
    {
        accountId = Id(accountId);
        var key = NameKey(name);
        Require(AppearanceOptions.Skins.Contains(appearance.Skin) && AppearanceOptions.Faces.Contains(appearance.Face)
            && AppearanceOptions.Hairs.Contains(appearance.Hair) && AppearanceOptions.Genders.Contains(appearance.Gender), "appearance_not_allowed");
        var characterId = NewId();
        try
        {
            return await TransactionAsync(async (session, tx, _, token) =>
            {
                Require((await SelectAsync(session, new Query("Accounts").Where("AccountId", accountId).Where("EulaAccepted", 1), tx, token)).Count == 1, "account_not_found");
                Require((await SelectAsync(session, new Query("Worlds").Where("WorldId", worldId).Where("State", "open"), tx, token)).Count == 1, "world_closed");
                await ExecuteAsync(session, "INSERT INTO Characters(CharacterId,AccountId,WorldId,Name,NameKey,Skin,Face,Hair,Gender) VALUES(@characterId,@accountId,@worldId,@name,@key,@skin,@face,@hair,@gender)",
                    new { characterId, accountId, worldId, name = name.Trim().Normalize(), key, skin = appearance.Skin, face = appearance.Face, hair = appearance.Hair, gender = appearance.Gender }, tx, token);
                await ExecuteAsync(session, "INSERT INTO CharacterLeases(CharacterId) VALUES(@characterId)", new { characterId }, tx, token);
                await CreateStarterInventory(session,tx,characterId,token);
                return Character((await SelectAsync(session, new Query("Characters").Where("CharacterId", characterId), tx, token)).Single());
            }, ct);
        }
        catch (Exception error) when (sessions.Provider.IsUniqueViolation(error)) { throw new PersistenceException("character_name_exists"); }
    }

    public async Task DeleteCharacterAsync(string accountId, string characterId, CancellationToken ct = default)
    {
        accountId = Id(accountId); characterId = Id(characterId);
        await CleanupExpiredAsync(ct);
        await TransactionAsync(async (session, tx, now, token) =>
        {
            var rows = await SelectAsync(session, new Query("Characters").Where("CharacterId", characterId).Where("AccountId", accountId), tx, token);
            Require(rows.Count == 1, "character_not_found");
            Require(rows[0].Null("AdmissionId"), "character_active");
            // World social -> character 순서로 잠그며 관계 삭제와 실제 캐릭터 삭제를 같은 TX로 확정한다.
            await LockSocialWorld(session, tx, rows[0].Int("WorldId"), token);
            Require(await ScalarAsync(session, "SELECT COUNT(*) FROM CharacterLeases WHERE CharacterId=@characterId AND LeaseUntil>@now", new { characterId, now }, tx, token) == 0, "character_active");
            // 활성/진입 예약을 만든 UPDATE와 같은 character row의 조건 DELETE가 경합한다.
            var affected = await ExecuteAsync(session, "UPDATE Characters SET AdmissionId='deleting' WHERE CharacterId=@characterId AND AccountId=@accountId AND AdmissionId IS NULL AND NOT EXISTS(SELECT 1 FROM ChannelAdmissions WHERE CharacterId=@characterId AND State<>'released')", new { characterId, accountId }, tx, token);
            Require(affected == 1, "character_active");
            await CleanupDeletedEconomy(session, tx, rows[0].Int("WorldId"), characterId, await NowAsync(session, tx, token), token);
            await CleanupDeletedSocial(session, tx, rows[0].Int("WorldId"), characterId, await NowAsync(session, tx, token), token);
            await ExecuteAsync(session, "DELETE FROM GameTickets WHERE AdmissionId IN (SELECT AdmissionId FROM ChannelAdmissions WHERE CharacterId=@characterId)", new { characterId }, tx, token);
            await ExecuteAsync(session, "DELETE FROM ChannelAdmissions WHERE CharacterId=@characterId", new { characterId }, tx, token);
            await ExecuteAsync(session, "DELETE FROM CharacterLeases WHERE CharacterId=@characterId AND LeaseUntil<=@now", new { characterId, now }, tx, token);
            Require(await ExecuteAsync(session, "DELETE FROM Characters WHERE CharacterId=@characterId AND AccountId=@accountId AND AdmissionId='deleting'", new { characterId, accountId }, tx, token) == 1, "character_active");
            return true;
        }, ct);
    }
}
