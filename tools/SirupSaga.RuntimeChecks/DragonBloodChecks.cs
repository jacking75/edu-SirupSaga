using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class DragonBloodChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("DragonBlood: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(1311008).Executable,"운영미지원");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[1311008],stationaryMob:true));
        foreach(string mode in new[]{"Single","Graph"})foreach(int hp in new[]{80,1})await Character(mode,hp,content);
        Console.WriteLine("DragonBlood 후보 Single/Graph PASS: 실제cast무기공격40/MP12·1초HP20 sameTX·HP1비치사·同tick재소비0·실타격증폭·canceltimer중단·cooldown독립이다.");
    }
    static async Task Character(string mode,int hp,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/dragon-blood-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="db"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job=131,Level=70,Hp="+hp+",Mp=500,MaxHp=150,MaxMp=500,Strength=100,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,1311008,20),(@id,1311006,1)";await sql.ExecuteNonQueryAsync();
            sql.CommandText="UPDATE InventoryItems SET ItemId=1432000,StatsJson='"+JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))+"' WHERE CharacterId=@id AND Slot=-11";await sql.ExecuteNonQueryAsync();
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            AbilityInputIntent Input(AbilityAction action,int skill,long sequence,Guid buff=default)=>new(){OperationId=Guid.NewGuid(),Action=(int)action,SkillId=skill,CastSequence=sequence,Direction=action==AbilityAction.Cast?1:0,
                Targets=skill==1311006?[new(){Slot=mob.Slot,Generation=mob.Generation}]:[],BuffInstanceId=buff,ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            async Task Use(AbilityInputIntent intent)
            {player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});var result=await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.Status!="Pending");Check(result.Accepted,result.Code);full=await player.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId&&v.ServerTick>=result.ServerTick);}
            await Use(Input(AbilityAction.Cast,1311008,1));var buff=full.Buffs.Single();Check(buff.Bonuses.WeaponAttack==40&&buff.RecoveryHp==0&&buff.RecoveryPeriodMs==1000&&full.EffectiveStats.Mp==488,"초기효과/비용");
            full=await player.Wait<AbilityFull>(v=>v.Buffs.Any(b=>b.InstanceId==buff.InstanceId&&b.LastRecoveryTick==1));int expected=Math.Max(1,hp-20);
            Check(full.EffectiveStats.Hp==expected&&full.EffectiveStats.Mp==488&&full.LastCastSequence==1&&full.Cooldowns.Length==0,"실제비치사비용/timer독립");
            AbilityRecoveryCommand captured;await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityOperations WHERE Kind='recovery' LIMIT 1";captured=JsonSerializer.Deserialize<AbilityRecoveryCommand>((string)(await sql.ExecuteScalarAsync())!)!;}
            await repo.RecoveryTickAsync(captured);Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Hp==expected,"同tick재소비");
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-100,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-100)*256&&v.State.Y==mob.Y*256);
            var attack=Input(AbilityAction.Cast,1311006,2);await Use(attack);var hit=await player.Wait<AttackResult>(v=>v.AttackId==attack.OperationId);
            AbilityOperationReceipt cast;await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT ResultJson FROM AbilityOperations WHERE OperationId='"+attack.OperationId.ToString("N")+"'";cast=JsonSerializer.Deserialize<AbilityOperationReceipt>((string)(await sql.ExecuteScalarAsync())!)!;}
            var s=full.EffectiveStats;var spec=new AbilityDamageSpec(new(s.Level,s.Job,s.Exp,s.Hp,s.Mp,s.MaxHp,s.MaxMp,s.Ap,s.Sp,s.Strength,s.Dexterity,s.Intelligence,s.Luck),
                new(WeaponAttack:50),AbilityWeapon.Spear,content.Abilities.Definition(1311006),content.Abilities.Definition(1311006).Levels[0]);
            Func<int,int> Rng()=>new Random(BitConverter.ToInt32(cast.RuntimeEffect!.RandomSeed.ToByteArray())).Next;
            int boosted=AbilityCombatRules.Damage(spec,content.Combat.Mob(100100),0,0,Rng()),neutral=AbilityCombatRules.Damage(spec with{Bonuses=new(WeaponAttack:10)},content.Combat.Mob(100100),0,0,Rng());
            Check(hit.Damage==boosted&&boosted>neutral,"같은확정RNG실타격증폭없다");
            await Use(Input(AbilityAction.CancelBuff,0,0,buff.InstanceId));Check(full.Buffs.Length==0,"cancel");long tick=full.ServerTick;
            await player.Wait<MoveAck>(v=>v.ServerTick>tick+25);Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Hp==expected,"cancel뒤HP소비");
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
