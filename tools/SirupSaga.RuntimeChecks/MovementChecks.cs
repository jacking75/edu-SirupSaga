using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Physics;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class MovementChecks
{
    public static async Task RunAsync()
    {
        var repository = new GameRepository(PersistenceSetup.Create(new DbOptions
        { ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/runtime-checks/movement-" + Guid.NewGuid().ToString("N") + ".sqlite") }), ItemRules.Load(Path.GetFullPath("content/rules/items.json")), ContentCatalog.Load(Path.GetFullPath("content")).Abilities);
        await repository.MigrateAsync();
        string suffix = Guid.NewGuid().ToString("N")[..12], password = Guid.NewGuid().ToString("N");
        var account = await repository.RegisterAsync("mv" + suffix, password, true);
        _ = await repository.LoginAsync(account.Username, password);
        var character = await repository.CreateCharacterAsync(account.AccountId, "mv" + suffix, 1, new Appearance());
        var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
        var admission = await repository.ConsumeTicketAsync(ticket.Ticket, 1);
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().Build(), NullLogger<FrameRuntime>.Instance, repository);
        using var stop = new CancellationTokenSource(); var peer = new NodePeer { Stop = stop };
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        await using var outbound = peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        Guid session = Guid.NewGuid(), gateway = Guid.NewGuid(); uint sequence = 1; long epoch = 0;
        var observed = new List<object>();
        void Input<T>(PacketId id, T body)
        {
            var envelope = new NodeEnvelope { SessionId = session, GatewayId = gateway, SessionGeneration = 7,
                CharacterId = Guid.Parse(admission.CharacterId), AdmissionId = Guid.Parse(admission.AdmissionId), WorldId = 1, ChannelId = 1,
                Packet = PacketCodec.Encode(id, sequence++, 0, body) };
            if (!runtime.TryEnqueue(new(peer, envelope))) throw new InvalidOperationException("movement input full");
        }
        async Task<T> Wait<T>(Func<T, bool>? predicate = null) where T : class
        {
            while (await outbound.MoveNextAsync())
            {
                if (outbound.Current.Packet.Length == 0) throw new InvalidOperationException("movement socket closed");
                var body = PacketCodec.Decode(outbound.Current.Packet).Body; observed.Add(body);
                if (body is T typed && (predicate?.Invoke(typed) ?? true)) return typed;
            }
            throw new InvalidOperationException("movement response absent");
        }
        MoveInput Move(long input, long tick, long baseline, int horizontal = 0) => new()
        { InputSequence = input, ClientTick = tick, SessionGeneration = 7, OwnerEpoch = epoch, MapId = 100000000, BaselineId = baseline, Horizontal = horizontal };
        PortalUse Portal(Guid intent, string portal, int map, long baseline) => new()
        { IntentId = intent, PortalId = portal, MapId = map, BaselineId = baseline, SessionGeneration = 7, OwnerEpoch = epoch };
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            Input(PacketId.Hello, new Hello { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Preview().ContentHash }); _ = await Wait<HelloResult>();
            Input(PacketId.Authenticate, new Authenticate()); var auth = await Wait<AuthResult>(); epoch = auth.OwnerEpoch;
            var initial = await Wait<MoveAck>();
            if (initial.LastAcceptedInput != 0 || initial.PhysicsVersion != PhysicsEngine.Version || initial.ContentHash != content.Preview().ContentHash ||
                !observed.OfType<SnapshotChunk>().Any() || initial.State.Y != 300 * 256)
                throw new InvalidOperationException("initial full physics arrived before snapshot or differs from content/version");
            Input(PacketId.MoveInput, Move(1, 0, initial.BaselineId, 1));
            var walking = await Wait<MoveAck>(a => a.LastAcceptedInput == 1);
            if (walking.State.X <= initial.State.X || walking.State.Vx <= 0) throw new InvalidOperationException("real input failed to move actor in B/C");
            if(walking.InputOrigin is not{} inputOrigin || inputOrigin.ClientTick!=0 || inputOrigin.ServerTick>walking.ServerTick)
                throw new InvalidOperationException("actual movement ACK omitted its accepted input origin");
            long origin = inputOrigin.ServerTick;
            var loss = await Wait<MoveAck>(a => a.ServerTick >= origin + 6);
            if (loss.LastAcceptedInput != 1 || loss.State.Vx != 0 || loss.State.X > walking.State.X + 4 * 150 * 256 * 50 / 1000)
                throw new InvalidOperationException("lost input kept held movement beyond its four tick deadline");
            var self = observed.OfType<MapEnter>().Single();
            var deltas = observed.OfType<ActorDelta>().Concat(observed.OfType<ActorDeltaBatch>().SelectMany(batch => batch.Deltas));
            if (!deltas.Any(d => d.Slot == self.SelfSlot && d.Generation == self.SelfGeneration && d.X >= 12) ||
                runtime.Status.FatalError is not null)
                throw new InvalidOperationException("actual movement failed across the map section boundary at x=12");
            var staleEpoch = Move(2, 0, initial.BaselineId, -1); staleEpoch.OwnerEpoch++; Input(PacketId.MoveInput, staleEpoch);
            var staleGeneration = Move(2, 0, initial.BaselineId, -1); staleGeneration.SessionGeneration--; Input(PacketId.MoveInput, staleGeneration);
            Input(PacketId.MoveInput, Move(2, 1000, initial.BaselineId, -1));
            Input(PacketId.MoveInput, Move(1, 0, initial.BaselineId, -1));
            Input(PacketId.MoveInput, Move(2, 0, initial.BaselineId + 1, -1));
            Input(PacketId.Ping, new Ping()); var barrier = await Wait<Pong>();
            var rejected = await Wait<MoveAck>(a => a.ServerTick >= barrier.ServerTick);
            if (rejected.LastAcceptedInput != 1 || rejected.State.Vx < 0) throw new InvalidOperationException("stale/duplicate/future/baseline input applied");
            long clientTick = Math.Max(0, rejected.ServerTick - origin);
            Input(PacketId.MoveInput, Move(2, clientTick, initial.BaselineId));
            var stopped = await Wait<MoveAck>(a => a.LastAcceptedInput == 2);
            if (stopped.State.Vx != 0) throw new InvalidOperationException("neutral input did not clear held movement");
            Input(PacketId.BaselineRequest, new BaselineRequest { BaselineId = initial.BaselineId });
            var rebased = await Wait<MoveAck>(a => a.BaselineId > initial.BaselineId);
            if(rebased.LastAcceptedInput!=2 || rebased.InputOrigin?.ClientTick!=inputOrigin.ClientTick || rebased.InputOrigin.ServerTick!=inputOrigin.ServerTick)
                throw new InvalidOperationException("baseline recovery reset its actual input origin or last accepted sequence");
            Input(PacketId.MoveInput,Move(3,rebased.ServerTick-origin,initial.BaselineId,-1));
            Input(PacketId.Ping,new Ping());var oldBaselineBarrier=await Wait<Pong>();
            var oldBaselineRejected=await Wait<MoveAck>(a=>a.ServerTick>=oldBaselineBarrier.ServerTick);
            if(oldBaselineRejected.LastAcceptedInput!=2 || oldBaselineRejected.State.Vx!=0)
                throw new InvalidOperationException("queued old baseline input survived a new baseline");
            Input(PacketId.MoveInput,Move(3,oldBaselineRejected.ServerTick-origin,rebased.BaselineId));
            stopped=await Wait<MoveAck>(a=>a.LastAcceptedInput==3);
            initial.BaselineId=rebased.BaselineId;
            Guid farIntent = Guid.NewGuid(); Input(PacketId.PortalUse, Portal(farIntent, "west", 100000000, initial.BaselineId));
            var far = await Wait<PortalResult>(r => r.IntentId == farIntent);
            if (far.Accepted || far.MapId != 100000000 || far.Code != "PortalTooFar") throw new InvalidOperationException("remote portal bypassed distance");
            if (!runtime.TryEnqueueWorldPosition(new(session, 7, epoch, 100000000, -400, 300))) throw new InvalidOperationException("portal owner boundary full");
            _ = await Wait<MoveAck>(a => a.State.X == -400 * 256);
            // 같은 Admin cutoff에 원래 ID 재전송과 경쟁 intent를 보낸다. SQL 확정은
            // 다음 frame일 수 있으므로 경쟁 거절이 먼저 도착해도 기존 buffer에서 확인한다.
            while (FrameRuntime.CurrentPhase != LogicPhase.Idle) await Task.Delay(1);
            Guid intent = Guid.NewGuid(), busyIntent = Guid.NewGuid();
            Input(PacketId.PortalUse, Portal(intent, "west", 100000000, initial.BaselineId));
            Input(PacketId.PortalUse, Portal(intent, "west", 100000000, initial.BaselineId));
            Input(PacketId.PortalUse, Portal(busyIntent, "west", 100000000, initial.BaselineId));
            var transferred = await Wait<PortalResult>(r => r.IntentId == intent);
            if (!transferred.Accepted || transferred.MapId != 100000001 || transferred.BaselineId <= initial.BaselineId)
                throw new InvalidOperationException("local portal failed to publish new map baseline");
            var map = observed.OfType<MapEnter>().Last();
            if (map.BaselineId != transferred.BaselineId || observed.OfType<SnapshotChunk>().Count(c => c.SnapshotId == map.SnapshotId) != map.ChunkCount)
                throw new InvalidOperationException("portal result preceded complete target snapshot");
            var busy = observed.OfType<PortalResult>().LastOrDefault(r=>r.IntentId==busyIntent)
                ??await Wait<PortalResult>(r => r.IntentId == busyIntent);
            if (busy.Accepted || busy.Code != "PortalBusy") throw new InvalidOperationException("busy portal result overwrote the accepted operation");
            var target = await Wait<MoveAck>(a => a.BaselineId == transferred.BaselineId);
            if (target.State.JumpHeld || target.State.DropHeld || target.State.Vx != 0 || target.State.ClimbingId is not null)
                throw new InvalidOperationException("portal carried source held state into target");
            Input(PacketId.PortalUse, Portal(intent, "west", 100000000, initial.BaselineId));
            var replay = await Wait<PortalResult>(r => r.IntentId == intent);
            if (!replay.Accepted || replay.BaselineId != transferred.BaselineId || replay.MapId != transferred.MapId)
                throw new InvalidOperationException($"lost portal result retry: accepted={replay.Accepted} code={replay.Code} map={replay.MapId}/{transferred.MapId} baseline={replay.BaselineId}/{transferred.BaselineId}");
            Input(PacketId.PortalUse, Portal(intent, "east", target.MapId, target.BaselineId));
            var conflict = await Wait<PortalResult>(r => r.IntentId == intent && !r.Accepted);
            if (conflict.Code != "PortalIntentConflict" || conflict.MapId != target.MapId) throw new InvalidOperationException("portal id conflict mutated map");
            Guid returnIntent = Guid.NewGuid(); Input(PacketId.PortalUse, Portal(returnIntent, "east", target.MapId, target.BaselineId));
            var returned = await Wait<PortalResult>(r => r.IntentId == returnIntent);
            if (!returned.Accepted || returned.MapId != 100000000 || returned.BaselineId <= target.BaselineId)
                throw new InvalidOperationException("portal roundtrip did not restore original map with a new baseline");
            _ = await Wait<MoveAck>(a => a.BaselineId == returned.BaselineId);
            Input(PacketId.MoveInput, Move(4, 0, returned.BaselineId, 1));
            _ = await Wait<MoveAck>(a => a.LastAcceptedInput == 4);
            Input(PacketId.MoveInput, Move(5, 1, returned.BaselineId));
            var savedPosition = await Wait<MoveAck>(a => a.LastAcceptedInput == 5);
            if (savedPosition.State.X % 256 == 0) throw new InvalidOperationException("fixed save regression needs a fractional pixel position");
            Input(PacketId.LeaveWorld, new LeaveWorld());
            if (!(await Wait<LeaveResult>()).Saved) throw new InvalidOperationException("movement leave failed to save");
            var renewedTicket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
            admission = await repository.ConsumeTicketAsync(renewedTicket.Ticket, 1);
            Input(PacketId.Authenticate, new Authenticate());
            var renewed = await Wait<AuthResult>(); epoch = renewed.OwnerEpoch;
            var loaded = await Wait<MoveAck>(a => a.OwnerEpoch == epoch);
            if (!renewed.Accepted || loaded.MapId != 100000000 || loaded.State.X != savedPosition.State.X || loaded.State.Y != savedPosition.State.Y)
                throw new InvalidOperationException("Leave/reload rounded fixed position or lost saved map");
            if (runtime.Status.FatalError is not null) throw new InvalidOperationException("movement graph failed");
            Console.WriteLine("Runtime movement PASS: actual B/C section crossing, full fixed/version state, lost input neutral, owner/generation/baseline/future/duplicate rejection, portal distance/order/roundtrip/retry/conflict, Leave/reload fractional fixed position");
        }
        finally
        {
            stop.Cancel(); peer.Outbound.Complete(); using var shutdown = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await runtime.StopAsync(shutdown.Token);
        }
    }
}
