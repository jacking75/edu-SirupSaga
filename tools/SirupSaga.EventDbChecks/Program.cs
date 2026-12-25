using System.Data;
using System.Text.Json.Nodes;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

var options=new DbOptions();MySqlConnection? admin=null;string owned="";
try
{
    if(args.Contains("mysql"))
    {
        var connection=Environment.GetEnvironmentVariable("Database__ConnectionString")??Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if(string.IsNullOrWhiteSpace(connection))throw new PersistenceException("connection_environment_missing");
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(builder.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_event_verify_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else {Directory.CreateDirectory("artifacts/event-db-checks");options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/event-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");}
    var content=ContentCatalog.Load(Path.GetFullPath("content"));
    var merged=JsonNode.Parse(File.ReadAllText("content/rules/items.json"))!;
    // 이벤트 아이템은 운영 콘텐츠에 편입됐다. 별도 후보 파일이 있을 때만 덧붙인다.
    if(File.Exists(".runtime/root-event-content/items.json"))
    {
        var additions=JsonNode.Parse(File.ReadAllText(".runtime/root-event-content/items.json"))!;
        var known=merged["items"]!.AsArray().Select(v=>v!["itemId"]!.GetValue<int>()).ToHashSet();foreach(var definition in additions["items"]!.AsArray())if(known.Add(definition!["itemId"]!.GetValue<int>()))merged["items"]!.AsArray().Add(definition.DeepClone());
    }
    Directory.CreateDirectory("artifacts/event-db-checks");var itemsPath="artifacts/event-db-checks/"+Guid.NewGuid().ToString("N")+"-items.json";await File.WriteAllTextAsync(itemsPath,merged.ToJsonString());
    var items=ItemRules.Load(itemsPath);var abilities=AbilityRules.Load("content/rules/abilities.json",items);var sessions=PersistenceSetup.Create(options);var repo=new GameRepository(sessions,items,abilities);
    await repo.MigrateAsync();
    if(args.Contains("--ludi-bonus"))await Checks.LudiBonus(repo,sessions,content,items);
    else await Checks.Run(repo,sessions,content,items);
    Console.WriteLine("Event DB "+sessions.Provider.Name+(args.Contains("--ludi-bonus")?" PASS: stage9 all-member location, key/EXP/bonus timer atomicity, partial placement checkpoint and original receipt effect zero":" PASS: generation/party/owner fences, authoritative items, atomic stage reward per member, semantic replay, durable cleanup/exit, timeout/crash closed"));return 0;
}
catch(Exception error)
{
    Console.Error.WriteLine("Event DB FAIL: "+error.GetType().Name+" "+(error is PersistenceException p?p.Code:error is InventoryException i?i.Code:error is AbilityException a?a.Code:"")+(error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(error.StackTrace);return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_event_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_event_verify_".Length+16&&admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
