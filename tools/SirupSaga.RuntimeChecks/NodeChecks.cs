using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Protocol;
using SirupSaga.Transport;
using SirupSaga.Persistence;

internal static class NodeChecks
{
    public static async Task RunAsync()
    {
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        foreach (string mode in new[] { "Single", "Graph" })
        {
            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            { ["Frame:Mode"] = mode, ["Api:BaseUrl"] = "http://127.0.0.1:25042" }).Build();
            var services = new ServiceCollection().AddSingleton<IConfiguration>(config).AddSingleton(content)
                .AddSingleton<ILogger<FrameRuntime>>(NullLogger<FrameRuntime>.Instance).AddLogging();
            services.AddHttpClient();
            var dbOptions = new DbOptions { Provider = DbProviderKind.Sqlite, ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/runtime-checks/diagnostic.sqlite") };
            services.AddSingleton(new GameRepository(new DbSessionFactory(new SqliteDbProvider(dbOptions), dbOptions), content.Items, content.Abilities));
            using var provider = services.BuildServiceProvider();
            using var runtime = ActivatorUtilities.CreateInstance<FrameRuntime>(provider);
            using var stop = new CancellationTokenSource();
            var peer = new NodePeer { Stop = stop };
            using var readTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await using var outbound = peer.Outbound.ReadAllAsync(readTimeout.Token).GetAsyncEnumerator();
            Guid id = Guid.NewGuid(), gateway = Guid.NewGuid();
            const long generation = 77;
            bool Enqueue(byte[] packet, long envelopeGeneration = generation) => runtime.TryEnqueue(new(peer,
                new NodeEnvelope { SessionId = id, GatewayId = gateway, SessionGeneration = envelopeGeneration, Packet = packet }));
            async Task<DecodedPacket> Next()
            {
                if (!await outbound.MoveNextAsync()) throw new InvalidOperationException("실제 frame 결과가 없다.");
                return PacketCodec.Decode(outbound.Current.Packet);
            }
            try
            {
                await runtime.StartAsync(CancellationToken.None);
                if (!Enqueue(PacketCodec.Encode(PacketId.Hello, 1, 1, new Hello
                { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Preview().ContentHash })))
                    throw new InvalidOperationException("Hello 입력 enqueue가 실패했다.");
                if ((await Next()).Body is not HelloResult { Accepted: true }) throw new InvalidOperationException("실제 node Hello가 실패했다.");
                // 지연 close가 같은 SessionId의 현재 generation을 제거해서는 안 된다.
                if (!Enqueue([], generation - 1)) throw new InvalidOperationException("지연 close enqueue가 실패했다.");
                if (!Enqueue(PacketCodec.Encode(PacketId.Ping, 2, 2, new Ping { Label = "현재 세대" })))
                    throw new InvalidOperationException("현재 Ping enqueue가 실패했다.");
                if ((await Next()).Body is not Pong { Label: "현재 세대" }) throw new InvalidOperationException("지연 close가 현재 node session을 제거했다.");
                // 지연 nonempty 입력도 현재 소유자에게 영향을 주면 안 된다.
                if (!Enqueue(PacketCodec.Encode(PacketId.Ping, 3, 3, new Ping { Label = "과거 세대" }), generation - 1))
                    throw new InvalidOperationException("지연 Ping enqueue가 실패했다.");
                if (!Enqueue(PacketCodec.Encode(PacketId.Ping, 3, 4, new Ping { Label = "현재 세대 유지" })))
                    throw new InvalidOperationException("현재 세대 유지 Ping enqueue가 실패했다.");
                var response = await Next();
                if (response.Body is not Pong { Label: "현재 세대 유지" } || response.Header.RequestId != 4)
                    throw new InvalidOperationException("과거 generation 입력이 현재 node session에 영향을 줬다.");
                if (runtime.Status.FatalError is not null) throw new InvalidOperationException("실제 frame loop가 중단됐다.");
                Console.WriteLine($"Runtime node {mode} PASS: 실제 Hello/Ping/frame driver, 지연 close/old generation 입력이 현재 session을 제거하지 않는다.");
            }
            finally
            {
                stop.Cancel(); peer.Outbound.Complete();
                using var shutdown = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                await runtime.StopAsync(shutdown.Token);
            }
        }
    }
}
