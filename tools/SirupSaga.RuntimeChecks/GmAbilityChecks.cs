using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class GmAbilityChecks
{
    static readonly int[] Skills=[5001000,5001001,5001002,5101000,5101001,5101002,5101003,5101004,5101005];
    static void Check(bool good,string code){if(!good)throw new InvalidOperationException("GM능력: "+code);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int skill in Skills)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(skill).Executable,"운영미지원");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:candidate?Skills:null,stationaryMob:true));
        foreach(string mode in new[]{"Single","Graph"})foreach(int skill in Skills)await Character(mode,skill,content);
        var hideExpiry=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[5101004],stationaryMob:true,durationMs:1000));
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,5101004,hideExpiry,true);
        Console.WriteLine("GM9 Single/Graph PASS: 권한없는job/학습위장거절·fixture영속grant 실제각효과·동일맵nonparty·Hide AOI복귀·권한취소/만료거절·Query재효과0이다.");
    }
    static async Task Character(string mode,int skill,ContentCatalog content,bool expireHide=false)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/gm-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        async Task Sql(string query){await using var db=await sessions.OpenAsync(CancellationToken.None);await using var sql=db.Connection.CreateCommand();sql.CommandText=query;await sql.ExecuteNonQueryAsync();}
        async Task<(CharacterView Character,ConsumedTicket Admission,string AccountId)> Create(bool caster)
        {
            string name="gm"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
            await Sql("UPDATE Characters SET Job="+(caster?skill/10000:0)+",Level=70,Sp=10,Hp="+(!caster&&skill is 5101000 or 5101005?0:80)+",Mp="+(caster?500:40)+",MaxHp=150,MaxMp=500,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId='"+id+"'");
            if(caster)await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES('"+id+"',"+skill+",1)");
            else if(skill is 5101000 or 5101005)
            {
                var seal=new PlayerAilment(Guid.NewGuid(),120,1,PlayerAilmentKind.Seal,0,1,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+60000,Guid.NewGuid(),content.Abilities.Version);
                await Sql("INSERT INTO CharacterAilments(CharacterId,MobSkillId,AppliedJson) VALUES('"+id+"',120,'"+JsonSerializer.Serialize(seal)+"')");
            }
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1),Guid.Parse(account.AccountId).ToString("N"));
        }
        var aa=await Create(true);var bb=await Create(false);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission);await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);var af=await a.Wait<AbilityFull>();var bf=await b.Wait<AbilityFull>();var mob=a.Seen.OfType<SnapshotChunk>().SelectMany(v=>v.Actors).Single(v=>v.Kind==3);
            if(skill==5001001){Check(runtime.TryEnqueueWorldPosition(new(a.SessionId,31,a.Epoch,100000000,mob.X-100,mob.Y)),"roarposition");await a.Wait<MoveAck>(v=>v.State.X==(mob.X-100)*256&&v.State.Y==mob.Y*256);}
            AbilityInputIntent Input(AbilityAction action,long sequence)=>new(){OperationId=Guid.NewGuid(),Action=(int)action,SkillId=skill,Amount=action==AbilityAction.AllocateSp?1:0,CastSequence=sequence,Direction=action==AbilityAction.Cast?1:0,
                Targets=action==AbilityAction.Cast&&skill==5001001?[new(){Slot=mob.Slot,Generation=mob.Generation}]:[],ExpectedStatsRevision=af.StatsRevision,ExpectedInventoryRevision=af.InventoryRevision,ExpectedSkillRevision=af.SkillRevision,ExpectedEffectRevision=af.EffectRevision};
            async Task<AbilityResult> Use(AbilityInputIntent intent,bool query=false)
            {
                long tick=a.Seen.OfType<AbilityResult>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
                if(query)a.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
                else a.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
                var result=await a.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.ServerTick>tick&&v.Status!="Pending");af=await a.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId&&v.ServerTick>=result.ServerTick);return result;
            }
            foreach(var action in new[]{AbilityAction.Cast,AbilityAction.AllocateSp})
            {var denied=await Use(Input(action,action==AbilityAction.Cast?1:0));Check(!denied.Accepted&&denied.Code=="ability_gm_permission_required"&&af.EffectiveStats.Mp==500&&af.LastCastSequence==0,"일반계정job/학습위장권한거절");}
            long until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+60000;
            await Sql("INSERT INTO AccountSkillAuthorities(AccountId,Revision,CanUseGmSkills,ExpiresAt) VALUES('"+aa.AccountId+"',1,1,"+until+")");
            var casterActor=b.Seen.OfType<SnapshotChunk>().SelectMany(v=>v.Actors).Single(v=>v.Kind==1&&v.Name==aa.Character.Name);
            var cast=Input(AbilityAction.Cast,1);Check((await Use(cast)).Accepted,"권한GMcast");var sourceAsset=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);
            Check(af.EffectiveStats.Mp==500-content.Abilities.Definition(skill).Levels[0].MpCost,"GM시전자비용");
            if(skill is 5001000 or 5101001 or 5101002 or 5101003)
            {
                var buff=af.Buffs.Single(v=>v.SkillId==skill);Check(buff.ExpiresAt<=until,"grant이후buff잔존");
                if(skill is 5001000 or 5101001)Check(buff.Bonuses.Speed==2&&buff.Bonuses.Jump==1,"haste실제효과");
                if(skill==5101002)Check(buff.HolySymbolPercent==2,"HS실제효과");
                if(skill==5101003)Check(buff.Bonuses.WeaponAttack==1&&buff.Bonuses.MagicDefense==1,"bless실제효과");
                if(skill!=5001000){var shared=await b.Wait<AbilityFull>(v=>v.Buffs.Any(e=>e.SkillId==skill));Check(shared.EffectiveStats.Mp==40&&shared.LastCastSequence==0,"GM동일맵비파티추가비용");}
            }
            if(skill is 5101000 or 5101005)
            {
                var healed=await b.Wait<AbilityFull>(v=>v.EffectiveStats.Hp==150);Check(healed.EffectiveStats.Mp==(skill==5101000?500:40)&&healed.Ailments.Length==(skill==5101000?0:1),"원본GMHealDispell/Resurrection");
            }
            if(skill==5001001){var hit=await a.Wait<AttackResult>(v=>v.AttackId==cast.OperationId);Check(hit.Accepted&&hit.Damage==1100,"Q03Roar실제타격");}
            if(skill==5001002)await a.Wait<MoveAck>(v=>v.State.X==650*256);
            if(skill==5101004)
            {
                Check(af.Buffs.Single().DarkSight&&af.Buffs.Single().InvinciblePercent==100,"hide접촉/공격guard");
                await b.Wait<ActorDespawn>(v=>v.Slot==casterActor.Slot&&v.Generation==casterActor.Generation);
                var cancel=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.CancelBuff,BuffInstanceId=af.Buffs.Single().InstanceId,
                    ExpectedStatsRevision=af.StatsRevision,ExpectedInventoryRevision=af.InventoryRevision,ExpectedSkillRevision=af.SkillRevision,ExpectedEffectRevision=af.EffectRevision};
                if(expireHide)af=await a.Wait<AbilityFull>(v=>v.ServerTick>af.ServerTick&&v.Buffs.Length==0);
                else Check((await Use(cancel)).Accepted,"hidecancel");
                await b.Wait<ActorSpawn>(v=>v.Actor.Slot==casterActor.Slot&&v.Actor.Generation==casterActor.Generation);
            }
            long revision=(await repo.LoadAssetCharacterAsync(aa.Character.CharacterId)).BaseState.StatsRevision;Check((await Use(cast,true)).Accepted,"GMQuery");Check((await repo.LoadAssetCharacterAsync(aa.Character.CharacterId)).BaseState.StatsRevision==revision,"GM조회추가비용");
            await Sql("UPDATE AccountSkillAuthorities SET CanUseGmSkills=0,Revision=Revision+1 WHERE AccountId='"+aa.AccountId+"'");
            var deniedAgain=await Use(Input(AbilityAction.Cast,2));Check(!deniedAgain.Accepted&&deniedAgain.Code=="ability_gm_permission_required","취소권한재cast");
            await Sql("UPDATE AccountSkillAuthorities SET CanUseGmSkills=1,ExpiresAt=1,Revision=Revision+1 WHERE AccountId='"+aa.AccountId+"'");
            var expired=await Use(Input(AbilityAction.Cast,2));Check(!expired.Accepted&&expired.Code=="ability_gm_permission_required","만료권한cast");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
