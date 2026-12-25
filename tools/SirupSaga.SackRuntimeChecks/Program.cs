using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

var options=new DbOptions();MySqlConnection? admin=null;string owned="",sqlite="";
Environment.SetEnvironmentVariable("EventServiceBasePort","6600");
Environment.SetEnvironmentVariable("SackRuntimeRecovery",args.Contains("--recovery")?"1":"0");
Environment.SetEnvironmentVariable("EventArtifactsRoot",Environment.GetEnvironmentVariable("SackArtifactsRoot")??".runtime/p16-sack-process");
Environment.SetEnvironmentVariable("EventContentRoot",Path.GetFullPath(Environment.GetEnvironmentVariable("SackContentRoot")??".runtime/p16-sack-candidate"));
Environment.SetEnvironmentVariable("EventNodeLocations6503","[{\"WorldId\":1,\"ChannelId\":1,\"MapId\":180000000,\"InstanceId\":\"00000000-0000-0000-0000-000000000000\"}]");
Environment.SetEnvironmentVariable("EventNodeLocations6505","[{\"WorldId\":1,\"ChannelId\":2,\"MapId\":180000000,\"InstanceId\":\"00000000-0000-0000-0000-000000000000\"}]");
try
{
    if(args.Contains("mysql"))
    {
        var connection=Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase")??Environment.GetEnvironmentVariable("Database__ConnectionString");if(string.IsNullOrWhiteSpace(connection))throw new PersistenceException("connection_environment_missing");
        var b=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(b.ConnectionString);await admin.OpenAsync();owned="sirupsaga_sack_runtime_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();b.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=b.ConnectionString;
    }
    else{Directory.CreateDirectory("artifacts/sack-runtime-checks");sqlite=Path.GetFullPath("artifacts/sack-runtime-checks/"+Guid.NewGuid().ToString("N")+".sqlite");options.ConnectionString="Data Source="+sqlite+";Default Timeout=2";}
    var sessions=PersistenceSetup.Create(options);var content=ContentCatalog.Load(Environment.GetEnvironmentVariable("EventContentRoot")!);var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
    Console.WriteLine("S5 actual protocol="+ProtocolContract.Hash+" content="+content.Hash+" ability="+content.Abilities.Version);
    await using var services=new Services(options,args.Contains("--trace"));await services.StartAsync();await Checks.Run(repo,sessions,content,services);Console.WriteLine("S5 actual "+sessions.Provider.Name+" PASS");return 0;
}
catch(Exception e){Console.Error.WriteLine("S5 actual FAIL "+e.GetType().Name+" "+(e is PersistenceException p?p.Code:e is InventoryException i?i.Code:""));Console.Error.WriteLine(e.StackTrace);return 1;}
finally
{
    if(admin is not null){if(owned.StartsWith("sirupsaga_sack_runtime_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_sack_runtime_".Length+16&&admin.State==ConnectionState.Open){await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}await admin.DisposeAsync();}
    if(sqlite.Length>0){Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();foreach(var suffix in new[]{"","-wal","-shm"})if(File.Exists(sqlite+suffix))File.Delete(sqlite+suffix);}
}
