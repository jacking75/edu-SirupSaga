using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class InventoryChecks
{
    public static async Task RunAsync()
    {
        var content=ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions=PersistenceSetup.Create(new DbOptions {ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/inventory-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repository=new GameRepository(sessions,content.Items,content.Abilities); await repository.MigrateAsync();
        string suffix=Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
        var account=await repository.RegisterAsync("inv"+suffix,password,true); _=await repository.LoginAsync(account.Username,password);
        var character=await repository.CreateCharacterAsync(account.AccountId,"inv"+suffix,1,new Appearance());
        Guid potion=Guid.NewGuid(),bow=Guid.NewGuid(),cape=Guid.NewGuid();
        long expiresAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+12000;
        async Task Sql(string sql,params (string,object)[] parameters)
        {
            await using var session=await sessions.OpenAsync(CancellationToken.None); await using var command=session.Connection.CreateCommand(); command.CommandText=sql;
            foreach(var (name,value) in parameters){var p=command.CreateParameter();p.ParameterName=name;p.Value=value;command.Parameters.Add(p);}
            await command.ExecuteNonQueryAsync();
        }
        // Only this owned verification DB receives items and damaged HP.
        foreach(var item in new[]{content.Items.CreateItem(2000000,3,potion,_=>0) with {Slot=1},
            content.Items.CreateItem(1452000,1,bow,_=>0) with {Slot=1},
            content.Items.CreateItem(1102054,1,cape,_=>0) with {Slot=-9,ExpiresAt=expiresAt,Stats=new ItemStats(MaxHp:20)}})
            await Sql("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@character,@item,@category,@slot,@quantity,0,@expires,@upgrade,0,@stats)",
                ("@instance",item.InstanceId.ToString("N")),("@character",Guid.Parse(character.CharacterId).ToString("N")),("@item",item.ItemId),
                ("@category",item.Category),("@slot",item.Slot),("@quantity",item.Quantity),("@expires",item.ExpiresAt),("@upgrade",item.UpgradeSlots),("@stats",JsonSerializer.Serialize(item.Stats)));
        await Sql("UPDATE Characters SET Hp=20 WHERE CharacterId=@id",("@id",Guid.Parse(character.CharacterId).ToString("N")));
        var ticket=await repository.IssueTicketAsync(account.AccountId,1,character.CharacterId,1); var admission=await repository.ConsumeTicketAsync(ticket.Ticket,1);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().Build(),NullLogger<FrameRuntime>.Instance,repository);
        using var stop=new CancellationTokenSource(); var peer=new NodePeer {Stop=stop};
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(35)); await using var outbound=peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        Guid sessionId=Guid.NewGuid(),gateway=Guid.NewGuid(); uint sequence=1; long epoch=0,baseline=0; int mapId=100000000;
        var observed=new List<object>(); var pending=new List<object>();
        void Ensure(bool value,string message){if(!value)throw new InvalidOperationException("inventory "+message);}
        void Input<T>(PacketId id,T body)
        {
            Ensure(runtime.TryEnqueue(new(peer,new NodeEnvelope {SessionId=sessionId,GatewayId=gateway,SessionGeneration=12,
                CharacterId=Guid.Parse(admission.CharacterId),AdmissionId=Guid.Parse(admission.AdmissionId),WorldId=1,ChannelId=1,
                Packet=PacketCodec.Encode(id,sequence++,0,body)})),"input full");
        }
        async Task<T> Wait<T>(Func<T,bool>? predicate=null) where T:class
        {
            while(true)
            {
                int i=pending.FindIndex(p=>p is T typed && (predicate?.Invoke(typed)??true));
                if(i>=0){var result=(T)pending[i];pending.RemoveAt(i);return result;}
                Ensure(await outbound.MoveNextAsync(),"outbound ended"); Ensure(outbound.Current.Packet.Length>0,"socket unexpectedly closed");
                foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(outbound.Current.Packet).Body)){observed.Add(body);pending.Add(body);}
            }
        }
        InventoryUse Use(InventoryIntent intent,long? owner=null)=>new(){Intent=intent,MapId=mapId,BaselineId=baseline,SessionGeneration=12,OwnerEpoch=owner??epoch};
        InventoryQuery Query(InventoryIntent intent)=>new(){Intent=intent,MapId=mapId,BaselineId=baseline,SessionGeneration=12,OwnerEpoch=epoch};
        InventoryIntent CopyIntent(InventoryIntent intent,Guid id,long revision)=>new(){OperationId=id,ExpectedRevision=revision,Action=intent.Action,
            InstanceId=intent.InstanceId,TargetSlot=intent.TargetSlot,Quantity=intent.Quantity,TargetInstanceId=intent.TargetInstanceId,MesosAmount=intent.MesosAmount};
        async Task Position(int x)
        {
            Ensure(runtime.TryEnqueueWorldPosition(new(sessionId,12,epoch,mapId,x,300)),"position rejected");
            _=await Wait<MoveAck>(a=>a.State.X==x*256);
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            Input(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});_=await Wait<HelloResult>();
            Input(PacketId.Authenticate,new Authenticate());var auth=await Wait<AuthResult>();Ensure(auth.Accepted,"auth");epoch=auth.OwnerEpoch;
            var full=await Wait<InventoryFull>();baseline=full.BaselineId;
            Ensure(full.Items.Length==7 && full.Stats.Hp==20 && full.Stats.MaxHp==70,"initial assets not coherent");
            Ensure(observed.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==1).Equipment.Any(e=>e.Slot==-9&&e.ItemId==1102054),"initial equipment omitted from actor baseline");
            var equip=new InventoryIntent{OperationId=Guid.NewGuid(),ExpectedRevision=0,Action=(int)InventoryAction.Equip,InstanceId=bow,TargetSlot=-11};
            Input(PacketId.InventoryUse,Use(equip));var equipped=await Wait<InventoryResult>(r=>r.OperationId==equip.OperationId);
            Ensure(equipped.Accepted&&equipped.Status=="Committed"&&equipped.InventoryRevision==1,"equip receipt");
            var delta=await Wait<InventoryDelta>(d=>d.OperationId==equip.OperationId);
            Ensure(delta.FromRevision==0&&delta.ToRevision==1&&delta.Upserts.Any(i=>i.InstanceId==bow&&i.Slot==-11),"equip delta");
            var actor=await Wait<ActorDelta>(d=>d.Equipment.Any(e=>e.ItemId==1452000&&e.Slot==-11));Ensure(actor.ToRevision>actor.FromRevision,"equipment actor revision");
            var consume=new InventoryIntent{OperationId=Guid.NewGuid(),ExpectedRevision=1,Action=(int)InventoryAction.Use,InstanceId=potion};
            Input(PacketId.InventoryUse,Use(consume));
            // The result is intentionally not consumed; query the original ID
            // after SQL commit, exactly as a client with a lost reply must do.
            _=await Wait<CombatFull>(c=>c.OperationId==consume.OperationId&&c.Stats.Hp==70);
            Input(PacketId.InventoryQuery,Query(consume));var query=await Wait<InventoryResult>(r=>r.OperationId==consume.OperationId&&r.Status=="Committed");
            full=await Wait<InventoryFull>(f=>f.Revision==2);Ensure(full.Items.Single(i=>i.InstanceId==potion).Quantity==2,"lost reply consumed potion twice");
            var mob=observed.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).Single(a=>a.Kind==3);
            int mobX=observed.OfType<ActorDelta>().LastOrDefault(d=>d.Slot==mob.Slot&&d.Generation==mob.Generation)?.X??mob.X;
            await Position(mobX-10);var hit=await Wait<AttackResult>(r=>r.Kind==2);Ensure(hit.TargetHp<70,"contact not observed");await Position(-400);
            Input(PacketId.InventoryQuery,Query(consume));_=await Wait<InventoryResult>(r=>r.OperationId==consume.OperationId&&r.ServerTick>query.ServerTick);
            full=await Wait<InventoryFull>(f=>f.ServerTick>query.ServerTick&&f.Revision==2);
            Ensure(full.Stats.Hp==hit.TargetHp&&full.Items.Single(i=>i.InstanceId==potion).Quantity==2,"receipt query healed volatile contact damage");
            var stale=CopyIntent(consume,Guid.NewGuid(),0);
            Input(PacketId.InventoryUse,Use(stale));var rejected=await Wait<InventoryResult>(r=>r.OperationId==stale.OperationId);
            Ensure(!rejected.Accepted&&rejected.Status=="Rejected"&&rejected.Code=="inventory_revision_conflict","old revision accepted");
            full=await Wait<InventoryFull>(f=>f.ServerTick>=rejected.ServerTick&&f.Revision==2);Ensure(full.Items.Single(i=>i.InstanceId==potion).Quantity==2,"rejection full absent");
            var expired=await Wait<InventoryDelta>(d=>d.Removes.Contains(cape));
            Ensure(expired.ToRevision==3&&expired.Stats.MaxHp==50&&expired.Stats.Hp==Math.Min(50,hit.TargetHp),"expiry healed contact or failed to clamp maxHP");
            var dropIntent=new InventoryIntent{OperationId=Guid.NewGuid(),ExpectedRevision=3,Action=(int)InventoryAction.DropItem,InstanceId=potion,Quantity=1};
            Input(PacketId.InventoryUse,Use(dropIntent));var dropped=await Wait<InventoryResult>(r=>r.OperationId==dropIntent.OperationId);
            Ensure(dropped.Accepted,"drop rejected");_=await Wait<CombatFull>(c=>c.ServerTick>=dropped.ServerTick&&c.Drops.Any(d=>d.DropId==dropIntent.OperationId));
            Guid pickupId=Guid.NewGuid();
            DropPickup Pickup(Guid id)=>new(){OperationId=pickupId,DropId=id,MapId=mapId,BaselineId=baseline,SessionGeneration=12,OwnerEpoch=epoch};
            await using(var pickupLock=await sessions.OpenAsync(timeout.Token))
            {
                await using var hold=pickupLock.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync(timeout.Token);
                try
                {
                    Input(PacketId.DropPickup,Pickup(dropIntent.OperationId));Input(PacketId.DropPickup,Pickup(dropIntent.OperationId));
                    Input(PacketId.DropPickup,Pickup(Guid.NewGuid()));
                    var pendingPickup=await Wait<PickupResult>(r=>r.OperationId==pickupId&&r.Status=="Pending");
                    var conflictPickup=await Wait<PickupResult>(r=>r.OperationId==pickupId&&r.Status=="Rejected");
                    Ensure(!pendingPickup.Accepted&&!conflictPickup.Accepted&&conflictPickup.Code=="pickup_query_conflict","inflight pickup duplicate/conflict status wrong");
                }
                finally{await using var release=pickupLock.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync(CancellationToken.None);}
            }
            var picked=await Wait<PickupResult>(r=>r.OperationId==pickupId&&r.Accepted);Ensure(picked.Status=="Committed","own item pickup rejected");
            Input(PacketId.InventoryUse,Use(dropIntent));var replayDrop=await Wait<InventoryResult>(r=>r.OperationId==dropIntent.OperationId&&r.ServerTick>picked.ServerTick);
            var replayDrops=await Wait<CombatFull>(c=>c.ServerTick>=replayDrop.ServerTick);
            Ensure(!replayDrops.Drops.Any(d=>d.DropId==dropIntent.OperationId),"picked drop reappeared after old receipt replay");
            Guid portalId=Guid.NewGuid();Input(PacketId.PortalUse,new PortalUse{IntentId=portalId,PortalId="west",MapId=mapId,BaselineId=baseline,SessionGeneration=12,OwnerEpoch=epoch});
            var portal=await Wait<PortalResult>(r=>r.IntentId==portalId);Ensure(portal.Accepted,"portal rejected");mapId=portal.MapId;baseline=portal.BaselineId;
            Input(PacketId.InventoryUse,Use(dropIntent));replayDrop=await Wait<InventoryResult>(r=>r.OperationId==dropIntent.OperationId&&r.MapId==mapId);
            replayDrops=await Wait<CombatFull>(c=>c.ServerTick>=replayDrop.ServerTick&&c.MapId==mapId);
            Ensure(!replayDrops.Drops.Any(d=>d.DropId==dropIntent.OperationId),"old receipt published a drop in the destination map");
            var unknown=CopyIntent(consume,Guid.NewGuid(),5);
            Input(PacketId.InventoryQuery,Query(unknown));var missing=await Wait<InventoryResult>(r=>r.OperationId==unknown.OperationId);
            Ensure(missing.Status=="NotFound"&&!missing.Accepted,"unknown query status "+missing.Status+" code "+missing.Code);
            Input(PacketId.InventoryUse,Use(unknown,epoch+1));Input(PacketId.Ping,new Ping{Label="stale owner boundary"});_=await Wait<Pong>(p=>p.Label=="stale owner boundary");
            Guid diagnosticSession=Guid.NewGuid();
            void Diagnostic<T>(PacketId id,uint number,T body)=>Ensure(runtime.TryEnqueue(new(peer,new NodeEnvelope {SessionId=diagnosticSession,
                GatewayId=gateway,SessionGeneration=1,Packet=PacketCodec.Encode(id,number,0,body)})),"diagnostic input full");
            Diagnostic(PacketId.Hello,1,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});_=await Wait<HelloResult>();
            await using(var locked=await sessions.OpenAsync(timeout.Token))
            {
                await using var hold=locked.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync(timeout.Token);
                try
                {
                    Input(PacketId.InventoryUse,Use(unknown));Input(PacketId.Ping,new Ping{Label="inventory write pending"});_=await Wait<Pong>(p=>p.Label=="inventory write pending");
                    Input(PacketId.InventoryQuery,Query(unknown));var inflight=await Wait<InventoryResult>(r=>r.OperationId==unknown.OperationId&&r.Status=="Pending");
                    Ensure(!inflight.Accepted,"pending query claimed committed");
                    Guid busyPortal=Guid.NewGuid();Input(PacketId.PortalUse,new PortalUse{IntentId=busyPortal,PortalId="east",MapId=mapId,BaselineId=baseline,SessionGeneration=12,OwnerEpoch=epoch});
                    var portalBusy=await Wait<PortalResult>(r=>r.IntentId==busyPortal);Ensure(!portalBusy.Accepted&&portalBusy.Code=="AssetBusy","asset pending portal silently discarded");
                    Input(PacketId.LeaveWorld,new LeaveWorld());Diagnostic(PacketId.Ping,2,new Ping{Label="leave cutoff observed"});_=await Wait<Pong>(p=>p.Label=="leave cutoff observed");
                }
                finally {await using var release=locked.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync(CancellationToken.None);}
            }
            Ensure((await Wait<LeaveResult>()).Saved,"leave");
            var saved=await repository.LoadAssetCharacterAsync(character.CharacterId);Ensure(saved.Inventory.Revision==6&&saved.Inventory.Items.Single(i=>i.InstanceId==potion).Quantity==1,"stale owner wrote or pending leave lost committed inventory");
            Ensure(runtime.Status.FatalError is null,"frame fatal");
            Console.WriteLine("Runtime inventory PASS: 초기 장비/effective, Full/Delta revision, 응답 유실 조회, 과거 revision 거절/full, 접촉 후 재조회 회복 금지, 장비 만료/clamp, stale owner, 실제 SQL 지연 중 Pending 조회/leave와 확정 후 저장 복구다.");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
