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
        owned="sirupsaga_distributed_verify_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();
        create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/distributed-db-checks");options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/distributed-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");
    }
    var sessions=PersistenceSetup.Create(options);var content=ContentCatalog.Load(Path.GetFullPath(Environment.GetEnvironmentVariable("DistributedContentRoot")??"content"));var repo=new GameRepository(sessions,content.Items,content.Abilities);
    await repo.MigrateAsync();
    if(args.Contains("--script-portals"))await ScriptPortalChecks.Run(repo,sessions,content);
    else if(args.Contains("--doors"))await DoorChecks.Run(repo,sessions,content);else await Checks.Run(repo,sessions,content);
    if (args.Contains("--http")) await CoordinatorHttpChecks.Run(repo,sessions,options);
    Console.WriteLine($"Distributed DB {sessions.Provider.Name} "+(args.Contains("--doors")?"PASS: 문 same-channel epoch 인계·다른 채널 비활성·크래시 정상 새 owner 거절·현재 receipt/query 부작용0":"PASS: 노드 incarnation·map epoch·Coordinator fence·인계/채널 예약·내구 자산 보존·복구"));return 0;
}
catch(Exception error)
{
    Console.Error.WriteLine("Distributed DB FAIL: "+error.GetType().Name+" "+(error is PersistenceException p?p.Code:error is InventoryException i?i.Code:"")+(error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));
    Console.Error.WriteLine(error.StackTrace);return 1;
}
finally
{
    if(admin is not null)
    {
        if(owned.StartsWith("sirupsaga_distributed_verify_",StringComparison.Ordinal) && owned.Length=="sirupsaga_distributed_verify_".Length+16 && admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
