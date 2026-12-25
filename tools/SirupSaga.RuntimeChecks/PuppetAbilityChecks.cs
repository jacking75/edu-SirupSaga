using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class PuppetAbilityChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("Puppet: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int skill in new[]{3111002,3211002})Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(skill).Executable,"운영미지원");
        foreach(string mode in new[]{"Single","Graph"})foreach(int skill in new[]{3111002,3211002})foreach(bool expiry in new[]{false,true})await Character(mode,skill,expiry);
        Console.WriteLine("Puppet2 Single/Graph PASS: 공격소환분리·원본200px정지배치·실제유인/접촉대신HP감소·HP0/만료actor삭제·同Query재생성0이다.");
    }
    static async Task Character(string mode,int skill,bool expiry)
    {
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[skill],stationaryMob:true,physicalAttack:expiry?1:40,walkSpeed:expiry?40:0,durationMs:expiry?1500:10000));
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/puppet-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="pp"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();sql.CommandText="UPDATE Characters SET Job="+skill/10000+",Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId='"+id+"'";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES('"+id+"',"+skill+",1)";await sql.ExecuteNonQueryAsync();
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            int x=mob.X-(expiry?120:200);Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,x,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==x*256&&v.State.Y==mob.Y*256);
            int mobAtCast=player.Seen.OfType<ActorDelta>().LastOrDefault(v=>v.Slot==mob.Slot&&v.Generation==mob.Generation)?.X??mob.X;
            var intent=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,CastSequence=1,Direction=1,
                ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            var result=await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.Status!="Pending");Check(result.Accepted,result.Code);
            var spawn=await player.Wait<ActorSpawn>(v=>v.Actor.Kind==4&&v.Actor.ContentId=="ability:summon");var actor=spawn.Actor;
            Check(actor.X==x+200&&actor.Y==mob.Y,"원본200px정지배치아니다");
            if(expiry)
            {
                var moved=await player.Wait<ActorDelta>(v=>v.Slot==mob.Slot&&v.Generation==mob.Generation&&v.X>mobAtCast+8);
                Check(moved.X>mobAtCast+8,"mob이puppet쪽으로유인되지않았다");
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==1&&v.Cooldowns.Length==0);
                var recast=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,CastSequence=2,Direction=1,
                    ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
                player.Send(PacketId.AbilityUse,new AbilityUse{Intent=recast,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                Check((await player.Wait<AbilityResult>(v=>v.OperationId==recast.OperationId&&v.Status!="Pending")).Accepted,"recast");
                await player.Wait<ActorDespawn>(v=>v.Slot==actor.Slot&&v.Generation==actor.Generation);
                var replacement=await player.Wait<ActorSpawn>(v=>v.Actor.Kind==4&&(v.Actor.Slot!=actor.Slot||v.Actor.Generation!=actor.Generation));actor=replacement.Actor;
                Check(actor.Hp>0,"이전puppet HP가새instance로승계됐다");
            }
            else
            {
                var damaged=await player.Wait<ActorDelta>(v=>v.Slot==actor.Slot&&v.Generation==actor.Generation&&v.Hp is>0 and<120);
                long damagedTick=player.Seen.OfType<MoveAck>().Last().ServerTick;
                Check(player.Seen.OfType<AttackResult>().All(v=>v.AttackId!=intent.OperationId),"puppet이공격소환으로피해낸다");
                Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X,mob.Y)),"contact");await player.Wait<MoveAck>(v=>v.State.X==mob.X*256&&v.ServerTick>damagedTick);
                Check(player.Seen.OfType<AttackResult>().Where(v=>v.Code=="Contact").All(v=>v.ServerTick<damagedTick),"livepuppet중player접촉피해");
            }
            var despawn=await player.Wait<ActorDespawn>(v=>v.Slot==actor.Slot&&v.Generation==actor.Generation);
            long despawnTick=player.Seen.OfType<MoveAck>().Last().ServerTick;
            if(!expiry)
            {
                var contact=await player.Wait<AttackResult>(v=>v.Code=="Contact"&&v.ServerTick>=despawnTick);Check(contact.Damage>0,"puppet파괴뒤player접촉안돌아온다");
            }
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,450,100)),"safe");await player.Wait<MoveAck>(v=>v.State.Y==100*256&&v.ServerTick>=despawnTick);
            player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            Check((await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.ServerTick>despawnTick)).Accepted,"query");
            await player.Wait<MoveAck>(v=>v.ServerTick>despawnTick+3);Check(player.Seen.OfType<ActorSpawn>().Count(v=>v.Actor.Kind==4)==(expiry?2:1),"Query퍼펫재생성");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
