using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

var options = new DbOptions(); MySqlConnection? admin = null; string owned = "";
using var namedDeadline=new CancellationTokenSource();
bool scriptPortals=args.Contains("--script-portals");
if(scriptPortals)namedDeadline.CancelAfter(TimeSpan.FromSeconds(120));
var namedCancellation=namedDeadline.Token;
try
{
    if(scriptPortals&&string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("SIRUP_DISTRIBUTED_SERVICE_ROOT")))throw new PersistenceException("script_service_root_required");
    if (args.Contains("mysql"))
    {
        var connection = Environment.GetEnvironmentVariable("Database__ConnectionString") ?? Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if (string.IsNullOrWhiteSpace(connection)) throw new PersistenceException("connection_environment_missing");
        var builder = new MySqlConnectionStringBuilder(connection) { Database = "", UseAffectedRows = false }; admin = new(builder.ConnectionString); await admin.OpenAsync(namedCancellation);
        owned = "sirupsaga_distributed_runtime_verify_" + Guid.NewGuid().ToString("N")[..16];
        await using var create = admin.CreateCommand(); create.CommandText = $"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin"; await create.ExecuteNonQueryAsync(namedCancellation);
        builder.Database = owned; options.Provider = DbProviderKind.MySql; options.ConnectionString = builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/distributed-runtime-checks");
        options.ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/distributed-runtime-checks/" + Guid.NewGuid().ToString("N") + ".sqlite");
    }
    var sessions = PersistenceSetup.Create(options); var content = ContentCatalog.Load(Path.GetFullPath(Environment.GetEnvironmentVariable("DistributedContentRoot")??"content")); var repo = new GameRepository(sessions, content.Items, content.Abilities);
    await repo.MigrateAsync(namedCancellation);
    Console.WriteLine("Runtime phase protocol=" + ProtocolContract.Hash + " content=" + content.Hash + " abilities=" + content.Abilities.Version);
    await using var services = new Services(options,args.Contains("--trace"),args.Contains("--database-outage")); await services.StartAsync(namedCancellation);
    if(scriptPortals)await ScriptPortalRuntimeChecks.Run(repo,sessions,content,services,namedCancellation);
    else await Checks.Run(repo, sessions, content, services,args.Contains("--crashes"),args.Contains("--routes"),args.Contains("--database-outage"),args.Contains("--instances"),args.Contains("--commit-response-hold"),args.Contains("--supersession"));
    Console.WriteLine("Distributed runtime " + sessions.Provider.Name + (scriptPortals?" scripted-portal PASS: 실제 5개 프로세스·원격 map lease·같은 WS 포탈 인계·서버 목적지·원래 ID 조회·레벨 경계·SavedLeave":" PASS: 실제 5개 프로세스·동일 WS 채널 인계·owner/route/baseline·자산/buff·단일 actor/admission·교차노드 채팅"));
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine("Distributed runtime FAIL: " + error.GetType().Name + " " + (error is PersistenceException p ? p.Code : error is InventoryException i ? i.Code : error is AbilityException a ? a.Code : "") + (error is MySqlException sql ? " SQL " + sql.Number + " " + sql.SqlState : ""));
    Console.Error.WriteLine(error.StackTrace); return 1;
}
finally
{
    if (admin is not null)
    {
        if (owned.StartsWith("sirupsaga_distributed_runtime_verify_", StringComparison.Ordinal) && owned.Length == "sirupsaga_distributed_runtime_verify_".Length + 16 && admin.State == ConnectionState.Open)
        { await using var drop = admin.CreateCommand(); drop.CommandText = $"DROP DATABASE IF EXISTS `{owned}`"; await drop.ExecuteNonQueryAsync(); }
        await admin.DisposeAsync();
    }
}
