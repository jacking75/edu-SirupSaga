using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class FurnitureRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options,GameRepository repository,string preparation,string contentRoot)
    {
        var match=Regex.Match(preparation,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if(!match.Success)throw new PersistenceException("furniture_fixture_missing");
        using var result=JsonDocument.Parse(match.Groups[1].Value);
        var characters=result.RootElement.GetProperty("fixtureCharacters").EnumerateArray().Select(c=>(Id:Guid.Parse(c.GetProperty("characterId").GetString()!),Role:c.GetProperty("role").GetString()!)).ToArray();
        bool owned=options.Provider==DbProviderKind.Sqlite?Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource).StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(),"SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase):Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$");
        if(!owned||characters.Length!=2)throw new PersistenceException("furniture_fixture_requires_owned_database");
        var sessions=PersistenceSetup.Create(options);var rules=ContentCatalog.Load(contentRoot).Items;
        foreach(var character in characters)
        {
            var asset=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if(asset.Inventory.Revision!=0||asset.Inventory.Items.Any(item=>item.ItemId==3010001))throw new PersistenceException("furniture_fixture_not_fresh");
            await using var session=await sessions.OpenAsync(CancellationToken.None);await using var tx=await session.Connection.BeginTransactionAsync();
            string id=character.Id.ToString("N");
            async Task Execute(string sql,params(string Name,object Value)[] values){await using var command=session.Connection.CreateCommand();command.Transaction=tx;command.CommandText=sql;foreach(var value in values){var p=command.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;command.Parameters.Add(p);}await command.ExecuteNonQueryAsync();}
            await Execute("UPDATE Characters SET Hp=20,Mp=17,MaxHp=200,MaxMp=30,Mesos=100,Revision=Revision+1 WHERE CharacterId=@id AND AdmissionId IS NULL",("@id",id));
            long expiresAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+45000;
            // 수신자의 호환 stack이 원래 드롭 identity를 흡수하지 않는 경계를 검사한다.
            for(int count=0;count<(character.Role=="primary"?3:0);count++)
            {
                var chair=rules.CreateItem(3010001,1,Guid.NewGuid(),_=>0);
                int slot=Enumerable.Range(1,asset.Inventory.Capacity.Setup).Except(asset.Inventory.Items.Where(item=>item.Category==3).Select(item=>item.Slot)).ElementAt(count);
                await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,3010001,3,@slot,1,0,@expires,0,0,@stats)",("@id",id),("@instance",chair.InstanceId.ToString("N")),("@slot",slot),("@expires",count==2?expiresAt:0),("@stats",JsonSerializer.Serialize(chair.Stats)));
            }
            await tx.CommitAsync();
        }
    }
}
