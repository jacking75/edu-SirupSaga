using System.Data.Common;
using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

// This helper is invoked only inside an owned isolated runtime verification DB.
// Browser preparation returns IDs/roles; passwords and PINs remain in browser memory.
internal static class InventoryRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options,GameRepository repository,string root,string cliResult,bool combat=false)
    {
        var match=Regex.Match(cliResult,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if(!match.Success)throw new PersistenceException("inventory_fixture_result_missing");
        using var result=JsonDocument.Parse(match.Groups[1].Value);
        var characters=result.RootElement.GetProperty("fixtureCharacters").EnumerateArray().Select(v=>
            (Id:Guid.Parse(v.GetProperty("characterId").GetString()!),Role:v.GetProperty("role").GetString()!)).ToArray();
        if(characters.Length!=2 || characters.Select(c=>c.Id).Distinct().Count()!=2 ||
            characters.Count(c=>c.Role=="primary")!=1 || characters.Count(c=>c.Role=="secondary")!=1)
            throw new PersistenceException("inventory_fixture_characters_invalid");
        if(!(options.Provider==DbProviderKind.Sqlite && Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource)
            .StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(),"SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)) &&
            !(options.Provider==DbProviderKind.MySql && Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$")))
            throw new PersistenceException("inventory_fixture_requires_owned_database");
        var rules=ItemRules.Load(Path.Combine(root,"content","rules","items.json"));
        var sessions=PersistenceSetup.Create(options);
        foreach(var character in characters)
        {
            var assets=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if(assets.Inventory.Revision!=0 || assets.Inventory.Items.Length!=4 || assets.BaseState.StatsRevision!=0)
                throw new PersistenceException("inventory_fixture_character_not_fresh");
            var inventory=assets.Inventory with {Capacity=!combat && character.Role=="primary"?new InventoryCapacity(Use:4):assets.Inventory.Capacity};
            var grants=combat ? new[]{(1452000,1)} : character.Role=="primary" ? new[]{(2000000,199),(2040002,2),(2041001,2),(2060000,200),(1002067,1),(1452000,1),(1102054,1)}
                : new[]{(2061000,1),(1452000,1)};
            foreach(var (item,quantity) in grants) inventory=rules.PlanGrant(inventory,item,quantity,Guid.NewGuid,Random.Shared.Next,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            inventory=inventory with {Revision=1};rules.Validate(inventory);
            await using var session=await sessions.OpenAsync(CancellationToken.None);await using var tx=await session.Connection.BeginTransactionAsync();
            string id=character.Id.ToString("N");
            async Task Execute(string sql,params (string,object?)[] values)
            {
                await using var command=session.Connection.CreateCommand();command.Transaction=tx;command.CommandText=sql;
                foreach(var (name,value) in values){var p=command.CreateParameter();p.ParameterName=name;p.Value=value??DBNull.Value;command.Parameters.Add(p);}
                await command.ExecuteNonQueryAsync();
            }
            await Execute("UPDATE Characters SET Revision=Revision WHERE CharacterId=@id",("@id",id));
            await using(var check=session.Connection.CreateCommand())
            {
                check.Transaction=tx;check.CommandText="SELECT AdmissionId FROM Characters WHERE CharacterId=@id";var parameter=check.CreateParameter();parameter.ParameterName="@id";parameter.Value=id;check.Parameters.Add(parameter);
                if(await check.ExecuteScalarAsync() is not DBNull)throw new PersistenceException("inventory_fixture_character_active");
            }
            await Execute("DELETE FROM InventoryItems WHERE CharacterId=@id",("@id",id));
            foreach(var item in inventory.Items)
                await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,@category,@slot,@quantity,@flags,@expires,@upgrade,@scroll,@stats)",
                    ("@instance",item.InstanceId.ToString("N")),("@id",id),("@item",item.ItemId),("@category",item.Category),("@slot",item.Slot),("@quantity",item.Quantity),
                    ("@flags",item.Flags),("@expires",item.ExpiresAt),("@upgrade",item.UpgradeSlots),("@scroll",item.ScrollLevel),("@stats",JsonSerializer.Serialize(item.Stats)));
            await Execute("UPDATE InventoryState SET Revision=1,UseCapacity=@use WHERE CharacterId=@id",("@use",inventory.Capacity.Use),("@id",id));
            await Execute("UPDATE Characters SET Mesos=@mesos,Hp=@hp,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id",("@mesos",combat?assets.BaseState.Mesos:100),("@hp",!combat && character.Role=="primary"?20:assets.BaseState.Hp),("@id",id));
            await tx.CommitAsync();
        }
    }
}
