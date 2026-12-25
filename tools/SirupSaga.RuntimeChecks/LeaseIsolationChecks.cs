using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class LeaseIsolationChecks
{
    public static async Task RunAsync()
    {
        string file = Path.GetFullPath("artifacts/runtime-checks/lease-isolation-" + Guid.NewGuid().ToString("N") + ".sqlite");
        var repository = new GameRepository(PersistenceSetup.Create(new DbOptions { ConnectionString = "Data Source=" + file }), ItemRules.Load(Path.GetFullPath("content/rules/items.json")), ContentCatalog.Load(Path.GetFullPath("content")).Abilities);
        await repository.MigrateAsync();
        string suffix = Guid.NewGuid().ToString("N")[..16], password = Guid.NewGuid().ToString("N");
        var account = await repository.RegisterAsync("iso" + suffix, password, true);
        var login = await repository.LoginAsync(account.Username, password);
        var character = await repository.CreateCharacterAsync(account.AccountId, "npc" + suffix, 1, new Appearance());
        var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
        var consumed = await repository.ConsumeTicketAsync(ticket.Ticket, 1);
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().Build(), NullLogger<FrameRuntime>.Instance, repository);
        using var stop = new CancellationTokenSource();
        var peer = new NodePeer { Stop = stop };
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        await using var outbound = peer.Outbound.ReadAllAsync(deadline.Token).GetAsyncEnumerator();
        Guid activeId = Guid.NewGuid(), otherId = Guid.NewGuid(), gateway = Guid.NewGuid();
        NodeEnvelope Envelope(Guid session, long generation, byte[] packet) => new()
        { SessionId = session, SessionGeneration = generation, GatewayId = gateway, Packet = packet };
        void Input(NodeEnvelope envelope)
        { if (!runtime.TryEnqueue(new(peer, envelope))) throw new InvalidOperationException("node 입력이 포화됐다."); }
        async Task<NodeEnvelope> Next()
        {
            while (await outbound.MoveNextAsync())
            {
                var envelope = outbound.Current;
                if (envelope.Packet.Length == 0 || (ushort)PacketCodec.ReadHeader(envelope.Packet).PacketId < 10) return envelope;
            }
            throw new InvalidOperationException("node 결과가 없다.");
        }
        byte[] HelloPacket() => PacketCodec.Encode(PacketId.Hello, 1, 1, new Hello
        { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Preview().ContentHash });
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            Input(Envelope(activeId, 10, HelloPacket()));
            if (PacketCodec.Decode((await Next()).Packet).Body is not HelloResult { Accepted: true }) throw new InvalidOperationException("첫 Hello가 실패했다.");
            var auth = Envelope(activeId, 10, PacketCodec.Encode(PacketId.Authenticate, 2, 2, new Authenticate()));
            auth.CharacterId = Guid.Parse(consumed.CharacterId); auth.AdmissionId = Guid.Parse(consumed.AdmissionId);
            auth.WorldId = consumed.WorldId; auth.ChannelId = consumed.ChannelId; auth.AdmissionExpiresAt = consumed.ExpiresAt;
            Input(auth);
            if (PacketCodec.Decode((await Next()).Packet).Body is not AuthResult { Accepted: true }) throw new InvalidOperationException("실제 node 인증이 실패했다.");
            Input(Envelope(otherId, 20, HelloPacket()));
            if (PacketCodec.Decode((await Next()).Packet).Body is not HelloResult { Accepted: true }) throw new InvalidOperationException("다른 세션 Hello가 실패했다.");
            await repository.LogoutAsync(login.SessionToken);
            var close = await Next();
            if (close.Packet.Length != 0 || close.SessionId != activeId || close.SessionGeneration != 10)
                throw new InvalidOperationException("lease 손실이 해당 세션으로만 전달되지 않았다.");
            if (stop.IsCancellationRequested) throw new InvalidOperationException("한 lease 손실로 공유 Gateway TCP peer를 끊었다.");
            Input(Envelope(otherId, 20, PacketCodec.Encode(PacketId.Ping, 2, 4, new Ping { Label = "격리된 정상 세션" })));
            var result = await Next();
            if (result.SessionId != otherId || PacketCodec.Decode(result.Packet).Body is not Pong { Label: "격리된 정상 세션" })
                throw new InvalidOperationException("한 lease 손실이 다른 세션을 끊었다.");
            Console.WriteLine("Runtime lease isolation PASS: 실제 logout/heartbeat fencing은 해당 세션만 종료하고 공유 peer의 다른 Ping을 유지한다.");
        }
        finally
        {
            stop.Cancel(); peer.Outbound.Complete();
            using var shutdown = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            await runtime.StopAsync(shutdown.Token);
        }
    }
}
