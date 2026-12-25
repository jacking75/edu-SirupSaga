using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class ExtendedAbilityChecks
{
    public static async Task RunMoneyAsync()
    {
        foreach(string mode in new[]{"Single","Graph"}){await Character(mode,421);await Character(mode,411,true);}
        Console.WriteLine("메소 능력 Single/Graph PASS: Chakra·접촉 HP/메소 원자성·잔액부족·ShadowMeso 표창보존·Query 재차감0이다.");
    }
    public static async Task RunAsync()
    {
        var rules=ContentCatalog.Load(Path.GetFullPath("content")).Abilities;
        bool debuffs=rules.Definition(1201006).Executable,birds=rules.Definition(3111005).Executable;
        foreach(string mode in new[]{"Single","Graph"})
        {
            await PartyAbilityChecks.RunAsync(mode);
            await Character(mode,211);await Character(mode,411);
            if(rules.Definition(4211005).Executable)await Character(mode,421);
            if(rules.Definition(4111004).Executable)await Character(mode,411,true);
            if(debuffs)
            {await Character(mode,131);await Character(mode,221);}
            if(birds)
            {await Character(mode,311);await Character(mode,321);}
        }
        Console.WriteLine("능력 확장 프레임 PASS: Single/Graph 실제 SQLite 비용·텔레포트 이동/Query 재이동 0·booster·shadow 추가피해/탄환 소비/Query 재타격 0"+
            (debuffs?"·PowerCrash 접촉 피해 감소·freeze 이동/접촉 보호":"")+(birds?"·hawk/eagle 소환 타격 stun":"")+"이다.");
    }
    private static async Task Character(string mode,int job,bool money=false)
    {
        static void Check(bool good,string code){if(!good)throw new InvalidOperationException("능력 확장 프레임: "+code);}
        Directory.CreateDirectory("artifacts/runtime-checks");
        var content=ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/ability-ext-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repository=new GameRepository(sessions,content.Items,content.Abilities);await repository.MigrateAsync();
        string suffix=Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repository.RegisterAsync("ex"+suffix,password,true);_=await repository.LoginAsync(account.Username,password);
        var character=await repository.CreateCharacterAsync(account.AccountId,"ex"+suffix,1,new Appearance());
        string id=Guid.Parse(character.CharacterId).ToString("N");
        async Task Sql(string sql,params(string Name,object Value)[] values)
        {
            await using var db=await sessions.OpenAsync(CancellationToken.None);await using var command=db.Connection.CreateCommand();command.CommandText=sql;
            foreach(var (name,value) in values){var p=command.CreateParameter();p.ParameterName=name;p.Value=value;command.Parameters.Add(p);}await command.ExecuteNonQueryAsync();
        }
        await Sql("UPDATE Characters SET Job=@job,Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,Intelligence=2,Luck=8,Dexterity=100,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id",("@job",job),("@id",id));
        if(job==421)await Sql("UPDATE Characters SET Hp=60 WHERE CharacterId=@id",("@id",id));
        if(money)await Sql("UPDATE Characters SET Mesos=10 WHERE CharacterId=@id",("@id",id));
        var learned=money?new[]{(4111004,1)}:job switch {211=>new[]{(2101002,1)},131=>new[]{(1311007,1)},221=>new[]{(2211002,1)},421=>new[]{(4211005,30),(4211001,30)},
            311=>new[]{(3111005,1)},321=>new[]{(3211005,1)},
            _=>new[]{(4111002,30),(4101003,1),(4100000,5),(4001344,1)}};
        foreach(var (skill,level) in learned)
            await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,@skill,@level)",("@id",id),("@skill",skill),("@level",level));
        await Sql("UPDATE CharacterAbilities SET SkillRevision=1 WHERE CharacterId=@id",("@id",id));
        if(job==411)
        {
            _=await repository.LoadAssetCharacterAsync(character.CharacterId);
            await Sql("UPDATE InventoryItems SET ItemId=1472000,StatsJson=@stats WHERE CharacterId=@id AND Category=1 AND Slot=-11",
                ("@stats",System.Text.Json.JsonSerializer.Serialize(new ItemStats(WeaponAttack:15))),("@id",id));
            await Sql("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,2070000,2,2,100,0,0,0,0,@stats)",
                ("@instance",Guid.NewGuid().ToString("N")),("@id",id),("@stats",System.Text.Json.JsonSerializer.Serialize(new ItemStats())));
        }
        if(job is 311 or 321)
        {
            await Sql("UPDATE Characters SET Strength=3,Dexterity=20 WHERE CharacterId=@id",("@id",id));
            await Sql("UPDATE InventoryItems SET ItemId=@weapon,StatsJson=@stats WHERE CharacterId=@id AND Category=1 AND Slot=-11",
                ("@weapon",job==311?1452000:1462000),("@stats",System.Text.Json.JsonSerializer.Serialize(new ItemStats(WeaponAttack:10))),("@id",id));
        }
        int mesoIncoming=0;
        if(job==421)
        {
            var initial=await repository.LoadAssetCharacterAsync(character.CharacterId);
            mesoIncoming=Math.Max(1,content.Combat.Mob(100100).PhysicalAttack-initial.BaseState.Strength/8-content.Items.Bonuses(initial.Inventory).PhysicalDefense/2);
            await Sql("UPDATE Characters SET Mesos=@mesos WHERE CharacterId=@id",("@mesos",mesoIncoming/2),("@id",id));
        }
        var ticket=await repository.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repository.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repository);
        using var stop=new CancellationTokenSource();var peer=new NodePeer{Stop=stop};
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(25));await using var output=peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        var pending=new List<object>();var seen=new List<object>();Guid session=Guid.NewGuid(),gateway=Guid.NewGuid();uint sequence=1;long epoch=0,baseline=0,castSequence=0;
        void Send<T>(PacketId packet,T body)=>Check(runtime.TryEnqueue(new(peer,new NodeEnvelope{SessionId=session,GatewayId=gateway,SessionGeneration=24,WorldId=1,ChannelId=1,
            CharacterId=Guid.Parse(admission.CharacterId),AdmissionId=Guid.Parse(admission.AdmissionId),Packet=PacketCodec.Encode(packet,sequence++,0,body)})),"입력 포화다");
        async Task<T> Wait<T>(Func<T,bool>? predicate=null)where T:class
        {
            while(true){int found=pending.FindIndex(v=>v is T value&&(predicate?.Invoke(value)??true));if(found>=0){var result=(T)pending[found];pending.RemoveAt(found);return result;}
                try{Check(await output.MoveNextAsync()&&output.Current.Packet.Length>0,"소켓 종료다");}
                catch(OperationCanceledException){throw new InvalidOperationException($"능력 출력 timeout job={job} money={money} runtime={runtime.Status} move={seen.OfType<MoveAck>().LastOrDefault()?.State.X},{seen.OfType<MoveAck>().LastOrDefault()?.State.Y} hp={seen.OfType<CombatFull>().LastOrDefault()?.Stats.Hp} actor={seen.OfType<ActorDelta>().LastOrDefault()?.X}");}
                foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(output.Current.Packet).Body)){seen.Add(body);pending.Add(body);}}
        }
        AbilityInputIntent Cast(AbilityFull full,int skill)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,CastSequence=++castSequence,Direction=1,
            ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
        AbilityUse Use(AbilityInputIntent intent)=>new(){Intent=intent,MapId=100000000,BaselineId=baseline,SessionGeneration=24,OwnerEpoch=epoch};
        async Task<AbilityFull> Execute(AbilityInputIntent intent)
        {
            Send(PacketId.AbilityUse,Use(intent));var result=await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status!="Pending");Check(result.Accepted,result.Code);
            return await Wait<AbilityFull>(f=>f.OperationId==intent.OperationId&&f.ServerTick>=result.ServerTick);
        }
        async Task<AbilityFull> Query(AbilityInputIntent intent,long tick)
        {
            Send(PacketId.AbilityQuery,new AbilityQuery{Intent=intent,MapId=100000000,BaselineId=baseline,SessionGeneration=24,OwnerEpoch=epoch});
            var result=await Wait<AbilityResult>(r=>r.OperationId==intent.OperationId&&r.Status=="Committed");Check(result.Accepted,"Query 거절이다");
            return await Wait<AbilityFull>(f=>f.OperationId==intent.OperationId&&f.ServerTick>tick);
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);Send(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});_=await Wait<HelloResult>();
            Send(PacketId.Authenticate,new Authenticate());var auth=await Wait<AuthResult>();Check(auth.Accepted,"입장 거절이다");epoch=auth.OwnerEpoch;
            var full=await Wait<AbilityFull>();baseline=full.BaselineId;
            if(job==211)
            {
                var initial=await Wait<MoveAck>();int before=initial.State.X;
                var teleport=Cast(full,2101002);full=await Execute(teleport);
                var moved=await Wait<MoveAck>(m=>m.ServerTick>=full.ServerTick&&m.State.X==before+155*256);
                Check(full.EffectiveStats.Mp==490,"텔레포트 비용이 틀렸다");
                var query=await Query(teleport,full.ServerTick);var stable=await Wait<MoveAck>(m=>m.ServerTick>=query.ServerTick+3);
                Check(stable.State.X==moved.State.X&&query.EffectiveStats.Mp==490,"Query가 텔레포트 이동이나 MP 차감을 재실행했다");
            }
            else if(money)
            {
                var mob=seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Last(a=>a.Kind==3);
                int mobX=seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
                Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,mobX-120,300)),"메소공격 위치 실패다");
                _=await Wait<MoveAck>(a=>a.State.X==(mobX-120)*256&&a.State.Y==300*256);
                var shadowMeso=Cast(full,4111004);shadowMeso.Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}];full=await Execute(shadowMeso);
                var damage=await Wait<AttackResult>(a=>a.AttackId==shadowMeso.OperationId&&a.Code=="Ability");
                Check(damage.Killed&&damage.Damage==8,"ShadowMeso가 실제 고정 메소 피해를 적용하지 않았다");
                var inventory=await Wait<InventoryFull>(f=>f.ServerTick>=full.ServerTick);
                Check(inventory.Items.Single(i=>i.ItemId==2070000).Quantity==100,"ShadowMeso가 표창을 소비했다");
                _=await Wait<CombatFull>(c=>c.Stats.Exp==3&&c.Stats.Mesos==0);
                var query=await Query(shadowMeso,full.ServerTick);
                Check(query.EffectiveStats.Mp==full.EffectiveStats.Mp,"Query 메소공격 MP 재차감이다");
                var durable=await repository.LoadAssetCharacterAsync(character.CharacterId);
                Check(durable.BaseState.Mesos==0&&durable.Inventory.Items.Single(i=>i.ItemId==2070000).Quantity==100,"메소 비용 또는 표창 보존 SQL이 틀렸다");
            }
            else if(job==411)
            {
                full=await Execute(Cast(full,4101003));Check(full.Buffs.Any(b=>b.Booster==2),"booster가 설치되지 않았다");
                full=await Execute(Cast(full,4111002));Check(full.Buffs.Any(b=>b.ShadowDamagePercent==50),"shadow typed 효과가 설치되지 않았다");
                var mob=seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Last(a=>a.Kind==3);
                int mobX=seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
                Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,mobX-120,300)),"위치 설정이 거절됐다");
                var positioned=await Wait<MoveAck>(m=>m.State.Y==300*256&&m.State.X==(mobX-120)*256);
                var attack=Cast(full,4001344);attack.Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}];full=await Execute(attack);
                var copied=await Wait<AttackResult>(a=>a.AttackId==attack.OperationId&&a.Code=="ShadowPartner");
                Check(copied.Damage>0,"shadow가 피해0 표시에 그쳤다");
                int expectedBullets=98;var inventory=await Wait<InventoryFull>(i=>i.Revision==full.InventoryRevision&&i.ServerTick>=full.ServerTick);
                Check(inventory.Items.Single(i=>i.ItemId==2070000).Quantity==expectedBullets,"원타격 탄환 비용이 중복되거나 누락됐다");
                long observedTick=runtime.Status.Tick;_=await Wait<MoveAck>(m=>m.ServerTick>=observedTick+2);
                int copies=seen.OfType<AttackResult>().Count(a=>a.AttackId==attack.OperationId&&a.Code=="ShadowPartner");
                var query=await Query(attack,full.ServerTick);_=await Wait<MoveAck>(m=>m.ServerTick>=query.ServerTick+3);
                Check(query.EffectiveStats.Mp==full.EffectiveStats.Mp&&seen.OfType<AttackResult>().Count(a=>a.AttackId==attack.OperationId&&a.Code=="ShadowPartner")==copies,
                    "Query가 shadow 추가타격 또는 비용을 재실행했다");
            }
            else if(job==421)
            {
                full=await Execute(Cast(full,4211001));Check(full.EffectiveStats.Hp==150,"Chakra 실제 자가회복이 누락됐다");
                var guard=Cast(full,4211005);full=await Execute(guard);
                Check(full.Buffs.Single().MesoGuardPercent==50,"MesoGuard payload 미설치다");
                var mob=seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Last(a=>a.Kind==3);
                int mobX=seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
                Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,mobX,300)),"가드 접촉 위치 실패다");
                var reduced=await Wait<AttackResult>(a=>a.Code=="Contact");
                Check(reduced.Damage==mesoIncoming-mesoIncoming/2,"메소 흡수 접촉 피해가 틀렸다");
                Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,450,100)),"가드 안전 위치 실패다");
                _=await Wait<MoveAck>(a=>a.State.Y==100*256);
                var state=await Wait<CombatFull>(c=>c.ServerTick>=reduced.ServerTick&&c.Stats.Mesos==0);
                Check(state.Stats.Hp==150-reduced.Damage,"HP와 메소가 같은 가드 확정에서 반영되지 않았다");
                var query=await Query(guard,full.ServerTick);
                Check(query.EffectiveStats.Hp==state.Stats.Hp,"Query가 접촉/흡수를 다시 실행했다");
                var durable=await repository.LoadAssetCharacterAsync(character.CharacterId);
                Check(durable.BaseState.Mesos==0&&durable.BaseState.Hp==state.Stats.Hp,"가드 비용/HP가 SQL에 원자 저장되지 않았다");
                AbilityContactCommand captured;
                await using(var db=await sessions.OpenAsync(CancellationToken.None))
                {
                    await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityContactOperations ORDER BY CreatedAt LIMIT 1";
                    captured=System.Text.Json.JsonSerializer.Deserialize<AbilityContactCommand>((string)(await sql.ExecuteScalarAsync())!)!;
                }
                var repeated=await repository.CommitAbilityContactAsync(captured);
                Check(repeated.Guard.MesosConsumed==mesoIncoming/2,"가드 확정 영수증을 잃었다");
                try{await repository.CommitAbilityContactAsync(captured with{Incoming=captured.Incoming+1});throw new InvalidOperationException("변형 가드 operation payload를 허용했다");}
                catch(PersistenceException error){Check(error.Code=="ability_payload_conflict","변형 가드 거절 코드가 틀렸다");}
                durable=await repository.LoadAssetCharacterAsync(character.CharacterId);
                Check(durable.BaseState.StatsRevision==repeated.Character.Assets.BaseState.StatsRevision&&durable.BaseState.Hp==state.Stats.Hp,"같은 가드ID 재실행이 HP/돈을 재차감했다");
                mobX=seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
                Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,mobX,300)),"잔액부족 접촉 위치 실패다");
                var unguarded=await Wait<AttackResult>(a=>a.Code=="Contact"&&a.ServerTick>reduced.ServerTick);
                Check(unguarded.Damage==mesoIncoming,"메소 부족이 무상 흡수를 만들었다");
            }
            else if(job is 311 or 321)
            {
                var mob=seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Last(a=>a.Kind==3);
                int mobX=seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
                Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,mobX-120,300)),"새 소환 위치 설정 실패다");
                _=await Wait<MoveAck>(m=>m.State.X==(mobX-120)*256&&m.State.Y==300*256);
                var summon=Cast(full,job==311?3111005:3211005);full=await Execute(summon);
                var actor=await Wait<ActorSpawn>(a=>a.Actor.ContentId=="ability:summon");
                var stunned=await Wait<ActorDelta>(a=>a.Slot==mob.Slot&&a.Generation==mob.Generation&&a.Action=="idle"&&a.Hp is >0 and <8);
                _=await Wait<MoveAck>(m=>m.ServerTick>=full.ServerTick+3);
                Check(stunned.X==seen.OfType<ActorDelta>().Last(a=>a.Slot==mob.Slot&&a.Generation==mob.Generation).X,"새 소환의 타격 stun이 권위 이동을 막지 않았다");
                var query=await Query(summon,full.ServerTick);_=await Wait<MoveAck>(m=>m.ServerTick>=query.ServerTick+3);
                Check(query.EffectiveStats.Mp==full.EffectiveStats.Mp&&seen.OfType<ActorSpawn>().Count(a=>a.Actor.ContentId=="ability:summon")==1,
                    "새 소환 Query가 비용 또는 actor를 중복 설치했다");
            }
            else
            {
                var mob=seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Last(a=>a.Kind==3);
                int mobX=seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
                Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,mobX-120,300)),"debuff 위치 설정 실패다");
                _=await Wait<MoveAck>(m=>m.State.X==(mobX-120)*256&&m.State.Y==300*256);
                var intent=Cast(full,job==131?1311007:2211002);intent.Targets=[new(){Slot=mob.Slot,Generation=mob.Generation}];
                full=await Execute(intent);var effect=await Wait<AbilityEvent>(e=>e.OperationId==intent.OperationId);
                Check(effect.Targets.Any(t=>t.Slot==mob.Slot&&t.Generation==mob.Generation),"효과가 실제 대상 generation에 설치되지 않았다");
                if(job==221)
                {
                    var frozen=await Wait<ActorDelta>(a=>a.Slot==mob.Slot&&a.Generation==mob.Generation&&a.Action=="idle"&&a.Hp is >0 and <8);
                    Check(frozen.Hp>0,"freeze 검증 대상이 사망했다");
                    Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,frozen.X,300)),"freeze 접촉 위치 설정 실패다");
                    var placed=await Wait<MoveAck>(m=>m.State.X==frozen.X*256&&m.State.Y==300*256);
                    long cutoff=placed.ServerTick+4;var protectedState=await Wait<CombatFull>(c=>c.ServerTick>=cutoff);
                    var current=seen.OfType<ActorDelta>().Last(a=>a.Slot==mob.Slot&&a.Generation==mob.Generation);
                    Check(protectedState.Stats.Hp==150&&current.X==frozen.X,"freeze 설치 뒤 실제 몬스터가 이동하거나 접촉 피해를 만들었다");
                }
                else
                {
                    mobX=seen.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
                    Check(runtime.TryEnqueueWorldPosition(new(session,24,epoch,100000000,mobX,300)),"threat 접촉 위치 설정 실패다");
                    var reduced=await Wait<AttackResult>(a=>a.Code=="Contact"&&a.ServerTick>=effect.ServerTick);
                    Check(reduced.Damage==6,"PowerCrash가 실제 접촉 공격력21% 감소에 반영되지 않았다");
                }
            }
            Send(PacketId.LeaveWorld,new LeaveWorld());Check((await Wait<LeaveResult>()).Saved,"확장 능력 최종 저장이 실패했다");
            Check(runtime.Status.FatalError is null,"실제 프레임이 종료됐다");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
