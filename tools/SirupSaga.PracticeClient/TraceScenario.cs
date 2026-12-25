using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;
using SirupSaga.Protocol;

// 공격 한 건을 브라우저 역할의 클라이언트 → Gateway → GameNode → 응답까지 추적한다.
// 서버를 SIRUP_TRACE_ATTACK=1로 시작해야 서버 단계가 함께 나온다.
internal static class TraceScenario
{
    private sealed record Row(long Qpc, string Source, string Stage, string Session, long Tick, string Detail);

    public static async Task RunAsync(Lab lab, string scenario)
    {
        if (scenario is not ("normal" or "reject" or "delay" or "replay")) throw new ArgumentException("scenario는 normal, reject, delay, replay 중 하나다.");
        await using var bot = await lab.JoinAsync("tr");
        var mob = bot.NearestMonster() ?? throw new InvalidOperationException("보이는 몬스터가 없다. 서버를 다시 시작한다.");
        var target = (mob.Slot, mob.Generation);
        var client = new List<Row>();
        bool ok = scenario == "reject" ? await bot.ApproachAsync(target, 150, 220) : await bot.ApproachAsync(target, 30, 85);
        if (!ok) throw new InvalidOperationException("목표 거리까지 이동하지 못했다.");

        var ping = Stopwatch.GetTimestamp();
        await bot.Player.Send(PacketId.Ping, new Ping { ClientTime = 1, OperationId = Guid.NewGuid(), Label = "trace", Samples = [] });
        var pong = await bot.Player.Wait<Pong>();
        Console.WriteLine($"대조군 Ping→Pong {(Stopwatch.GetTimestamp() - ping) * 1000d / Stopwatch.Frequency:0.0} ms (서버 tick {pong.ServerTick})");

        var ids = new List<Guid>();
        async Task<AttackResult> Send(AttackUse attack)
        {
            ids.Add(attack.AttackId);
            client.Add(new(Stopwatch.GetTimestamp(), "Client", "C0.send", Session(), 0, $"target={attack.TargetSlot} kind={attack.Kind}"));
            await bot.Player.Send(PacketId.AttackUse, attack);
            var result = await bot.Player.Wait<AttackResult>(r => r.AttackId == attack.AttackId);
            client.Add(new(Stopwatch.GetTimestamp(), "Client", "C1.recv", Session(), result.ServerTick,
                $"code={result.Code} damage={result.Damage} hp={result.TargetHp}" + (result.Killed ? $" reward={result.KillRewardId:N}" : "")));
            return result;
        }
        string Session() => bot.Player.Auth.SessionGeneration.ToString();

        if (scenario == "delay") await DelayAsync(lab, bot, target, Send);
        else
        {
            var attack = bot.Attack(target);
            await Send(attack);
            // 응답을 못 받은 클라이언트처럼 같은 AttackId와 순번을 다시 보낸다.
            if (scenario == "replay") { await Task.Delay(600); await Send(attack); }
        }

        await Task.Delay(500);
        var rows = client.Concat(ReadServerRows(lab, ids)).OrderBy(r => r.Qpc).ToList();
        var report = Render(scenario, rows, ids);
        await File.WriteAllTextAsync(lab.Runtime($"trace-{scenario}.md"), report);
        Console.WriteLine(report);
        Console.WriteLine($"저장: {lab.Runtime($"trace-{scenario}.md")}");
        if (rows.All(r => r.Source == "Client")) Console.WriteLine("서버 추적이 없다. SIRUP_TRACE_ATTACK=1로 서버를 다시 시작한다.");
    }

    // 처치 보상 저장이 늦어지는 상황: 실습 DB의 쓰기 잠금을 잠깐 잡는다.
    private static async Task DelayAsync(Lab lab, Bot bot, (int, int) target, Func<AttackUse, Task<AttackResult>> send)
    {
        for (int i = 0; i < 30; i++)
        {
            await bot.ApproachAsync(target, 30, 85);
            await using var session = await lab.Db.OpenAsync(CancellationToken.None);
            await using var command = session.Connection.CreateCommand();
            command.CommandText = "BEGIN IMMEDIATE"; await command.ExecuteNonQueryAsync();
            var release = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 3 / 2;
            try
            {
                var result = await send(bot.Attack(target));
                if (result.Killed)
                {
                    // 결과는 먼저 도착한다. 보상 예약은 다음 틱 0에서 생기므로 잠깐 기다린 뒤 다음 입력을 보낸다.
                    await Task.Delay(150);
                    await send(bot.Attack((0, 0)));
                    var wait = (release - Stopwatch.GetTimestamp()) * 1000 / Stopwatch.Frequency;
                    if (wait > 0) await Task.Delay((int)wait);
                    command.CommandText = "COMMIT"; await command.ExecuteNonQueryAsync();
                    return;
                }
            }
            finally
            {
                if (command.CommandText != "COMMIT") { command.CommandText = "ROLLBACK"; await command.ExecuteNonQueryAsync(); }
            }
            await Task.Delay(600);
        }
        throw new InvalidOperationException("몬스터를 처치하지 못했다.");
    }

    private static IEnumerable<Row> ReadServerRows(Lab lab, List<Guid> ids)
    {
        var wanted = ids.Select(id => id.ToString("N")).ToHashSet();
        var pattern = new Regex(@"^ATTACKTRACE qpc=(\d+) stage=(\S+) session=(\d+) attack=([0-9a-f]{32}) tick=(\d+) ?(.*)$");
        foreach (var process in new[] { "Gateway", "GameNode" })
        {
            var path = lab.Runtime(process + ".log");
            if (!File.Exists(path)) continue;
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            using var reader = new StreamReader(stream, Encoding.UTF8);
            while (reader.ReadLine() is { } line)
            {
                var match = pattern.Match(line);
                if (match.Success && wanted.Contains(match.Groups[4].Value))
                    yield return new(long.Parse(match.Groups[1].Value), process, match.Groups[2].Value, match.Groups[3].Value,
                        long.Parse(match.Groups[5].Value), match.Groups[6].Value);
            }
        }
    }

    private static string Render(string scenario, List<Row> rows, List<Guid> ids)
    {
        var text = new StringBuilder();
        text.AppendLine($"# 추적: {scenario}");
        text.AppendLine();
        text.AppendLine($"AttackId: {string.Join(", ", ids.Distinct().Select(id => id.ToString("N")[..8]))}. 시각은 첫 송신을 0으로 한 ms이며 같은 PC의 QueryPerformanceCounter이다.");
        text.AppendLine();
        text.AppendLine("| +ms | 프로세스 | 단계 | 세션 세대 | tick | 내용 |");
        text.AppendLine("|---:|---|---|---:|---:|---|");
        long origin = rows.Count == 0 ? 0 : rows[0].Qpc;
        foreach (var row in rows)
            text.AppendLine($"| {(row.Qpc - origin) * 1000d / Stopwatch.Frequency:0.00} | {row.Source} | {row.Stage} | {(row.Session == "0" ? "—" : row.Session)} | {(row.Tick == 0 ? "—" : row.Tick.ToString())} | {row.Detail} |");
        return text.ToString();
    }
}
