using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

try
{
    if(typeof(KillRewardCommand).GetProperty("SackSpawnId") is not null)throw new PersistenceException("legacy_assembly_required");
    var connection=Environment.GetEnvironmentVariable("SackLegacyConnection")??throw new PersistenceException("legacy_connection_missing");
    var provider=Enum.Parse<DbProviderKind>(Environment.GetEnvironmentVariable("SackLegacyProvider")!);
    var input=JsonSerializer.Deserialize<KillRewardCommand>(Environment.GetEnvironmentVariable("SackLegacyCommand")!)!;
    var sessions=PersistenceSetup.Create(new DbOptions{Provider=provider,ConnectionString=connection});
    var content=ContentCatalog.Load(Environment.GetEnvironmentVariable("SackLegacyContent")!);
    var repo=new GameRepository(sessions,content.Items,content.Abilities);
    var receipt=await repo.CommitKillRewardAsync(input,content.Combat);
    if(receipt.KillRewardId!=input.KillRewardId)throw new PersistenceException("legacy_receipt_mismatch");
    Console.WriteLine("S5 pre-Sack immutable assembly wrote original CombatKills receipt");return 0;
}
catch(Exception e)
{
    Console.Error.WriteLine("S5 legacy FAIL "+e.GetType().Name+" "+(e is PersistenceException p?p.Code:"")+
        (e is MySqlConnector.MySqlException sql?" SQL "+sql.Number+" "+sql.SqlState:""));
    Console.Error.WriteLine(e.StackTrace);return 1;
}
