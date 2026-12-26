using System.Buffers.Binary;
using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

// 접속·수신·저장 상태의 실패를 실제 서버에 만들어 보고 "입력, 기대, 관찰"을 출력한다.
internal static class FaultScenarios
{
    private sealed class Report(string name)
    {
        private readonly StringBuilder _text = new StringBuilder().AppendLine($"# {name}").AppendLine().AppendLine("| 입력 | 기대 | 관찰 | 판정 |").AppendLine("|---|---|---|---|");
        public bool Failed;
        public void Row(string input, string expected, string observed, bool pass)
        {
            Failed |= !pass;
            _text.AppendLine($"| {input} | {expected} | {observed.Replace('|', '/')} | {(pass ? "일치" : "불일치")} |");
        }
        public void Save(Lab lab, string file)
        {
            File.WriteAllText(lab.Runtime(file), _text.ToString());
            Console.WriteLine(_text.ToString());
        }
    }

    private static string Code(string body)
    {
        try
        {
            using var document = JsonDocument.Parse(body);
            foreach (var name in new[] { "code", "error", "title" })
                if (document.RootElement.TryGetProperty(name, out var value)) return value.ToString();
        }
        catch (JsonException) { }
        return body.Length > 80 ? body[..80] : body;
    }

    // 채널 미선택, 점검 채널, 재사용 입장권, 접속 중 중복 입장, 종료 뒤 재입장.
    public static async Task<bool> AdmissionAsync(Lab lab)
    {
        var report = new Report("입장 거절");
        var first = lab.NewPlayer();
        await first.Create("ad");
        object Body(int? channel) => channel is null
            ? new { worldId = 1, characterId = first.Character.CharacterId }
            : new { worldId = 1, characterId = first.Character.CharacterId, channelId = channel };

        var none = await first.TryPost("/api/admissions", Body(null));
        report.Row("채널 없이 입장권 요청", "거절 channel_required", $"{none.Status} {Code(none.Body)}", none.Status >= 400 && none.Body.Contains("channel_required"));
        var closed = await first.TryPost("/api/admissions", Body(3));
        report.Row("점검 중인 채널 3 선택", "거절", $"{closed.Status} {Code(closed.Body)}", closed.Status >= 400);

        var ticket = await first.Ticket(1);
        await first.Authenticate(lab.Content, ticket);
        report.Row("채널 1 입장권으로 접속", "맵 입장", $"맵 {first.Map.MapId}, 세션 세대 {first.Auth.SessionGeneration}", first.Map.MapId > 0);

        await using (var replay = lab.NewPlayer())
        {
            var code = await replay.RejectTicket(lab.Content, ticket);
            report.Row("같은 입장권을 다시 사용", "거절", code, true);
        }
        var active = await first.TryPost("/api/admissions", Body(2));
        report.Row("접속 중에 같은 로그인으로 채널 2 입장권 요청", "거절(계정 사용 중)", $"{active.Status} {Code(active.Body)}", active.Status >= 400 && active.Body.Contains("account_active"));

        // 다시 로그인하면 이전 로그인 세션이 지워져 첫 접속의 lease 갱신이 실패한다.
        var second = lab.NewPlayer();
        var clock = Stopwatch.StartNew();
        await second.SignIn(first);
        bool dropped = false;
        try { await first.Wait<AuthResult>(_ => false); }
        catch (WebSocketException) { dropped = true; }
        catch (PersistenceException error) { dropped = !error.Code.Contains("timeout", StringComparison.Ordinal); }
        report.Row("같은 계정으로 다시 로그인", "첫 접속이 끊김", dropped ? $"{clock.ElapsedMilliseconds} ms 뒤 끊김" : "15초 동안 유지", dropped);

        await first.DisposeAsync();
        clock.Restart();
        var released = await second.TicketAfterRelease(2);
        report.Row("끊긴 뒤 새 로그인으로 다시 요청", "이전 입장이 정리되면 발급", $"{clock.ElapsedMilliseconds} ms 뒤 발급", true);
        await second.Authenticate(lab.Content, released);
        report.Row("채널 2로 재입장", "맵 입장", $"맵 {second.Map.MapId}, 채널 2", second.Map.MapId > 0);
        await second.DisposeAsync();
        report.Save(lab, "fault-admission.md");
        return !report.Failed;
    }

    // 로그인하지 않은 접속 하나가 큰 메시지를 쏟아도 그 접속만 끊겨야 한다.
    public static async Task<bool> FloodAsync(Lab lab)
    {
        // 16개면 노드의 틱이 중간에 끼어도 한 틱에 256 KiB를 넘는다.
        const int Messages = 16, Size = 60 * 1024;
        var report = new Report("큰 메시지 폭주");
        await using var other = await lab.JoinAsync("fl");
        using var attacker = new ClientWebSocket();
        attacker.Options.SetRequestHeader("Origin", Lab.Origin);
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        await attacker.ConnectAsync(new Uri(Lab.Ws), deadline.Token);
        await attacker.SendAsync(PacketCodec.Encode(PacketId.Hello, 1, 0, new Hello { ProtocolHash = ProtocolContract.Hash, ContentHash = lab.Content.Hash }),
            WebSocketMessageType.Binary, true, deadline.Token);
        var buffer = new byte[65536];
        await attacker.ReceiveAsync(buffer, deadline.Token);
        bool cut = false;
        try
        {
            // 헤더만 맞는 Ping이다. Gateway는 본문을 해석하지 않고 GameNode로 넘긴다.
            for (uint sequence = 2; sequence < 2 + Messages; sequence++)
            {
                var packet = new byte[Size];
                BinaryPrimitives.WriteUInt32LittleEndian(packet, Size);
                BinaryPrimitives.WriteUInt16LittleEndian(packet.AsSpan(4), (ushort)PacketId.Ping);
                BinaryPrimitives.WriteUInt16LittleEndian(packet.AsSpan(6), ProtocolContract.Version);
                BinaryPrimitives.WriteUInt32LittleEndian(packet.AsSpan(8), sequence);
                await attacker.SendAsync(packet, WebSocketMessageType.Binary, true, deadline.Token);
            }
            while ((await attacker.ReceiveAsync(buffer, deadline.Token)).MessageType != WebSocketMessageType.Close) { }
            cut = true;
        }
        catch (WebSocketException) { cut = true; }
        catch (OperationCanceledException) { }
        report.Row($"로그인하지 않은 접속이 {Size / 1024} KiB 메시지 {Messages}개 전송", "그 접속은 끊김", cut ? "끊김" : "10초 동안 유지", cut);

        string observed;
        bool alive = false;
        try
        {
            await Task.Delay(500);
            var operation = Guid.NewGuid();
            await other.Player.Send(PacketId.Ping, new Ping { ClientTime = 1, OperationId = operation, Label = "flood", Samples = [] });
            await other.Player.Wait<Pong>(pong => pong.OperationId == operation);
            (observed, alive) = ("Pong 수신", true);
        }
        catch (Exception error) when (error is PersistenceException or WebSocketException) { observed = error.Message; }
        report.Row("이미 접속해 있던 플레이어의 Ping", "응답", observed, alive);
        report.Save(lab, "fault-flood.md");
        return !report.Failed;
    }

    // 한 클라이언트가 읽기를 멈춰도 다른 접속은 유지돼야 한다.
    public static async Task<bool> SlowReceiverAsync(Lab lab)
    {
        const int Others = 30;
        var report = new Report("느린 수신자");
        var bots = new List<Bot>();
        try
        {
            for (int i = 0; i < Others + 1; i++)
            {
                int x = 80 + i * 37 % 120;
                var bot = await lab.JoinAsync("sl", 1, player => lab.PlaceAsync(player, 100000000, x, 300), 600);
                bot.Player.Record = false;
                bot.Player.Discard();
                bots.Add(bot);
            }
            var slow = bots[^1];
            slow.Player.Stalled = true;
            // 끊김의 근거는 둘 중 하나다. Gateway의 세션 수(노드 health)와 Gateway 로그를 함께 본다.
            var log = lab.Runtime("Gateway.log");
            string[] GatewayLines()
            {
                using var stream = new FileStream(log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
                using var reader = new StreamReader(stream);
                return [.. reader.ReadToEnd().Split('\n').Select(line => line.Trim()).Where(line => line.StartsWith("Gateway ", StringComparison.Ordinal))];
            }
            using var http = new HttpClient();
            async Task<int> Sessions()
            {
                using var health = JsonDocument.Parse(await http.GetStringAsync(Lab.Node + "/health"));
                return health.RootElement.GetProperty("sessions").GetInt32();
            }
            var clock = Stopwatch.StartNew();
            long step = 0;
            int sessions = Others + 1;
            using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(50));
            while (sessions > Others && clock.Elapsed.TotalSeconds < 180 && await timer.WaitForNextTickAsync())
            {
                step++;
                await Task.WhenAll(bots.Take(Others).Select((bot, i) => bot.MoveAsync((step / 10 + i) % 2 == 0 ? 1 : -1)));
                if (step % 20 == 0) sessions = await Sessions();
            }
            report.Row($"이동하는 {Others}명 옆에서 1명이 읽기 중단", "그 세션만 끊김",
                sessions == Others ? $"{clock.Elapsed.TotalSeconds:0}초 안에 세션 {Others + 1} → {sessions}" : $"180초 동안 세션 {sessions}", sessions == Others);
            var lines = GatewayLines();
            report.Row("끊긴 이유가 Gateway 로그에 남는가", "송신 시간 초과 또는 송신 큐 포화 경고", lines.Length == 0 ? "경고 없음" : string.Join(" / ", lines.Distinct()),
                lines.Any(line => line.StartsWith("Gateway send timed out", StringComparison.Ordinal) || line.StartsWith("Gateway outbound queue saturated", StringComparison.Ordinal)));
        }
        finally
        {
            foreach (var bot in bots) { bot.Player.Stalled = false; await bot.DisposeAsync(); }
        }
        report.Save(lab, "fault-slow-receiver.md");
        return !report.Failed;
    }

    // 능력 규칙 버전이 바뀐 뒤(콘텐츠 갱신) 저장된 회복 타이머를 가진 캐릭터가 다시 들어올 수 있어야 한다.
    public static async Task<bool> RulesUpdateAsync(Lab lab)
    {
        var report = new Report("능력 규칙 갱신 뒤 재입장");
        var first = await lab.JoinAsync("ru", 1, player => lab.SqlAsync("UPDATE Characters SET Hp=10, Mp=10 WHERE CharacterId=@id", false,
            ("id", Guid.Parse(player.Character.CharacterId).ToString("N"))));
        var id = Guid.Parse(first.Player.Character.CharacterId).ToString("N");
        var clock = Stopwatch.StartNew();
        long timers = 0;
        while (clock.Elapsed.TotalSeconds < 30 && (timers = await lab.SqlAsync("SELECT COUNT(*) FROM CharacterRecoveryTimers WHERE CharacterId=@id", true, ("id", id))) == 0)
            await Task.Delay(200);
        report.Row("HP가 낮은 캐릭터가 서 있기", "회복 타이머 저장", $"타이머 {timers}개", timers > 0);
        var second = lab.NewPlayer();
        await second.SignIn(first.Player);
        await first.DisposeAsync();
        // 앞 접속의 저장이 끝난 뒤에 저장된 행을 바꾼다.
        var ticket = await second.TicketAfterRelease(1);
        var previous = new string('0', lab.Content.Abilities.Version.Length);
        await lab.SqlAsync("UPDATE CharacterRecoveryTimers SET AppliedJson=REPLACE(AppliedJson,@old,@new) WHERE CharacterId=@id", false,
            ("old", lab.Content.Abilities.Version), ("new", previous), ("id", id));
        long changed = await lab.SqlAsync("SELECT COUNT(*) FROM CharacterRecoveryTimers WHERE CharacterId=@id AND instr(AppliedJson,@new)>0", true, ("new", previous), ("id", id));
        report.Row("저장된 타이머의 규칙 버전을 이전 값으로 변경", "콘텐츠 갱신과 같은 상태", $"버전이 바뀐 타이머 {changed}개", changed > 0);
        string observed;
        bool entered;
        try
        {
            await second.Authenticate(lab.Content, ticket);
            entered = true;
            observed = $"맵 {second.Map.MapId} 입장";
        }
        catch (Exception error) when (error is PersistenceException or InvalidOperationException) { entered = false; observed = error.Message; }
        report.Row("같은 캐릭터로 다시 입장", "입장", observed, entered);
        await second.DisposeAsync();
        report.Save(lab, "fault-rules-update.md");
        return !report.Failed;
    }
}
