using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class NpcChecks
{
    public static async Task RunAsync()
    {
        Directory.CreateDirectory("artifacts/runtime-checks");
        var content=ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/npc-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repository=new GameRepository(sessions,content.Items,content.Abilities);await repository.MigrateAsync();
        string suffix=Guid.NewGuid().ToString("N")[..12];
        // 로그인 비밀은 메모리에서만 보존한다.
        string password=Guid.NewGuid().ToString("N");
        var account=await repository.RegisterAsync("npcl"+suffix,password,true);_=await repository.LoginAsync(account.Username,password);
        var character=await repository.CreateCharacterAsync(account.AccountId,"npc"+suffix,1,new Appearance());
        await using(var session=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var command=session.Connection.CreateCommand();
            command.CommandText="UPDATE Characters SET MapId=104000000,X=480,Y=100,Level=10,Exp=100,Hp=20,Mesos=1000 WHERE CharacterId=@id";
            var parameter=command.CreateParameter();parameter.ParameterName="@id";parameter.Value=Guid.Parse(character.CharacterId).ToString("N");command.Parameters.Add(parameter);
            await command.ExecuteNonQueryAsync();
        }
        var ticket=await repository.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);
        var admission=await repository.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().Build(),NullLogger<FrameRuntime>.Instance,repository);
        using var stop=new CancellationTokenSource();var peer=new NodePeer{Stop=stop};
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(60));await using var outbound=peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        Guid sessionId=Guid.NewGuid(),gateway=Guid.NewGuid();uint sequence=1;long epoch=0,baseline=0,inputSequence=0;int mapId=104000000;
        var pending=new List<object>();var actors=new List<ActorView>();
        void Ensure(bool value,string description){if(!value)throw new InvalidOperationException("NPC runtime: "+description);}
        void Input<T>(PacketId id,T body)=>Ensure(runtime.TryEnqueue(new(peer,new NodeEnvelope{SessionId=sessionId,GatewayId=gateway,
            SessionGeneration=16,WorldId=1,ChannelId=1,CharacterId=Guid.Parse(admission.CharacterId),AdmissionId=Guid.Parse(admission.AdmissionId),
            Packet=PacketCodec.Encode(id,sequence++,0,body)})),"입력 예약 실패다.");
        async Task<T> Wait<T>(Func<T,bool>? predicate=null)where T:class
        {
            while(true)
            {
                int index=pending.FindIndex(v=>v is T typed&&(predicate?.Invoke(typed)??true));
                if(index>=0){var result=(T)pending[index];pending.RemoveAt(index);return result;}
                Ensure(await outbound.MoveNextAsync(),"출력이 종료됐다.");Ensure(outbound.Current.Packet.Length>0,"세션이 종료됐다.");
                foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(outbound.Current.Packet).Body))
                {
                    if(body is SnapshotChunk chunk)actors.AddRange(chunk.Actors);
                    pending.Add(body);
                }
            }
        }
        NpcOpen Open(NpcOpenIntent intent)=>new(){Intent=intent,MapId=mapId,BaselineId=baseline,SessionGeneration=16,OwnerEpoch=epoch};
        NpcUse Use(NpcInputIntent intent)=>new(){Intent=intent,MapId=mapId,BaselineId=baseline,SessionGeneration=16,OwnerEpoch=epoch};
        NpcQuery Query(NpcInputIntent intent)=>new(){Intent=intent,MapId=mapId,BaselineId=baseline,SessionGeneration=16,OwnerEpoch=epoch};
        async Task<NpcFull> OpenNpc(int id)
        {
            var actor=actors.Last(v=>v.ContentId=="npc:"+id);
            var intent=new NpcOpenIntent{OperationId=Guid.NewGuid(),ActorSlot=actor.Slot,ActorGeneration=actor.Generation};
            Input(PacketId.NpcOpen,Open(intent));var result=await Wait<NpcResult>(r=>r.OperationId==intent.OperationId&&r.Status!="Pending");
            Ensure(result.Accepted,"대화 시작 거절: "+result.Code);
            return await Wait<NpcFull>(f=>f.OperationId==intent.OperationId&&f.Conversation is not null);
        }
        async Task<(NpcInputIntent Intent,NpcFull Full)> Advance(NpcFull previous,NpcAction action)
        {
            var intent=new NpcInputIntent{OperationId=Guid.NewGuid(),ConversationId=previous.Conversation!.ConversationId,
                ExpectedStepId=previous.Conversation.StepId,Action=(int)action,ExpectedInventoryRevision=previous.InventoryRevision,
                ExpectedStorageRevision=previous.StorageRevision};
            Input(PacketId.NpcUse,Use(intent));var result=await Wait<NpcResult>(r=>r.OperationId==intent.OperationId&&r.Status!="Pending");
            Ensure(result.Accepted,"대화 진행 거절: "+result.Code);
            return(intent,await Wait<NpcFull>(f=>f.OperationId==intent.OperationId));
        }
        async Task Position(int x,int y)
        {
            Ensure(runtime.TryEnqueueWorldPosition(new(sessionId,16,epoch,mapId,x,y)),"위치 명령 실패다.");
            _=await Wait<MoveAck>(a=>a.State.X==x*256&&a.State.Y==y*256);
        }
        async Task WalkTo(int x,int direction)
        {
            MoveInput Movement(int horizontal)=>new(){InputSequence=++inputSequence,ClientTick=runtime.Status.Tick,
                MapId=mapId,BaselineId=baseline,SessionGeneration=16,OwnerEpoch=epoch,Horizontal=horizontal};
            MoveAck progress;long deadline=Environment.TickCount64+5000;
            do
            {
                Input(PacketId.MoveInput,Movement(direction));
                progress=await Wait<MoveAck>(a=>a.LastAcceptedInput>=inputSequence);
                Ensure(Environment.TickCount64<deadline,"NPC 거리 이탈 실제 입력이 목표에 도달하지 않았다.");
            }while(direction>0?progress.State.X<x*256:progress.State.X>x*256);
            Input(PacketId.MoveInput,Movement(0));_=await Wait<MoveAck>(a=>a.State.Vx==0&&a.LastAcceptedInput==inputSequence);
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            Input(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});_=await Wait<HelloResult>();
            Input(PacketId.Authenticate,new Authenticate());var auth=await Wait<AuthResult>();Ensure(auth.Accepted,"입장 실패다.");epoch=auth.OwnerEpoch;
            var initial=await Wait<NpcFull>();baseline=initial.BaselineId;
            Ensure(runtime.NpcWarpAvailable(104000000,0,300)&&!runtime.NpcWarpAvailable(987654321,0,300)&&!runtime.NpcWarpAvailable(104000000,0,299),"택시 실제 spawn/충돌 guard다.");
            var distant=actors.Last(v=>v.ContentId=="npc:1001000");
            var rejectedOpen=new NpcOpenIntent{OperationId=Guid.NewGuid(),ActorSlot=distant.Slot,ActorGeneration=distant.Generation};
            Input(PacketId.NpcOpen,Open(rejectedOpen));
            var outside=await Wait<NpcResult>(r=>r.OperationId==rejectedOpen.OperationId);
            Ensure(outside.Status=="Rejected"&&outside.Code=="NpcOutOfRange","실제 거리 밖 대화 시작을 거절하지 않았다.");
            var rejectedFull=await Wait<NpcFull>(f=>f.OperationId==rejectedOpen.OperationId&&f.ServerTick>=outside.ServerTick);
            Ensure(rejectedFull.BaselineId==baseline&&rejectedFull.OwnerEpoch==epoch&&rejectedFull.SessionGeneration==16&&rejectedFull.MapId==mapId,
                "거리 거절의 최신 Full이 원래 작업 ID와 현재 fence를 보존하지 않았다.");
            Ensure(await repository.FindNpcOperationAsync(rejectedOpen.OperationId) is null,"거리 거절이 자산 효과 receipt를 만들었다.");
            var roger=actors.Last(v=>v.ContentId=="npc:2000");
            var heldOpen=new NpcOpenIntent{OperationId=Guid.NewGuid(),ActorSlot=roger.Slot,ActorGeneration=roger.Generation};
            var busyOpen=new NpcOpenIntent{OperationId=Guid.NewGuid(),ActorSlot=roger.Slot,ActorGeneration=roger.Generation};
            await using(var locked=await sessions.OpenAsync(timeout.Token))
            {
                await using var hold=locked.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync(timeout.Token);
                try
                {
                    Input(PacketId.NpcOpen,Open(heldOpen));Input(PacketId.NpcOpen,Open(heldOpen));Input(PacketId.NpcOpen,Open(busyOpen));
                    var inflight=await Wait<NpcResult>(r=>r.OperationId==heldOpen.OperationId);
                    Ensure(inflight.Status=="Pending","같은 ID의 실제 inflight를 Pending으로 유지하지 않았다.");
                    var busy=await Wait<NpcResult>(r=>r.OperationId==busyOpen.OperationId);
                    Ensure(busy.Status=="Rejected"&&busy.Code=="AssetBusy","예약하지 않은 다른 작업을 Pending으로 잘못 표시했다.");
                    _=await Wait<NpcFull>(f=>f.OperationId==busyOpen.OperationId&&f.ServerTick>=busy.ServerTick);
                    Input(PacketId.NpcQuery,new NpcQuery{OpenIntent=busyOpen,MapId=mapId,BaselineId=baseline,SessionGeneration=16,OwnerEpoch=epoch});
                    Ensure((await Wait<NpcResult>(r=>r.OperationId==busyOpen.OperationId)).Status=="Pending","읽기 조회 대기 계약을 바꿨다.");
                }
                finally{await using var release=locked.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync(CancellationToken.None);}
            }
            Ensure((await Wait<NpcResult>(r=>r.OperationId==heldOpen.OperationId&&r.Status!="Pending")).Accepted,"원래 대화 예약이 확정되지 않았다.");
            _=await Wait<NpcFull>(f=>f.OperationId==heldOpen.OperationId);
            Ensure(await repository.FindNpcOperationAsync(busyOpen.OperationId) is null,"예약하지 않은 작업이 receipt를 만들었다.");
            var dialog=await OpenNpc(2000);
            dialog=(await Advance(dialog,NpcAction.Choose)).Full;
            dialog=(await Advance(dialog,NpcAction.Next)).Full;
            dialog=(await Advance(dialog,NpcAction.Next)).Full;
            var started=await Advance(dialog,NpcAction.Yes);
            var corpse=await Wait<CombatFull>(f=>f.OperationId==started.Intent.OperationId&&f.Stats.Hp==0);
            Ensure(corpse.Stats.Exp==100,"Roger 자원 HP 감소가 전투 EXP 손실을 만들었다.");
            var savedNpc=await repository.LoadNpcCharacterAsync(character.CharacterId);
            Ensure(savedNpc.Assets.BaseState.Hp==0&&savedNpc.Assets.BaseState.Exp==100&&savedNpc.Quests.Quests.Single(q=>q.QuestId==2).Status==1&&
                savedNpc.Assets.Inventory.Items.Where(i=>i.ItemId==2010000).Sum(i=>i.Quantity)==1,"Roger 동일 TX HP0/사과/퀘스트다.");
            await using(var session=await sessions.OpenAsync(timeout.Token))
            {
                await using var command=session.Connection.CreateCommand();command.CommandText="SELECT COUNT(*) FROM CombatOperations WHERE Kind='death'";
                Ensure(Convert.ToInt32(await command.ExecuteScalarAsync())==0,"NPC 자원 감소가 DeathId를 만들었다.");
            }
            long queryTick=corpse.ServerTick;NpcResult queryResult;long queryDeadline=Environment.TickCount64+5000;
            do
            {
                Input(PacketId.NpcQuery,Query(started.Intent));queryResult=await Wait<NpcResult>(r=>r.OperationId==started.Intent.OperationId&&r.ServerTick>queryTick);
                queryTick=queryResult.ServerTick;
                Ensure(Environment.TickCount64<queryDeadline,"NPC close Pending 조회가 수렴하지 않았다.");
            }while(queryResult.Status=="Pending");
            Ensure(queryResult.Status=="Committed","원래 NPC receipt 복구가 확정되지 않았다: "+queryResult.Code);
            Ensure((await repository.LoadNpcCharacterAsync(character.CharacterId)).Assets.BaseState.Exp==100,"과거 receipt 조회가 EXP를 바꿨다.");
            Input(PacketId.LeaveWorld,new LeaveWorld());Ensure((await Wait<LeaveResult>()).Saved,"NPC close 뒤 퇴장 저장 실패다.");
            ticket=await repository.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);admission=await repository.ConsumeTicketAsync(ticket.Ticket,1);
            pending.Clear();actors.Clear();Input(PacketId.Authenticate,new Authenticate());auth=await Wait<AuthResult>();Ensure(auth.Accepted,"HP0 재입장 실패다.");epoch=auth.OwnerEpoch;
            initial=await Wait<NpcFull>();baseline=initial.BaselineId;
            var restored=await Wait<CombatFull>(f=>f.OwnerEpoch==epoch);Ensure(restored.Stats.Hp==0&&restored.Stats.Exp==100,"저장된 HP0가 입장 때 다시 EXP 손실을 받았다.");
            Guid reviveId=Guid.NewGuid();Input(PacketId.ReviveUse,new ReviveUse{IntentId=reviveId,MapId=mapId,BaselineId=baseline,SessionGeneration=16,OwnerEpoch=epoch});
            var revived=await Wait<ReviveResult>(r=>r.IntentId==reviveId);Ensure(revived.Accepted,"NPC HP0 명시 부활이 막혔다: "+revived.Code);mapId=revived.MapId;baseline=revived.BaselineId;
            _=await Wait<CombatFull>(f=>f.BaselineId==baseline&&f.Stats.Hp>0&&f.Stats.Exp==100);
            await Position(360,100);var shop=await OpenNpc(1001000);
            await WalkTo(510,1);await WalkTo(375,-1);
            var old=new NpcInputIntent{OperationId=Guid.NewGuid(),ConversationId=shop.Conversation!.ConversationId,ExpectedStepId=shop.Conversation.StepId,
                Action=(int)NpcAction.Buy,Quantity=1,ExpectedInventoryRevision=shop.InventoryRevision};
            NpcResult closed;long closeDeadline=Environment.TickCount64+5000;
            do
            {
                Input(PacketId.NpcUse,Use(old));closed=await Wait<NpcResult>(r=>r.OperationId==old.OperationId);
                Ensure(Environment.TickCount64<closeDeadline,"거리 종료 Pending이 수렴하지 않았다.");
            }while(closed.Status=="Pending");
            Ensure(closed.Status=="Rejected","종료된 NPC 화면이 효과를 확정했다.");
            Ensure(closed.Code=="NpcConversationUnavailable","거리 이탈 후 과거 화면이 다시 열렸다.");
            _=await Wait<NpcFull>(f=>f.OperationId==old.OperationId&&f.ServerTick>=closed.ServerTick);
            Ensure((await repository.LoadNpcCharacterAsync(character.CharacterId)).Assets.BaseState.Mesos==1000,"종료된 상점 화면이 메소를 사용했다.");
            Input(PacketId.LeaveWorld,new LeaveWorld());Ensure((await Wait<LeaveResult>()).Saved,"최종 퇴장 실패다.");
            Ensure(runtime.Status.FatalError is null,"프레임 fatal이다.");
            Console.WriteLine("Runtime NPC PASS: Roger level10 HP20→0·사과/퀘스트 같은 TX·EXP 보존·death receipt0, 원래ID 조회, HP0 저장/재입장/명시부활, NPC 거리 이탈 영속종료·과거화면 효과0·목적지 spawn guard다.");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
