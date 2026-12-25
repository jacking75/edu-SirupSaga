using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class MpEaterAbilityChecks
{
    static void Check(bool valid,string code){if(!valid)throw new InvalidOperationException("MP Eater: "+code);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int id in new[]{2100000,2200000,2300000})Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(id).Executable,"운영미지원");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[2100000,2200000,2300000],stationaryMob:true,mobMp:true));
        foreach(string mode in new[]{"Single","Graph"})foreach(int job in new[]{210,220,230})await Character(mode,job,content);
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,210,content,true);
        Console.WriteLine("MP Eater 후보 Single/Graph PASS: 세mage계열 실제magic비용/MP탈취·10MP→3+3+3+1뒤자원0·同hit재복구0·Query재타격/재탈취0·실제SQL CAS경합실패예약환원이다.");
    }
    static async Task Character(string mode,int job,ContentCatalog content,bool rejectFirst=false)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/mp-eater-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="me"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job="+job+",Level=70,Hp=150,Mp=50,MaxHp=150,MaxMp=500,Intelligence=100,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,"+(job*10000)+",20),(@id,2001004,1)";await sql.ExecuteNonQueryAsync();
            if(rejectFirst)
            {
                // 소유 검증DB의 실제cast TX가 끝난 뒤 header CAS를 경합시킨다.
                // 첫실타격예약의 known거절과 mobMP환원을 다음실캐스트로 검증한다.
                sql.CommandText="CREATE TRIGGER hit_cas_race AFTER INSERT ON AbilityOperations WHEN json_extract(NEW.ResultJson,'$.Character.Abilities.LastCastSequence')=1 BEGIN UPDATE CharacterAbilities SET EffectRevision=EffectRevision+1 WHERE CharacterId=NEW.CharacterId; END";
                await sql.ExecuteNonQueryAsync();
            }
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();
            var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(chunk=>chunk.Actors).Single(actor=>actor.Kind==3);
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-100,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-100)*256&&v.State.Y==mob.Y*256);
            int expected=50;
            for(int sequence=1;sequence<=(rejectFirst?6:5);sequence++)
            {
                if(sequence>1)full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==sequence-1&&v.Cooldowns.Length==0&&v.EffectiveStats.Mp==expected);
                var input=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=2001004,CastSequence=sequence,Direction=1,Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}],
                    ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
                player.Send(PacketId.AbilityUse,new AbilityUse{Intent=input,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var result=await player.Wait<AbilityResult>(v=>v.OperationId==input.OperationId&&v.Status!="Pending");Check(result.Accepted,result.Code);
                var hit=await player.Wait<AttackResult>(v=>v.AttackId==input.OperationId);Check(hit.Damage>0,"명중없다");
                int successfulSequence=sequence-(rejectFirst?1:0);
                expected=expected-6+(successfulSequence is>=1 and<=3?3:successfulSequence==4?1:0);
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==sequence&&v.EffectiveStats.Mp==expected&&(!rejectFirst||sequence!=1||v.ServerTick>result.ServerTick));
                var saved=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(saved.BaseState.Mp==expected,"실MP복구가DB에없다");
                if(sequence==(rejectFirst?2:1))
                {
                    AbilityHitRecoveryCommand captured;await using(var db=await sessions.OpenAsync(CancellationToken.None))
                    {await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityHitRecoveryOperations LIMIT 1";captured=JsonSerializer.Deserialize<AbilityHitRecoveryCommand>((string)(await sql.ExecuteScalarAsync())!)!;}
                    await repo.CommitAbilityHitRecoveryAsync(captured);Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mp==expected,"同hit재복구");
                }
                player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=input,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var query=await player.Wait<AbilityResult>(v=>v.OperationId==input.OperationId&&v.ServerTick>result.ServerTick&&v.Status=="Committed");Check(query.Accepted,"query");
                full=await player.Wait<AbilityFull>(v=>v.OperationId==input.OperationId&&v.ServerTick>=query.ServerTick);Check(full.EffectiveStats.Mp==expected&&player.Seen.OfType<AttackResult>().Count(v=>v.AttackId==input.OperationId)==1,"query재복구/재탈취");
            }
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
