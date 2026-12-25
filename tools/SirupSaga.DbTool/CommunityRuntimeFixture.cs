using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Persistence;

internal static class CommunityRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options, GameRepository repository, string preparation)
    {
        var match = Regex.Match(preparation, @"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if (!match.Success) throw new PersistenceException("community_fixture_result_missing");
        using var result = JsonDocument.Parse(match.Groups[1].Value);
        var characters = result.RootElement.GetProperty("fixtureCharacters").EnumerateArray()
            .Select(value => (Id: Guid.Parse(value.GetProperty("characterId").GetString()!), Role: value.GetProperty("role").GetString()!)).ToArray();
        if (characters.Length != 4 || characters.Select(value => value.Id).Distinct().Count() != 4 ||
            new[] { "gm", "player", "observer", "remote" }.Any(role => characters.Count(value => value.Role == role) != 1))
            throw new PersistenceException("community_fixture_characters_invalid");
        RequireOwned(options);
        var accounts = new HashSet<string>(StringComparer.Ordinal);
        foreach (var character in characters)
        {
            var value = await repository.GetCharacterAsync(character.Id.ToString("D")) ?? throw new PersistenceException("community_fixture_character_missing");
            if (!accounts.Add(value.AccountId)) throw new PersistenceException("community_fixture_account_binding_invalid");
            var assets = await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if (assets.Inventory.Revision != 0 || assets.Inventory.Items.Length != 4 || assets.BaseState.StatsRevision != 0)
                throw new PersistenceException("community_fixture_not_fresh");
        }
        await using var session = await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);
        await using var transaction = await session.Connection.BeginTransactionAsync();
        foreach (var character in characters)
        {
            async Task<int> Execute(string sql, params (string Name, object Value)[] values)
            {
                await using var command = session.Connection.CreateCommand(); command.Transaction = transaction; command.CommandText = sql;
                foreach (var value in values) { var parameter = command.CreateParameter(); parameter.ParameterName = value.Name; parameter.Value = value.Value; command.Parameters.Add(parameter); }
                return await command.ExecuteNonQueryAsync();
            }
            string id = character.Id.ToString("N");
            if (await Execute("UPDATE Characters SET Level=25,MapId=103000000,X=450,Y=300,FixedX=115200,FixedY=76800,Hp=500,MaxHp=500,Mp=100,MaxMp=100,Mesos=6000000,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id AND AdmissionId IS NULL AND StatsRevision=0", ("@id", id)) != 1)
                throw new PersistenceException("community_fixture_character_active_or_changed");
            if (character.Role == "gm")
            {
                // 검증용 새 계정에만 기한 있는 권한을 부여한다. 일반 세 계정에는 권한 행이 없다.
                if (await Execute("INSERT INTO AccountSkillAuthorities(AccountId,Revision,CanUseGmSkills,ExpiresAt) SELECT AccountId,1,1,@expires FROM Characters WHERE CharacterId=@id AND AdmissionId IS NULL", ("@id", id), ("@expires", DateTimeOffset.UtcNow.AddMinutes(30).ToUnixTimeMilliseconds())) != 1)
                    throw new PersistenceException("community_fixture_authority_missing");
            }
        }
        await transaction.CommitAsync();
    }
    private static void RequireOwned(DbOptions options)
    {
        bool owned = options.Provider == DbProviderKind.Sqlite
            ? Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource)
                .StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(), "SirupSagaVerification")) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
            : Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database, @"^sirupsaga_verify_[0-9a-f]{16}$");
        if (!owned) throw new PersistenceException("community_fixture_requires_owned_database");
    }
    internal static async Task<int[][]> ReadCardPairsAsync(DbOptions options, Guid roomId)
    {
        RequireOwned(options);
        await using var session = await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);
        await using var command = session.Connection.CreateCommand();
        command.CommandText = "SELECT StateJson FROM MiniGameRooms WHERE RoomId=@id AND Closed=0";
        var parameter = command.CreateParameter(); parameter.ParameterName = "@id"; parameter.Value = roomId.ToString("N"); command.Parameters.Add(parameter);
        var json = await command.ExecuteScalarAsync() as string ?? throw new PersistenceException("community_fixture_card_room_missing");
        var state = JsonSerializer.Deserialize<RoomState>(json) ?? throw new PersistenceException("community_fixture_card_state_missing");
        if (!state.Active || state.Kind != MiniGameKind.MatchCards || state.Deck.Length != 12 || state.Deck.Distinct().Count() != 6)
            throw new PersistenceException("community_fixture_card_state_invalid");
        var pairs = state.Deck.Select((value, index) => (value, index)).GroupBy(value => value.value).Select(group => group.Select(value => value.index).ToArray()).ToArray();
        if (pairs.Any(pair => pair.Length != 2)) throw new PersistenceException("community_fixture_card_pairs_invalid");
        // 검증용 메모리 이동 목표만 반환한다. 생산 프로토콜·일반 로그에는 숨김 덱을 게시하지 않는다.
        return pairs;
    }
}
