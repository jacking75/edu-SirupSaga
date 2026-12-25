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
        var connection=Environment.GetEnvironmentVariable("Database__ConnectionString")??throw new PersistenceException("connection_environment_missing");
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(builder.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_worldnpc_verify_"+Guid.NewGuid().ToString("N")[..16];
        await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else {Directory.CreateDirectory("artifacts/worldnpc-db-checks");options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/worldnpc-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");}
    var content=ContentCatalog.Load(Environment.GetEnvironmentVariable("WorldNpcContentRoot")??throw new PersistenceException("world_npc_content_root_missing"));
    var sessions=PersistenceSetup.Create(options);var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();await Checks.Run(repo,sessions,content);
    Console.WriteLine("WorldNPC DB "+sessions.Provider.Name+" PASS: jump/full rollback, atomic eye exchange, quest gates, current receipt and owner fences");return 0;
}
catch(Exception error)
{
    Console.Error.WriteLine("WorldNPC DB FAIL: "+error.GetType().Name+" "+(error is PersistenceException p?p.Code:error is InventoryException i?i.Code:"")+
        (error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(error.StackTrace);return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_worldnpc_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_worldnpc_verify_".Length+16&&admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
