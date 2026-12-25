using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class EventRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options, GameRepository repository, string root, string cliResult, string? contentRoot = null, bool reactor = false, bool actualCombat = false, PartyEventKind kind = PartyEventKind.Alley)
    {
        var match = Regex.Match(cliResult, @"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if (!match.Success) throw new PersistenceException("event_fixture_result_missing");
        using var result = JsonDocument.Parse(match.Groups[1].Value);
        var characters = result.RootElement.GetProperty("fixtureCharacters").EnumerateArray()
            .Select(value => (Id: Guid.Parse(value.GetProperty("characterId").GetString()!), Role: value.GetProperty("role").GetString()!)).ToArray();
        string[] roles=kind==PartyEventKind.ToyCastle?["leader","member-a","member-b","member-c","member-d","member-e"]:["leader","member-a","member-b","member-c"];
        if (!Enum.IsDefined(kind) || characters.Length != roles.Length || characters.Select(character => character.Id).Distinct().Count() != roles.Length ||
            roles.Any(role => characters.Count(character => character.Role == role) != 1))
            throw new PersistenceException("event_fixture_characters_invalid");
        bool owned = options.Provider == DbProviderKind.Sqlite && Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource)
            .StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(), "SirupSagaVerification")) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
            options.Provider == DbProviderKind.MySql && Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database, @"^sirupsaga_verify_[0-9a-f]{16}$");
        if (!owned) throw new PersistenceException("event_fixture_requires_owned_database");
        var accounts = new List<string>();
        foreach (var character in characters)
            accounts.Add((await repository.GetCharacterAsync(character.Id.ToString("D")) ?? throw new PersistenceException("event_fixture_character_missing")).AccountId);
        if (accounts.Distinct().Count() != roles.Length) throw new PersistenceException("event_fixture_account_binding_invalid");
        var rules = ItemRules.Load(Path.Combine(contentRoot ?? Path.Combine(root, "content"), "rules", "items.json")); var sessions = PersistenceSetup.Create(options);
        foreach (var character in characters)
        {
            var assets = await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if (assets.Inventory.Revision != 0 || assets.Inventory.Items.Length != 4 || assets.BaseState.StatsRevision != 0)
                throw new PersistenceException("event_fixture_character_not_fresh");
            var inventory = rules.PlanGrant(assets.Inventory, 2000000, 20, Guid.NewGuid, Random.Shared.Next, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            // 질문·쿠폰 교환 검증용 재료다. 실제 몬스터 드롭 획득 검증과 구분한다.
            if (reactor) inventory = rules.PlanGrant(inventory, 4031179, 2, Guid.NewGuid, Random.Shared.Next, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            else if (kind==PartyEventKind.Alley && !actualCombat && character.Role != "leader") inventory = rules.PlanGrant(inventory, 4001007, 40, Guid.NewGuid, Random.Shared.Next, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            inventory = inventory with { Revision = 1 }; rules.Validate(inventory);
            await using var session = await sessions.OpenAsync(CancellationToken.None); await using var transaction = await session.Connection.BeginTransactionAsync();
            string id = character.Id.ToString("N");
            async Task Execute(string sql, params (string Name, object? Value)[] values)
            {
                await using var command = session.Connection.CreateCommand(); command.Transaction = transaction; command.CommandText = sql;
                foreach (var value in values) { var parameter = command.CreateParameter(); parameter.ParameterName = value.Name; parameter.Value = value.Value ?? DBNull.Value; command.Parameters.Add(parameter); }
                await command.ExecuteNonQueryAsync();
            }
            await Execute("UPDATE Characters SET Revision=Revision WHERE CharacterId=@id", ("@id", id));
            await using (var check = session.Connection.CreateCommand())
            {
                check.Transaction = transaction; check.CommandText = "SELECT AdmissionId FROM Characters WHERE CharacterId=@id";
                var parameter = check.CreateParameter(); parameter.ParameterName = "@id"; parameter.Value = id; check.Parameters.Add(parameter);
                if (await check.ExecuteScalarAsync() is not DBNull) throw new PersistenceException("event_fixture_character_active");
            }
            foreach (var item in inventory.Items.Where(item => item.Slot > 0))
                await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,@category,@slot,@quantity,@flags,@expires,@upgrade,@scroll,@stats)",
                    ("@instance", item.InstanceId.ToString("N")), ("@id", id), ("@item", item.ItemId), ("@category", item.Category), ("@slot", item.Slot), ("@quantity", item.Quantity), ("@flags", item.Flags),
                    ("@expires", item.ExpiresAt), ("@upgrade", item.UpgradeSlots), ("@scroll", item.ScrollLevel), ("@stats", JsonSerializer.Serialize(item.Stats)));
            await Execute("UPDATE InventoryState SET Revision=1 WHERE CharacterId=@id", ("@id", id));
            if(reactor) await Execute("UPDATE Characters SET MapId=220080001,X=350,Y=300,FixedX=89600,FixedY=76800,Level=120,Job=100,Strength=300,Dexterity=100,Hp=30000,MaxHp=30000,Mp=1000,MaxMp=1000,Mesos=1000000,Exp=0,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id", ("@id", id));
            else if(kind!=PartyEventKind.Alley) await Execute("UPDATE Characters SET MapId=@map,X=250,Y=300,FixedX=64000,FixedY=76800,Level=@level,Job=100,Strength=300,Dexterity=100,Hp=5000,MaxHp=5000,Mp=1000,MaxMp=1000,Mesos=1000000,Exp=0,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id", ("@id",id),("@map",kind==PartyEventKind.ToyCastle?922010000:211042300),("@level",kind==PartyEventKind.ToyCastle?40:50));
            else await Execute("UPDATE Characters SET MapId=103000000,X=250,Y=300,FixedX=64000,FixedY=76800,Level=25,Job=100,Hp=1000,MaxHp=1000,Mp=1000,MaxMp=1000,Mesos=1000000,Exp=0,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id", ("@id", id));
            if(actualCombat) await Execute("UPDATE Characters SET Strength=300,Dexterity=100 WHERE CharacterId=@id", ("@id",id));
            await transaction.CommitAsync();
        }
    }
}
