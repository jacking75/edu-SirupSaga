using System.Diagnostics;
using System.Text.Json;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

// 봇을 맵에 흩뿌리거나 한 구역에 모아 같은 입력을 보내고 GameNode의 /performance 표본을 모은다.
// GameNode를 Frame__Profile=true로 시작해야 표본이 있다. 계정을 많이 만들므로 Api__AuthRequestsPerMinute도 올린다.
// quest는 종합 실습의 의뢰를 반복한다. 같은 맵의 봇을 둘씩 파티로 묶어 가까운 몬스터를 따라가며 사냥하고,
// 별도의 반납 봇이 제작 NPC에게 껍질을 계속 반납한다. collect-handin.mjs가 만든 콘텐츠 후보 서버가 필요하다.
internal static class LoadScenario
{
    private static readonly int[] SpreadMaps = [100000000, 100000001, 100010000];
    private const int Shell = 4000019, HandInBots = 6, ShellSlots = 10, ShellsPerSlot = 200;

    private sealed record Sample(long Tick, int Sessions, int Maps, int Sections, double AdminMs, double NonSpatialMs, double SpatialMs,
        double MigrateMs, double DeliverMs, double FrameMs, long ProcessAllocatedBytes, int Gen0, int Gen1, int Gen2, double SpatialWorkMs,
        double ReadyWaitMs, double CriticalPathMs, int PeakWorkers, int IoInFlight, long OutboundPackets, long OutboundBytes,
        long ActorDeltas, long CombatFulls, double CombatInstallMs, long CombatInstallBytes);
    private sealed record Snapshot(bool Enabled, int ProcessorCount, string Runtime, Sample[] Samples);

    public static async Task RunAsync(Lab lab, int count, string layout, int warmupSeconds, int measureSeconds, int seed, string label, bool quest = false)
    {
        if (layout is not ("spread" or "hotspot")) throw new ArgumentException("layout은 spread 또는 hotspot이다.");
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
        if (!(await Performance(http)).Enabled) throw new InvalidOperationException("프로파일이 꺼져 있다. Frame__Profile=true로 GameNode를 시작한다.");

        var bots = new List<(Bot Bot, int Home)>();
        var handIn = new List<Player>();
        using var stopHandIn = new CancellationTokenSource();
        long handedIn = 0, handInFailed = 0;
        try
        {
            for (int i = 0; i < count; i++)
            {
                var (map, x) = Position(layout, i, count);
                // 죽은 캐릭터의 이동 입력은 서버가 버린다. 접촉 피해로 죽지 않게 HP를 올려 두지 않으면 멈춘 봇을 재게 된다.
                var bot = await lab.JoinAsync("ld", 1, async player =>
                {
                    await lab.PlaceAsync(player, map, x, 300);
                    await lab.SqlAsync("UPDATE Characters SET Hp=5000,MaxHp=5000 WHERE CharacterId=@id", false, ("id", Guid.Parse(player.Character.CharacterId).ToString("N")));
                }, warmupSeconds + measureSeconds + 600);
                if (!quest) { bot.Player.Record = false; bot.Player.Discard(); }
                bots.Add((bot, map));
            }
            var work = new List<Task>();
            if (quest)
            {
                // 같은 맵에 놓은 순서대로 둘씩 묶는다. 처치마다 파티 분배와 파티 보상 저장이 돈다.
                var pairs = bots.GroupBy(b => b.Home).SelectMany(g => g.Select(b => b.Bot).Chunk(2)).Where(pair => pair.Length == 2).ToArray();
                foreach (var pair in pairs) await FormPartyAsync(lab, pair[0], pair[1]);
                Console.WriteLine($"파티 {pairs.Length}개 구성.");
                for (int i = 0; i < HandInBots; i++) handIn.Add(await HandInPlayerAsync(lab, warmupSeconds + measureSeconds + 600));
                work.AddRange(handIn.Select(player => Task.Run(async () =>
                {
                    while (!stopHandIn.IsCancellationRequested)
                        if (await HandInOnceAsync(player)) Interlocked.Increment(ref handedIn); else Interlocked.Increment(ref handInFailed);
                })));
            }
            Console.WriteLine($"봇 {bots.Count}개 입장. 준비 {warmupSeconds}s, 측정 {measureSeconds}s.");
            Task<long> Kills() => lab.SqlAsync("SELECT COUNT(*) FROM CombatKills", true);
            long killsBefore = await Kills();

            var random = new Random(seed);
            var samples = new SortedDictionary<long, Sample>();
            var clock = Stopwatch.StartNew();
            long sent = 0, step = 0, firstMeasured = 0, lastMeasured = 0;
            TimeSpan firstAt = default, lastAt = default;
            var targets = bots.Select(b => b.Bot.NearestMonster()).ToArray();
            using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(50));
            while (clock.Elapsed.TotalSeconds < warmupSeconds + measureSeconds && await timer.WaitForNextTickAsync())
            {
                step++;
                var sends = new List<Task>(bots.Count * 2);
                for (int i = 0; i < bots.Count; i++)
                {
                    var bot = bots[i].Bot;
                    // 0.5초마다 방향을 바꿔 시작 위치 근처를 오간다. 난수 순서는 seed와 봇 수로 정해진다.
                    int direction = (step / 10 + i) % 2 == 0 ? 1 : -1;
                    bool attack = (step + i) % 12 == 0 && random.Next(4) != 0;
                    if (quest)
                    {
                        // 0.5초마다 받은 메시지를 반영해 버리고, 살아 있는 가장 가까운 몬스터를 다시 고른다.
                        if ((step + i) % 10 == 0 || targets[i] is null) { bot.Compact(); targets[i] = bot.NearestMonster(); }
                        int gap = targets[i] is { } mob ? mob.X - bot.Self.X : 0;
                        direction = Math.Abs(gap) > 70 ? Math.Sign(gap) : 0;
                        attack &= targets[i] is not null && Math.Abs(gap) <= 90;
                    }
                    sends.Add(SendAsync(bot, direction, attack ? targets[i] : null, attack));
                }
                await Task.WhenAll(sends);
                sent += sends.Count;
                if (step % 100 == 0)
                {
                    var snapshot = await Performance(http);
                    if (clock.Elapsed.TotalSeconds >= warmupSeconds)
                    {
                        if (firstMeasured == 0) { firstMeasured = snapshot.Samples[^1].Tick; firstAt = clock.Elapsed; }
                        lastMeasured = snapshot.Samples[^1].Tick; lastAt = clock.Elapsed;
                        foreach (var sample in snapshot.Samples.Where(s => s.Tick >= firstMeasured)) samples[sample.Tick] = sample;
                    }
                }
            }
            foreach (var sample in (await Performance(http)).Samples.Where(s => s.Tick >= firstMeasured)) samples[sample.Tick] = sample;
            var health = await http.GetStringAsync(Lab.Node + "/health");
            // 거절된 입력이 많으면 봇이 멈춘 채로 잰 것이므로 마지막으로 수락된 입력 번호를 함께 남긴다.
            await Task.Delay(500);
            string accepted = $"이동 입력 수락: 마지막 수락 번호 합 {bots.Sum(b => b.Bot.Player.AcceptedInput)} / 보낸 입력 합 {bots.Sum(b => b.Bot.SentInput)}.";
            // 작업 시간과 별개로 틱이 실제로 몇 번 돌았는지 본다. 목표는 초당 20회다.
            accepted += $"\n틱 진행: 초당 {(lastMeasured - firstMeasured) / Math.Max(0.001, (lastAt - firstAt).TotalSeconds):0.0}회.";
            if (quest)
            {
                stopHandIn.Cancel();
                await Task.WhenAll(work);
                accepted += $"\n의뢰: 파티 {bots.Count / 2}개, 처치 {await Kills() - killsBefore}회(준비 구간 포함), 반납 성공 {handedIn}건, 실패 {handInFailed}건.";
            }
            Report(lab, label, layout, count, seed, warmupSeconds, measureSeconds, samples.Values.ToArray(), health, sent, accepted);
        }
        finally
        {
            stopHandIn.Cancel();
            foreach (var (bot, _) in bots) await bot.DisposeAsync();
            foreach (var player in handIn) await player.DisposeAsync();
        }
    }

    // 소셜 revision은 월드 전체에서 하나라 한 쌍씩 만들고, 요청마다 현재 값을 DB에서 읽는다.
    private static async Task FormPartyAsync(Lab lab, Bot leader, Bot member)
    {
        Task<long> Revision() => lab.SqlAsync("SELECT COALESCE((SELECT Revision FROM SocialWorldState WHERE WorldId=1),0)", true);
        static async Task Use(Player player, SocialIntent intent)
        {
            await Task.Delay(150); // 사교 명령은 세션마다 100ms에 한 번이다.
            await player.Send(PacketId.SocialUse, player.Use(intent));
            var result = await player.Wait<SocialResult>(r => r.OperationId == intent.OperationId && r.Code != "Pending");
            if (!result.Accepted) throw new InvalidOperationException("파티 구성 실패: " + result.Code);
        }
        var target = Guid.Parse(member.Player.Character.CharacterId);
        await Use(leader.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = (int)SocialAction.PartyCreate, ExpectedRevision = await Revision() });
        var party = await leader.Player.Wait<SocialFull>(s => s.PartyId != Guid.Empty);
        await Use(leader.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = (int)SocialAction.PartyInvite, TargetName = member.Player.Character.Name, ExpectedRevision = await Revision() });
        var invited = await member.Player.Wait<SocialFull>(s => s.Invitations.Any(i => i.ToCharacterId == target && i.PartyId == party.PartyId));
        await Use(member.Player, new SocialIntent
        {
            OperationId = Guid.NewGuid(), Action = (int)SocialAction.PartyAccept,
            InvitationId = invited.Invitations.First(i => i.PartyId == party.PartyId).InvitationId, ExpectedRevision = await Revision()
        });
    }

    // 제작 NPC 앞에 껍질을 가득 든 캐릭터를 놓는다.
    private static async Task<Player> HandInPlayerAsync(Lab lab, double lifetimeSeconds)
    {
        var bot = await lab.JoinAsync("hi", 1, async player =>
        {
            await lab.PlaceAsync(player, 100000000, 440, 100);
            for (int slot = 1; slot <= ShellSlots; slot++)
            {
                var item = lab.Content.Items.CreateItem(Shell, ShellsPerSlot, Guid.NewGuid(), _ => 0);
                await lab.SqlAsync("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) " +
                    "VALUES(@instance,@id,@item,@category,@slot,@quantity,0,0,@upgrades,0,@stats)", false,
                    ("instance", item.InstanceId.ToString("N")), ("id", Guid.Parse(player.Character.CharacterId).ToString("N")), ("item", item.ItemId),
                    ("category", item.Category), ("slot", slot), ("quantity", item.Quantity), ("upgrades", item.UpgradeSlots), ("stats", JsonSerializer.Serialize(item.Stats)));
            }
        }, lifetimeSeconds);
        return bot.Player;
    }

    // 반납 대화 한 번. 대화 열기, 기타 제작, 껍질 반납 조합식, 수량 1, 확인 순서다.
    private static async Task<bool> HandInOnceAsync(Player player)
    {
        var npc = player.Seen.OfType<SnapshotChunk>().SelectMany(c => c.Actors).First(a => a.ContentId.Contains("1022004", StringComparison.Ordinal));
        var open = new NpcOpen
        {
            Intent = new NpcOpenIntent { OperationId = Guid.NewGuid(), ActorSlot = npc.Slot, ActorGeneration = npc.Generation },
            MapId = player.Map.MapId, BaselineId = player.Map.BaselineId, SessionGeneration = player.Auth.SessionGeneration, OwnerEpoch = player.Map.OwnerEpoch
        };
        await player.Send(PacketId.NpcOpen, open);
        Task<NpcResult> Reply(Guid operation) => player.Wait<NpcResult>(r => r.OperationId == operation && r.Status != "Pending" && r.Code != "Pending");
        var reply = await Reply(open.Intent.OperationId);
        foreach (var (action, choice, number) in new[] { (4, 2, 0), (4, 3, 0), (5, 0, 1), (2, 0, 0) })
        {
            if (!reply.Accepted) return false;
            var use = new NpcUse
            {
                Intent = new NpcInputIntent
                {
                    OperationId = Guid.NewGuid(), ConversationId = reply.ConversationId, ExpectedStepId = reply.StepId, Action = action,
                    Choice = choice, Number = number, ExpectedInventoryRevision = player.Seen.OfType<InventoryFull>().LastOrDefault()?.Revision ?? player.Inventory.Revision
                },
                MapId = player.Map.MapId, BaselineId = player.Map.BaselineId, SessionGeneration = player.Auth.SessionGeneration, OwnerEpoch = player.Map.OwnerEpoch
            };
            await player.Send(PacketId.NpcUse, use);
            reply = await Reply(use.Intent.OperationId);
        }
        return reply.Accepted;
    }

    private static (int Map, int X) Position(string layout, int index, int count)
    {
        if (layout == "hotspot") return (100000000, 80 + index * 37 % 120);
        int map = SpreadMaps[index % SpreadMaps.Length];
        int slot = index / SpreadMaps.Length, slots = Math.Max(1, (count + SpreadMaps.Length - 1) / SpreadMaps.Length);
        return map == 100010000 ? (map, -1040 + slot * 2000 / slots) : (map, -420 + slot * 1200 / slots);
    }

    private static async Task SendAsync(Bot bot, int direction, ActorView? target, bool attack)
    {
        await bot.MoveAsync(direction);
        if (!attack) return;
        await bot.Player.Send(PacketId.AttackUse, bot.Attack(target is null ? (0, 0) : (target.Slot, target.Generation)));
    }

    private static async Task<Snapshot> Performance(HttpClient http) =>
        JsonSerializer.Deserialize<Snapshot>(await http.GetStringAsync(Lab.Node + "/performance"), Player.Json)!;

    private static void Report(Lab lab, string label, string layout, int bots, int seed, int warmup, int measure, Sample[] samples, string health, long sent, string accepted)
    {
        if (samples.Length == 0) throw new InvalidOperationException("표본이 없다.");
        double P(Func<Sample, double> value, double q)
        {
            var sorted = samples.Select(value).Order().ToArray();
            return sorted[(int)Math.Ceiling(q * (sorted.Length - 1))];
        }
        var fields = new (string Name, Func<Sample, double> Value)[]
        {
            ("frame", s => s.FrameMs), ("admin(0)", s => s.AdminMs), ("nonSpatial(A)", s => s.NonSpatialMs), ("spatial(B)", s => s.SpatialMs),
            ("migrate(C)", s => s.MigrateMs), ("deliver(D)", s => s.DeliverMs), ("B 작업 합", s => s.SpatialWorkMs), ("B 임계 경로", s => s.CriticalPathMs)
        };
        var text = new System.Text.StringBuilder();
        text.AppendLine($"## {label}: {layout}, 봇 {bots}");
        text.AppendLine();
        text.AppendLine($"seed {seed}, 준비 {warmup}s, 측정 {measure}s, 표본 {samples.Length}틱, 세션 {samples.Max(s => s.Sessions)}, 맵 {samples.Max(s => s.Maps)}, B 동시 워커 최대 {samples.Max(s => s.PeakWorkers)}, 송신 {sent}묶음.");
        text.AppendLine(accepted);
        // 틱별 할당 카운터는 할당 문맥 단위로 갱신되는 근사값이라 분위수 대신 평균을 쓴다.
        text.AppendLine($"프로세스 할당 평균 {samples.Average(s => s.ProcessAllocatedBytes) / 1024:0} KiB/틱.");
        text.AppendLine($"GC gen0 {samples.Sum(s => s.Gen0)}, gen1 {samples.Sum(s => s.Gen1)}, gen2 {samples.Sum(s => s.Gen2)}. 50ms 초과 {samples.Count(s => s.FrameMs > 50)}틱. 송신 {samples.Sum(s => s.OutboundBytes) / 1024 / Math.Max(1, measure)} KiB/s.");
        text.AppendLine($"틱당 평균: actor 변화분 {samples.Average(s => s.ActorDeltas):0}개, CombatFull {samples.Average(s => s.CombatFulls):0}개, 메시지 {samples.Average(s => s.OutboundPackets):0}개.");
        text.AppendLine($"section별 전투 목록 재구성: 평균 {samples.Average(s => s.CombatInstallMs):0.000} ms, {samples.Average(s => s.CombatInstallBytes) / 1024:0.0} KiB/틱.");
        text.AppendLine();
        text.AppendLine("| 값 (ms) | p50 | p95 | p99 | 최대 |");
        text.AppendLine("|---|---:|---:|---:|---:|");
        foreach (var (name, value) in fields)
            text.AppendLine($"| {name} | {P(value, 0.5):0.###} | {P(value, 0.95):0.###} | {P(value, 0.99):0.###} | {samples.Max(value):0.###} |");
        text.AppendLine();
        text.AppendLine($"종료 시 health: `{health}`");
        var directory = lab.Runtime("load");
        Directory.CreateDirectory(directory);
        File.WriteAllText(Path.Combine(directory, label + ".md"), text.ToString());
        File.WriteAllText(Path.Combine(directory, label + ".json"), JsonSerializer.Serialize(samples, Player.Json));
        Console.WriteLine(text.ToString());
    }
}
