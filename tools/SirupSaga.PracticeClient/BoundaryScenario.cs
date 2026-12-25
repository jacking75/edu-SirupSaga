using System.Diagnostics;
using System.Text;
using SirupSaga.Protocol;

// 두 캐릭터가 section 경계를 오가며 같은 몬스터를 동시에 때린다.
// 확인하는 것: 중복 spawn, despawn 뒤의 잔상(ghost), 한 몬스터의 이중 처치, 처치 기록 수.
// 입력이 어느 틱에 들어가는지는 고정할 수 없다. 틱 단위의 결정성 비교는 RuntimeChecks의 Single/Graph 검사가 맡는다.
internal static class BoundaryScenario
{
    private const int SectionSize = 256;

    public static async Task<bool> RunAsync(Lab lab, int seconds, string label)
    {
        // 몬스터가 여럿인 맵의 x=592 경계 양쪽에서 시작한다. 시험 중에 죽지 않도록 HP를 올려 둔다.
        Task Prepare(Player player, int x) => lab.SqlAsync("UPDATE Characters SET MapId=100010000,X=@x,Y=300,FixedX=NULL,FixedY=NULL,Hp=5000,MaxHp=5000 WHERE CharacterId=@id", false,
            ("x", x), ("id", Guid.Parse(player.Character.CharacterId).ToString("N")));
        await using var a = await lab.JoinAsync("ba", 1, player => Prepare(player, 560), seconds + 120);
        await using var b = await lab.JoinAsync("bb", 1, player => Prepare(player, 624), seconds + 120);
        var bounds = lab.Content.Preview().Maps.Single(m => m.MapId == a.Player.Map.MapId).Bounds;
        int Column(int x) => (x - bounds.X) / SectionSize;
        int NearestBoundary(int x) => bounds.X + (int)Math.Round((x - bounds.X) / (double)SectionSize) * SectionSize;
        long killsBefore = await lab.SqlAsync("SELECT COUNT(*) FROM CombatKills", true);

        var attacks = new Dictionary<Guid, (Bot Bot, (int, int) Target)>();
        int together = 0, splitSections = 0, crossings = 0;
        int lastA = Column(a.Self.X), lastB = Column(b.Self.X);
        var clock = Stopwatch.StartNew();
        for (int step = 0; clock.Elapsed.TotalSeconds < seconds; step++)
        {
            a.Refresh(); b.Refresh();
            // 같은 높이의 몬스터 가운데 section 경계에 가장 가까운 것을 고른다.
            var mob = a.Actors.Values.Where(v => v.Kind == 3 && v.Hp > 0 && Math.Abs(v.Y - a.Self.Y) <= 40)
                .OrderBy(v => Math.Abs(v.X - NearestBoundary(v.X))).ThenBy(v => Math.Abs(v.X - a.Self.X)).FirstOrDefault();
            if (mob is null) { await Task.Delay(100); continue; }
            var target = (mob.Slot, mob.Generation);
            // 몬스터에서 가장 가까운 경계를 사이에 두고 좌우로 흔든다. 두 봇은 서로 반대 위상이다.
            int boundary = NearestBoundary(mob.X);
            int center = Math.Abs(mob.X - boundary) <= 70 ? boundary : mob.X;
            int phase = step / 4 % 2 == 0 ? 30 : -30;
            foreach (var (bot, offset) in new[] { (a, phase), (b, -phase) })
                await bot.MoveAsync(Math.Abs(center + offset - bot.Self.X) <= 6 ? 0 : Math.Sign(center + offset - bot.Self.X));
            int columnA = Column(a.Self.X), columnB = Column(b.Self.X);
            if (columnA != lastA) crossings++;
            if (columnB != lastB) crossings++;
            (lastA, lastB) = (columnA, columnB);
            if (step % 12 == 0 && Math.Abs(a.Self.X - mob.X) <= 90 && Math.Abs(b.Self.X - mob.X) <= 90)
            {
                var first = a.Attack(target);
                var second = b.Attack(target);
                await Task.WhenAll(a.Player.Send(PacketId.AttackUse, first), b.Player.Send(PacketId.AttackUse, second));
                attacks[first.AttackId] = (a, target);
                attacks[second.AttackId] = (b, target);
                together++;
                if (columnA != columnB) splitSections++;
            }
            await Task.Delay(50);
        }
        await Task.Delay(3000);

        // 처치 결과: 한 몬스터(slot, generation)를 처치했다는 응답은 하나여야 한다.
        var killed = new Dictionary<(int, int), int>();
        int accepted = 0, targetDead = 0, answered = 0;
        foreach (var bot in new[] { a, b })
            foreach (var result in bot.Player.Seen.OfType<AttackResult>().Where(r => attacks.ContainsKey(r.AttackId) && attacks[r.AttackId].Bot == bot))
            {
                answered++;
                if (result.Accepted) accepted++;
                if (result.Code is "TargetDead" or "StaleTarget") targetDead++;
                if (result.Accepted && result.Killed)
                    killed[attacks[result.AttackId].Target] = killed.GetValueOrDefault(attacks[result.AttackId].Target) + 1;
            }

        // 화면 상태: 이미 있는 handle의 spawn은 중복, despawn한 handle의 delta는 잔상이다.
        int duplicateSpawns = 0, ghosts = 0;
        foreach (var bot in new[] { a, b })
        {
            var live = new HashSet<(int, int)>();
            var gone = new HashSet<(int, int)>();
            foreach (var body in bot.Player.Seen.ToArray())
                switch (body)
                {
                    case SnapshotChunk chunk: foreach (var actor in chunk.Actors) live.Add((actor.Slot, actor.Generation)); break;
                    case ActorSpawn spawn:
                        if (!live.Add((spawn.Actor.Slot, spawn.Actor.Generation))) duplicateSpawns++;
                        gone.Remove((spawn.Actor.Slot, spawn.Actor.Generation)); break;
                    case ActorDespawn despawn: live.Remove((despawn.Slot, despawn.Generation)); gone.Add((despawn.Slot, despawn.Generation)); break;
                    case ActorDelta delta: if (gone.Contains((delta.Slot, delta.Generation))) ghosts++; break;
                    case ActorDeltaBatch batch: ghosts += batch.Deltas.Count(d => gone.Contains((d.Slot, d.Generation))); break;
                }
        }
        long killRows = await lab.SqlAsync("SELECT COUNT(*) FROM CombatKills", true) - killsBefore;
        int doubleKills = killed.Values.Count(count => count > 1);
        using var client = new HttpClient();
        var health = await client.GetStringAsync(Lab.Node + "/health");

        bool ok = together > 0 && crossings > 0 && duplicateSpawns == 0 && ghosts == 0 && doubleKills == 0 && killRows == killed.Count && !health.Contains("\"fatalError\":\"", StringComparison.Ordinal);
        var report = new StringBuilder()
            .AppendLine($"## {label}: section 경계의 동시 공격").AppendLine()
            .AppendLine($"{seconds}초. 동시 공격 {together}쌍(그중 두 사람의 section이 다른 것 {splitSections}쌍), 경계 통과 {crossings}회.")
            .AppendLine($"응답 {answered}/{attacks.Count}, 명중 {accepted}, TargetDead/StaleTarget {targetDead}.")
            .AppendLine($"처치한 몬스터 {killed.Count}, DB 처치 기록 {killRows}, 이중 처치 {doubleKills}, 중복 spawn {duplicateSpawns}, 잔상 {ghosts}.")
            .AppendLine($"판정: {(ok ? "PASS" : "FAIL")}").AppendLine().AppendLine($"종료 시 health: `{health}`");
        File.WriteAllText(lab.Runtime($"boundary-{label}.md"), report.ToString());
        Console.WriteLine(report.ToString());
        return ok;
    }
}
