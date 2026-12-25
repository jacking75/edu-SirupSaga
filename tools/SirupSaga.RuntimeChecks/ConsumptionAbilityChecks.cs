using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class ConsumptionAbilityChecks
{
    static void Check(bool valid,string code){if(!valid)throw new InvalidOperationException("소모 능력: "+code);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)
        {
            var rules=ContentCatalog.Load(Path.GetFullPath("content")).Abilities;
            Check(rules.Definition(4110000).Executable&&rules.Definition(1311005).Executable,"운영pack미지원이다");
        }
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[4110000,1311005],highDefense:true));
        foreach(string mode in new[]{"Single","Graph"}){await Character(mode,411,content);await Character(mode,131,content);}
        Console.WriteLine("Alchemist/Sacrifice "+(candidate?"후보 ":"")+"Single/Graph PASS: 실제 물약증폭·확정ID재회복/재소비0·방어10000무시타격·HP/MP동시비용·Query재타격0이다.");
    }
    public static async Task KnockbackAsync(bool candidate)
    {
        if(!candidate){var rules=ContentCatalog.Load(Path.GetFullPath("content")).Abilities;Check(rules.Definition(3101003).Executable&&rules.Definition(3201003).Executable,"넉백운영pack미지원이다");}
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[3101003,3201003],stationaryMob:true));
        foreach(string mode in new[]{"Single","Graph"}){await Character(mode,310,content);await Character(mode,320,content);}
        Console.WriteLine("PowerKnockback 후보 Single/Graph PASS: bow/crossbow 실제피해·서버mob밀림·탄환소비0·Query재밀림0이다.");
    }
    public static async Task DrainAsync(bool candidate)
    {
        if(!candidate)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(4101005).Executable,"Drain운영pack미지원이다");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:[4101005],stationaryMob:true));
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,410,content);
        Console.WriteLine("Drain 후보 Single/Graph PASS: 원본별도claw피해·실타격비례내구HP회복·탄환1·Query재타격0·동일hit재회복0·owner변경/HP0거절이다.");
    }
    static async Task Character(string mode,int job,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/consumption-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        string name="co"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
        var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");Guid potion=Guid.NewGuid();
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var sql=db.Connection.CreateCommand();
            var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);
            sql.CommandText="UPDATE Characters SET Job="+job+",Level=70,Hp="+(job is 410 or 411?20:150)+",Mp=500,MaxHp=150,MaxMp=500,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,"+(job switch{411=>"4110000,20",410=>"4101005,1",310=>"3101003,1",320=>"3201003,1",_=>"1311005,1"})+")";await sql.ExecuteNonQueryAsync();
            sql.CommandText="UPDATE InventoryItems SET ItemId="+(job switch{310=>1452000,320=>1462000,410=>1472000,_=>1432000})+",StatsJson='"+JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))+"' WHERE CharacterId=@id AND Slot=-11";await sql.ExecuteNonQueryAsync();
            sql.CommandText="INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES('"+potion.ToString("N")+"',@id,2000000,2,2,2,0,0,0,0,'"+JsonSerializer.Serialize(new ItemStats())+"')";await sql.ExecuteNonQueryAsync();
            if(job==410){sql.CommandText="INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES('"+Guid.NewGuid().ToString("N")+"',@id,2070000,2,3,2,0,0,0,0,'"+JsonSerializer.Serialize(new ItemStats())+"')";await sql.ExecuteNonQueryAsync();}
        }
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var player=new SocialChecks.Player(runtime,character,admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await player.Init(content);
            var full=await player.Wait<AbilityFull>();var inventory=await player.Wait<InventoryFull>();
            if(job==411)
            {
                var intent=new InventoryIntent{OperationId=Guid.NewGuid(),Action=(int)InventoryAction.Use,InstanceId=potion,ExpectedRevision=inventory.Revision};
                var use=new InventoryUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,OwnerEpoch=player.Epoch,SessionGeneration=31};
                player.Send(PacketId.InventoryUse,use);var result=await player.Wait<InventoryResult>(result=>result.OperationId==intent.OperationId&&result.Status!="Pending");Check(result.Accepted,result.Code);
                var delta=await player.Wait<InventoryDelta>(delta=>delta.OperationId==intent.OperationId);Check(delta.Stats.Hp==90,"Alchemist물약50회복이140%로증폭되지않았다");
                var before=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(before.Inventory.Items.Single(item=>item.InstanceId==potion).Quantity==1,"물약1개차감아니다");
                player.Send(PacketId.InventoryUse,use);var repeated=await player.Wait<InventoryResult>(value=>value.OperationId==intent.OperationId&&value.ServerTick>result.ServerTick&&value.Status!="Pending");Check(repeated.Accepted,"동일ID거절이다");
                var after=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(after.BaseState.Hp==90&&after.Inventory.Revision==before.Inventory.Revision&&after.Inventory.Items.Single(item=>item.InstanceId==potion).Quantity==1,"동일ID가재회복/재소비했다");
            }
            else
            {
                var mob=player.Seen.OfType<SnapshotChunk>().SelectMany(chunk=>chunk.Actors).Single(actor=>actor.Kind==3);
                Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,mob.X-100,300)),"위치실패다");await player.Wait<MoveAck>(move=>move.State.X==(mob.X-100)*256&&move.State.Y==300*256);
                bool knockback=job is 310 or 320;
                bool drain=job==410;
                var intent=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=job switch{310=>3101003,320=>3201003,410=>4101005,_=>1311005},CastSequence=1,Direction=1,Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}],
                    ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
                player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var result=await player.Wait<AbilityResult>(result=>result.OperationId==intent.OperationId&&result.Status!="Pending");Check(result.Accepted,result.Code);
                var cast=await player.Wait<AbilityFull>(value=>value.OperationId==intent.OperationId&&value.ServerTick>=result.ServerTick);Check((drain||cast.EffectiveStats.Hp==(knockback?150:144))&&cast.EffectiveStats.Mp==494,"HP/MP비용누락이다");
                var hit=await player.Wait<AttackResult>(value=>value.AttackId==intent.OperationId);Check(hit.Damage>0&&(knockback||drain?hit.TargetHp>0:hit.TargetHp==0),"원래효과의실제타격없다");
                if(drain)
                {
                    int expected=20+Math.Min(75,hit.Damage*11/100);
                    Check(expected>20,"fixture피해가최소회복보다작다");
                    await player.Wait<AbilityFull>(value=>value.EffectiveStats.Hp==expected&&value.ServerTick>=cast.ServerTick);
                    var saved=await repo.LoadAssetCharacterAsync(character.CharacterId);Check(saved.BaseState.Hp==expected&&saved.Inventory.Items.Single(item=>item.ItemId==2070000).Quantity==1,"Drain회복/탄환이실DB에없다");
                    AbilityHitRecoveryCommand captured;
                    await using(var db=await sessions.OpenAsync(CancellationToken.None))
                    {await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityHitRecoveryOperations LIMIT 1";captured=JsonSerializer.Deserialize<AbilityHitRecoveryCommand>((string)(await sql.ExecuteScalarAsync())!)!;}
                    await repo.CommitAbilityHitRecoveryAsync(captured);Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Hp==expected,"동일hit재회복이다");
                    async Task Rejected(AbilityHitRecoveryCommand work,string code)
                    {try{await repo.CommitAbilityHitRecoveryAsync(work);}catch(PersistenceException error)when(error.Code==code){return;}throw new InvalidOperationException("Drain 경계미거절:"+code);}
                    await Rejected(captured with{OperationId=Guid.NewGuid(),Owner=captured.Owner with{OwnerEpoch=captured.Owner.OwnerEpoch+1}},"lease_lost");
                    await Rejected(captured with{OperationId=Guid.NewGuid(),CurrentVitals=new(0,saved.BaseState.Mp),StatsRevision=saved.BaseState.StatsRevision},"ability_hit_target_unavailable");
                    await Rejected(captured with{OperationId=Guid.NewGuid(),CurrentVitals=new(saved.BaseState.Hp,saved.BaseState.Mp),StatsRevision=saved.BaseState.StatsRevision},"ability_operation_conflict");
                    Check((await repo.LoadAssetCharacterAsync(character.CharacterId)).BaseState.Hp==expected,"거절hit가HP를변경했다");
                }
                if(knockback)await player.Wait<ActorDelta>(value=>value.Slot==mob.Slot&&value.Generation==mob.Generation&&value.X==mob.X+51);
                Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,450,100)),"안전위치실패다");await player.Wait<MoveAck>(move=>move.State.Y==100*256);
                player.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
                var query=await player.Wait<AbilityResult>(value=>value.OperationId==intent.OperationId&&value.ServerTick>cast.ServerTick&&value.Status=="Committed");Check(query.Accepted,"Query거절이다");
                await player.Wait<AbilityFull>(value=>value.OperationId==intent.OperationId&&value.ServerTick>=query.ServerTick);
                Check(player.Seen.OfType<AttackResult>().Count(value=>value.AttackId==intent.OperationId)==1,"Query재타격이다");
                if(knockback){var last=player.Seen.OfType<ActorDelta>().Last(value=>value.Slot==mob.Slot&&value.Generation==mob.Generation);Check(last.X==mob.X+51,"Query재밀림이다");}
            }
            player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"퇴장저장실패다");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
