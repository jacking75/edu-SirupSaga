using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

var options=new DbOptions();MySqlConnection? admin=null;string owned="";
try
{
    if(args.FirstOrDefault()=="mysql")
    {
        var connection=Environment.GetEnvironmentVariable("Database__ConnectionString")??Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if(string.IsNullOrWhiteSpace(connection))throw new PersistenceException("connection_environment_missing");
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};
        admin=new(builder.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_social_verify_"+Guid.NewGuid().ToString("N")[..16];
        await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/social-db-checks");
        options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/social-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");
    }
    var sessions=PersistenceSetup.Create(options);var items=ItemRules.Load("content/rules/items.json");
    var abilities=AbilityRules.Load("content/rules/abilities.json",items);var repo=new GameRepository(sessions,items,abilities);
    await repo.MigrateAsync();await Checks.Run(repo,sessions,items,abilities,CombatRules.Load("content/rules/combat.json"));
    Console.WriteLine($"Social DB {sessions.Provider.Name} PASS: 초대·권한·중복 receipt·채팅 recipient·owner fence·full 복구·삭제·파티 EXP 원자성");return 0;
}
catch(Exception error)
{
    Console.Error.WriteLine("Social DB FAIL: "+error.GetType().Name+" "+(error is PersistenceException p?p.Code:"")+(error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));
    Console.Error.WriteLine(error.StackTrace);return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_social_verify_",StringComparison.Ordinal) && owned.Length=="sirupsaga_social_verify_".Length+16 && admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
