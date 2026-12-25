using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class AbilityChecks
{
    public static async Task RunAsync()
    {
        await RunCharacter(231, [1001,2001002,2001005,2301002,2311006]);
        await RunCharacter(410, [1002,4101004,4001003,4001334]);
        await RunCharacter(211, [2111003]);
        Console.WriteLine("능력 프레임 PASS: 실제 비용/SQL 대기/동일 ID·충돌/Query 재설치 0/4revision/회복/만료/하스트/소환 actor/최종 저장이다.");
    }
    private static async Task RunCharacter(int job, int[] skills)
    {
        Directory.CreateDirectory("artifacts/runtime-checks");
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions = PersistenceSetup.Create(new DbOptions { ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/ability-"+Guid.NewGuid().ToString("N")+".sqlite") });
        var repository = new GameRepository(sessions, content.Items, content.Abilities); await repository.MigrateAsync();
        string suffix=Guid.NewGuid().ToString("N")[..12], password=Guid.NewGuid().ToString("N");
        var account=await repository.RegisterAsync("abi"+suffix,password,true); _=await repository.LoginAsync(account.Username,password);
        var character=await repository.CreateCharacterAsync(account.AccountId,"abi"+suffix,1,new Appearance());
        string id=Guid.Parse(character.CharacterId).ToString("N");
        async Task Sql(string sql, params (string Name,object Value)[] values)
        {
            await using var db=await sessions.OpenAsync(CancellationToken.None);await using var cmd=db.Connection.CreateCommand();cmd.CommandText=sql;
            foreach(var value in values){var p=cmd.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;cmd.Parameters.Add(p);}await cmd.ExecuteNonQueryAsync();
        }
        await Sql("UPDATE Characters SET Job=@job,Level=70,Ap=5,Sp=10,Hp=80,Mp=500,MaxHp=150,MaxMp=500,Intelligence=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id",("@job",job),("@id",id));
        foreach(int skill in skills)await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,@skill,1)",("@id",id),("@skill",skill));
        await Sql("UPDATE CharacterAbilities SET SkillRevision=1 WHERE CharacterId=@id",("@id",id));
        if (job == 410)
        {
            _=await repository.LoadAssetCharacterAsync(character.CharacterId);
            var dagger=content.Items.CreateItem(1332063,1,Guid.NewGuid(),_=>0);
            await Sql("UPDATE InventoryItems SET ItemId=1332063,StatsJson=@stats WHERE CharacterId=@id AND Category=1 AND Slot=-11",("@stats",System.Text.Json.JsonSerializer.Serialize(dagger.Stats)),("@id",id));
        }
        var ticket=await repository.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repository.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().Build(),NullLogger<FrameRuntime>.Instance,repository);
        using var stop=new CancellationTokenSource();var peer=new NodePeer{Stop=stop};
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(35));await using var output=peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        var pending=new List<object>();var seen=new List<object>();Guid session=Guid.NewGuid(),gateway=Guid.NewGuid();uint sequence=1;long epoch=0,baseline=0,castSequence=0;
        void Check(bool ok,string description){if(!ok)throw new InvalidOperationException("능력 프레임: "+description);}
        void Send<T>(PacketId packet,T body)=>Check(runtime.TryEnqueue(new(peer,new NodeEnvelope{SessionId=session,GatewayId=gateway,SessionGeneration=23,WorldId=1,ChannelId=1,
            CharacterId=Guid.Parse(admission.CharacterId),AdmissionId=Guid.Parse(admission.AdmissionId),Packet=PacketCodec.Encode(packet,sequence++,0,body)})),"입력 포화다.");
        async Task<T> Wait<T>(Func<T,bool>? condition=null)where T:class
        {
            while(true)
            {
                int found=pending.FindIndex(v=>v is T item&&(condition?.Invoke(item)??true));if(found>=0){var result=(T)pending[found];pending.RemoveAt(found);return result;}
                Check(await output.MoveNextAsync(),"출력이 종료됐다.");Check(output.Current.Packet.Length>0,"소켓이 종료됐다.");foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(output.Current.Packet).Body)){seen.Add(body);pending.Add(body);}
            }
        }
        AbilityUse Use(AbilityInputIntent intent)=>new(){Intent=intent,MapId=100000000,BaselineId=baseline,SessionGeneration=23,OwnerEpoch=epoch};
        AbilityInputIntent Cast(AbilityFull full,int skill)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,CastSequence=++castSequence,Direction=1,
            ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
        async Task InventoryReferences(AbilityFull full)
        {
            var inventory = await Wait<InventoryFull>(f => f.BaselineId == full.BaselineId && f.Revision == full.InventoryRevision &&
                f.SkillRevision == full.SkillRevision && f.EffectRevision == full.EffectRevision && f.Stats.StatsRevision == full.StatsRevision && f.ServerTick >= full.ServerTick);
            Check(inventory.Stats.Hp == full.EffectiveStats.Hp && inventory.Stats.Mp == full.EffectiveStats.Mp, "능력과 인벤토리의 현재 자원 참조가 다르다.");
        }
        async Task<AbilityFull> Execute(AbilityInputIntent intent)
        {
            Send(PacketId.AbilityUse,Use(intent));var result=await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status!="Pending");
            Check(result.Accepted,"효과가 거절됐다: "+result.Code);var full = await Wait<AbilityFull>(f=>f.OperationId==intent.OperationId&&f.ServerTick>=result.ServerTick);
            await InventoryReferences(full); return full;
        }
        ActorView Mob()=>seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Last(a=>a.Kind==3);
        int MobX(){var actor=Mob();return seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==actor.Slot&&d.Generation==actor.Generation)?.X??actor.X;}
        async Task Position(int x,int y)
        {
            Check(runtime.TryEnqueueWorldPosition(new(session,23,epoch,100000000,x,y)),"위치 경계 명령 실패다.");
            _=await Wait<MoveAck>(a=>a.State.X==x*256&&a.State.Y==y*256);
        }
        async Task<AbilityFull> Reject(AbilityInputIntent intent,string code)
        {
            Send(PacketId.AbilityUse,Use(intent));var rejected=await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status!="Pending");
            Check(!rejected.Accepted&&rejected.Code==code,"거절 코드가 다르다: "+rejected.Code);
            return await Wait<AbilityFull>(f=>f.OperationId==intent.OperationId&&f.ServerTick>=rejected.ServerTick);
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);Send(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});_=await Wait<HelloResult>();
            Send(PacketId.Authenticate,new Authenticate());var auth=await Wait<AuthResult>();Check(auth.Accepted,"입장 실패다.");epoch=auth.OwnerEpoch;
            var full=await Wait<AbilityFull>();baseline=full.BaselineId;Check(full.SkillRevision==1&&full.Skills.Length==skills.Length,"초기 실제 능력 snapshot이 없다.");
            if (job==211)
            {
                await Position(MobX()-140,300);
                var poison=Cast(full,2111003);full=await Execute(poison);
                var actor=await Wait<ActorSpawn>(a=>a.Actor.ContentId=="ability:mist");Check(actor.Actor.Kind==5,"미스트 actor kind가 틀렸다.");
                _=await Wait<ActorDelta>(a=>a.Slot==Mob().Slot&&a.Hp==1);
                long end=runtime.Status.Tick+22;var stable=await Wait<CombatFull>(c=>c.ServerTick>=end);
                Check(stable.Stats.Exp==0&&!seen.OfType<AttackResult>().Any(a=>a.Code=="Poison"&&a.Killed),"독이 HP1 아래로 내려가 처치 보상을 만들었다.");
                Send(PacketId.LeaveWorld,new LeaveWorld());Check((await Wait<LeaveResult>()).Saved,"미스트 퇴장 저장이 완료되지 않았다.");return;
            }
            var intent=Cast(full,job==410?4101004:2001002);
            await using(var db=await sessions.OpenAsync(timeout.Token))
            {
                await using var hold=db.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync(timeout.Token);
                try
                {
                    Send(PacketId.AbilityUse,Use(intent));Send(PacketId.AbilityUse,Use(intent));
                    Check((await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId)).Status=="Pending","같은 실제 inflight ID를 Pending으로 반환하지 않았다.");
                    var other=Cast(full,job==410?1002:1001);Send(PacketId.AbilityUse,Use(other));
                    var busy=await Wait<AbilityResult>(r=>r.OperationId==other.OperationId);Check(busy.Status=="Rejected"&&busy.Code=="AssetBusy","미예약 요청이 확정 거절되지 않았다.");
                    var conflict=Cast(full,intent.SkillId);conflict.OperationId=intent.OperationId;Send(PacketId.AbilityUse,Use(conflict));
                    Check((await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status=="Rejected")).Code=="ability_payload_conflict","동일 ID의 다른 의미가 충돌하지 않았다.");
                }
                finally{await using var release=db.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync(CancellationToken.None);}
            }
            var committed=await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status=="Committed");Check(committed.Accepted,"원래 비용이 확정되지 않았다.");
            full=await Wait<AbilityFull>(f=>f.OperationId==intent.OperationId&&f.ServerTick>=committed.ServerTick);
            await InventoryReferences(full);
            Check(full.EffectiveStats.Mp==494&&full.Buffs.Length==1,"비용 또는 typed buff가 틀렸다.");
            Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=baseline,SessionGeneration=23,OwnerEpoch=epoch});
            _=await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status=="Committed");
            var queried=await Wait<AbilityFull>(f=>f.OperationId==intent.OperationId&&f.ServerTick>full.ServerTick);
            Check(queried.EffectiveStats.Mp==494&&queried.Buffs[0].InstanceId==full.Buffs[0].InstanceId,"조회가 비용이나 효과를 재설치했다.");full=queried;
            if(job==410)
            {
                var ack=await Wait<MoveAck>(a=>a.EffectRevision==full.EffectRevision&&a.SpeedPercent==102&&a.JumpPercent==101);
                Check(ack.PhysicsVersion==SirupSaga.Physics.PhysicsEngine.Version,"하스트 physics 버전이 다르다.");
                var expired=await Wait<AbilityFull>(f=>f.EffectRevision>full.EffectRevision&&f.Buffs.Length==0);
                await InventoryReferences(expired);
                _=await Wait<MoveAck>(a=>a.EffectRevision==expired.EffectRevision&&a.SpeedPercent==100&&a.JumpPercent==100);
                full=expired;full=await Execute(Cast(full,4001003));var hidden=full.Buffs.Single(b=>b.SkillId==4001003);
                int hp=full.EffectiveStats.Hp;await Position(MobX(),300);
                var attack=Cast(full,4001334);attack.Targets=[new(){Slot=Mob().Slot,Generation=Mob().Generation}];attack.Direction=MobX()>=seen.OfType<MoveAck>().Last().State.X/256?1:-1;
                var forbidden=await Reject(attack,"ability_dark_sight_attack_forbidden");Check(forbidden.EffectiveStats.Mp==full.EffectiveStats.Mp,"DarkSight 중 공격이 MP를 사용했다.");full=forbidden;
                Send(PacketId.AttackUse,new AttackUse{AttackId=Guid.NewGuid(),AttackSequence=1,Kind=0,Direction=1,TargetSlot=Mob().Slot,TargetGeneration=Mob().Generation,MapId=100000000,BaselineId=baseline,SessionGeneration=23,OwnerEpoch=epoch});
                Check((await Wait<AttackResult>(a=>a.Code=="DarkSight")).Accepted==false,"DarkSight 기본 공격이 적용됐다.");
                long darkCutoff=runtime.Status.Tick+22;var protectedState=await Wait<CombatFull>(c=>c.ServerTick>=darkCutoff);Check(protectedState.Stats.Hp==hp,"DarkSight 중 접촉 피해가 적용됐다.");
                full=seen.OfType<AbilityFull>().Last();
                full=await Execute(new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.CancelBuff,BuffInstanceId=hidden.InstanceId,
                    ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision});
                await Position(MobX(),300);_=await Wait<CombatFull>(c=>c.Stats.Hp<hp&&c.EffectRevision>=full.EffectRevision);
                await Position(450,100);
            }
            else
            {
                full=await Execute(Cast(full,1001));var recovery=full.Buffs.Single(b=>b.SkillId==1001);
                var healed=await Wait<AbilityFull>(f=>f.Buffs.Any(b=>b.InstanceId==recovery.InstanceId&&b.LastRecoveryTick>=1));
                await InventoryReferences(healed);
                Check(healed.EffectiveStats.Hp==85,"Recovery가 captured tick에서 한 번 회복하지 않았다.");full=healed;
                var behind=Cast(full,2001005);behind.Targets=[new(){Slot=Mob().Slot,Generation=Mob().Generation}];behind.Direction=-1;
                var rejected=await Reject(behind,"ability_target_out_of_range");Check(rejected.EffectiveStats.Mp==full.EffectiveStats.Mp,"뒤쪽/범위 밖 대상이 비용을 사용했다.");full=rejected;
                var stale=Cast(full,2001005);stale.Targets=[new(){Slot=Mob().Slot,Generation=Mob().Generation+1}];
                rejected=await Reject(stale,"ability_stale_target");Check(rejected.EffectiveStats.Mp==full.EffectiveStats.Mp,"과거 actor generation이 비용을 사용했다.");full=rejected;
                var summon=Cast(full,2311006);full=await Execute(summon);
                var actor=await Wait<ActorSpawn>(a=>a.Actor.ContentId=="ability:summon");Check(actor.Actor.Kind==4,"소환 actor kind가 틀렸다.");
                Send(PacketId.AbilityQuery,new AbilityQuery{Intent=summon,MapId=100000000,BaselineId=baseline,SessionGeneration=23,OwnerEpoch=epoch});
                _=await Wait<AbilityResult>(r=>r.OperationId==summon.OperationId&&r.Status=="Committed");
                var proof=await Wait<AbilityFull>(f=>f.OperationId==summon.OperationId&&f.ServerTick>full.ServerTick);
                Check(proof.EffectiveStats.Mp==full.EffectiveStats.Mp,"소환 조회가 비용을 다시 사용했다.");
                long cutoff=runtime.Status.Tick+3;_=await Wait<MoveAck>(a=>a.ServerTick>=cutoff);
                Check(seen.OfType<ActorSpawn>().Count(a=>a.Actor.ContentId=="ability:summon")==1,"Query가 소환 actor를 중복 설치했다.");
            }
            int? expectedMp=null;
            if(job==410)
            {
                full=seen.OfType<AbilityFull>().Last();var finalCast=Cast(full,1002);expectedMp=full.EffectiveStats.Mp-2;
                await using var db=await sessions.OpenAsync(timeout.Token);await using var hold=db.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync(timeout.Token);
                try
                {
                    Send(PacketId.AbilityUse,Use(finalCast));Send(PacketId.AbilityUse,Use(finalCast));
                    Check((await Wait<AbilityResult>(r=>r.OperationId==finalCast.OperationId)).Status=="Pending","퇴장 직전 실제 능력 작업이 예약되지 않았다.");
                    Send(PacketId.LeaveWorld,new LeaveWorld());
                    long before=runtime.Status.Tick;while(runtime.Status.Tick<=before+2)await Task.Delay(10,timeout.Token);
                }
                finally{await using var release=db.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync(CancellationToken.None);}
            }
            else Send(PacketId.LeaveWorld,new LeaveWorld());
            Check((await Wait<LeaveResult>()).Saved,"능력 작업 후 최종 저장이 완료되지 않았다.");
            var saved=await repository.LoadAssetCharacterAsync(character.CharacterId);Check(saved.Abilities!.SkillRevision==1&&saved.Inventory.Items.Length==4,"능력 최종 저장이 자산을 덮었다.");
            if(expectedMp is{} mp)Check(saved.BaseState.Mp==mp&&saved.Abilities.Buffs.Any(b=>b.SkillId==1002),"퇴장이 SQL 완료보다 먼저 저장하거나 비용을 누락했다.");
            var channels=await repository.GetChannelsAsync(1);Check(channels.All(c=>c.Active==0&&c.Pending==0),"능력 퇴장에 admission이 남았다.");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
