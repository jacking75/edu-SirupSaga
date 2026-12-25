using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

var options=new DbOptions(); MySqlConnection? admin=null; string owned="";
try
{
    if(args.FirstOrDefault()=="mysql")
    {
        string? connection=Environment.GetEnvironmentVariable("Database__ConnectionString")??Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if(string.IsNullOrWhiteSpace(connection)) throw new PersistenceException("connection_environment_missing");
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};
        admin=new(builder.ConnectionString); await admin.OpenAsync();
        owned="sirupsaga_chair_verify_"+Guid.NewGuid().ToString("N")[..16];
        await using var create=admin.CreateCommand(); create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin"; await create.ExecuteNonQueryAsync();
        builder.Database=owned; options.Provider=DbProviderKind.MySql; options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/chair-db-checks");
        options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/chair-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");
    }
    var sessions=PersistenceSetup.Create(options); var items=ItemRules.Load("content/rules/items.json");
    var abilities=AbilityRules.Load("content/rules/abilities.json",items); var repository=new GameRepository(sessions,items,abilities);
    await repository.MigrateAsync(); await Checks.Run(repository,sessions,items);
    Console.WriteLine($"Chair DB {sessions.Provider.Name} PASS: 보유·위치·원자 HP·중복 회복·현재 조회·재입장 해제·과거 owner fence");
    return 0;
}
catch(Exception e)
{
    string code=e is PersistenceException p?p.Code:e is InventoryException i?i.Code:e is AbilityException a?a.Code:"";
    Console.Error.WriteLine("Chair DB FAIL: "+e.GetType().Name+" "+code+(e is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:"")); Console.Error.WriteLine(e.StackTrace); return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_chair_verify_",StringComparison.Ordinal) && owned.Length=="sirupsaga_chair_verify_".Length+16 && admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
