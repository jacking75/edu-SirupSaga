using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class DoomAbilityChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("Doom: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(2311005).Executable,"운영미지원");
        foreach(string mode in new[]{"Single","Graph"})foreach(bool boss in new[]{false,true})await Character(mode,boss);
        Console.WriteLine("Doom Single/Graph PASS: 실제약체형상/방어10000→0/접촉1·boss불변·만료복원·Query재변신0이다.");
    }
    static async Task Character(string mode,bool boss)
    {
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[2311005],highDefense:true,stationaryMob:true,physicalAttack:40,durationMs:1200,boss:boss));
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/doom-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="dm"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();sql.CommandText="UPDATE Characters SET Job=231,Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Strength=100,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId='"+id+"'";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES('"+id+"',2311005,1)";await sql.ExecuteNonQueryAsync();
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-80,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-80)*256&&v.State.Y==mob.Y*256);
            async Task<AttackResult> Basic(long sequence)
            {
                var input=new AttackUse{AttackId=Guid.NewGuid(),AttackSequence=sequence,Kind=0,Direction=1,TargetSlot=mob.Slot,TargetGeneration=mob.Generation,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch};
                player.Send(PacketId.AttackUse,input);return await player.Wait<AttackResult>(v=>v.AttackId==input.AttackId);
            }
            var original=await Basic(1);Check(original.Accepted&&original.Damage==0,"원래물방fixture");await player.Wait<MoveAck>(v=>v.ServerTick>=original.ServerTick+content.Combat.Policy.AttackCooldownTicks);
            var intent=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=2311005,CastSequence=1,Direction=1,Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}],
                ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            var result=await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.Status!="Pending");Check(result.Accepted,result.Code);
            if(!boss)await player.Wait<ActorDelta>(v=>v.Slot==mob.Slot&&v.Generation==mob.Generation&&v.Action=="doom");
            var weakened=await Basic(2);Check(weakened.Accepted&&(boss?weakened.Damage==0:weakened.Damage>0),"변신유효방어/boss");
            if(boss)Check(player.Seen.OfType<ActorDelta>().All(v=>v.Slot!=mob.Slot||v.Action!="doom"),"boss변신형상");
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X,mob.Y)),"contact");await player.Wait<MoveAck>(v=>v.State.X==mob.X*256&&v.ServerTick>=result.ServerTick);
            var contact=await player.Wait<AttackResult>(v=>v.Code=="Contact"&&v.ServerTick>=result.ServerTick);Check(boss?contact.Damage>1:contact.Damage==1,"변신유효공격");
            if(!boss)
            {
                await player.Wait<ActorDelta>(v=>v.Slot==mob.Slot&&v.Action!="doom");var restored=await player.Wait<AttackResult>(v=>v.Code=="Contact"&&v.ServerTick>contact.ServerTick&&v.Damage>1);
                Check(restored.Damage>1,"만료공격복원");
            }
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,450,100)),"safe");await player.Wait<MoveAck>(v=>v.State.Y==100*256&&v.ServerTick>contact.ServerTick);
            long last=player.Seen.OfType<MoveAck>().Last().ServerTick;
            player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            Check((await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.ServerTick>last)).Accepted,"query");await player.Wait<MoveAck>(v=>v.ServerTick>last+3);
            Check(player.Seen.OfType<ActorDelta>().Where(v=>v.Slot==mob.Slot).LastOrDefault()?.Action!="doom","Query재변신");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
