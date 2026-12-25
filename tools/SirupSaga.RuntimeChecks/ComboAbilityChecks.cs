using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class ComboAbilityChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("Combo: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int id in new[]{1111002,1111003,1111004,1111005,1111006})Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(id).Executable,"운영미지원");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[1111002,1111003,1111004,1111005,1111006],stationaryMob:true));
        foreach(string mode in new[]{"Single","Graph"})foreach(int finisher in new[]{1111003,1111004,1111005,1111006})await Character(mode,finisher,content);
        Console.WriteLine("Combo/Panic/Coma 후보 Single/Graph PASS: 실제기본명중durableorb·같은hit/owner/stalebuff/dead거절·9상한·3/5임계비용보존·같은TX소비/확정배율·blind/stun·Query재타격0이다.");
    }
    static async Task Character(string mode,int finisher,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/combo-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="cb"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job=111,Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Strength=100,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,1111002,1),(@id,1111008,1),(@id,"+finisher+",1)";await sql.ExecuteNonQueryAsync();
            sql.CommandText="UPDATE InventoryItems SET ItemId="+(finisher%2==1?1302000:1312000)+",StatsJson='"+JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))+"' WHERE CharacterId=@id AND Slot=-11";await sql.ExecuteNonQueryAsync();
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            AbilityInputIntent Input(int skill,long sequence)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,CastSequence=sequence,Direction=1,
                Targets=skill==1111002?[]:[new(){Slot=mob.Slot,Generation=mob.Generation}],ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            async Task<AbilityResult> Use(AbilityInputIntent intent,bool query=false)
            {
                long tick=player.Seen.OfType<AbilityResult>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
                if(query)player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                else player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var result=await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.ServerTick>tick&&v.Status!="Pending");full=await player.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId&&v.ServerTick>=result.ServerTick);return result;
            }
            Check((await Use(Input(1111002,1))).Accepted,"combo cast");Check(full.Buffs.Single().ComboCount==0,"최초orb0아니다");
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-80,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-80)*256&&v.State.Y==mob.Y*256);
            var before=await repo.LoadAssetCharacterAsync(character.CharacterId);var denied=await Use(Input(finisher,2));Check(!denied.Accepted&&denied.Code=="ability_combo_required","초기임계거절");
            Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mp==before.BaseState.Mp&&full.LastCastSequence==1,"임계거절비용/sequence");
            int required=finisher<=1111004?3:5,total=finisher==1111003?10:required;
            AbilityComboHitCommand? captured=null;long lastTick=0;
            for(int sequence=1;sequence<=total;sequence++)
            {
                if(sequence>1)await player.Wait<MoveAck>(v=>v.ServerTick>=lastTick+content.Combat.Policy.AttackCooldownTicks);
                var attack=new AttackUse{AttackId=Guid.NewGuid(),AttackSequence=sequence,Kind=0,Direction=1,TargetSlot=mob.Slot,TargetGeneration=mob.Generation,
                    MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch};
                player.Send(PacketId.AttackUse,attack);var hit=await player.Wait<AttackResult>(v=>v.AttackId==attack.AttackId);Check(hit.Accepted&&hit.Damage>0,hit.Code);lastTick=hit.ServerTick;
                full=await player.Wait<AbilityFull>(v=>v.Buffs.SingleOrDefault()?.ComboCount==Math.Min(9,sequence)&&v.ServerTick>hit.ServerTick);
                Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).Abilities!.Buffs.Single().ComboCount==Math.Min(9,sequence),"orb이SQL에없다");
                if(sequence==1)
                {
                    await using(var db=await sessions.OpenAsync(CancellationToken.None)){await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityComboHitOperations LIMIT 1";captured=JsonSerializer.Deserialize<AbilityComboHitCommand>((string)(await sql.ExecuteScalarAsync())!)!;}
                    await repo.CommitComboHitAsync(captured);Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).Abilities!.Buffs.Single().ComboCount==1,"同hit재orb");
                    player.Send(PacketId.AttackUse,attack);await player.Wait<MoveAck>(v=>v.ServerTick>hit.ServerTick+2);
                    Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).Abilities!.Buffs.Single().ComboCount==1,"기본재입력재orb");
                }
                if(sequence==required-1)
                {
                    var old=await repo.LoadAssetCharacterAsync(character.CharacterId);var rejection=await Use(Input(finisher,2));Check(!rejection.Accepted&&rejection.Code=="ability_combo_required","직전임계허용");
                    Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mp==old.BaseState.Mp&&full.LastCastSequence==1,"직전임계부분비용");
                }
            }
            async Task Rejected(AbilityComboHitCommand command,string code)
            {try{await repo.CommitComboHitAsync(command);}catch(PersistenceException error)when(error.Code==code){return;}throw new InvalidOperationException("Combo 미거절:"+code);}
            var saved=await repo.LoadAssetCharacterAsync(character.CharacterId);var current=captured! with{OperationId=Guid.NewGuid(),CapturedCount=Math.Min(9,total),StatsRevision=saved.BaseState.StatsRevision,
                InventoryRevision=saved.Inventory.Revision,SkillRevision=saved.Abilities!.SkillRevision,EffectRevision=saved.Abilities.EffectRevision,CurrentVitals=new(saved.BaseState.Hp,saved.BaseState.Mp)};
            await Rejected(current with{Owner=current.Owner with{OwnerEpoch=current.Owner.OwnerEpoch+1}},"lease_lost");
            await Rejected(current with{ComboInstanceId=Guid.NewGuid()},"ability_combo_stale");await Rejected(current with{CurrentVitals=new(0,500)},"ability_combo_dead");
            await Rejected(current,"ability_operation_conflict");Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).Abilities!.Buffs.Single().ComboCount==Math.Min(9,total),"거절counter변경");
            int expectedOrbs=Math.Min(9,total+1);var shout=Input(1111008,2);Check((await Use(shout)).Accepted,"combo 근접cast");
            var shoutHit=await player.Wait<AttackResult>(v=>v.AttackId==shout.OperationId);full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==2&&v.Buffs.SingleOrDefault()?.ComboCount==expectedOrbs&&v.ServerTick>shoutHit.ServerTick);
            Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).Abilities!.Buffs.Single().ComboCount==expectedOrbs,"근접skill명중durableorb없다");
            long shoutingTick=shoutHit.ServerTick;await player.Wait<MoveAck>(v=>v.ServerTick>shoutingTick+21);full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==2&&v.Cooldowns.Length==0&&v.Buffs.SingleOrDefault()?.ComboCount==expectedOrbs);
            var finishing=Input(finisher,3);Check((await Use(finishing)).Accepted,"finisher cast");Check(full.Buffs.Single().ComboCount==0,"같은TXorb소비없다");
            var finalHit=await player.Wait<AttackResult>(v=>v.AttackId==finishing.OperationId);Check(finalHit.Damage>0,"finisherhit없다");
            AbilityOperationReceipt receipt;await using(var db=await sessions.OpenAsync(CancellationToken.None)){await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT ResultJson FROM AbilityOperations WHERE OperationId='"+finishing.OperationId.ToString("N")+"'";receipt=JsonSerializer.Deserialize<AbilityOperationReceipt>((string)(await sql.ExecuteScalarAsync())!)!;}
            Check(receipt.RuntimeEffect!.CapturedComboCount==expectedOrbs,"확정orbs영수증없다");
            var stats=full.EffectiveStats;var snapshot=(await repo.LoadAssetCharacterAsync(character.CharacterId)).Abilities!;
            var damageSpec=new AbilityDamageSpec(new(stats.Level,stats.Job,stats.Exp,stats.Hp,stats.Mp,stats.MaxHp,stats.MaxMp,stats.Ap,stats.Sp,stats.Strength,stats.Dexterity,stats.Intelligence,stats.Luck),
                new(WeaponAttack:10),finisher%2==1?AbilityWeapon.Sword:AbilityWeapon.Axe,content.Abilities.Definition(finisher),content.Abilities.Definition(finisher).Levels[0],Abilities:snapshot,Now:receipt.RuntimeEffect.StartedAt);
            int neutral=AbilityCombatRules.Damage(damageSpec,content.Combat.Mob(100100),0,0,new Random(BitConverter.ToInt32(receipt.RuntimeEffect.RandomSeed.ToByteArray())).Next);
            int minimum=neutral*(100+expectedOrbs*10)/100;Check(finalHit.Damage>=minimum&&finalHit.Damage<=minimum+2,"확정orbs실타격배율없다");
            long tick=full.ServerTick;Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X,mob.Y)),"상태접촉");
            await player.Wait<MoveAck>(v=>v.State.X==mob.X*256&&v.ServerTick>tick);await player.Wait<MoveAck>(v=>v.ServerTick>tick+3);
            Check(player.Seen.OfType<AttackResult>().Where(v=>v.Code=="Contact").All(v=>v.ServerTick<=tick),"blind/stun접촉허용");
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,450,100)),"safe");await player.Wait<MoveAck>(v=>v.State.Y==100*256&&v.ServerTick>tick+3);
            Check((await Use(finishing,true)).Accepted,"query");Check(player.Seen.OfType<AttackResult>().Count(v=>v.AttackId==finishing.OperationId)==1&&full.Buffs.Single().ComboCount==0,"Query재타격/재orb");
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"leave");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
