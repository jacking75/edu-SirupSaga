using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class EconomyRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options, GameRepository repository, string root, string cliResult)
    {
        var match = Regex.Match(cliResult, @"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if (!match.Success) throw new PersistenceException("economy_fixture_result_missing");
        using var result = JsonDocument.Parse(match.Groups[1].Value);
        var characters = result.RootElement.GetProperty("fixtureCharacters").EnumerateArray()
            .Select(value => (Id: Guid.Parse(value.GetProperty("characterId").GetString()!), Role: value.GetProperty("role").GetString()!)).ToArray();
        if (characters.Length != 3 || characters.Select(character => character.Id).Distinct().Count() != 3 ||
            new[] { "primary", "secondary", "competitor" }.Any(role => characters.Count(character => character.Role == role) != 1))
            throw new PersistenceException("economy_fixture_characters_invalid");
        bool owned = options.Provider == DbProviderKind.Sqlite && Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource)
            .StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(), "SirupSagaVerification")) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
            options.Provider == DbProviderKind.MySql && Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database, @"^sirupsaga_verify_[0-9a-f]{16}$");
        if (!owned) throw new PersistenceException("economy_fixture_requires_owned_database");
        var accounts = new List<string>();
        foreach (var character in characters)
            accounts.Add((await repository.GetCharacterAsync(character.Id.ToString("D")) ?? throw new PersistenceException("economy_fixture_character_missing")).AccountId);
        if (accounts.Distinct().Count() != 3) throw new PersistenceException("economy_fixture_account_binding_invalid");
        var rules = ItemRules.Load(Path.Combine(root, "content", "rules", "items.json")); var sessions = PersistenceSetup.Create(options);
        foreach (var character in characters)
        {
            var assets = await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if (assets.Inventory.Revision != 0 || assets.Inventory.Items.Length != 4 || assets.BaseState.StatsRevision != 0)
                throw new PersistenceException("economy_fixture_character_not_fresh");
            var inventory = character.Role == "primary" ? assets.Inventory with { Capacity = new InventoryCapacity(Equipment: 1) } : assets.Inventory;
            inventory = rules.PlanGrant(inventory, 2000000, 20, Guid.NewGuid, Random.Shared.Next, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot with { Revision = 1 };
            rules.Validate(inventory);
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
                if (await check.ExecuteScalarAsync() is not DBNull) throw new PersistenceException("economy_fixture_character_active");
            }
            foreach (var item in inventory.Items.Where(item => item.Slot > 0))
                await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,@category,@slot,@quantity,@flags,@expires,@upgrade,@scroll,@stats)",
                    ("@instance", item.InstanceId.ToString("N")), ("@id", id), ("@item", item.ItemId), ("@category", item.Category), ("@slot", item.Slot), ("@quantity", item.Quantity), ("@flags", item.Flags),
                    ("@expires", item.ExpiresAt), ("@upgrade", item.UpgradeSlots), ("@scroll", item.ScrollLevel), ("@stats", JsonSerializer.Serialize(item.Stats)));
            await Execute("UPDATE InventoryState SET Revision=1,Equipment=@equipment WHERE CharacterId=@id", ("@equipment", inventory.Capacity.Equipment), ("@id", id));
            await Execute("UPDATE Characters SET MapId=100000000,X=450,Y=100,FixedX=115200,FixedY=25600,Hp=1000,MaxHp=1000,Mesos=10000000,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id", ("@id", id));
            await transaction.CommitAsync();
        }
    }
}
