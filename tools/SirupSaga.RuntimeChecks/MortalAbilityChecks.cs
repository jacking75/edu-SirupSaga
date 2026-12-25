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

internal static class MortalAbilityChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("MortalBlow: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int id in new[]{3110001,3210001})Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(id).Executable,"운영미지원");
        foreach(string mode in new[]{"Single","Graph"})foreach(int job in new[]{311,321})foreach(bool boss in new[]{false,true})await Character(mode,job,boss,Prepare(boss));
        Console.WriteLine("MortalBlow2 후보 Single/Graph PASS: 실제bow/crossbowHP1000→190뒤1타격의190마무리·보스동일상태1피해·Query재타격/중복kill0이다.");
    }
    static ContentCatalog Prepare(bool boss)
    {
        string root=PassiveAbilityChecks.PrepareCandidate(additionalSkills:[3110001,3210001,3111004,3211003],stationaryMob:true);
        var manifest=JsonNode.Parse(File.ReadAllText(Path.Combine(root,"manifest.json")))!;
        void Update(string path,Action<JsonNode> mutate)
        {
            string file=Path.Combine(root,path);var json=JsonNode.Parse(File.ReadAllText(file))!;mutate(json);File.WriteAllText(file,json.ToJsonString());
            foreach(var pack in manifest["packs"]!.AsArray())if(pack!["path"]!.GetValue<string>()==path)pack["sha256"]=Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(file)));
        }
        Update("rules/abilities.json",json=>{foreach(var skill in json["skills"]!.AsArray())
            if(skill!["skillId"]!.GetValue<int>() is 3101005 or 3201005 or 3111004 or 3211003)
                foreach(var level in skill["levels"]!.AsArray())level!["fixedDamage"]=skill["skillId"]!.GetValue<int>() is 3101005 or 3201005?810:1;});
        Update("rules/combat.json",json=>{json["mobs"]!.AsArray()[0]!["maxHp"]=1000;json["mobs"]!.AsArray()[0]!["isBoss"]=boss;});
        string hash=Convert.ToHexStringLower(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(manifest.ToJsonString())));manifest["contentHash"]=hash;
        Update("preview.json",json=>json["contentHash"]=hash);File.WriteAllText(Path.Combine(root,"manifest.json"),manifest.ToJsonString());return ContentCatalog.Load(root);
    }
    static async Task Character(string mode,int job,bool boss,ContentCatalog content)
    {
        int passive=job==311?3110001:3210001,first=job==311?3101005:3201005,second=job==311?3111004:3211003;
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/mortal-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="mb"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job="+job+",Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,"+passive+",20),(@id,"+first+",1),(@id,"+second+",1)";await sql.ExecuteNonQueryAsync();
            sql.CommandText="UPDATE InventoryItems SET ItemId="+(job==311?1452000:1462000)+",StatsJson='"+JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))+"' WHERE CharacterId=@id AND Slot=-11";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES('"+Guid.NewGuid().ToString("N")+"',@id,"+(job==311?2060000:2061000)+",2,3,10,0,0,0,0,'"+JsonSerializer.Serialize(new ItemStats())+"')";await sql.ExecuteNonQueryAsync();
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-100,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-100)*256&&v.State.Y==mob.Y*256);
            AbilityInputIntent Input(int skill,long sequence)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,CastSequence=sequence,Direction=1,Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}],
                ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            async Task<AttackResult> Cast(AbilityInputIntent input)
            {
                player.Send(PacketId.AbilityUse,new AbilityUse{Intent=input,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});var result=await player.Wait<AbilityResult>(v=>v.OperationId==input.OperationId&&v.Status!="Pending");Check(result.Accepted,result.Code);
                full=await player.Wait<AbilityFull>(v=>v.OperationId==input.OperationId&&v.ServerTick>=result.ServerTick);return await player.Wait<AttackResult>(v=>v.AttackId==input.OperationId);
            }
            var initial=await Cast(Input(first,1));Check(initial.Damage==810&&initial.TargetHp==190,"HP여유때Mortal가발동");
            full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==1&&v.Cooldowns.Length==0);var finishing=Input(second,2);var hit=await Cast(finishing);
            Check(hit.Damage==(boss?1:190)&&hit.TargetHp==(boss?189:0),"낮은HP마무리/보스제외");
            if(!boss)await player.Wait<CombatFull>(v=>v.Reason=="kill");
            var before=await repo.LoadAssetCharacterAsync(character.CharacterId);int rewards;
            await using(var db=await sessions.OpenAsync(CancellationToken.None)){await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT COUNT(*) FROM CombatKills";rewards=Convert.ToInt32(await sql.ExecuteScalarAsync());}
            player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=finishing,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});var query=await player.Wait<AbilityResult>(v=>v.OperationId==finishing.OperationId&&v.Status=="Committed"&&v.ServerTick>hit.ServerTick);Check(query.Accepted,"query");
            await player.Wait<AbilityFull>(v=>v.OperationId==finishing.OperationId&&v.ServerTick>=query.ServerTick);
            Check(player.Seen.OfType<AttackResult>().Count(v=>v.AttackId==finishing.OperationId)==1,"Query재타격");
            var after=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(before.Inventory.Revision==after.Inventory.Revision&&before.BaseState.Exp==after.BaseState.Exp,"Query재탄환/재XP");
            await using(var db=await sessions.OpenAsync(CancellationToken.None)){await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT COUNT(*) FROM CombatKills";Check(Convert.ToInt32(await sql.ExecuteScalarAsync())==rewards&&rewards==(boss?0:1),"Query중복kill");}
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
