using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class CashPetRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options,GameRepository repository,string preparation,string contentRoot)
    {
        var match=Regex.Match(preparation,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if(!match.Success)throw new PersistenceException("cashpet_fixture_missing");
        using var result=JsonDocument.Parse(match.Groups[1].Value);
        var characters=result.RootElement.GetProperty("fixtureCharacters").EnumerateArray().Select(c=>(Id:Guid.Parse(c.GetProperty("characterId").GetString()!),Role:c.GetProperty("role").GetString()!)).ToArray();
        if(characters.Length!=2||characters.Select(c=>c.Id).Distinct().Count()!=2||characters.Count(c=>c.Role=="primary")!=1)throw new PersistenceException("cashpet_fixture_invalid");
        bool owned=options.Provider==DbProviderKind.Sqlite?Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource).StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(),"SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase):Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$");
        if(!owned)throw new PersistenceException("cashpet_fixture_requires_owned_database");
        var sessions=PersistenceSetup.Create(options);var items=ContentCatalog.Load(contentRoot).Items;
        foreach(var character in characters)
        {
            var asset=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));if(asset.Inventory.Revision!=0||asset.Inventory.Items.Length!=4)throw new PersistenceException("cashpet_fixture_not_fresh");
            await using var session=await sessions.OpenAsync(CancellationToken.None);await using var tx=await session.Connection.BeginTransactionAsync();
            async Task Execute(string sql,params(string Name,object Value)[] values){await using var command=session.Connection.CreateCommand();command.Transaction=tx;command.CommandText=sql;foreach(var value in values){var p=command.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;command.Parameters.Add(p);}await command.ExecuteNonQueryAsync();}
            string id=character.Id.ToString("N");
            await Execute("UPDATE Characters SET X=450,Y=300,FixedX=115200,FixedY=76800,Hp=1000,MaxHp=1000,Mesos=100,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id AND AdmissionId IS NULL",("@id",id));
            if(character.Role=="primary")
            {
                await Execute("INSERT INTO CashAccounts(AccountId,Nx,SyrupPoints) SELECT AccountId,10000,300 FROM Characters WHERE CharacterId=@id AND AdmissionId IS NULL",("@id",id));
                var magnet=items.CreateItem(1812000,1,Guid.NewGuid(),_=>0);
                await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,1812000,1,-18,1,0,0,0,0,@stats)",("@id",id),("@instance",magnet.InstanceId.ToString("N")),("@stats",JsonSerializer.Serialize(magnet.Stats)));
            }
            await tx.CommitAsync();
        }
    }
}
