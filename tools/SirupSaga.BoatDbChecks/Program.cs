using System.Data;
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
        var b=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(b.ConnectionString);await admin.OpenAsync();owned="sirupsaga_boat_verify_"+Guid.NewGuid().ToString("N")[..16];
        await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();b.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=b.ConnectionString;
    }
    else{Directory.CreateDirectory("artifacts/boat-db-checks");options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/boat-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");}
    var content=ContentCatalog.Load(Environment.GetEnvironmentVariable("BoatContentRoot")??throw new PersistenceException("boat_content_root_missing"));var sessions=PersistenceSetup.Create(options);var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
    Console.WriteLine("Boat DB content="+content.Hash+" abilities="+content.Abilities.Version);await Checks.Run(repo,sessions,content);Console.WriteLine("Boat DB "+sessions.Provider.Name+" PASS: atomic purchase/board, receipt/current replay, SQL clock/CAS, shared invasion, original channel admission recovery, rollback/fencing");return 0;
}
catch(Exception e){Console.Error.WriteLine("Boat DB FAIL: "+e.GetType().Name+" "+(e is PersistenceException p?p.Code:e is InventoryException i?i.Code:"")+(e is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(e.StackTrace);return 1;}
finally
{
    if(admin is not null){if(owned.StartsWith("sirupsaga_boat_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_boat_verify_".Length+16&&admin.State==ConnectionState.Open){await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}await admin.DisposeAsync();}
}
