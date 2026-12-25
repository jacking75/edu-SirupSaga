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
        owned="sirupsaga_ability_verify_"+Guid.NewGuid().ToString("N")[..16];
        await using var create=admin.CreateCommand(); create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin"; await create.ExecuteNonQueryAsync();
        builder.Database=owned; options.Provider=DbProviderKind.MySql; options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/ability-db-checks");
        options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/ability-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");
    }
    var sessions=PersistenceSetup.Create(options); var items=ItemRules.Load("content/rules/items.json");
    var abilities=AbilityRules.Load("content/rules/abilities.json",items); var repository=new GameRepository(sessions,items,abilities);
    await repository.MigrateAsync(); await Checks.Run(repository,sessions,items,abilities,CombatRules.Load("content/rules/combat.json"));
    Console.WriteLine($"Ability DB {sessions.Provider.Name} PASS: AP/SP 원자성·원래 ID 재시도·비용 rollback·coherent HP·만료/Recovery token·조회/재입장·최종 owner fence");
    return 0;
}
catch(Exception e)
{
    string code=e is PersistenceException p?p.Code:e is InventoryException i?i.Code:e is AbilityException a?a.Code:"";
    Console.Error.WriteLine("Ability DB FAIL: "+e.GetType().Name+" "+code+(e is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:"")); Console.Error.WriteLine(e.StackTrace); return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_ability_verify_",StringComparison.Ordinal) && owned.Length=="sirupsaga_ability_verify_".Length+16 && admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
