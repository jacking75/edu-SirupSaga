using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class SackRuntimeFixture
{
    private static JsonDocument Result(string browserOutput)
    {
        var match=Regex.Match(browserOutput,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if(!match.Success)throw new PersistenceException("sack_fixture_result_missing");
        return JsonDocument.Parse(match.Groups[1].Value);
    }
    private static void Owned(DbOptions options)
    {
        bool owned=options.Provider==DbProviderKind.Sqlite
            ?Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource)
                .StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(),"SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)
            :Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$");
        if(!owned)throw new PersistenceException("sack_fixture_requires_owned_database");
    }
    internal static async Task InstallAsync(DbOptions options,GameRepository repository,string preparation,string contentRoot)
    {
        Owned(options);using var proof=Result(preparation);
        var characters=proof.RootElement.GetProperty("fixtureCharacters").EnumerateArray()
            .Select(value=>(Id:Guid.Parse(value.GetProperty("characterId").GetString()!),Channel:value.GetProperty("channel").GetInt32())).ToArray();
        if(characters.Length!=2||characters.Select(value=>value.Id).Distinct().Count()!=2||!characters.Select(value=>value.Channel).Order().SequenceEqual([1,2]))
            throw new PersistenceException("sack_fixture_characters_invalid");
        var content=ContentCatalog.Load(contentRoot);
        if(content.Items.Definition(2100000).SpawnMobs?.Any(mob=>mob.MobId==100100&&mob.Probability==100)!=true)
            throw new PersistenceException("sack_fixture_content_dependency_missing");
        var accounts=new HashSet<string>();
        var bags=new Dictionary<Guid,InventoryItem>();
        foreach(var character in characters)
        {
            var owner=await repository.GetCharacterAsync(character.Id.ToString("D"))??throw new PersistenceException("sack_fixture_character_missing");
            var asset=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if(owner.IsActive||!accounts.Add(owner.AccountId)||asset.BaseState.StatsRevision!=0||asset.Inventory.Revision!=0||asset.Inventory.Items.Length!=4)
                throw new PersistenceException("sack_fixture_not_fresh");
            var granted=content.Items.PlanGrant(asset.Inventory,2100000,4,Guid.NewGuid,_=>0,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            bags.Add(character.Id,granted.Items.Single(item=>item.ItemId==2100000));
        }
        await using var session=await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);
        await using var transaction=await session.Connection.BeginTransactionAsync();
        foreach(var character in characters)
        {
            var bag=bags[character.Id];
            async Task<int> Execute(string sql,params (string Name,object Value)[] values)
            {
                await using var command=session.Connection.CreateCommand();command.Transaction=transaction;command.CommandText=sql;
                foreach(var value in values){var parameter=command.CreateParameter();parameter.ParameterName=value.Name;parameter.Value=value.Value;command.Parameters.Add(parameter);}
                return await command.ExecuteNonQueryAsync();
            }
            string id=character.Id.ToString("N");
            if(await Execute("UPDATE Characters SET MapId=180000000,X=0,Y=300,FixedX=0,FixedY=76800,Strength=2000,Dexterity=200,Hp=10000,MaxHp=10000,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id AND AdmissionId IS NULL AND StatsRevision=0",
                ("@id",id))!=1)throw new PersistenceException("sack_fixture_character_active_or_changed");
            if(await Execute("UPDATE InventoryState SET Revision=1 WHERE CharacterId=@id AND Revision=0",("@id",id))!=1)
                throw new PersistenceException("sack_fixture_inventory_changed");
            await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,2100000,2,@slot,4,0,0,0,0,@stats)",
                ("@instance",bag.InstanceId.ToString("N")),("@id",id),("@slot",bag.Slot),("@stats",JsonSerializer.Serialize(bag.Stats)));
        }
        await transaction.CommitAsync();
    }
    internal static async Task VerifyAsync(DbOptions options,GameRepository repository,string browserOutput)
    {
        Owned(options);using var proof=Result(browserOutput);
        var values=proof.RootElement.GetProperty("players").EnumerateArray().ToArray();
        if(values.Length!=2)throw new PersistenceException("sack_browser_two_players_missing");
        await using var session=await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);
        foreach(var value in values)
        {
            string id=Guid.Parse(value.GetProperty("characterId").GetString()!).ToString("N"),
                operation=Guid.Parse(value.GetProperty("operationId").GetString()!).ToString("N");
            var current=await repository.LoadAssetCharacterAsync(id);
            if(current.Inventory.Items.Single(item=>item.ItemId==2100000).Quantity!=3||
                current.BaseState.Exp!=long.Parse(value.GetProperty("exp").GetString()!)||
                current.BaseState.Mesos!=long.Parse(value.GetProperty("mesos").GetString()!))
                throw new PersistenceException("sack_browser_saved_assets_mismatch");
            await using var command=session.Connection.CreateCommand();
            command.CommandText="SELECT COUNT(*) FROM SackMobSeeds WHERE OperationId=@id AND TemplateId=100100 AND Status='Killed'";
            var parameter=command.CreateParameter();parameter.ParameterName="@id";parameter.Value=operation;command.Parameters.Add(parameter);
            if(Convert.ToInt64(await command.ExecuteScalarAsync())!=1)throw new PersistenceException("sack_browser_kill_seed_not_once");
            command.CommandText="SELECT COUNT(*) FROM InventoryOperations WHERE OperationId=@id";
            if(Convert.ToInt64(await command.ExecuteScalarAsync())!=1)throw new PersistenceException("sack_browser_operation_not_once");
        }
        if((await repository.GetChannelsAsync(1)).Any(channel=>channel.Pending!=0||channel.Active!=0))
            throw new PersistenceException("sack_browser_admission_leak");
    }
}
