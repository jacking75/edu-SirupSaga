using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

var options=new DbOptions(); MySqlConnection? admin=null; string owned="",sqlitePath="";
try
{
    if(args.FirstOrDefault()=="mysql")
    {
        string? connection=Environment.GetEnvironmentVariable("Database__ConnectionString")??Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if(string.IsNullOrWhiteSpace(connection))throw new PersistenceException("connection_environment_missing");
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};
        admin=new(builder.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_npc_verify_"+Guid.NewGuid().ToString("N")[..16];
        await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/npc-db-checks");sqlitePath=Path.GetFullPath("artifacts/npc-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");
        options.ConnectionString="Data Source="+sqlitePath;
    }
    var sessions=PersistenceSetup.Create(options);var items=ItemRules.Load("content/rules/items.json");
    var combat=CombatRules.Load("content/rules/combat.json");var abilities=AbilityRules.Load("content/rules/abilities.json",items);var rules=NpcRules.Load("content/rules/npcs.json",items,combat,new string('a',64),abilities);
    var repo=new GameRepository(sessions,items,abilities);await repo.MigrateAsync();
    Checks.Ensure(await repo.MigrateAsync()==0,"migration_replay_no_duplicate_005");
    await Checks.Run(repo,sessions,items,rules);
    Console.WriteLine($"NPC DB {sessions.Provider.Name} PASS: fullbag quest/craft rollback·numeric bounds/Back·same-step CAS·receipt replay/conflict·rolled storage conservation·coupon once·taxi atomic warp·current-owner query·restart"+
        (sessions.Provider.Name=="mysql"?"·final expiry/lease fences":""));return 0;
}
catch(Exception e)
{
    string code=e switch{PersistenceException p=>p.Code,InventoryException i=>i.Code,NpcException n=>n.Code,_=>""};
    Console.Error.WriteLine("NPC DB FAIL: "+e.GetType().Name+" "+code+(e is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(e.StackTrace);return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_npc_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_npc_verify_".Length+16&&admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
    if(sqlitePath.Length>0)
    {
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        foreach(string suffix in new[]{"","-wal","-shm"})if(File.Exists(sqlitePath+suffix))File.Delete(sqlitePath+suffix);
    }
}
