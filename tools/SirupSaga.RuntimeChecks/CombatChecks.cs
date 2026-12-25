using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class CombatChecks
{
    private sealed class Player(CharacterView character, ConsumedTicket admission)
    {
        public readonly CharacterView Character = character;
        public readonly ConsumedTicket Admission = admission;
        public readonly Guid Session = Guid.NewGuid();
        public uint Sequence = 1;
        public long Epoch, Baseline;
    }
    public static async Task RunAsync()
    {
        foreach (string mode in new[] { "Single", "Graph", "Retry" }) await RunAsync(mode);
    }
    public static Task RunRetryAsync() => RunAsync("Retry");
    private static async Task RunAsync(string mode)
    {
        var sessions = PersistenceSetup.Create(new DbOptions { ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/runtime-checks/combat-" + Guid.NewGuid().ToString("N") + ".sqlite") });
        var repository = new GameRepository(sessions, ItemRules.Load(Path.GetFullPath("content/rules/items.json")), ContentCatalog.Load(Path.GetFullPath("content")).Abilities); await repository.MigrateAsync();
        async Task<Player> Create(string prefix)
        {
            string suffix = Guid.NewGuid().ToString("N")[..12], password = Guid.NewGuid().ToString("N");
            var account = await repository.RegisterAsync(prefix + suffix, password, true); _ = await repository.LoginAsync(account.Username, password);
            var character = await repository.CreateCharacterAsync(account.AccountId, prefix + suffix, 1, new Appearance());
            await using var setup = await sessions.OpenAsync(CancellationToken.None);
            await using var seed = setup.Connection.CreateCommand(); seed.CommandText = "UPDATE Characters SET Exp=14 WHERE CharacterId=@id";
            var id = seed.CreateParameter(); id.ParameterName = "@id"; id.Value = Guid.Parse(character.CharacterId).ToString("N"); seed.Parameters.Add(id); await seed.ExecuteNonQueryAsync();
            var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
            return new(character, await repository.ConsumeTicketAsync(ticket.Ticket, 1));
        }
        var first = await Create("cf"); var second = await Create("cs");
        Guid dropId = Guid.NewGuid(), seedKill = Guid.NewGuid();
        await using (var setup = await sessions.OpenAsync(CancellationToken.None))
        {
            // Persisted world fixture exercises the real async reload/pickup
            // path without making a probability-dependent test drop appear.
            await using var seed = setup.Connection.CreateCommand();
            seed.CommandText = "INSERT INTO CombatKills VALUES(@kill,@attack,@hash,100100,1,1,100000000,@instance,@now);" +
                "INSERT INTO CombatDrops(DropId,KillRewardId,OwnerCharacterId,WorldId,ChannelId,MapId,InstanceId,ItemId,IsMesos,Quantity,X,Y,OwnerUntil,ExpiresAt) VALUES(@drop,@kill,@owner,1,1,100000000,@instance,0,1,11,0,300,@now,@expiry)";
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var pair in new (string, object)[] { ("@kill", seedKill.ToString("N")), ("@attack", Guid.NewGuid().ToString("N")), ("@hash", new string('0',64)),
                ("@instance", Guid.Empty.ToString("N")), ("@now", now), ("@expiry", now+120000), ("@drop", dropId.ToString("N")), ("@owner", Guid.Parse(first.Character.CharacterId).ToString("N")) })
            { var p = seed.CreateParameter(); p.ParameterName = pair.Item1; p.Value = pair.Item2; seed.Parameters.Add(p); }
            await seed.ExecuteNonQueryAsync();
        }
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?> { ["Frame:Mode"] = mode }).Build(), NullLogger<FrameRuntime>.Instance, repository);
        using var stop = new CancellationTokenSource(); var peer = new NodePeer { Stop=stop }; Guid gateway = Guid.NewGuid();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        await using var outbound = peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        var pending = new List<(Guid Session,object Body)>(); var observed = new List<(Guid Session,object Body)>();
        void Ensure(bool value, string code) { if (!value) throw new InvalidOperationException("combat " + mode + " " + code); }
        void Input<T>(Player player, PacketId id, T body)
        {
            Ensure(runtime.TryEnqueue(new(peer,new NodeEnvelope { SessionId=player.Session,GatewayId=gateway,SessionGeneration=9,
                CharacterId=Guid.Parse(player.Admission.CharacterId),AdmissionId=Guid.Parse(player.Admission.AdmissionId),WorldId=1,ChannelId=1,
                Packet=PacketCodec.Encode(id,player.Sequence++,0,body) })), "input full");
        }
        async Task<T> Wait<T>(Player player, Func<T,bool>? predicate=null) where T:class
        {
            while (true)
            {
                int i=pending.FindIndex(p=>p.Session==player.Session && p.Body is T typed && (predicate?.Invoke(typed)??true));
                if(i>=0) { var result=(T)pending[i].Body; pending.RemoveAt(i); return result; }
                Ensure(await outbound.MoveNextAsync(), "outbound ended"); var envelope=outbound.Current;
                if(mode=="Retry" && envelope.SessionId==second.Session && envelope.Packet.Length==0) continue;
                Ensure(envelope.Packet.Length>0,"socket unexpectedly closed"); foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(envelope.Packet).Body)) { observed.Add((envelope.SessionId,body)); pending.Add((envelope.SessionId,body)); }
            }
        }
        async Task Join(Player player)
        {
            Input(player,PacketId.Hello,new Hello { ProtocolHash=ProtocolContract.Hash,ContentHash=content.Preview().ContentHash }); _=await Wait<HelloResult>(player);
            Input(player,PacketId.Authenticate,new Authenticate()); var auth=await Wait<AuthResult>(player); Ensure(auth.Accepted,"auth rejected"); player.Epoch=auth.OwnerEpoch;
            var full=await Wait<CombatFull>(player); player.Baseline=full.BaselineId;
            Ensure(observed.Any(p=>p.Session==player.Session && p.Body is SnapshotChunk) && full.Stats.Strength==12 && full.Stats.Exp==14,"initial stats before baseline");
        }
        async Task Position(Player player,int x,int y=300)
        {
            Ensure(runtime.TryEnqueueWorldPosition(new(player.Session,9,player.Epoch,100000000,x,y)),"owner position full");
            _=await Wait<MoveAck>(player,a=>a.State.X==x*256 && a.State.Y==y*256);
        }
        DropPickup Pickup(Guid operation) => new() {OperationId=operation,DropId=dropId,MapId=100000000,BaselineId=first.Baseline,SessionGeneration=9,OwnerEpoch=first.Epoch};
        long attackSequenceA=0,attackSequenceB=0;
        AttackUse Attack(Player player,ActorView mob) => new() {AttackId=Guid.NewGuid(),AttackSequence=ReferenceEquals(player,first)?++attackSequenceA:++attackSequenceB,
            TargetSlot=mob.Slot,TargetGeneration=mob.Generation,Direction=1,Kind=0,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=9,OwnerEpoch=player.Epoch};
        try
        {
            await runtime.StartAsync(CancellationToken.None); await Join(first); await Join(second);
            _=await Wait<CombatFull>(first,f=>f.Drops.Any(d=>d.DropId==dropId));
            Guid pickupId=Guid.NewGuid(); Input(first,PacketId.DropPickup,Pickup(pickupId));
            var pickup=await Wait<PickupResult>(first,r=>r.OperationId==pickupId); Ensure(pickup.Accepted,"durable drop pickup rejected");
            var picked=await Wait<CombatFull>(first,f=>f.ServerTick>=pickup.ServerTick && f.Stats.Mesos==11);
            Ensure(picked.Stats.StatsRevision==1 && !picked.Drops.Any(d=>d.DropId==dropId),"pickup duplicated or drop resurrected");
            var originalMob=observed.Where(p=>p.Session==first.Session).Select(p=>p.Body).OfType<SnapshotChunk>().SelectMany(c=>c.Actors).First(a=>a.Kind==3);
            await Position(first,originalMob.X-10);
            var contact=await Wait<AttackResult>(first,r=>r.Kind==2);
            Ensure(contact.SourceSlot==originalMob.Slot && contact.TargetHp<50,"contact target/handle wrong");
            await Position(first,0);
            Input(first,PacketId.DropPickup,Pickup(pickupId)); var replay=await Wait<PickupResult>(first,r=>r.OperationId==pickupId && r.ServerTick>pickup.ServerTick);
            var replayFull=await Wait<CombatFull>(first,f=>f.ServerTick>=replay.ServerTick);
            Ensure(replay.Accepted && replayFull.Stats.Hp==contact.TargetHp && replayFull.Stats.Mesos==11 && replayFull.Stats.StatsRevision==1,"old pickup receipt healed contact damage");
            Input(first,PacketId.PickupQuery,new PickupQuery{OperationId=pickupId,DropId=dropId,MapId=100000000,BaselineId=first.Baseline,SessionGeneration=9,OwnerEpoch=first.Epoch});
            var pickupKnown=await Wait<PickupResult>(first,r=>r.OperationId==pickupId&&r.ServerTick>replay.ServerTick&&r.Status=="Committed");
            var pickupInventory=await Wait<InventoryFull>(first,f=>f.ServerTick>=pickupKnown.ServerTick);
            Ensure(pickupKnown.Accepted&&pickupInventory.Stats.Hp==contact.TargetHp,"pickup unknown-commit query healed contact damage");
            Guid missingPickup=Guid.NewGuid();
            Input(first,PacketId.PickupQuery,new PickupQuery{OperationId=missingPickup,DropId=dropId,MapId=100000000,BaselineId=first.Baseline,SessionGeneration=9,OwnerEpoch=first.Epoch});
            var pickupMissing=await Wait<PickupResult>(first,r=>r.OperationId==missingPickup);
            Ensure(!pickupMissing.Accepted&&pickupMissing.Status=="NotFound","pickup query performed a write or claimed a missing receipt");
            int mobX=observed.Select(p=>p.Body).OfType<ActorDelta>().LastOrDefault(a=>a.Slot==originalMob.Slot && a.Generation==originalMob.Generation)?.X??originalMob.X;
            await Position(first,mobX-50); await Position(second,mobX-50);
            long killedTick=0;
            await using(var locked=await sessions.OpenAsync(timeout.Token))
            {
                await using var hold=locked.Connection.CreateCommand(); hold.CommandText="BEGIN IMMEDIATE"; await hold.ExecuteNonQueryAsync(timeout.Token);
                try
                {
                    AttackResult? death=null;
                    for(int round=0;round<8 && death is null;round++)
                    {
                        var a=Attack(first,originalMob); var b=Attack(second,originalMob);
                        Input(first,PacketId.AttackUse,a); Input(second,PacketId.AttackUse,b);
                        var ar=await Wait<AttackResult>(first,r=>r.AttackId==a.AttackId); var br=await Wait<AttackResult>(second,r=>r.AttackId==b.AttackId);
                        death=ar.Killed?ar:br.Killed?br:null;
                        if(death is null) _=await Wait<CombatFull>(second,f=>f.ServerTick>=Math.Max(ar.ServerTick,br.ServerTick)+11);
                    }
                    Ensure(death is not null,"two contributors never killed mob");
                    killedTick=death!.ServerTick;
                    if(mode=="Graph")
                        Ensure(runtime.TryEnqueue(new(peer,new NodeEnvelope { SessionId=first.Session,GatewayId=gateway,SessionGeneration=9,Packet=[] })),"B→0 socket close full");
                    var frozen=await Wait<CombatFull>(second,f=>f.ServerTick>=death!.ServerTick+3);
                    Ensure(frozen.Stats.Level==1 && frozen.Stats.StatsRevision==0,"reward escaped held SQL transaction");
                    if(mode=="Single") Input(first,PacketId.LeaveWorld,new LeaveWorld());
                    Guid pingId=Guid.NewGuid(); Input(second,PacketId.Ping,new Ping {OperationId=pingId,Label="보상 지연"});
                    _=await Wait<Pong>(second,p=>p.OperationId==pingId);
                    if(mode=="Retry")
                    {
                        await using var revoke=locked.Connection.CreateCommand(); revoke.CommandText="UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@id";
                        var id=revoke.CreateParameter(); id.ParameterName="@id";id.Value=Guid.Parse(second.Character.CharacterId).ToString("N");revoke.Parameters.Add(id);
                        await revoke.ExecuteNonQueryAsync(timeout.Token);
                    }
                }
                finally {await using var release=locked.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync(CancellationToken.None);}
            }
            if(mode=="Retry")
            {
                // The first reward transaction loses one participant's lease,
                // clears its asset attempt, then waits three seconds to retry.
                // A valid contributor leaving in that interval must not save
                // and disappear before the unresolved kill can be re-reserved.
                _=await Wait<CombatFull>(first,f=>f.ServerTick>=killedTick+15);
                Input(first,PacketId.LeaveWorld,new LeaveWorld()); Ensure((await Wait<LeaveResult>(first)).Saved,"retry final save failed");
                var retrySaved=await repository.LoadCombatCharacterAsync(first.Character.CharacterId);
                var lostSaved=await repository.LoadCombatCharacterAsync(second.Character.CharacterId);
                Ensure(retrySaved.Stats.Level==2 && retrySaved.Stats.Ap==5 && retrySaved.State.Mesos==11 && lostSaved.Stats.Level==1,
                    "valid closing contributor disappeared during lease_lost reward retry");
                Console.WriteLine("Runtime combat Retry PASS: 참가자 lease_lost 뒤 구 asset 해제/3초 재평가 중 유효 참가자 leave의 보상을 확정한 뒤 저장한다.");
                return;
            }
            var rewarded=await Wait<CombatFull>(second,f=>f.Reason=="kill" && f.Stats.Level==2);
            if(mode=="Single") Ensure((await Wait<LeaveResult>(first)).Saved,"closing contributor final save failed");
            CombatCharacter firstSaved;
            do { firstSaved=await repository.LoadCombatCharacterAsync(first.Character.CharacterId); if(firstSaved.Stats.Level!=2) await Task.Delay(10,timeout.Token); }
            while(firstSaved.Stats.Level!=2);
            Ensure(firstSaved.Stats.Level==2 && firstSaved.State.Mesos==11 && firstSaved.Stats.Ap==5 && firstSaved.StatsRevision==2 && rewarded.Stats.Ap==5,"initiator close lost participant reward");
            await Position(second,0);
            var respawn=await Wait<ActorSpawn>(second,s=>s.Actor.Kind==3 && s.Actor.Generation>originalMob.Generation);
            var stale=Attack(second,originalMob); Input(second,PacketId.AttackUse,stale);
            var rejected=await Wait<AttackResult>(second,r=>r.AttackId==stale.AttackId); Ensure(!rejected.Accepted && rejected.Code=="StaleTarget","old generation damaged respawn");
            await Position(second,respawn.Actor.X-10);
            var deadFull=await Wait<CombatFull>(second,f=>f.Reason=="death" && f.Stats.Hp==0);
            Ensure(deadFull.Stats.StatsRevision==2,"death durable revision missing");
            Guid reviveId=Guid.NewGuid(); Input(second,PacketId.ReviveUse,new ReviveUse {IntentId=reviveId,MapId=100000000,BaselineId=second.Baseline,SessionGeneration=9,OwnerEpoch=second.Epoch});
            var revive=await Wait<ReviveResult>(second,r=>r.IntentId==reviveId);
            var installed=observed.Where(p=>p.Session==second.Session).Select(p=>p.Body).OfType<MapEnter>().Last();
            Ensure(revive.Accepted && revive.BaselineId>second.Baseline && installed.BaselineId==revive.BaselineId &&
                observed.Where(p=>p.Session==second.Session).Select(p=>p.Body).OfType<SnapshotChunk>().Count(c=>c.SnapshotId==installed.SnapshotId)==installed.ChunkCount,"revive preceded full target baseline");
            var alive=await Wait<CombatFull>(second,f=>f.OperationId==reviveId && f.Reason=="revive");
            Ensure(alive.Stats.Hp==50 && alive.Stats.StatsRevision==3,"revive full mismatched durable HP/revision");
            Input(second,PacketId.LeaveWorld,new LeaveWorld()); Ensure((await Wait<LeaveResult>(second)).Saved,"second final save failed");
            Ensure(runtime.Status.FatalError is null,"frame fatal");
            Console.WriteLine($"Runtime combat {mode} PASS: 실제 두 기여자·지연 SQL 중 {(mode=="Single"?"LeaveWorld":"B→0 socket close")}·독립 matching 보상·pickup receipt 회복 금지·respawn generation·사망 영속·부활 baseline 순서다.");
        }
        finally { await runtime.StopAsync(CancellationToken.None); }
    }
}
