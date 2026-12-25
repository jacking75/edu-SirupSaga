using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

MySqlConnection? admin=null;string owned="";var options=new DbOptions();
try
{
    if(args.Contains("mysql"))
    {
        var value=Environment.GetEnvironmentVariable("Database__ConnectionString")??Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if(string.IsNullOrWhiteSpace(value))throw new PersistenceException("connection_environment_missing");
        var b=new MySqlConnectionStringBuilder(value){Database="",UseAffectedRows=false};admin=new(b.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_reactor_verify_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        b.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=b.ConnectionString;
    }
    else {Directory.CreateDirectory("artifacts/reactor-db-checks");options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/reactor-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");}
    var items=ItemRules.Load("content/rules/items.json");var abilities=AbilityRules.Load("content/rules/abilities.json",items);var sessions=PersistenceSetup.Create(options);var repo=new GameRepository(sessions,items,abilities);
    await repo.MigrateAsync();await Checks.Run(repo,sessions,items,abilities);
    Console.WriteLine("Reactor DB "+sessions.Provider.Name+" PASS: receipt/current separation, atomic ground-drop consumption/reward, pickup/meso union, rollback, CAS, respawn, map takeover fencing");return 0;
}
catch(Exception e){Console.Error.WriteLine("Reactor DB FAIL: "+e.GetType().Name+" "+(e is PersistenceException p?p.Code:e is InventoryException i?i.Code:e is AbilityException a?a.Code:"")+(e is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(e.StackTrace);return 1;}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_reactor_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_reactor_verify_".Length+16&&admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
