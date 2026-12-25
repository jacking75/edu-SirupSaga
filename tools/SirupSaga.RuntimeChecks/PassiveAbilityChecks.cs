using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class PassiveAbilityChecks
{
    private static void Check(bool good,string code){if(!good)throw new InvalidOperationException("자연 회복 프레임: "+code);}
    public static async Task RunAsync(bool candidate=false)
    {
        string root=candidate?PrepareCandidate():Path.GetFullPath("content");
        var content=ContentCatalog.Load(root);
        foreach(string mode in new[]{"Single","Graph"})await Natural(mode,content);
        foreach(string mode in new[]{"Single","Graph"})
            foreach(var (job,skill) in new[]{(100,1000002),(111,1110000),(121,1210000),(200,2000000),(410,4100002),(420,4200001)})
            {
                Check(content.Abilities.Definition(skill).Executable,"운영 지원이 꺼져 있는 passive다: "+skill);
                await Character(mode,job,skill,content);
            }
        Console.WriteLine("자연 회복 "+(candidate?"격리 후보 ":"")+"Single/Graph PASS: 기본 회복(쉬는 중·revision 불변)·실제 6개HP/MP 회복·내구timer·오프라인누적0·같은ID재회복0·쿨다운오염0이다.");
    }
    // CL34 기본 자연 회복: 패시브 없는 초보자가 쉬면 실제 프레임이 회복을 예약·확정하고, 영수증의 HP·MP를 메모리에 반영하며,
    // StatsRevision·EffectRevision을 올리지 않는다(쉬는 중 사용자 요청과 겹치지 않게). 기한이 지난 timer는 한 번만 회복한다.
    static async Task Natural(string mode,ContentCatalog content)
    {
        Directory.CreateDirectory("artifacts/runtime-checks");var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+
            Path.GetFullPath("artifacts/runtime-checks/natural-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        string name="nn"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
        var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        var timer=new AbilityRecoveryTimer(Guid.NewGuid(),AbilityRules.BaseRecoverySkillId,1,1,0,content.Abilities.Version);
        async Task Sql(string query,params(string Name,object Value)[] values)
        {
            await using var db=await sessions.OpenAsync(CancellationToken.None);await using var sql=db.Connection.CreateCommand();sql.CommandText=query;
            foreach(var value in values){var p=sql.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;sql.Parameters.Add(p);}await sql.ExecuteNonQueryAsync();
        }
        await Sql("UPDATE Characters SET Level=10,Hp=10,Mp=5,MaxHp=200,MaxMp=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id",("@id",id));
        await Sql("INSERT INTO CharacterRecoveryTimers(CharacterId,SkillId,AppliedJson) VALUES(@id,0,@timer)",("@id",id),("@timer",JsonSerializer.Serialize(timer)));
        var before=await repo.LoadAssetCharacterAsync(character.CharacterId);
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);
            var healed=await player.Wait<CombatFull>(full=>full.Stats.Hp>10);
            Check(healed.Stats.Hp==10+Math.Max(1,healed.Stats.MaxHp/40)&&healed.Stats.Mp==5+Math.Max(1,healed.Stats.MaxMp/40),"기본 회복량 "+mode);
            Check(healed.Stats.StatsRevision==before.BaseState.StatsRevision,"기본 회복이 StatsRevision을 올렸다 "+mode);
            var asset=await repo.LoadAssetCharacterAsync(character.CharacterId);var next=asset.Abilities!.RecoveryTimers!.Single();
            Check(asset.BaseState.Hp==healed.Stats.Hp&&asset.BaseState.StatsRevision==before.BaseState.StatsRevision&&
                asset.Abilities.EffectRevision==before.Abilities!.EffectRevision&&next.InstanceId==timer.InstanceId&&next.TickSequence==1,"기본 회복 저장·오프라인 누적 금지 "+mode);
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"기본 회복 후 최종 저장 실패");
            Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Hp==healed.Stats.Hp,"최종 저장이 회복 HP를 되돌렸다 "+mode);
            Check(runtime.Status.FatalError is null,"프레임 계산 종료");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
    internal static string PrepareCandidate(bool ailments=false,int[]? additionalSkills=null,bool highDefense=false,bool stationaryMob=false,bool fixedMesos=false,bool mobMp=false,bool elementalMob=false,bool magicMob=false,int? physicalAttack=null,int? walkSpeed=null,int? durationMs=null,bool boss=false,int? doorReturnMap=null)
    {
        string source=Path.GetFullPath("content"),target=Path.GetFullPath("artifacts/runtime-checks/passive-candidate-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(target);var manifest=JsonNode.Parse(File.ReadAllText(Path.Combine(source,"manifest.json")))!;
        foreach(var pack in manifest["packs"]!.AsArray())
        {
            string path=pack!["path"]!.GetValue<string>(),file=Path.Combine(target,path);Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            File.Copy(Path.Combine(source,path),file);
        }
        var abilities=JsonNode.Parse(File.ReadAllText(Path.Combine(target,"rules/abilities.json")))!;
        foreach(var skill in abilities["skills"]!.AsArray())
        {
            if(AbilityRules.IsRecoveryPassive(skill!["skillId"]!.GetValue<int>())||ailments&&skill!["skillId"]!.GetValue<int>()==2311001||additionalSkills?.Contains(skill!["skillId"]!.GetValue<int>())==true)skill["runtimeSupported"]=true;
            if(additionalSkills?.Contains(skill!["skillId"]!.GetValue<int>())==true&&AbilityElementRules.IsCharge(skill["skillId"]!.GetValue<int>()))skill["stackGroup"]="element-charge";
            if(additionalSkills?.Contains(1311008)==true&&skill!["skillId"]!.GetValue<int>()==1311008)
                foreach(var level in skill["levels"]!.AsArray())level!["bonuses"]!["weaponAttack"]=2*level["level"]!.GetValue<int>();
            if(additionalSkills?.Contains(1111002)==true&&skill!["skillId"]!.GetValue<int>()==1111008)
                foreach(var level in skill["levels"]!.AsArray())level!["durationMs"]=1000;
            if(additionalSkills?.Contains(4211006)==true&&skill!["skillId"]!.GetValue<int>()==4211006)
                foreach(var level in skill["levels"]!.AsArray())level!["x"]=10+level["level"]!.GetValue<int>();
            if(additionalSkills?.Contains(2311004)==true&&skill!["skillId"]!.GetValue<int>()==2311004)
                foreach(var level in skill["levels"]!.AsArray())level!["healPercent"]=100;
            if(additionalSkills?.Contains(2311002)==true&&skill!["skillId"]!.GetValue<int>()==2311002){skill["effect"]=12;foreach(var level in skill["levels"]!.AsArray())level!["durationMs"]=10000;}
            if(additionalSkills?.Contains(skill!["skillId"]!.GetValue<int>())==true&&skill["skillId"]!.GetValue<int>()>=5001000)
            {
                int id=skill["skillId"]!.GetValue<int>();skill["effect"]=id==5001001?1:id==5001002?9:id is 5101000 or 5101005?6:4;
                foreach(var level in skill["levels"]!.AsArray())
                {
                    int learned=level!["level"]!.GetValue<int>();
                    if(id is 5001000 or 5101001){level["bonuses"]!["speed"]=2*learned;level["bonuses"]!["jump"]=learned;}
                    if(id==5101002)level["x"]=2*learned;
                    if(id==5101003)foreach(string stat in new[]{"weaponAttack","magicAttack","physicalDefense","magicDefense","accuracy","avoidability"})level["bonuses"]![stat]=learned;
                    if(id==5001001)level["fixedDamage"]=1000+100*learned;
                    if(id==5001002){level["durationMs"]=0;level["rangeX"]=200;level["attackCount"]=0;level["maximumTargets"]=0;}
                    if(id is 5101000 or 5101005)level["healPercent"]=100;
                }
            }
            if(durationMs is{} duration&&additionalSkills?.Contains(skill!["skillId"]!.GetValue<int>())==true)
                foreach(var level in skill["levels"]!.AsArray())level!["durationMs"]=duration;
        }
        if(highDefense||stationaryMob||fixedMesos||mobMp||elementalMob||magicMob||physicalAttack is not null||walkSpeed is not null||boss)
        {
            var combat=JsonNode.Parse(File.ReadAllText(Path.Combine(target,"rules/combat.json")))!;
            if(highDefense)combat["mobs"]!.AsArray()[0]!["physicalDefense"]=10000;
            if(mobMp)combat["mobs"]!.AsArray()[0]!["maxMp"]=10;
            if(magicMob){combat["mobs"]!.AsArray()[0]!["magicAttack"]=40;combat["mobs"]!.AsArray()[0]!["attackElement"]=(int)AbilityElement.Fire;}
            if(elementalMob)combat["mobs"]!.AsArray()[0]!["elementResistances"]=JsonSerializer.SerializeToNode(new[]{
                new MobElementResistance(AbilityElement.Fire,-50),new MobElementResistance(AbilityElement.Ice,-50),
                new MobElementResistance(AbilityElement.Lightning,-50)},ContentCatalog.JsonOptions);
            if(stationaryMob){combat["mobs"]!.AsArray()[0]!["maxHp"]=10000;combat["mobs"]!.AsArray()[0]!["provisional"]!["walkPixelsPerSecond"]=0;}
            if(physicalAttack is{} physical)combat["mobs"]!.AsArray()[0]!["physicalAttack"]=physical;
            if(walkSpeed is{} walk)combat["mobs"]!.AsArray()[0]!["provisional"]!["walkPixelsPerSecond"]=walk;
            if(boss)combat["mobs"]!.AsArray()[0]!["isBoss"]=true;
            if(fixedMesos)
            {
                combat["mobs"]!.AsArray()[0]!["provisional"]!["walkPixelsPerSecond"]=0;
                foreach(var entry in combat["drops"]!["mobs"]!.AsArray()[0]!["entries"]!.AsArray())
                    if(entry!["isMesos"]!.GetValue<bool>()){entry["min"]=100;entry["max"]=100;}
            }
            File.WriteAllText(Path.Combine(target,"rules/combat.json"),combat.ToJsonString());
            foreach(var pack in manifest["packs"]!.AsArray())if(pack!["path"]!.GetValue<string>()=="rules/combat.json")
                pack["sha256"]=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(target,"rules/combat.json"))));
        }
        if(ailments)
        {
            var combat=JsonNode.Parse(File.ReadAllText(Path.Combine(target,"rules/combat.json")))!;
            combat["mobs"]!.AsArray()[0]!["ailmentSkills"]=JsonSerializer.SerializeToNode(new[]{new MobAilmentRule(120,1,10000,100),
                new MobAilmentRule(121,1,10000,100,50),new MobAilmentRule(122,1,10000,100),new MobAilmentRule(124,1,10000,100,50),new MobAilmentRule(125,1,10000,100,1)},ContentCatalog.JsonOptions);
            combat["ruleVersion"]="Q03-ailment-assignment-test-only";
            File.WriteAllText(Path.Combine(target,"rules/combat.json"),combat.ToJsonString());
            foreach(var pack in manifest["packs"]!.AsArray())if(pack!["path"]!.GetValue<string>()=="rules/combat.json")
                pack["sha256"]=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(target,"rules/combat.json"))));
        }
        string version=Convert.ToHexStringLower(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(abilities.ToJsonString())));
        abilities["ruleVersion"]=version;File.WriteAllText(Path.Combine(target,"rules/abilities.json"),abilities.ToJsonString());
        foreach(var pack in manifest["packs"]!.AsArray())if(pack!["path"]!.GetValue<string>()=="rules/abilities.json")
            pack["sha256"]=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(target,"rules/abilities.json"))));
        // 격리 후보는 자체 hash로 서버/프로토콜입장 모두를 묶는다. 운영 pack을 수정하지 않는다.
        string hash=Convert.ToHexStringLower(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(manifest.ToJsonString())));
        manifest["contentHash"]=hash;File.WriteAllText(Path.Combine(target,"manifest.json"),manifest.ToJsonString());
        var preview=JsonNode.Parse(File.ReadAllText(Path.Combine(source,"preview.json")))!;preview["contentHash"]=hash;
        if(doorReturnMap is{} returnMap){var map=preview["maps"]!.AsArray().Single(map=>map!["mapId"]!.GetValue<int>()==100000000)!;map["rules"]??=new JsonObject();map["rules"]!["returnMapId"]=returnMap;}
        File.WriteAllText(Path.Combine(target,"preview.json"),preview.ToJsonString());
        foreach(var pack in manifest["packs"]!.AsArray())if(pack!["path"]!.GetValue<string>()=="preview.json")
            pack["sha256"]=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(target,"preview.json"))));
        File.WriteAllText(Path.Combine(target,"manifest.json"),manifest.ToJsonString());return target;
    }
    private static async Task Character(string mode,int job,int skill,ContentCatalog content)
    {
        Directory.CreateDirectory("artifacts/runtime-checks");var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+
            Path.GetFullPath("artifacts/runtime-checks/passive-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        string name="nr"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
        var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
        var timer=new AbilityRecoveryTimer(Guid.NewGuid(),skill,5,1,0,content.Abilities.Version);
        async Task Sql(string query,params(string Name,object Value)[] values)
        {
            await using var db=await sessions.OpenAsync(CancellationToken.None);await using var sql=db.Connection.CreateCommand();sql.CommandText=query;
            foreach(var value in values){var p=sql.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;sql.Parameters.Add(p);}await sql.ExecuteNonQueryAsync();
        }
        string id=Guid.Parse(character.CharacterId).ToString("N");
        await Sql("UPDATE Characters SET Job=@job,Level=70,Hp=80,Mp=40,MaxHp=150,MaxMp=500,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id",("@job",job),("@id",id));
        await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,@skill,5)",("@id",id),("@skill",skill));
        await Sql("UPDATE CharacterAbilities SET SkillRevision=1,EffectRevision=1 WHERE CharacterId=@id",("@id",id));
        await Sql("INSERT INTO CharacterRecoveryTimers(CharacterId,SkillId,AppliedJson) VALUES(@id,@skill,@timer)",("@id",id),("@skill",skill),("@timer",JsonSerializer.Serialize(timer)));
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);
            // CL34: 입장 직후 기본 회복 timer 예약(EffectRevision만 증가)이 먼저 올 수 있으므로 HP/MP가 바뀐 Full을 기다린다.
            var recovered=await player.Wait<AbilityFull>(full=>full.EffectiveStats.Hp!=80||full.EffectiveStats.Mp!=40);
            bool endure=skill is 1000002 or 4100002 or 4200001;
            Check(recovered.EffectiveStats.Hp==(endure?85:80) && recovered.EffectiveStats.Mp==(endure?42:45),"실제 HP/MP 회복량 "+skill);
            Check(recovered.Cooldowns.Length==0&&recovered.LastCastSequence==0,"자연회복이 시전/쿨다운 상태를 소비했다");
            var asset=await repo.LoadAssetCharacterAsync(character.CharacterId);var next=asset.Abilities!.RecoveryTimers!.Single(t=>t.SkillId==skill);
            Check(next.InstanceId==timer.InstanceId&&next.TickSequence==1,"오래 지난deadline이 회복을 누적하거나 timer를 교체했다");
            AbilityPassiveRecoveryCommand? captured;long createdAt;
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {
                // 기본 회복 timer 예약 영수증(TimerInstanceId 없음)과 구분해 이 패시브 timer의 첫 tick 영수증을 찾는다.
                await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson,CreatedAt FROM AbilityPassiveRecoveryOperations ORDER BY CreatedAt";
                await using var row=await sql.ExecuteReaderAsync();captured=null;createdAt=0;
                while(await row.ReadAsync())
                {
                    var work=JsonSerializer.Deserialize<AbilityPassiveRecoveryCommand>(row.GetString(0))!;
                    if(work.TimerInstanceId==timer.InstanceId){captured=work;createdAt=row.GetInt64(1);break;}
                }
                Check(captured is not null,"내구tick 영수증 누락");
            }
            Check(next.NextRecoveryAt==createdAt+AbilityRules.PassiveRecoveryPeriodMs,"오프라인 시간으로 다음 회복 deadline을 계산했다");
            var repeated=await repo.CommitPassiveRecoveryAsync(captured!);asset=await repo.LoadAssetCharacterAsync(character.CharacterId);
            Check(asset.BaseState.Hp==recovered.EffectiveStats.Hp&&asset.BaseState.Mp==recovered.EffectiveStats.Mp&&
                asset.Abilities!.RecoveryTimers!.Single(t=>t.SkillId==skill).TickSequence==1,"같은 회복ID 재실행이 HP/MP를 다시 회복했다");
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"회복 후 최종 저장 실패");
            Check(runtime.Status.FatalError is null,"프레임 계산 종료");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
