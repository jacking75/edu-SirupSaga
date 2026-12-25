using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class DelayedLeaveChecks
{
    public static async Task RunAsync()
    {
        string file = Path.GetFullPath("artifacts/runtime-checks/late-leave-" + Guid.NewGuid().ToString("N") + ".sqlite");
        string connection = "Data Source=" + file;
        var repository = new GameRepository(PersistenceSetup.Create(new DbOptions { ConnectionString = connection }), ItemRules.Load(Path.GetFullPath("content/rules/items.json")), ContentCatalog.Load(Path.GetFullPath("content")).Abilities);
        await repository.MigrateAsync();
        string suffix = Guid.NewGuid().ToString("N")[..12], password = Guid.NewGuid().ToString("N");
        var account = await repository.RegisterAsync("leave" + suffix, password, true);
        _ = await repository.LoginAsync(account.Username, password);
        var character = await repository.CreateCharacterAsync(account.AccountId, "leave" + suffix, 1, new Appearance());
        var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
        var admission = await repository.ConsumeTicketAsync(ticket.Ticket, 1);
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().Build(), NullLogger<FrameRuntime>.Instance, repository);
        using var stop = new CancellationTokenSource(); var peer = new NodePeer { Stop = stop };
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(12));
        await using var outbound = peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        Guid active = Guid.NewGuid(), diagnostic = Guid.NewGuid(), gateway = Guid.NewGuid();
        NodeEnvelope Envelope(Guid id, byte[] packet) => new() { SessionId = id, GatewayId = gateway, SessionGeneration = 1, Packet = packet };
        void Input(NodeEnvelope envelope) { if (!runtime.TryEnqueue(new(peer, envelope))) throw new InvalidOperationException("delayed leave input full"); }
        async Task<T> Wait<T>(Guid id) where T : class
        {
            while (await outbound.MoveNextAsync())
            {
                if (outbound.Current.Packet.Length == 0) throw new InvalidOperationException("heartbeat leave socket closed");
                var packet = PacketCodec.Decode(outbound.Current.Packet);
                if (outbound.Current.SessionId == id && packet.Body is T typed) return typed;
            }
            throw new InvalidOperationException("heartbeat leave response absent");
        }
        byte[] HelloPacket() => PacketCodec.Encode(PacketId.Hello, 1, 1, new Hello { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Preview().ContentHash });
        await using var blocker = new SqliteConnection(connection); bool locked = false;
        async Task Sql(string sql) { await using var command = blocker.CreateCommand(); command.CommandText = sql; await command.ExecuteNonQueryAsync(); }
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            Input(Envelope(active, HelloPacket())); _ = await Wait<HelloResult>(active);
            Input(Envelope(diagnostic, HelloPacket())); _ = await Wait<HelloResult>(diagnostic);
            var auth = Envelope(active, PacketCodec.Encode(PacketId.Authenticate, 2, 2, new Authenticate()));
            auth.AdmissionId = Guid.Parse(admission.AdmissionId); auth.CharacterId = Guid.Parse(admission.CharacterId); auth.WorldId = 1; auth.ChannelId = 1;
            Input(auth);
            if (!(await Wait<AuthResult>(active)).Accepted) throw new InvalidOperationException("delayed leave auth failed");
            await blocker.OpenAsync(); await Sql("BEGIN IMMEDIATE"); locked = true;
            // The real owner heartbeat starts after 2 seconds and waits for the
            // database writer, while the frame continues to process input.
            await Task.Delay(2300);
            Input(Envelope(active, PacketCodec.Encode(PacketId.LeaveWorld, 3, 3, new LeaveWorld())));
            Input(Envelope(diagnostic, PacketCodec.Encode(PacketId.Ping, 2, 4, new Ping { Label = "leave cutoff barrier" })));
            _ = await Wait<Pong>(diagnostic);
            await Sql("COMMIT"); locked = false;
            if (!(await Wait<LeaveResult>(active)).Saved) throw new InvalidOperationException("leave was lost while heartbeat awaited I/O");
            await using var state = blocker.CreateCommand();
            state.CommandText = "SELECT (SELECT Pending+Active FROM Channels WHERE WorldId=1 AND ChannelId=1), (SELECT COUNT(*) FROM SaveReceipts WHERE CharacterId=$id), (SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=$id AND State='released')";
            state.Parameters.AddWithValue("$id", Guid.Parse(character.CharacterId).ToString("N"));
            await using var reader = await state.ExecuteReaderAsync();
            if (!await reader.ReadAsync() || reader.GetInt64(0) != 0 || reader.GetInt64(1) != 1 || reader.GetInt64(2) != 1)
                throw new InvalidOperationException("heartbeat leave did not save and release admission exactly once");
            Input(Envelope(active, PacketCodec.Encode(PacketId.Ping, 4, 5, new Ping()))); _ = await Wait<Pong>(active);
            Console.WriteLine("Runtime delayed leave PASS: actual SQLite heartbeat writer lock, LeaveWorld during pending heartbeat, saved receipt/admission counters released, diagnostic session restored");
        }
        finally
        {
            if (locked) await Sql("ROLLBACK");
            stop.Cancel(); peer.Outbound.Complete(); using var shutdown = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await runtime.StopAsync(shutdown.Token);
        }
    }
}
