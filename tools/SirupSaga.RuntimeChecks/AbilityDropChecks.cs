using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class AbilityDropChecks
{
    static void Check(bool good,string message){if(!good)throw new InvalidOperationException("스킬드롭: "+message);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)foreach(int skill in new[]{4211003,4201004,4211006})Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(skill).Executable,"운영미지원");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[4211003,4201004,4211006],stationaryMob:true));
        foreach(string mode in new[]{"Single","Graph"})foreach(bool steal in new[]{false,true})foreach(bool explode in new[]{false,true})await Character(mode,steal,explode,content);
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,true,false,content,true);
        Console.WriteLine("Steal/Pickpocket/MesoExplosion Single/Graph PASS: 실제명중→0durable드롭·SQL원래source중복0·같은mobgenerationSteal1회·실제damage ratio·기존pickup같은receipt·폭발원본피해/원자소비·Query재소비0이다.");
    }
    static async Task Character(string mode,bool steal,bool explode,ContentCatalog content,bool race=false)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/ability-drops-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();string name="sd"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
        async Task<object?> Sql(string query)
        {await using var db=await sessions.OpenAsync(CancellationToken.None);await using var cmd=db.Connection.CreateCommand();cmd.CommandText=query;return await cmd.ExecuteScalarAsync();}
        await Sql("UPDATE Characters SET Job=421,Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Strength=100,Dexterity=100,Luck=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId='"+id+"'");
        await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES('"+id+"',"+(steal?4201004:4211003)+",20)");
        await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES('"+id+"',4211006,20)");
        await Sql("UPDATE InventoryItems SET ItemId=1332000,StatsJson='"+JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))+"' WHERE CharacterId='"+id+"' AND Slot=-11");
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);var full=await player.Wait<AbilityFull>();var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            AbilityInputIntent Input(long sequence)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=steal?4201004:4211003,CastSequence=sequence,Direction=1,
                Targets=steal?[new(){Slot=mob.Slot,Generation=mob.Generation}]:[],ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
            async Task<AbilityResult> Use(AbilityInputIntent intent,bool query=false)
            {
                long tick=player.Seen.OfType<AbilityResult>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
                if(query)player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                else player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var result=await player.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.ServerTick>tick&&v.Status!="Pending");full=await player.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId&&v.ServerTick>=result.ServerTick);return result;
            }
            Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-80,mob.Y)),"position");await player.Wait<MoveAck>(v=>v.State.X==(mob.X-80)*256&&v.State.Y==mob.Y*256);
            var cast=Input(1);var castResult=await Use(cast);Check(castResult.Accepted,"cast:"+castResult.Code);Guid source=cast.OperationId;AttackUse? basic=null;AttackResult hit;
            if(steal)hit=await player.Wait<AttackResult>(v=>v.AttackId==source);
            else
            {
                source=Guid.NewGuid();basic=new AttackUse{AttackId=source,AttackSequence=1,Kind=0,Direction=1,TargetSlot=mob.Slot,TargetGeneration=mob.Generation,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch};
                player.Send(PacketId.AttackUse,basic);hit=await player.Wait<AttackResult>(v=>v.AttackId==source);
            }
            Check(hit.Accepted&&hit.Damage>0,"actualhit");
            AbilityDropHitCommand? captured=null;
            while(captured is null)
            {
                var json=await Sql("SELECT WorkJson FROM AbilityDropHitOperations WHERE SourceOperationId='"+source.ToString("N")+"'");
                if(json is string text)captured=JsonSerializer.Deserialize<AbilityDropHitCommand>(text)!;
                else {long tick=player.Seen.OfType<MoveAck>().Last().ServerTick;await player.Wait<MoveAck>(v=>v.ServerTick>tick);}
            }
            var receipt=await repo.CommitAbilityDropHitAsync(captured);Check(receipt.Drops.Length==1,"정상100%발동드롭없다");var drop=receipt.Drops.Single();
            Check(drop.Quantity==(steal?40:Math.Clamp((long)hit.Damage*20/100,1,5000)),"실제명중ratio아니다");
            Check((long)(await Sql("SELECT COUNT(*) FROM CombatKills"))! ==0,"스킬드롭이fakekill이다");
            var count=(long)(await Sql("SELECT COUNT(*) FROM AbilityWorldDrops"))!;await repo.CommitAbilityDropHitAsync(captured);Check((long)(await Sql("SELECT COUNT(*) FROM AbilityWorldDrops"))! ==count,"同source재드롭");
            if(basic is not null)player.Send(PacketId.AttackUse,basic);else Check((await Use(cast,true)).Accepted,"Query");
            long last=player.Seen.OfType<MoveAck>().Last().ServerTick;await player.Wait<MoveAck>(v=>v.ServerTick>last+2);Check((long)(await Sql("SELECT COUNT(*) FROM AbilityWorldDrops"))! ==count,"replay재드롭");
            var asset=await repo.LoadAssetCharacterAsync(character.CharacterId);
            var duplicate=captured with{OperationId=Guid.NewGuid(),StatsRevision=asset.BaseState.StatsRevision,InventoryRevision=asset.Inventory.Revision,SkillRevision=asset.Abilities!.SkillRevision,EffectRevision=asset.Abilities.EffectRevision,CurrentVitals=new(asset.BaseState.Hp,asset.BaseState.Mp)};
            async Task Rejected(AbilityDropHitCommand work,string code)
            {try{await repo.CommitAbilityDropHitAsync(work);}catch(PersistenceException e)when(e.Code==code){return;}throw new InvalidOperationException("스킬드롭미거절:"+code);}
            await Rejected(duplicate with{Owner=duplicate.Owner with{OwnerEpoch=duplicate.Owner.OwnerEpoch+1}},"lease_lost");
            if(!steal)await Rejected(duplicate with{SourceOperationId=Guid.NewGuid(),PickpocketInstanceId=Guid.NewGuid()},"ability_pickpocket_stale");
            else await Rejected(duplicate with{Targets=[captured.Targets[0] with{Target=new(captured.Targets[0].Target.Slot,captured.Targets[0].Target.Generation+1)}]},"ability_drop_cast_mismatch");
            try{await repo.CommitAbilityDropHitAsync(duplicate);}catch(PersistenceException e)when(e.Code=="ability_operation_conflict"){};
            Check((long)(await Sql("SELECT COUNT(*) FROM AbilityWorldDrops"))! ==count,"다른operation동source재드롭");
            if(steal)
            {
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==1&&v.Cooldowns.Length==0);
                var second=Input(2);Check((await Use(second)).Accepted,"두번째steal타격");await player.Wait<AttackResult>(v=>v.AttackId==second.OperationId);
                while((long)(await Sql("SELECT COUNT(*) FROM AbilityDropHitOperations"))!<2){long tick=player.Seen.OfType<MoveAck>().Last().ServerTick;await player.Wait<MoveAck>(v=>v.ServerTick>tick);}
                Check((long)(await Sql("SELECT COUNT(*) FROM AbilityWorldDrops"))! ==1,"같은mobgeneration이재Steal이다");
            }
            if(race)
            {
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==2&&v.Cooldowns.Length==0);
                var old=await repo.LoadAssetCharacterAsync(character.CharacterId);
                var intent=new AbilityIntent(Guid.NewGuid(),AbilityAction.Cast,0,4211006,0,3,1,[new(mob.Slot,mob.Generation)],Guid.Empty,
                    old.BaseState.StatsRevision,old.Inventory.Revision,old.Abilities!.SkillRevision,old.Abilities.EffectRevision);
                var use=new AbilityOperationCommand(intent,captured.Owner,captured.Location,player.Baseline,31,new(old.BaseState.Hp,old.BaseState.Mp),
                    Guid.NewGuid(),content.Hash,content.Abilities.Version,old.Inventory.Items.Single(i=>i.Slot==-11).InstanceId,
                    MesoDrops:[drop.DropId],CurrentX:drop.X-80,CurrentY:drop.Y);
                var racePickup=new DropPickupCommand(Guid.NewGuid(),drop.DropId,captured.Owner,captured.Location,drop.X,drop.Y,old.BaseState.Hp,old.BaseState.Mp,old.BaseState.StatsRevision);
                async Task<bool> Explode(){try{return (await repo.ExecuteAbilityAsync(use)).Accepted;}catch(PersistenceException e)when(e.Code is "ability_meso_drop_unavailable" or "ability_revision_conflict"){return false;}}
                async Task<bool> Pickup(){try{await repo.PickupCombatDropAsync(racePickup);return true;}catch(PersistenceException e)when(e.Code is "drop_unavailable" or "stats_revision_conflict" or "inventory_revision_conflict"){return false;}}
                var winners=await Task.WhenAll(Explode(),Pickup());Check(winners.Count(v=>v)==1,"동시pickup/폭발중복소비또는모두거절이다");
                var latest=await repo.LoadAssetCharacterAsync(character.CharacterId);
                Check(latest.BaseState.Mesos==old.BaseState.Mesos+(winners[1]?drop.Quantity:0),"동시race메소총량");
                Check(latest.BaseState.Mp==old.BaseState.Mp-(winners[0]?content.Abilities.Definition(4211006).Levels[19].MpCost:0),"race패자부분비용");
                Check((await repo.LoadCombatDropsAsync(captured.Location)).All(v=>v.DropId!=drop.DropId),"동시소비drop재등장");return;
            }
            if(explode)
            {
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==(steal?2:1)&&v.Cooldowns.Length==0);
                var explosion=Input(steal?3:2);
                explosion.SkillId=4211006;explosion.Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}];
                long balance=(await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mesos;
                Check((await Use(explosion)).Accepted,"explosion cast");var damage=await player.Wait<AttackResult>(v=>v.AttackId==explosion.OperationId);Check(damage.Damage>0,"메소폭발실타격0");
                var castReceipt=JsonSerializer.Deserialize<AbilityOperationReceipt>((string)(await Sql("SELECT ResultJson FROM AbilityOperations WHERE OperationId='"+explosion.OperationId.ToString("N")+"'"))!)!;
                Check(castReceipt.RuntimeEffect!.CapturedMesos==drop.Quantity&&castReceipt.RuntimeEffect.ConsumedDropIds!.SequenceEqual([drop.DropId]),"폭발확정총액/ID아니다");
                double ratio=(drop.Quantity*0.82+28)/5300,maximum=50*30*ratio;Check(damage.Damage>=Math.Floor(maximum*0.5)&&damage.Damage<=Math.Floor(maximum),"원본메소피해식아니다");
                Check((await repo.LoadCombatDropsAsync(captured.Location)).All(v=>v.DropId!=drop.DropId),"폭발소비후drop재등장");
                Check((await Use(explosion,true)).Accepted,"explosionQuery");Check(player.Seen.OfType<AttackResult>().Count(v=>v.AttackId==explosion.OperationId)==1,"폭발Query재타격");
                full=await player.Wait<AbilityFull>(v=>v.LastCastSequence==(steal?3:2)&&v.Cooldowns.Length==0);var old=await repo.LoadAssetCharacterAsync(character.CharacterId);
                var empty=Input(steal?4:3);empty.SkillId=4211006;empty.Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}];var rejected=await Use(empty);
                Check(!rejected.Accepted&&rejected.Code=="ability_meso_required","무메소폭발허용");Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mp==old.BaseState.Mp,"무메소폭발부분비용");
                Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mesos==balance,"폭발이돈을재지급한다");
                var after=await repo.LoadAssetCharacterAsync(character.CharacterId);var unavailable=new DropPickupCommand(Guid.NewGuid(),drop.DropId,captured.Owner,captured.Location,drop.X,drop.Y,after.BaseState.Hp,after.BaseState.Mp,after.BaseState.StatsRevision);
                try{await repo.PickupCombatDropAsync(unavailable);throw new InvalidOperationException("폭발후픽업허용");}catch(PersistenceException e)when(e.Code=="drop_unavailable"){}
                return;
            }
            last=player.Seen.OfType<MoveAck>().Last().ServerTick;Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,450,100)),"safe");await player.Wait<MoveAck>(v=>v.State.Y==100*256&&v.ServerTick>last);
            asset=await repo.LoadAssetCharacterAsync(character.CharacterId);var command=new DropPickupCommand(Guid.NewGuid(),drop.DropId,captured.Owner,captured.Location,drop.X,drop.Y,asset.BaseState.Hp,asset.BaseState.Mp,asset.BaseState.StatsRevision);
            await Sql("UPDATE AbilityWorldDrops SET ExpiresAt=1 WHERE DropId='"+drop.DropId.ToString("N")+"'");
            try{await repo.PickupCombatDropAsync(command);throw new InvalidOperationException("만료pickup허용");}catch(PersistenceException e)when(e.Code=="drop_unavailable"){}
            Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mesos==asset.BaseState.Mesos,"만료pickup부분자산");
            await Sql("UPDATE AbilityWorldDrops SET ExpiresAt="+drop.ExpiresAt+" WHERE DropId='"+drop.DropId.ToString("N")+"'");
            var pickup=await repo.PickupCombatDropAsync(command);var replay=await repo.PickupCombatDropAsync(command);
            Check(pickup==replay||JsonSerializer.Serialize(pickup)==JsonSerializer.Serialize(replay),"pickup영수증불일치");
            Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Mesos==asset.BaseState.Mesos+drop.Quantity,"동일pickup재지급/자산불일치");
            Check((await repo.LoadCombatDropsAsync(captured.Location)).All(v=>v.DropId!=drop.DropId),"pickup재등장");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
