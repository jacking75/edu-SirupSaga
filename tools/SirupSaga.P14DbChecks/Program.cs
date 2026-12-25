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
        owned="sirupsaga_p14_verify_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/p14-db-checks");sqlite=Path.GetFullPath("artifacts/p14-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");options.ConnectionString="Data Source="+sqlite;
    }
    var sessions=PersistenceSetup.Create(options);var content=ContentCatalog.Load(Path.GetFullPath(Environment.GetEnvironmentVariable("P14ContentRoot")??"content"));var repo=new GameRepository(sessions,content.Items,content.Abilities);
    await repo.MigrateAsync();Console.WriteLine("P14 content="+content.Hash+" ability="+content.Abilities.Version);
    await Checks.Run(repo,sessions,content);Console.WriteLine("P14 "+sessions.Provider.Name+" named SQL PASS");return 0;
}
catch(Exception error){Console.Error.WriteLine("P14 FAIL "+error.GetType().Name+" "+(error is PersistenceException p?p.Code:"")+(error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(error.StackTrace);return 1;}
finally
{
    if(admin is not null){if(owned.StartsWith("sirupsaga_p14_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_p14_verify_".Length+16&&admin.State==ConnectionState.Open){await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}await admin.DisposeAsync();}
    if(sqlite.Length>0){Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();foreach(var suffix in new[]{"","-wal","-shm"})if(File.Exists(sqlite+suffix))File.Delete(sqlite+suffix);}
}
