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
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(builder.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_economy_verify_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();
        create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/economy-db-checks");options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/economy-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");
    }
    var sessions=PersistenceSetup.Create(options);var content=ContentCatalog.Load(Path.GetFullPath("content"));var repo=new GameRepository(sessions,content.Items,content.Abilities);
    await repo.MigrateAsync();await Checks.Run(repo,sessions,content);
    Console.WriteLine($"Economy DB {sessions.Provider.Name} PASS: escrow·양자교환/수수료·상점경합·반환함·guild 권한/비용/점수·삭제·receipt/restart");return 0;
}
catch(Exception error)
{
    Console.Error.WriteLine("Economy DB FAIL: "+error.GetType().Name+" "+(error is PersistenceException p?p.Code:error is InventoryException i?i.Code:"")+(error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));
    Console.Error.WriteLine(error.StackTrace);return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_economy_verify_",StringComparison.Ordinal) && owned.Length=="sirupsaga_economy_verify_".Length+16 && admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
