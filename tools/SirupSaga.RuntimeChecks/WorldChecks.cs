using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class WorldChecks
{
    private sealed class Player(Guid session)
    {
        public Guid Session = session;
        public Guid Character, Admission;
        public long Epoch;
        public uint Sequence = 1;
        public int Slot, Generation;
        public long Baseline;
        public int Channel = 1;
        public int VisiblePlayers;
    }
    public static async Task RunAsync()
    {
        var repository = new GameRepository(PersistenceSetup.Create(new DbOptions
        { ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/runtime-checks/world-" + Guid.NewGuid().ToString("N") + ".sqlite") }), ItemRules.Load(Path.GetFullPath("content/rules/items.json")), ContentCatalog.Load(Path.GetFullPath("content")).Abilities);
        await repository.MigrateAsync();
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        { ["Projection:ChunkActors"] = "2" }).Build(), NullLogger<FrameRuntime>.Instance, repository);
        using var stop = new CancellationTokenSource();
        var peer = new NodePeer { Stop = stop };
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
        await using var outbound = peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        Guid gateway = Guid.NewGuid();
        var pending = new List<(NodeEnvelope Envelope, object Body)>();
        async Task<T> Wait<T>(Player player, Func<T, bool>? predicate = null) where T : class
        {
            while (true)
            {
                int index = pending.FindIndex(p => p.Envelope.SessionId == player.Session && p.Body is T typed && (predicate?.Invoke(typed) ?? true));
                if (index >= 0) { var result = (T)pending[index].Body; pending.RemoveAt(index); return result; }
                if (!await outbound.MoveNextAsync()) throw new InvalidOperationException("world outbound ended");
                var envelope = outbound.Current;
                if (envelope.Packet.Length == 0) throw new InvalidOperationException("world socket closed unexpectedly");
                var decoded = PacketCodec.Decode(envelope.Packet);
                if ((ushort)decoded.Header.PacketId >= 10 &&
                    (envelope.CharacterId == Guid.Empty || envelope.AdmissionId == Guid.Empty || envelope.CharacterOwnerEpoch < 1 || envelope.WorldId != 1 || envelope.ChannelId < 1))
                    throw new InvalidOperationException("projection lost fenced outbound identity");
                // 서버는 한 프레임에 바뀐 actor가 둘 이상이면 ActorDeltaBatch로 묶어 보낸다. 개별 delta로 풀어 revision chain을 검사한다.
                if (decoded.Body is ActorDeltaBatch batch) foreach (var item in batch.Deltas) pending.Add((envelope, item));
                else pending.Add((envelope, decoded.Body));
            }
        }
        void Input<T>(Player player, PacketId id, T body)
        {
            var envelope = new NodeEnvelope
            { SessionId = player.Session, GatewayId = gateway, SessionGeneration = 10, Packet = PacketCodec.Encode(id, player.Sequence++, 1, body),
                CharacterId = player.Character, AdmissionId = player.Admission, WorldId = 1, ChannelId = player.Channel };
            if (!runtime.TryEnqueue(new(peer, envelope))) throw new InvalidOperationException("world input full");
        }
        async Task<Player> Join(string prefix, int channel = 1)
        {
            string suffix = Guid.NewGuid().ToString("N")[..12], password = Guid.NewGuid().ToString("N");
            var account = await repository.RegisterAsync(prefix + suffix, password, true);
            _ = await repository.LoginAsync(account.Username, password);
            var character = await repository.CreateCharacterAsync(account.AccountId, prefix + suffix, 1, new Appearance());
            var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, channel);
            var consumed = await repository.ConsumeTicketAsync(ticket.Ticket, channel);
            var player = new Player(Guid.NewGuid()) { Character = Guid.Parse(consumed.CharacterId), Admission = Guid.Parse(consumed.AdmissionId), Channel = channel };
            Input(player, PacketId.Hello, new Hello { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Preview().ContentHash });
            if (!(await Wait<HelloResult>(player)).Accepted) throw new InvalidOperationException("world Hello rejected");
            Input(player, PacketId.Authenticate, new Authenticate());
            var auth = await Wait<AuthResult>(player);
            if (!auth.Accepted) throw new InvalidOperationException("world auth rejected: " + auth.Code);
            player.Epoch = auth.OwnerEpoch;
            var map = await Wait<MapEnter>(player);
            player.Slot = map.SelfSlot; player.Generation = map.SelfGeneration; player.Baseline = map.BaselineId;
            var actors = new List<ActorView>();
            for (int i = 0; i < map.ChunkCount; ++i)
            {
                var chunk = await Wait<SnapshotChunk>(player, c => c.SnapshotId == map.SnapshotId && c.ChunkIndex == i);
                if (chunk.BaselineId != map.BaselineId || chunk.ContentHash != content.Preview().ContentHash || chunk.ChunkCount != map.ChunkCount)
                    throw new InvalidOperationException("world snapshot metadata mismatch");
                actors.AddRange(chunk.Actors);
            }
            if (map.ChunkCount < 2 || !actors.Any(a => a.Kind == 2) || !actors.Any(a => a.Kind == 3) || !actors.Any(a => a.Slot == player.Slot && a.Generation == player.Generation))
                throw new InvalidOperationException("actual content static actors/player or multiple chunks absent");
            player.VisiblePlayers = actors.Count(a => a.Kind == 1);
            return player;
        }
        void Move(Player player, int map, int x, int y, long? epoch = null)
        {
            if (!runtime.TryEnqueueWorldPosition(new(player.Session, 10, epoch ?? player.Epoch, map, x, y))) throw new InvalidOperationException("world owner boundary full");
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            var first = await Join("wa"); var second = await Join("wb");
            if (second.VisiblePlayers != 2) throw new InvalidOperationException("second snapshot omitted first player");
            _ = await Wait<ActorSpawn>(first, p => p.Actor.Slot == second.Slot && p.Actor.Generation == second.Generation);
            var isolated = await Join("wi", 2);
            if (isolated.VisiblePlayers != 1) throw new InvalidOperationException("map key leaked another channel actors");
            Input(first, PacketId.Ping, new Ping()); _ = await Wait<Pong>(first);
            if (pending.Any(p => p.Envelope.SessionId == first.Session && p.Body is ActorSpawn s && s.Actor.Name.StartsWith("wi", StringComparison.Ordinal)))
                throw new InvalidOperationException("channel actor leaked into first projection");
            Move(second, 100000000, 850, 300);
            if ((await Wait<ActorDespawn>(first, p => p.Slot == second.Slot)).Reason != 1) throw new InvalidOperationException("AOI exit became actor removal");
            Move(second, 100000000, -100, 300);
            var returned = await Wait<ActorSpawn>(first, p => p.Actor.Slot == second.Slot);
            if (returned.Actor.Generation != second.Generation || returned.Actor.X != -100) throw new InvalidOperationException("AOI return reused generation or lost negative coordinate");
            Move(second, 100000000, -200, 300, second.Epoch + 1);
            if (!runtime.TryEnqueueWorldPosition(new(second.Session, 9, second.Epoch, 100000000, -250, 300))) throw new InvalidOperationException("world stale generation input full");
            Move(second, 100000000, -150, 300);
            var delta = await Wait<ActorDelta>(first, p => p.Slot == second.Slot);
            if (delta.X != -150 || delta.FromRevision != returned.Actor.Revision || delta.ToRevision != delta.FromRevision + 1) throw new InvalidOperationException("stale owner/generation moved actor or revision chain broke");
            Input(second, PacketId.LeaveWorld, new LeaveWorld());
            if ((await Wait<ActorDespawn>(first, p => p.Slot == second.Slot)).Reason != 2) throw new InvalidOperationException("leave did not retire generation");
            if (!(await Wait<LeaveResult>(second)).Saved) throw new InvalidOperationException("leave failed");
            var third = await Join("wc");
            if (third.Slot != second.Slot || third.Generation <= second.Generation) throw new InvalidOperationException("freed slot did not advance generation");
            _ = await Wait<ActorSpawn>(first, p => p.Actor.Slot == third.Slot && p.Actor.Generation == third.Generation);
            Move(third, 100000001, 0, 300);
            var changedMap = await Wait<MapEnter>(third, p => p.MapId == 100000001);
            if (changedMap.BaselineId <= third.Baseline) throw new InvalidOperationException("map transfer reused baseline");
            _ = await Wait<ActorDespawn>(first, p => p.Slot == third.Slot && p.Generation == third.Generation && p.Reason == 2);
            Input(third, PacketId.BaselineRequest, new BaselineRequest { BaselineId = 0 });
            var restored = await Wait<MapEnter>(third, p => p.BaselineId > changedMap.BaselineId);
            if (restored.MapId != changedMap.MapId || restored.OwnerEpoch != third.Epoch || restored.SnapshotId == changedMap.SnapshotId)
                throw new InvalidOperationException("baseline restore lost route/fence/snapshot identity");
            for (int i = 0; i < restored.ChunkCount; ++i) _ = await Wait<SnapshotChunk>(third, c => c.SnapshotId == restored.SnapshotId && c.ChunkIndex == i);
            if (runtime.Status.FatalError is not null || runtime.Status.Frames < 5) throw new InvalidOperationException("map DAG stopped");
            Console.WriteLine("Runtime world PASS: actual auth/static actors, multiple chunks, mutual spawn, AOI exit/return, negative position, owner fencing, leave slot generation, independent map baseline and full restore");
        }
        finally
        {
            stop.Cancel(); peer.Outbound.Complete();
            using var shutdown = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await runtime.StopAsync(shutdown.Token);
        }
    }
}
