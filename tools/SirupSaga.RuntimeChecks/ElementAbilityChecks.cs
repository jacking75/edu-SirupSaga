using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class ElementAbilityChecks
{
    static readonly int[] Skills=[1211002,1211003,1211004,1211005,1211006,1211007,1211008,3111004,3211003];
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("속성 능력: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int id in Skills)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(id).Executable,"운영미지원"+id);
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:Skills,stationaryMob:true,elementalMob:true));
        foreach(string mode in new[]{"Single","Graph"})foreach(int id in Skills.Where(id=>id!=1211002))await Character(mode,id,content);
        Console.WriteLine("속성차지6/ChargeBlow/Inferno/Blizzard 후보 Single/Graph PASS: 무기제한·실타격속성배율·같은TX차지소비·확정차지영수증·freeze/stun접촉억제·Query재타격0·무차지비용불변이다.");
    }
    static async Task Character(string mode,int skillId,ContentCatalog content)
    {
        bool charge=AbilityElementRules.IsCharge(skillId);int job=charge?121:skillId==3111004?311:321;
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/element-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="el"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job="+job+",Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Strength=100,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,"+skillId+",1)"+(charge?",(@id,1211002,1)":"");await sql.ExecuteNonQueryAsync();
            int weapon=charge?(skillId%2==1?1302000:1322000):job==311?1452000:1462000;
            sql.CommandText="UPDATE InventoryItems SET ItemId="+weapon+",StatsJson='"+JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))+"' WHERE CharacterId=@id AND Slot=-11";await sql.ExecuteNonQueryAsync();
            if(!charge){sql.CommandText="INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES('"+Guid.NewGuid().ToString("N")+"',@id,"+(job==311?2060000:2061000)+",2,3,2,0,0,0,0,'"+JsonSerializer.Serialize(new ItemStats())+"')";await sql.ExecuteNonQueryAsync();}
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();
            var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(chunk=>chunk.Actors).Single(actor=>actor.Kind==3);
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-80,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-80)*256&&v.State.Y==mob.Y*256);
            AbilityInputIntent Intent(int id,long sequence,bool target)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=id,CastSequence=sequence,Direction=1,
                Targets=target?[new(){Slot=mob.Slot,Generation=mob.Generation}]:[],ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            async Task<AbilityResult> Use(AbilityInputIntent intent,bool query=false)
            {
                long tick=player.Seen.OfType<AbilityResult>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
                if(query)player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                else player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var result=await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.ServerTick>tick&&v.Status!="Pending");
                full=await player.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId&&v.ServerTick>=result.ServerTick);return result;
            }
            if(charge)
            {
                var buff=Intent(skillId,1,false);Check((await Use(buff)).Accepted,"차지거절");Check(full.Buffs.Single().SkillId==skillId,"차지payload없다");
                var saved=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(saved.Abilities!.Buffs.Single().SkillId==skillId,"차지DB없다");
                Guid basic=Guid.NewGuid();
                player.Send(PacketId.AttackUse,new AttackUse{AttackId=basic,AttackSequence=1,Kind=0,Direction=1,TargetSlot=mob.Slot,TargetGeneration=mob.Generation,
                    MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var basicHit=await player.Wait<AttackResult>(value=>value.AttackId==basic);Check(basicHit.Accepted&&basicHit.Damage>0,"차지기본공격실타격없다:"+basicHit.Code);
                if(AbilityElementRules.ChargeElement(skillId)==AbilityElement.Ice)
                {
                    long basicTick=basicHit.ServerTick;Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X,mob.Y)),"기본freeze위치");
                    await player.Wait<MoveAck>(value=>value.State.X==mob.X*256&&value.ServerTick>basicTick);await player.Wait<MoveAck>(value=>value.ServerTick>basicTick+3);
                    Check(player.Seen.OfType<AttackResult>().Where(value=>value.Code=="Contact").All(value=>value.ServerTick<=basicTick),"ice차지기본공격동결누락");
                    Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-100,mob.Y)),"기본뒤위치");await player.Wait<MoveAck>(value=>value.State.X==(mob.X-100)*256&&value.ServerTick>basicTick+3);
                }
            }
            var attack=Intent(charge?1211002:skillId,charge?2:1,true);Check((await Use(attack)).Accepted,"공격거절");
            var hit=await player.Wait<AttackResult>(v=>v.AttackId==attack.OperationId);Check(hit.Damage>0&&hit.TargetHp>0,"유효속성타격없다");
            AbilityOperationReceipt receipt;await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT ResultJson FROM AbilityOperations WHERE OperationId='"+attack.OperationId.ToString("N")+"'";receipt=JsonSerializer.Deserialize<AbilityOperationReceipt>((string)(await sql.ExecuteScalarAsync())!)!;}
            var captured=receipt.RuntimeEffect!;var stats=full.EffectiveStats;var current=await repo.LoadAssetCharacterAsync(character.CharacterId);
            if(charge)Check(current.Abilities!.Buffs.Length==0&&captured.CapturedChargeId==skillId&&captured.CapturedChargeLevel==1,"차지소비/영수증누락");
            var spec=new AbilityDamageSpec(new(stats.Level,stats.Job,stats.Exp,stats.Hp,stats.Mp,stats.MaxHp,stats.MaxMp,stats.Ap,stats.Sp,stats.Strength,stats.Dexterity,stats.Intelligence,stats.Luck),
                new(WeaponAttack:10),AbilityCombatRules.Weapon(current.Inventory),content.Abilities.Definition(attack.SkillId),content.Abilities.Definition(attack.SkillId).Levels[0],
                Abilities:current.Abilities,Now:captured.StartedAt,CapturedChargeId:captured.CapturedChargeId,CapturedChargeLevel:captured.CapturedChargeLevel);
            int Expected(MobCombatRule rule)=>AbilityCombatRules.Damage(spec,rule,0,0,new Random(BitConverter.ToInt32(captured.RandomSeed.ToByteArray())).Next);
            int neutral=Expected(content.Combat.Mob(100100) with{ElementResistances=null});
            Check(hit.Damage==Expected(content.Combat.Mob(100100))&&hit.Damage>=neutral*150/100,"운영타격속성약점배율누락");
            if(charge||skillId==3211003)
            {
                long tick=full.ServerTick;Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X,mob.Y)),"접촉위치");
                await player.Wait<MoveAck>(v=>v.State.X==mob.X*256&&v.ServerTick>tick);await player.Wait<MoveAck>(v=>v.ServerTick>tick+3);
                Check(player.Seen.OfType<AttackResult>().Where(v=>v.Code=="Contact").All(v=>v.ServerTick<=tick),"freeze/stun중접촉피해");
            }
            long oldTick=full.ServerTick;Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,450,100)),"안전위치");await player.Wait<MoveAck>(v=>v.State.Y==100*256&&v.ServerTick>oldTick);
            Check((await Use(attack,true)).Accepted,"query");Check(player.Seen.OfType<AttackResult>().Count(v=>v.AttackId==attack.OperationId)==1,"Query재타격");
            if(charge)
            {
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==2&&v.Cooldowns.Length==0);
                var before=await repo.LoadAssetCharacterAsync(character.CharacterId);var denied=Intent(1211002,3,true);
                Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-100,mob.Y)),"재위치");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-100)*256&&v.ServerTick>full.ServerTick);
                var rejected=await Use(denied);Check(!rejected.Accepted&&rejected.Code=="ability_charge_required","무차지거절");
                var after=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(before.BaseState.StatsRevision==after.BaseState.StatsRevision&&before.BaseState.Mp==after.BaseState.Mp&&after.Abilities!.LastCastSequence==2,"무차지비용/sequence변경");
            }
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
