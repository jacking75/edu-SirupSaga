using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class ResistanceAbilityChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("ElementResistance: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int id in new[]{1310000,2110000,2210000,2310000})Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(id).Executable,"운영미지원");
        foreach(string mode in new[]{"Single","Graph"})foreach(int job in new[]{131,211,221,231})foreach(bool magic in new[]{false,true})
        {
            var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(ailments:true,additionalSkills:[1310000,2110000,2210000,2310000],stationaryMob:true,magicMob:magic));
            await Character(mode,job,magic,content);
        }
        Console.WriteLine("ElementResistance4 후보 Single/Graph PASS: 실제typed원소마법40→24접촉·physical미감소·같은contactTX HP저장·同receipt재피해0이다.");
    }
    static async Task Character(string mode,int job,bool magic,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/resistance-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="er"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job="+job+",Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Strength=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,"+(job*10000)+",20)";await sql.ExecuteNonQueryAsync();
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X,mob.Y)),"position");
            var hit=await player.Wait<AttackResult>(v=>v.Code=="Contact");int expected=magic?24:Math.Max(1,content.Combat.Mob(100100).PhysicalAttack-100/8);
            Check(hit.Damage==expected&&hit.TargetHp==150-expected,"typed마법/physical피해잘못적용");
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,450,100)),"safe");await player.Wait<MoveAck>(v=>v.State.Y==100*256&&v.ServerTick>hit.ServerTick);
            var saved=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(saved.BaseState.Hp==150-expected,"피해가SQL에없다");
            AbilityContactCommand captured;await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityContactOperations LIMIT 1";captured=JsonSerializer.Deserialize<AbilityContactCommand>((string)(await sql.ExecuteScalarAsync())!)!;}
            Check(captured.Magic==magic&&captured.Incoming==expected,"contact확정payload종류/감소누락");
            await repo.CommitAbilityContactAsync(captured);Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Hp==saved.BaseState.Hp,"同contact재피해");
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
