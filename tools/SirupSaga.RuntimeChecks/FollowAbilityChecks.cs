using System.Text.Json;
using System.Text.Json.Nodes;
using System.Security.Cryptography;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class FollowAbilityChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("추적 효과: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int id in new[]{4211002,2101005})Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(id).Executable,"운영미지원");
        foreach(string mode in new[]{"Single","Graph"})
        {await Character(mode,false,Prepare(false));await Character(mode,true,Prepare(true));await Character(mode,true,Prepare(true,false),false);}
        Console.WriteLine("Assaulter/PoisonBreath 후보 Single/Graph PASS: 단검방어무시·실제서버돌진·Query재이동0·원소마법1회/비치사1초DOT·만료·재시전교체·구mobgeneration오염0이다.");
    }
    static ContentCatalog Prepare(bool poison,bool lowPoison=true)
    {
        string root=PassiveAbilityChecks.PrepareCandidate(additionalSkills:[4211002,2101005],highDefense:!poison,stationaryMob:true);
        var manifest=JsonNode.Parse(File.ReadAllText(Path.Combine(root,"manifest.json")))!;
        void Update(string path,Action<JsonNode> mutate)
        {
            string file=Path.Combine(root,path);var json=JsonNode.Parse(File.ReadAllText(file))!;mutate(json);File.WriteAllText(file,json.ToJsonString());
            foreach(var pack in manifest["packs"]!.AsArray())if(pack!["path"]!.GetValue<string>()==path)pack["sha256"]=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(file)));
        }
        Update("rules/abilities.json",json=>{foreach(var skill in json["skills"]!.AsArray())if(skill!["skillId"]!.GetValue<int>()==2101005)
            foreach(var level in skill["levels"]!.AsArray()){level!["durationMs"]=4000;level["fixedDamage"]=1;}});
        if(poison)Update("rules/combat.json",json=>{json["mobs"]!.AsArray()[0]!["maxHp"]=lowPoison?5:1000;json["mobs"]!.AsArray()[0]!["provisional"]!["respawnMilliseconds"]=600;});
        string hash=Convert.ToHexStringLower(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(manifest.ToJsonString())));manifest["contentHash"]=hash;
        Update("preview.json",json=>json["contentHash"]=hash);
        File.WriteAllText(Path.Combine(root,"manifest.json"),manifest.ToJsonString());return ContentCatalog.Load(root);
    }
    static async Task Character(string mode,bool poison,ContentCatalog content,bool lowPoison=true)
    {
        int job=poison?210:421,skillId=poison?2101005:4211002;
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/follow-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="fo"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job="+job+",Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Strength=100,Intelligence=100,Dexterity=100,Luck=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,"+skillId+",1)";await sql.ExecuteNonQueryAsync();
            sql.CommandText="UPDATE InventoryItems SET ItemId="+(poison?1372000:1332000)+",StatsJson='"+JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))+"' WHERE CharacterId=@id AND Slot=-11";await sql.ExecuteNonQueryAsync();
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-100,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-100)*256&&v.State.Y==mob.Y*256);
            AbilityInputIntent Input(long sequence)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skillId,CastSequence=sequence,Direction=1,Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}],
                ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            async Task<AttackResult> Cast(AbilityInputIntent input)
            {
                player.Send(PacketId.AbilityUse,new AbilityUse{Intent=input,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});var result=await player.Wait<AbilityResult>(v=>v.OperationId==input.OperationId&&v.Status!="Pending");Check(result.Accepted,result.Code);
                full=await player.Wait<AbilityFull>(v=>v.OperationId==input.OperationId&&v.ServerTick>=result.ServerTick);return await player.Wait<AttackResult>(v=>v.AttackId==input.OperationId&&v.Code=="Ability");
            }
            var input=Input(1);var hit=await Cast(input);Check(hit.Damage>0,"첫타격없다");
            int expectedX=mob.X+40;
            if(!poison)await player.Wait<MoveAck>(v=>v.State.X==expectedX*256&&v.ServerTick>=hit.ServerTick);
            player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=input,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            var query=await player.Wait<AbilityResult>(v=>v.OperationId==input.OperationId&&v.ServerTick>full.ServerTick&&v.Status=="Committed");Check(query.Accepted,"query");full=await player.Wait<AbilityFull>(v=>v.OperationId==input.OperationId&&v.ServerTick>=query.ServerTick);
            if(!poison)
            {
                var ack=await player.Wait<MoveAck>(v=>v.ServerTick>query.ServerTick);Check(ack.State.X==expectedX*256,"Query재이동");Check(player.Seen.OfType<AttackResult>().Count(v=>v.AttackId==input.OperationId)==1,"Query재타격");
            }
            else
            {
                if(!lowPoison)
                {
                    await player.Wait<MoveAck>(v=>v.ServerTick>hit.ServerTick+100);
                    var expired=player.Seen.OfType<AttackResult>().Where(v=>v.AttackId==input.OperationId&&v.Code=="PoisonBreath").ToArray();
                    Check(expired.Length==3&&expired.All(v=>v.TargetHp>1),"HP여유가있는데poison만료를무시하거나Query재설치");
                    player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"expiry leave");return;
                }
                // 실제damage1/HP5의 검증전용수치로 비치사·만료·구세대가 관측가능하다.
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==1&&v.Cooldowns.Length==0);
                var second=Input(2);var refreshed=await Cast(second);Check(refreshed.TargetHp==3,"fixture재시전첫타격");
                var low=await player.Wait<AttackResult>(v=>v.AttackId==second.OperationId&&v.Code=="PoisonBreath"&&v.TargetHp==1);
                await player.Wait<MoveAck>(v=>v.ServerTick>refreshed.ServerTick+95);
                var dots=player.Seen.OfType<AttackResult>().Where(v=>v.AttackId==second.OperationId&&v.Code=="PoisonBreath").ToArray();
                Check(dots.Length==2&&dots.All(v=>v.Damage==1)&&low.TargetHp==1&&player.Seen.OfType<AttackResult>().All(v=>v.AttackId!=input.OperationId||v.Code!="PoisonBreath"),"DOT비치사/재시전교체/Query중복");
                Check(dots.Zip(dots.Skip(1),(left,right)=>right.ServerTick-left.ServerTick).All(gap=>gap>=20),"DOT1초미만누적");
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==2&&v.Cooldowns.Length==0);
                var third=Input(3);var kill=await Cast(third);Check(kill.TargetHp==0,"fixture셋째직접타격킬없다");
                var spawned=await player.Wait<ActorSpawn>(v=>v.Actor.Kind==3&&v.Actor.Generation!=mob.Generation);
                long spawnTick=player.Seen.OfType<MoveAck>().Max(v=>v.ServerTick);await player.Wait<MoveAck>(v=>v.ServerTick>spawnTick+25);
                Check(player.Seen.OfType<AttackResult>().All(v=>v.TargetGeneration!=spawned.Actor.Generation||v.Code!="PoisonBreath"),"구세대poison이새몹을오염했다");
            }
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
