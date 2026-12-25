using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

var options = new DbOptions(); MySqlConnection? admin = null;
string owned = "", sqlite = "";
try
{
    var root = Environment.GetEnvironmentVariable("NpcScriptContentRoot") ?? ".runtime/p16-npc-grant-merged-candidate-v21";
    var content = ContentCatalog.Load(root);
    if(args.Contains("--inspect-content"))
    {
        Console.WriteLine($"STATIC_CONTENT_VALID content={content.Hash} typedDialogue={content.Npcs.Definitions.Count(value=>value.Kind is "dialogue" or "dialogue-appearance" or "dialogue-exchange" or "dialogue-stateful")} appearance={content.Npcs.Definitions.Count(value=>value.Kind=="dialogue-appearance")} exchange={content.Npcs.Definitions.Count(value=>value.Kind=="dialogue-exchange")} guild={content.Npcs.Definitions.Count(value=>value.Kind=="guild")} pet={content.Npcs.Definitions.Count(value=>value.Kind=="pet-training")} repairPartial={content.Npcs.Definitions.Count(value=>value.Kind=="repair-missing")} unported={content.Npcs.Definitions.Count(value=>value.Kind=="unported")}");
        return 0;
    }
    if (args.Contains("--require-skins") && new[] { 1012105, 2012008, 2041013 }.Any(id => content.Npcs.Definition(id).Kind != "dialogue"))
        throw new PersistenceException("skin_item_dependency_missing");
    Console.WriteLine($"NPC script content={content.Hash} kindDialogue={content.Npcs.Definitions.Count(value => value.Kind == "dialogue")}");
    if (args.FirstOrDefault() == "mysql")
    {
        var connection = Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase") ??
            throw new PersistenceException("connection_environment_missing");
        var builder = new MySqlConnectionStringBuilder(connection) { Database = "", UseAffectedRows = false };
        admin = new(builder.ConnectionString); await admin.OpenAsync();
        owned = "sirupsaga_script_" + Guid.NewGuid().ToString("N")[..16];
        await using var create = admin.CreateCommand();
        create.CommandText = $"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";
        await create.ExecuteNonQueryAsync();
        builder.Database = owned; options.Provider = DbProviderKind.MySql; options.ConnectionString = builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory(".runtime/npc-script-db");
        sqlite = Path.GetFullPath(".runtime/npc-script-db/" + Guid.NewGuid().ToString("N") + ".sqlite");
        options.ConnectionString = "Data Source=" + sqlite;
    }
    var sessions = PersistenceSetup.Create(options);
    var repository = new GameRepository(sessions, content.Items, content.Abilities);
    await repository.MigrateAsync();
    if(args.Contains("--appearance-refusal"))await Checks.AppearanceRefusal(repository,sessions,content);
    else if(args.Contains("--appearance-cash"))await Checks.AppearanceCash(repository,sessions,content);
    else if(args.Contains("--appearance")||args.Contains("--appearance-gender1")||args.Contains("--appearance-job"))
        await Checks.Appearance(repository,sessions,content,args.Contains("--appearance-gender1")?1:0,args.Contains("--appearance-job")?1000:0);
    else await Checks.Run(repository, sessions, content);
    Console.WriteLine("NPC script SQL " + sessions.Provider.Name + " PASS"); return 0;
}
catch (Exception error)
{
    var code = error switch { PersistenceException e => e.Code, NpcException e => e.Code, InventoryException e => e.Code, _ => "" };
    Console.Error.WriteLine("NPC script FAIL " + error.GetType().Name + " " + code);
    if (error is MySqlException sql) Console.Error.WriteLine("SQL " + sql.Number + " " + sql.SqlState);
    Console.Error.WriteLine(error.StackTrace); return 1;
}
finally
{
    if (admin is not null)
    {
        if (owned.StartsWith("sirupsaga_script_", StringComparison.Ordinal) && owned.Length == 33 && admin.State == ConnectionState.Open)
        { await using var drop = admin.CreateCommand(); drop.CommandText = $"DROP DATABASE IF EXISTS `{owned}`"; await drop.ExecuteNonQueryAsync(); }
        await admin.DisposeAsync();
    }
    if (sqlite.Length > 0)
    {
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        foreach (var suffix in new[] { "", "-wal", "-shm" }) if (File.Exists(sqlite + suffix)) File.Delete(sqlite + suffix);
    }
}
