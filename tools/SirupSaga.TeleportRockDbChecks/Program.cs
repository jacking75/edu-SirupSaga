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
        string connection=Environment.GetEnvironmentVariable("SIRUP_MYSQL_CONNECTION")??throw new PersistenceException("connection_environment_missing");
        var builder=new MySqlConnectionStringBuilder(connection){Database="",UseAffectedRows=false};admin=new(builder.ConnectionString);await admin.OpenAsync();
        owned="sirupsaga_rock_verify_"+Guid.NewGuid().ToString("N")[..16];
        await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();
        builder.Database=owned;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/teleport-rock-db-checks");options.ConnectionString="Data Source="+Path.GetFullPath("artifacts/teleport-rock-db-checks/"+Guid.NewGuid().ToString("N")+".sqlite");
    }
    var sessions=PersistenceSetup.Create(options);var content=ContentCatalog.Load("content");var repo=new GameRepository(sessions,content.Items,content.Abilities);
    await repo.MigrateAsync();await Checks.Run(repo,sessions);
    Console.WriteLine("TeleportRock DB "+sessions.Provider.Name+" PASS: 원본5/10·중복·첫삭제·빈슬롯·동시revision·목록자산불변·이름대상fence·한번소비·원래receipt·재입장·과거owner다.");return 0;
}
catch(Exception error)
{
    string code=error is PersistenceException p?p.Code:error is InventoryException i?i.Code:"";
    Console.Error.WriteLine("TeleportRock DB FAIL: "+error.GetType().Name+" "+code+(error is MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));Console.Error.WriteLine(error.StackTrace);return 1;
}
finally
{
    if(admin is not null)
    {
        MySqlConnection.ClearAllPools();
        if(owned.StartsWith("sirupsaga_rock_verify_",StringComparison.Ordinal)&&owned.Length=="sirupsaga_rock_verify_".Length+16&&admin.State==ConnectionState.Open)
        {await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE IF EXISTS `{owned}`";await drop.ExecuteNonQueryAsync();}
        await admin.DisposeAsync();
    }
}
