using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class ResurrectionAbilityChecks
{
    static void Check(bool good,string code){if(!good)throw new InvalidOperationException("부활: "+code);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(2311004).Executable,"운영미지원");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:candidate?[2311004]:null));
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,content);
        Console.WriteLine("Resurrection Single/Graph PASS: 원본dead파티fullHP/질병보존·시전자비용1회·무대상/살아있음/탈퇴/oldowner거절·Query재부활0·같은TX영수증이다.");
    }
    static async Task Character(string mode,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/resurrection-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        async Task<(CharacterView Character,ConsumedTicket Admission)> Create(bool caster)
        {
            string name="rs"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var sql=db.Connection.CreateCommand();string id=Guid.Parse(character.CharacterId).ToString("N");
                sql.CommandText="UPDATE Characters SET Job="+(caster?231:0)+",Level=70,Hp="+(caster?80:0)+",Mp=500,MaxHp=150,MaxMp=500 WHERE CharacterId='"+id+"'";await sql.ExecuteNonQueryAsync();
                if(caster){sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES('"+id+"',2311004,1)";await sql.ExecuteNonQueryAsync();}
                else
                {
                    var ailment=new PlayerAilment(Guid.NewGuid(),120,1,PlayerAilmentKind.Seal,0,1,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+60000,Guid.NewGuid(),content.Abilities.Version);
                    sql.CommandText="INSERT INTO CharacterAilments(CharacterId,MobSkillId,AppliedJson) VALUES('"+id+"',120,'"+JsonSerializer.Serialize(ailment)+"')";await sql.ExecuteNonQueryAsync();
                }
            }
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1));
        }
        var aa=await Create(true);var bb=await Create(false);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission);await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);var af=await a.Wait<AbilityFull>();var bf=await b.Wait<AbilityFull>();Check(bf.EffectiveStats.Hp==0&&bf.Ailments.Length==1,"deadfixture");
            AbilityInputIntent Intent(long sequence)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=2311004,CastSequence=sequence,Direction=1,
                ExpectedStatsRevision=af.StatsRevision,ExpectedInventoryRevision=af.InventoryRevision,ExpectedSkillRevision=af.SkillRevision,ExpectedEffectRevision=af.EffectRevision};
            async Task<AbilityResult> Use(AbilityInputIntent intent,bool query=false)
            {
                long tick=a.Seen.OfType<AbilityResult>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
                if(query)a.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
                else a.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
                var result=await a.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.ServerTick>tick&&v.Status!="Pending");af=await a.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId&&v.ServerTick>=result.ServerTick);return result;
            }
            var none=await Use(Intent(1));Check(!none.Accepted&&none.Code=="ability_resurrection_target_required"&&af.EffectiveStats.Mp==500&&af.LastCastSequence==0,"무파티부활부분비용");
            var create=a.Intent(4);Check((await a.Do(create)).Accepted,"파티생성");a.Request();await a.Wait<SocialFull>(v=>v.Revision>create.ExpectedRevision);
            var invite=a.Intent(5,Guid.Parse(bb.Character.CharacterId));Check((await a.Do(invite)).Accepted,"초대");b.Request();await b.Wait<SocialFull>(v=>v.Invitations.Any(i=>i.InvitationId==invite.OperationId));
            Check((await b.Do(b.Intent(6,invite:invite.OperationId))).Accepted,"dead파티수락");a.Request();b.Request();await a.Wait<SocialFull>(v=>v.PartyMembers.Length==2);await b.Wait<SocialFull>(v=>v.PartyMembers.Length==2);
            var cast=Intent(1);Check((await Use(cast)).Accepted,"부활cast");var revived=await b.Wait<AbilityFull>(v=>v.EffectiveStats.Hp==150&&v.Ailments.Length==1);
            Check(revived.EffectiveStats.Mp==500&&revived.LastCastSequence==0&&af.EffectiveStats.Mp==494&&af.EffectiveStats.Hp==80,"부활비율/대상추가비용");
            var durable=await repo.LoadAssetCharacterAsync(bb.Character.CharacterId);Check(durable.BaseState.Hp==150&&durable.Abilities!.Ailments!.Length==1,"TX내구부활/원본질병보존");long revision=durable.BaseState.StatsRevision;
            Check((await Use(cast,true)).Accepted,"query");Check((await repo.LoadAssetCharacterAsync(bb.Character.CharacterId)).BaseState.StatsRevision==revision,"Query재부활/재revision");
            af=await a.Wait<AbilityFull>(v=>v.LastCastSequence==1&&v.Cooldowns.Length==0);var living=await Use(Intent(2));Check(!living.Accepted&&living.Code=="ability_resurrection_target_required"&&af.EffectiveStats.Mp==494&&af.LastCastSequence==1,"living재부활부분비용");
            AbilityOperationCommand work;await using(var db=await sessions.OpenAsync(CancellationToken.None)){await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityOperations WHERE OperationId='"+cast.OperationId.ToString("N")+"'";work=JsonSerializer.Deserialize<AbilityOperationCommand>((string)(await sql.ExecuteScalarAsync())!)!;}
            var source=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);var target=await repo.LoadAssetCharacterAsync(bb.Character.CharacterId);
            var retry=work with{Intent=work.Intent with{OperationId=Guid.NewGuid(),CastSequence=2,ExpectedStatsRevision=source.BaseState.StatsRevision,ExpectedInventoryRevision=source.Inventory.Revision,ExpectedSkillRevision=source.Abilities!.SkillRevision,ExpectedEffectRevision=source.Abilities.EffectRevision},
                CurrentVitals=new(source.BaseState.Hp,source.BaseState.Mp),PartyTargets=[work.PartyTargets![0] with{StatsRevision=target.BaseState.StatsRevision,InventoryRevision=target.Inventory.Revision,SkillRevision=target.Abilities!.SkillRevision,EffectRevision=target.Abilities.EffectRevision,CurrentVitals=new(0,target.BaseState.Mp)}]};
            async Task Rejected(AbilityOperationCommand command,string code){try{await repo.ExecuteAbilityAsync(command);}catch(PersistenceException e)when(e.Code==code){return;}throw new InvalidOperationException("부활미거절:"+code);}
            await Rejected(retry,"ability_party_target_dead");await Rejected(retry with{Owner=retry.Owner with{OwnerEpoch=retry.Owner.OwnerEpoch+1}},"lease_lost");
            Check((await b.Do(b.Intent((int)SocialAction.PartyLeave))).Accepted,"파티탈퇴");await Rejected(retry,"ability_party_membership_conflict");
            Check((await repo.LoadAssetCharacterAsync(aa.Character.CharacterId)).BaseState.Mp==494,"파티/owner거절부분비용");
            a.Send(PacketId.LeaveWorld,new LeaveWorld());b.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await a.Wait<LeaveResult>()).Saved&&(await b.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
