using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class PartyAbilityChecks
{
    private static void Check(bool good,string code){if(!good)throw new InvalidOperationException("파티 능력 프레임: "+code);}
    public static async Task RunAsync(string mode,ContentCatalog? candidate=null,int skillId=4101004)
    {
        var content=candidate??ContentCatalog.Load(Path.GetFullPath("content"));Directory.CreateDirectory("artifacts/runtime-checks");
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/ability-party-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        async Task<(CharacterView Character,ConsumedTicket Admission)> Create(bool caster)
        {
            string name="pa"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var cmd=db.Connection.CreateCommand();
                cmd.CommandText="UPDATE Characters SET Job="+(caster?(skillId==4111001?"411":"410"):"0")+",Level=70,Hp=80,Mp=500,MaxHp=150,MaxMp=500 WHERE CharacterId=@id";
                var id=cmd.CreateParameter();id.ParameterName="@id";id.Value=Guid.Parse(character.CharacterId).ToString("N");cmd.Parameters.Add(id);await cmd.ExecuteNonQueryAsync();
                if(caster){cmd.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,"+skillId+","+(skillId==4111001?20:1)+")";await cmd.ExecuteNonQueryAsync();}
            }
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);
            return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1));
        }
        var aa=await Create(true);var bb=await Create(false);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission);await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);
            var create=a.Intent(4);Check((await a.Do(create)).Accepted,"파티 생성");a.Request();await a.Wait<SocialFull>(f=>f.Revision>create.ExpectedRevision);
            var invite=a.Intent(5,Guid.Parse(bb.Character.CharacterId));Check((await a.Do(invite)).Accepted,"초대");
            b.Request();await b.Wait<SocialFull>(f=>f.Invitations.Any(i=>i.InvitationId==invite.OperationId));
            Check((await b.Do(b.Intent(6,invite:invite.OperationId))).Accepted,"수락");
            a.Request();b.Request();await a.Wait<SocialFull>(f=>f.PartyMembers.Length==2);await b.Wait<SocialFull>(f=>f.PartyMembers.Length==2);
            var af=await a.Wait<AbilityFull>();var bf=await b.Wait<AbilityFull>();
            var intent=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skillId,CastSequence=1,Direction=1,
                ExpectedStatsRevision=af.StatsRevision,ExpectedInventoryRevision=af.InventoryRevision,ExpectedSkillRevision=af.SkillRevision,ExpectedEffectRevision=af.EffectRevision};
            a.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
            var result=await a.Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status!="Pending");Check(result.Accepted,result.Code);
            var shared=await b.Wait<AbilityFull>(f=>f.Buffs.Any(v=>v.SkillId==skillId));
            var cast=await a.Wait<AbilityFull>(f=>f.OperationId==intent.OperationId);
            Check((skillId==4111001?shared.Buffs.Single().Level==20:shared.Buffs.Single().Bonuses.Speed>0) && shared.EffectiveStats.Mp==bf.EffectiveStats.Mp &&
                shared.LastCastSequence==bf.LastCastSequence && shared.Buffs.Single().SourceCharacterId==Guid.Parse(aa.Character.CharacterId),"실제 속도/비용/시전자 출처");
            Check(cast.EffectiveStats.Mp<af.EffectiveStats.Mp,"시전자 비용 미차감");
            a.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
            Check((await a.Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status=="Committed"&&r.ServerTick>result.ServerTick)).Accepted,"Query");
            var ready=await a.Wait<AbilityFull>(f=>f.LastCastSequence==1&&f.Cooldowns.Length==0&&f.ServerTick>cast.ServerTick);
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var sql=db.Connection.CreateCommand();sql.CommandText="UPDATE CharacterAbilities SET EffectRevision=EffectRevision+1 WHERE CharacterId=@id";
                var id=sql.CreateParameter();id.ParameterName="@id";id.Value=Guid.Parse(bb.Character.CharacterId).ToString("N");sql.Parameters.Add(id);await sql.ExecuteNonQueryAsync();
            }
            var stale=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skillId,CastSequence=2,Direction=1,
                ExpectedStatsRevision=ready.StatsRevision,ExpectedInventoryRevision=ready.InventoryRevision,ExpectedSkillRevision=ready.SkillRevision,ExpectedEffectRevision=ready.EffectRevision};
            a.Send(PacketId.AbilityUse,new AbilityUse{Intent=stale,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
            var rejected=await a.Wait<AbilityResult>(r=>r.OperationId==stale.OperationId&&r.Status!="Pending");
            Check(!rejected.Accepted&&rejected.Code=="ability_party_revision_conflict","대상 CAS 변경이 시전을 일부 확정했다");
            var sourceAfter=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);
            Check(sourceAfter.BaseState.Mp==cast.EffectiveStats.Mp&&sourceAfter.Abilities!.LastCastSequence==1,"대상 CAS 실패가 시전자 비용/sequence를 일부 차감했다");
            a.Send(PacketId.LeaveWorld,new LeaveWorld());b.Send(PacketId.LeaveWorld,new LeaveWorld());
            Check((await a.Wait<LeaveResult>()).Saved && (await b.Wait<LeaveResult>()).Saved,"퇴장 저장");
            var durable=await repo.LoadAssetCharacterAsync(bb.Character.CharacterId);
            Check(durable.Abilities!.Buffs.Single().InstanceId==shared.Buffs.Single().InstanceId && durable.Abilities.EffectRevision==shared.EffectRevision+1 &&
                durable.BaseState.Mp==bf.EffectiveStats.Mp,"Query 효과 재설치/대상 비용 또는 내구 저장 누락");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
        Console.WriteLine("파티 능력 "+mode+" PASS: 실제 "+skillId+" 전달·시전자만 비용·대상 CAS 실패 전체 rollback·Query 재설치0·퇴장 SQL 보존이다.");
    }
}
