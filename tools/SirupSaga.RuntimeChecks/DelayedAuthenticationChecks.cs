using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class DelayedAuthenticationChecks
{
    public static async Task RunAsync()
    {
        string database = Path.GetFullPath("artifacts/runtime-checks/late-auth-" + Guid.NewGuid().ToString("N") + ".sqlite");
        var options = new DbOptions { ConnectionString = "Data Source=" + database };
        var repository = new GameRepository(PersistenceSetup.Create(options), ItemRules.Load(Path.GetFullPath("content/rules/items.json")), ContentCatalog.Load(Path.GetFullPath("content")).Abilities);
        await repository.MigrateAsync();
        string suffix = Guid.NewGuid().ToString("N")[..16];
        string password = Guid.NewGuid().ToString("N");
        var account = await repository.RegisterAsync("rt" + suffix, password, true);
        _ = await repository.LoginAsync(account.Username, password);
        var character = await repository.CreateCharacterAsync(account.AccountId, "pc" + suffix, 1, new Appearance());
        var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
        var consumed = await repository.ConsumeTicketAsync(ticket.Ticket, 1);
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().Build(), NullLogger<FrameRuntime>.Instance, repository);
        using var peerStop = new CancellationTokenSource();
        var peer = new NodePeer { Stop = peerStop };
        using var readTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(12));
        await using var outbound = peer.Outbound.ReadAllAsync(readTimeout.Token).GetAsyncEnumerator();
        Guid oldId = Guid.NewGuid(), newId = Guid.NewGuid(), gateway = Guid.NewGuid();
        NodeEnvelope Envelope(Guid id, long generation, byte[] packet) => new()
        { SessionId = id, SessionGeneration = generation, GatewayId = gateway, Packet = packet };
        void Enqueue(NodeEnvelope envelope)
        { if (!runtime.TryEnqueue(new(peer, envelope))) throw new InvalidOperationException("실제 node enqueue가 실패했다."); }
        async Task<DecodedPacket> Next()
        {
            if (!await outbound.MoveNextAsync()) throw new InvalidOperationException("실제 node 응답이 없다.");
            return PacketCodec.Decode(outbound.Current.Packet);
        }
        byte[] HelloPacket() => PacketCodec.Encode(PacketId.Hello, 1, 1, new Hello
        { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Preview().ContentHash });
        await using var blocker = new SqliteConnection(options.ConnectionString);
        bool locked = false;
        async Task Command(string sql)
        {
            await using var command = blocker.CreateCommand(); command.CommandText = sql;
            await command.ExecuteNonQueryAsync();
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            Enqueue(Envelope(oldId, 10, HelloPacket()));
            if ((await Next()).Body is not HelloResult { Accepted: true }) throw new InvalidOperationException("Hello가 실패했다.");
            await blocker.OpenAsync();
            // 실제 SQLite write lock으로 activation commit을 지연시킨다.
            await Command("BEGIN IMMEDIATE"); locked = true;
            var authenticate = Envelope(oldId, 10, PacketCodec.Encode(PacketId.Authenticate, 2, 2, new Authenticate()));
            authenticate.AdmissionId = Guid.Parse(consumed.AdmissionId); authenticate.CharacterId = Guid.Parse(consumed.CharacterId);
            authenticate.WorldId = consumed.WorldId; authenticate.ChannelId = consumed.ChannelId; authenticate.AdmissionExpiresAt = consumed.ExpiresAt;
            Enqueue(authenticate);
            Enqueue(Envelope(oldId, 10, PacketCodec.Encode(PacketId.Ping, 3, 3, new Ping { Label = "I/O 지연 중 프레임 생존" })));
            if ((await Next()).Body is not Pong { Label: "I/O 지연 중 프레임 생존" }) throw new InvalidOperationException("DB write lock이 frame 계산을 막았다.");
            Enqueue(Envelope(oldId, 10, []));
            Enqueue(Envelope(newId, 11, HelloPacket()));
            if ((await Next()).Body is not HelloResult { Accepted: true, SessionGeneration: 11 }) throw new InvalidOperationException("새 generation의 Hello가 실패했다.");
            await Command("COMMIT"); locked = false;
            long deadline = Environment.TickCount64 + 5000;
            while (runtime.Status.Sessions != 1 && Environment.TickCount64 < deadline) await Task.Delay(20);
            if (runtime.Status.Sessions != 1 || runtime.Status.FatalError is not null)
                throw new InvalidOperationException("닫힌 세션의 지연 activation/최종저장이 완료되지 않았다.");
            Enqueue(Envelope(newId, 11, PacketCodec.Encode(PacketId.Ping, 2, 4, new Ping { Label = "새 generation 유지" })));
            if ((await Next()).Body is not Pong { Label: "새 generation 유지" })
                throw new InvalidOperationException("닫힌 세션의 지연 AuthResult가 새 generation에 적용됐다.");
            await using var command = blocker.CreateCommand();
            command.CommandText = "SELECT (SELECT COUNT(*) FROM SaveReceipts WHERE CharacterId=$id), (SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=$id AND State='released'), (SELECT Pending+Active FROM Channels WHERE WorldId=1 AND ChannelId=1)";
            command.Parameters.AddWithValue("$id", Guid.Parse(character.CharacterId).ToString("N"));
            await using var reader = await command.ExecuteReaderAsync();
            if (!await reader.ReadAsync() || reader.GetInt64(0) != 1 || reader.GetInt64(1) != 1 || reader.GetInt64(2) != 0)
                throw new InvalidOperationException("지연 activation 이후 실제 저장 receipt 또는 admission 해제가 유실됐다.");
            await reader.DisposeAsync();
            Console.WriteLine("Runtime delayed auth PASS: 실제 SQLite write lock 동안 Ping/frame 생존, close 뒤 늦은 activation 저장·예약 회수, 새 generation에 과거 AuthResult 미적용");

            // 소비 이후 채널이 닫히면 node activation은 실패하고 pending 예약을 즉시 반환한다.
            var failedTicket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
            var failedConsumed = await repository.ConsumeTicketAsync(failedTicket.Ticket, 1);
            await Command("UPDATE Channels SET State='maintenance' WHERE WorldId=1 AND ChannelId=1");
            var failed = Envelope(newId, 11, PacketCodec.Encode(PacketId.Authenticate, 3, 5, new Authenticate()));
            failed.AdmissionId = Guid.Parse(failedConsumed.AdmissionId); failed.CharacterId = Guid.Parse(failedConsumed.CharacterId);
            failed.WorldId = failedConsumed.WorldId; failed.ChannelId = failedConsumed.ChannelId; failed.AdmissionExpiresAt = failedConsumed.ExpiresAt;
            Enqueue(failed);
            if ((await Next()).Body is not AuthResult { Accepted: false, Code: "channel_closed" })
                throw new InvalidOperationException("ticket 소비 뒤 닫힌 채널의 node activation을 거절하지 않았다.");
            await using var failedState = blocker.CreateCommand();
            failedState.CommandText = "SELECT (SELECT COUNT(*) FROM ChannelAdmissions WHERE AdmissionId=$admission AND State='released'), (SELECT Pending+Active FROM Channels WHERE WorldId=1 AND ChannelId=1), (SELECT COUNT(*) FROM Characters WHERE CharacterId=$character AND AdmissionId IS NULL)";
            failedState.Parameters.AddWithValue("$admission", Guid.Parse(failedConsumed.AdmissionId).ToString("N"));
            failedState.Parameters.AddWithValue("$character", Guid.Parse(character.CharacterId).ToString("N"));
            await using var failedReader = await failedState.ExecuteReaderAsync();
            if (!await failedReader.ReadAsync() || failedReader.GetInt64(0) != 1 || failedReader.GetInt64(1) != 0 || failedReader.GetInt64(2) != 1)
                throw new InvalidOperationException("node activation 실패의 pending 예약을 즉시 해제하지 않았다.");
            Console.WriteLine("Runtime activation failure PASS: ticket 소비 후 채널 중단, node 거절 응답 전에 pending admission/character 예약 회수");
        }
        finally
        {
            if (locked) await Command("ROLLBACK");
            peerStop.Cancel(); peer.Outbound.Complete();
            using var shutdown = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await runtime.StopAsync(shutdown.Token);
        }
    }
}
