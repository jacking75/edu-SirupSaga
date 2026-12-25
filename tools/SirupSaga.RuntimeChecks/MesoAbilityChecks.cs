using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class MesoAbilityChecks
{
    static void Check(bool valid,string code){if(!valid)throw new InvalidOperationException("MesoUp: "+code);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(4111001).Executable,"운영미지원이다");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[4111001],fixedMesos:true));
        foreach(string mode in new[]{"Single","Graph"}){await PartyAbilityChecks.RunAsync(mode,content,4111001);await Character(mode,content);}
        Console.WriteLine("MesoUp 후보 Single/Graph PASS: 실제파티buff/TX/CAS·실제kill100→140메소drop·원래KillReward재조회/재입력0·실제pickup140·DB만료뒤drop100이다.");
    }
    static async Task Character(string mode,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/meso-up-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="mu"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        async Task Sql(string statement,params(string,object)[] parameters)
        {await using var db=await sessions.OpenAsync(CancellationToken.None);await using var cmd=db.Connection.CreateCommand();cmd.CommandText=statement;foreach(var(n,v)in parameters){var p=cmd.CreateParameter();p.ParameterName=n;p.Value=v;cmd.Parameters.Add(p);}await cmd.ExecuteNonQueryAsync();}
        await Sql("UPDATE Characters SET Job=411,Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Mesos=100,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id",("@id",id));
        await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,4111001,20),(@id,4111004,1)",("@id",id));
        await Sql("UPDATE InventoryItems SET ItemId=1472000 WHERE CharacterId=@id AND Slot=-11",("@id",id));
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);long seq=0;
        async Task<AbilityFull> Cast(AbilityFull full,int skill,ActorView? mob=null)
        {
            var input=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,Direction=1,CastSequence=++seq,
                Targets=mob is null?[]:[new(){Slot=mob.Slot,Generation=mob.Generation}],ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            player.Send(PacketId.AbilityUse,new AbilityUse{Intent=input,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            var result=await player.Wait<AbilityResult>(v=>v.OperationId==input.OperationId&&v.Status!="Pending");Check(result.Accepted,result.Code+" mob="+mob?.X+","+mob?.Y+" move="+player.Seen.OfType<MoveAck>().LastOrDefault()?.State.X+","+player.Seen.OfType<MoveAck>().LastOrDefault()?.State.Y+" target="+player.Seen.OfType<ActorDelta>().LastOrDefault(v=>v.Slot==mob?.Slot&&v.Generation==mob?.Generation)?.X);return await player.Wait<AbilityFull>(v=>v.OperationId==input.OperationId&&v.ServerTick>=result.ServerTick);
        }
        async Task Position(int x,int y)
        {
            long tick=player.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,x,y)),"position");
            var moved=await player.Wait<MoveAck>(v=>v.ServerTick>tick&&v.State.X==x*256&&v.State.Y==y*256);
            await player.Wait<MoveAck>(v=>v.ServerTick>moved.ServerTick&&v.State.X==x*256&&v.State.Y==y*256);
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await Cast(await player.Wait<AbilityFull>(),4111001);
            var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(v=>v.Actors).Single(v=>v.Kind==3);await Position(mob.X-100,300);var killed=await Cast(full,4111004,mob);
            var reward=await player.Wait<CombatFull>(v=>v.Drops.Any(d=>d.IsMesos&&d.Quantity==140));var drop=reward.Drops.Single(d=>d.IsMesos);Check(drop.OwnerCharacterId==Guid.Parse(character.CharacterId),"dropowner");
            KillRewardReceipt original;string node;
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {await using var cmd=db.Connection.CreateCommand();cmd.CommandText="SELECT ResultJson FROM CombatOperations WHERE Kind='kill' LIMIT 1";original=JsonSerializer.Deserialize<KillRewardReceipt>((string)(await cmd.ExecuteScalarAsync())!)!;cmd.CommandText="SELECT OwnerNodeId FROM CharacterLeases LIMIT 1";node=(string)(await cmd.ExecuteScalarAsync())!;}
            var command=new KillRewardCommand(original.KillRewardId,original.AttackId,original.Drops[0].Location,100100,
                [new(new(character.CharacterId,admission.AdmissionId,node,player.Epoch),3,killed.EffectiveStats.Hp,killed.EffectiveStats.Mp,killed.StatsRevision)],
                original.Drops.Select(d=>new CombatDropGrant(d.DropId,d.OwnerCharacterId,d.ItemId,d.IsMesos,d.IsMesos?100:d.Quantity,d.X,d.Y,content.Combat.Policy.DropExpiryMs,content.Combat.Policy.DropOwnerMs)).ToArray());
            var replay=await repo.CommitKillRewardAsync(command,content.Combat);Check(replay.Drops.Single(d=>d.IsMesos).DropId==drop.DropId&&replay.Drops.Single(d=>d.IsMesos).Quantity==140,"同killdrop倍率再適用");
            var before=await repo.LoadAssetCharacterAsync(character.CharacterId);await Position(drop.X,drop.Y);
            Guid pickup=Guid.NewGuid();player.Send(PacketId.DropPickup,new DropPickup{OperationId=pickup,DropId=drop.DropId,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            Check((await player.Wait<PickupResult>(v=>v.OperationId==pickup)).Accepted,"pickup");Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mesos==before.BaseState.Mesos+140,"실제지급누락");await Position(450,100);
            var asset=await repo.LoadAssetCharacterAsync(character.CharacterId);var buff=asset.Abilities!.Buffs.Single(v=>v.SkillId==4111001) with{StartedAt=0,ExpiresAt=1};
            await Sql("UPDATE CharacterBuffs SET StartedAt=0,ExpiresAt=1,AppliedJson=@json WHERE CharacterId=@id",("@json",JsonSerializer.Serialize(buff)),("@id",id));
            var spawned=(await player.Wait<ActorSpawn>(v=>v.Actor.Kind==3&&v.Actor.Generation!=mob.Generation&&v.Actor.Hp>0)).Actor;
            player.Send(PacketId.AbilityRequest,new AbilityRequest{MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
            full=await player.Wait<AbilityFull>(v=>v.StatsRevision>killed.StatsRevision&&v.Cooldowns.Length==0);
            await Position(spawned.X-100,spawned.Y);await Cast(full,4111004,spawned);
            var expired=await player.Wait<CombatFull>(v=>v.Drops.Any(d=>d.IsMesos&&d.Quantity==100));Check(expired.Drops.Single(d=>d.IsMesos).Quantity==100,"만료buff를drop에적용했다");
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
