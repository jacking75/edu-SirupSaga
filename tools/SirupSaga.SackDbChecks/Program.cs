using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

var options=new DbOptions();MySqlConnection? admin=null;string owned="",sqlite="";
try
{
    if(args.Contains("mysql"))
    {
        var connection=Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase")??Environment.GetEnvironmentVariable("Database__ConnectionString");
        if(string.IsNullOrWhiteSpace(connection))throw new PersistenceException("connection_environment_missing");
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(builder.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_sack_verify_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/sack-db-checks");sqlite=Path.GetFullPath("artifacts/sack-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");options.ConnectionString="Data Source="+sqlite;
    }
    var sessions=PersistenceSetup.Create(options);var content=ContentCatalog.Load(Path.GetFullPath(Environment.GetEnvironmentVariable("SackContentRoot")??".runtime/p16-sack-candidate"));
    var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
    Console.WriteLine("S5 content="+content.Hash+" ability="+content.Abilities.Version);
    await Checks.Run(repo,sessions,content,options);Console.WriteLine("S5 "+sessions.Provider.Name+" named SQL PASS");return 0;
}
catch(Exception error){Console.Error.WriteLine("S5 FAIL "+error.GetType().Name+" "+(error is PersistenceException p?p.Code:error is InventoryException i?i.Code:"")+(error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(error.StackTrace);return 1;}
finally
{
    if(admin is not null){if(owned.StartsWith("sirupsaga_sack_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_sack_verify_".Length+16&&admin.State==ConnectionState.Open){await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}await admin.DisposeAsync();}
    if(sqlite.Length>0){Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();foreach(var suffix in new[]{"","-wal","-shm"})if(File.Exists(sqlite+suffix))File.Delete(sqlite+suffix);}
}
