using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class NpcRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options,GameRepository repository,string root,string cliResult)
    {
        var match=Regex.Match(cliResult,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if(!match.Success)throw new PersistenceException("npc_fixture_result_missing");
        using var result=JsonDocument.Parse(match.Groups[1].Value);
        var characters=result.RootElement.GetProperty("fixtureCharacters").EnumerateArray()
            .Select(v=>(Id:Guid.Parse(v.GetProperty("characterId").GetString()!),Role:v.GetProperty("role").GetString()!)).ToArray();
        if(characters.Length!=3 || characters.Select(c=>c.Id).Distinct().Count()!=3 ||
            new[]{"primary","secondary","low-hp"}.Any(role=>characters.Count(c=>c.Role==role)!=1))
            throw new PersistenceException("npc_fixture_characters_invalid");
        if(!(options.Provider==DbProviderKind.Sqlite && Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource)
            .StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(),"SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)) &&
            !(options.Provider==DbProviderKind.MySql && Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$")))
            throw new PersistenceException("npc_fixture_requires_owned_database");
        var views=new List<(string Role,CharacterView View)>();
        foreach(var character in characters)views.Add((character.Role,await repository.GetCharacterAsync(character.Id.ToString("D"))??throw new PersistenceException("npc_fixture_character_missing")));
        if(views.Single(c=>c.Role=="primary").View.AccountId!=views.Single(c=>c.Role=="low-hp").View.AccountId ||
            views.Single(c=>c.Role=="primary").View.AccountId==views.Single(c=>c.Role=="secondary").View.AccountId)
            throw new PersistenceException("npc_fixture_account_binding_invalid");
        var rules=ItemRules.Load(Path.Combine(root,"content","rules","items.json"));var sessions=PersistenceSetup.Create(options);
        foreach(var character in characters)
        {
            var assets=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if(assets.Inventory.Revision!=0 || assets.Inventory.Items.Length!=4 || assets.BaseState.StatsRevision!=0)
                throw new PersistenceException("npc_fixture_character_not_fresh");
            var inventory=character.Role=="primary"?assets.Inventory with{Capacity=new InventoryCapacity(Use:8,Etc:1,Cash:8)}:assets.Inventory;
            if(character.Role=="primary")
                foreach(var (item,quantity) in new[]{(4000018,10),(2070000,10),(5150001,2),(5151001,1),(5150000,1),(5151000,1)})
                    inventory=rules.PlanGrant(inventory,item,quantity,Guid.NewGuid,Random.Shared.Next,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            inventory=inventory with{Revision=1};rules.Validate(inventory);
            await using var session=await sessions.OpenAsync(CancellationToken.None);await using var tx=await session.Connection.BeginTransactionAsync();
            string id=character.Id.ToString("N");
            async Task Execute(string sql,params(string,object?)[] values)
            {
                await using var command=session.Connection.CreateCommand();command.Transaction=tx;command.CommandText=sql;
                foreach(var(name,value)in values){var p=command.CreateParameter();p.ParameterName=name;p.Value=value??DBNull.Value;command.Parameters.Add(p);}
                await command.ExecuteNonQueryAsync();
            }
            await Execute("UPDATE Characters SET Revision=Revision WHERE CharacterId=@id",("@id",id));
            await using(var check=session.Connection.CreateCommand())
            {
                check.Transaction=tx;check.CommandText="SELECT AdmissionId FROM Characters WHERE CharacterId=@id";
                var parameter=check.CreateParameter();parameter.ParameterName="@id";parameter.Value=id;check.Parameters.Add(parameter);
                if(await check.ExecuteScalarAsync()is not DBNull)throw new PersistenceException("npc_fixture_character_active");
            }
            await Execute("DELETE FROM InventoryItems WHERE CharacterId=@id",("@id",id));
            foreach(var item in inventory.Items)
                await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,@category,@slot,@quantity,@flags,@expires,@upgrade,@scroll,@stats)",
                    ("@instance",item.InstanceId.ToString("N")),("@id",id),("@item",item.ItemId),("@category",item.Category),("@slot",item.Slot),("@quantity",item.Quantity),
                    ("@flags",item.Flags),("@expires",item.ExpiresAt),("@upgrade",item.UpgradeSlots),("@scroll",item.ScrollLevel),("@stats",JsonSerializer.Serialize(item.Stats)));
            await Execute("UPDATE InventoryState SET Revision=1,UseCapacity=@use,Etc=@etc,Cash=@cash WHERE CharacterId=@id",
                ("@use",inventory.Capacity.Use),("@etc",inventory.Capacity.Etc),("@cash",inventory.Capacity.Cash),("@id",id));
            await Execute("UPDATE Characters SET MapId=100000000,X=450,Y=100,FixedX=115200,FixedY=25600,Hp=@hp,Exp=@exp,Mesos=@mesos,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id",
                ("@hp",character.Role=="low-hp"?20:50),("@exp",character.Role=="low-hp"?5:0),("@mesos",character.Role=="primary"?50000:1000),("@id",id));
            await tx.CommitAsync();
        }
    }
}
