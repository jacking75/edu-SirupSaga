using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class InventoryExpiryCombatChecks
{
    public static async Task RunAsync()
    { await Case("death"); await Case("kill"); }
    private static async Task Case(string kind)
    {
        var content=ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/expiry-"+kind+"-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repository=new GameRepository(sessions,content.Items,content.Abilities);await repository.MigrateAsync();
        string suffix=Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repository.RegisterAsync("ec"+suffix,password,true);_=await repository.LoginAsync(account.Username,password);
        var character=await repository.CreateCharacterAsync(account.AccountId,"ec"+suffix,1,new Appearance());
        long expires=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+5000;
        var cape=content.Items.CreateItem(1102054,1,Guid.NewGuid(),_=>0) with{Slot=-9,ExpiresAt=expires,Stats=new ItemStats(MaxHp:20)};
        await using(var setup=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var seed=setup.Connection.CreateCommand();seed.CommandText="UPDATE Characters SET Hp=@hp,Exp=@exp WHERE CharacterId=@id;"+
                "INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,1102054,1,-9,1,0,@expires,7,0,@stats)";
            foreach(var (name,value) in new (string,object)[]{("@hp",kind=="death"?1:50),("@exp",kind=="kill"?14:0),("@id",Guid.Parse(character.CharacterId).ToString("N")),
                ("@instance",cape.InstanceId.ToString("N")),("@expires",expires),("@stats",JsonSerializer.Serialize(cape.Stats))})
            {var p=seed.CreateParameter();p.ParameterName=name;p.Value=value;seed.Parameters.Add(p);}
            await seed.ExecuteNonQueryAsync();
        }
        var ticket=await repository.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repository.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().Build(),NullLogger<FrameRuntime>.Instance,repository);
        using var stop=new CancellationTokenSource();var peer=new NodePeer{Stop=stop};using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(25));
        await using var outbound=peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();var pending=new List<object>();
        var positions=new Dictionary<(int Slot,int Generation),(int X,int Y)>();
        Guid sessionId=Guid.NewGuid(),gateway=Guid.NewGuid();uint sequence=1;long epoch=0,baseline=0;
        void Check(bool value,string message){if(!value)throw new InvalidOperationException("expiry "+kind+" "+message);}
        void Input<T>(PacketId id,T body)=>Check(runtime.TryEnqueue(new(peer,new NodeEnvelope{SessionId=sessionId,GatewayId=gateway,SessionGeneration=17,
            CharacterId=Guid.Parse(admission.CharacterId),AdmissionId=Guid.Parse(admission.AdmissionId),WorldId=1,ChannelId=1,Packet=PacketCodec.Encode(id,sequence++,0,body)})),"input full");
        async Task<T> Wait<T>(Func<T,bool>? predicate=null) where T:class
        {
            while(true)
            {
                int i=pending.FindIndex(p=>p is T value&&(predicate?.Invoke(value)??true));
                if(i>=0){var value=(T)pending[i];pending.RemoveAt(i);return value;}
                Check(await outbound.MoveNextAsync(),"outbound ended");Check(outbound.Current.Packet.Length>0,"session closed before receipt");
                foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(outbound.Current.Packet).Body))
                {
                    if(body is SnapshotChunk snapshot)foreach(var actor in snapshot.Actors)positions[(actor.Slot,actor.Generation)]=(actor.X,actor.Y);
                    if(body is ActorDelta delta)positions[(delta.Slot,delta.Generation)]=(delta.X,delta.Y);
                    pending.Add(body);
                }
            }
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);Input(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});_=await Wait<HelloResult>();
            Input(PacketId.Authenticate,new Authenticate());var auth=await Wait<AuthResult>();Check(auth.Accepted,"auth");epoch=auth.OwnerEpoch;
            var initial=await Wait<InventoryFull>();baseline=initial.BaselineId;Check(initial.Items.Any(i=>i.InstanceId==cape.InstanceId)&&initial.Stats.MaxHp==70,"fixture expired before activation");
            var chunk=await Wait<SnapshotChunk>(c=>c.Actors.Any(a=>a.Kind==3));var mob=chunk.Actors.Single(a=>a.Kind==3);
            await using(var locked=await sessions.OpenAsync(timeout.Token))
            {
                await using var hold=locked.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync(timeout.Token);
                try
                {
                    Check(runtime.TryEnqueueWorldPosition(new(sessionId,17,epoch,100000000,mob.X-(kind=="death"?10:50),300)),"position rejected");
                    _=await Wait<MoveAck>(a=>a.State.X==(mob.X-(kind=="death"?10:50))*256);
                    if(kind=="death")_=await Wait<AttackResult>(r=>r.Kind==2&&r.TargetHp==0);
                    else
                    {
                        bool killed=false;
                        var attacks=new List<string>();
                        for(int n=1;n<=12&&!killed;n++)
                        {
                            int currentMobX=positions[(mob.Slot,mob.Generation)].X;
                            int selfX=Math.Clamp(currentMobX-50,-480,820);
                            Check(runtime.TryEnqueueWorldPosition(new(sessionId,17,epoch,100000000,selfX,300)),"attack position rejected");
                            _=await Wait<MoveAck>(a=>a.State.X==selfX*256);
                            int direction=positions[(mob.Slot,mob.Generation)].X>=selfX?1:-1;
                            Guid id=Guid.NewGuid();Input(PacketId.AttackUse,new AttackUse{AttackId=id,AttackSequence=n,TargetSlot=mob.Slot,TargetGeneration=mob.Generation,
                                Direction=direction,Kind=0,MapId=100000000,BaselineId=baseline,SessionGeneration=17,OwnerEpoch=epoch});
                            var result=await Wait<AttackResult>(r=>r.AttackId==id);killed=result.Killed;
                            attacks.Add($"{result.Code}/damage={result.Damage}/hp={result.TargetHp}/mobX={positions[(mob.Slot,mob.Generation)].X}/selfX={selfX}");
                            if(!killed)_=await Wait<CombatFull>(f=>f.ServerTick>=result.ServerTick+content.Combat.Policy.AttackCooldownTicks);
                        }
                        Check(killed,"만료 전 실제 처치가 계산되지 않았다: "+string.Join("; ",attacks));
                    }
                    // SQL is held past the item deadline; the frame driver and
                    // heartbeat remain alive while the original asset IO waits.
                    while(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()<=expires+100)_=await Wait<CombatFull>();
                }
                finally{await using var release=locked.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync(CancellationToken.None);}
            }
            var settled=await Wait<CombatFull>(f=>f.Reason==kind);
            bool maximumValid=kind=="death"?settled.Stats.MaxHp==50:settled.Stats.MaxHp is >=63 and <=65;
            Check(settled.Stats.StatsRevision==2&&settled.InventoryRevision==1&&maximumValid,"owned expiry and combat did not settle exactly once");
            Check(kind=="death"?settled.Stats.Hp==0:settled.Stats.Level==2&&settled.Stats.Ap==5,"combat effect missing");
            Input(PacketId.LeaveWorld,new LeaveWorld());Check((await Wait<LeaveResult>()).Saved,"asset pending blocked final save");
            var saved=await repository.LoadAssetCharacterAsync(character.CharacterId);Check(saved.BaseState.StatsRevision==2&&!saved.Inventory.Items.Any(i=>i.InstanceId==cape.InstanceId),"expiry not durable");
            await using var verify=await sessions.OpenAsync(timeout.Token);await using var count=verify.Connection.CreateCommand();count.CommandText="SELECT COUNT(*) FROM CombatOperations WHERE Kind=@kind";
            var parameter=count.CreateParameter();parameter.ParameterName="@kind";parameter.Value=kind;count.Parameters.Add(parameter);Check(Convert.ToInt32(await count.ExecuteScalarAsync(timeout.Token))==1,"combat receipt duplicated");
            Console.WriteLine("Runtime expiry "+kind+" PASS: 실제 SQL 잠금이 만료 시각을 넘은 뒤 같은 operation의 만료/clamp·전투 효과·receipt 1회와 Pending 해제/LeaveSaved다.");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
