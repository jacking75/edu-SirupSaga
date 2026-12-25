using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

// CL03 캐릭터 정보 창의 읽기 전용 조회다. 명성은 CharacterFame, 길드 이름은 월드 경제 상태의
// 길드 membership을 그대로 읽는다. 쓰기와 잠금을 하지 않으므로 표시 값은 조회 시점 snapshot이다.
public sealed record CharacterInfoRecord(int Fame, string GuildName);

public sealed partial class GameRepository
{
    public async Task<CharacterInfoRecord> LoadCharacterInfoAsync(int worldId, Guid characterId, CancellationToken ct = default)
    {
        if (worldId <= 0 || characterId == Guid.Empty) throw new PersistenceException("character_info_invalid");
        await using var s = await sessions.OpenAsync(ct);
        var fame = await ReadAsync(s, "SELECT Fame FROM CharacterFame WHERE CharacterId=@id", new { id = characterId.ToString("N") }, null, ct);
        var economy = await ReadEconomy(s, null, worldId, ct);
        var guild = economy.Guilds.FirstOrDefault(g => g.Members.Any(m => m.CharacterId == characterId));
        return new(fame.Count == 0 ? 0 : fame[0].Int("Fame"), guild?.Name ?? "");
    }
}
