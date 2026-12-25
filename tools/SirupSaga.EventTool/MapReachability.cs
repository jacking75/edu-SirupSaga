using System.Text.Json;
using SirupSaga.Content;
using SirupSaga.Physics;

/// <summary>
/// 일반 맵 도달 검사다(CL29·CL07). 서버 권위 <see cref="PhysicsEngine"/>로 입력 묶음을 실제로 실행해
/// 입장 지점(character spawn·spawn 포탈·도착 포탈)에서 모든 발판·사다리·포탈에 도달할 수 있는지 확인한다.
/// 도달할 수 없는 발판은 플레이어가 갇히거나 몹이 혼자 남는 실제 결함이다.
/// </summary>
internal static class MapReachability
{
    private const int SampleSpacing = 16;
    private const int MaxTicks = 160;
    private const int GroundedStop = 6;
    private const int PortalRangeX = 48, PortalRangeY = 72; // MovementSystem 포탈 거리 규칙과 같다.

    public sealed record MapReport(int MapId, string Name, int Footholds, int Ladders, int Portals, int[] UnreachedFootholds,
        string[] UnreachedLadders, string[] UnreachedPortals, string[] SpawnErrors, string[] CrowdedFootholds, int Explored);

    public static int Run(string contentRoot, IReadOnlyCollection<int> only, string? reportPath)
    {
        using var document = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(contentRoot, "rules", "maps.json")));
        var maps = document.RootElement.GetProperty("maps").Deserialize<MapContent[]>(ContentCatalog.JsonOptions)!;
        var arrivals = maps.SelectMany(map => map.Portals).Select(portal => (portal.TargetMapId, portal.TargetPortal)).ToHashSet();
        var reports = maps.Where(map => only.Count == 0 || only.Contains(map.MapId)).Select(map => Check(map, arrivals)).ToArray();
        if (only.Count > 0 && reports.Length != only.Count) throw new InvalidDataException("요청한 맵 ID가 content에 없다.");
        var failed = reports.Where(Failed).ToArray();
        foreach (var report in failed)
            Console.WriteLine($"FAIL {report.MapId} {report.Name}: footholds[{string.Join(',', report.UnreachedFootholds)}] ladders[{string.Join(',', report.UnreachedLadders)}] portals[{string.Join(',', report.UnreachedPortals)}] spawns[{string.Join("; ", report.SpawnErrors)}]");
        foreach (var report in reports.Where(report => report.CrowdedFootholds.Length > 0))
            Console.WriteLine($"WARN {report.MapId} 몹 밀집: {string.Join("; ", report.CrowdedFootholds)}");
        if (reportPath is not null)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(reportPath))!);
            File.WriteAllText(reportPath, JsonSerializer.Serialize(new { physicsVersion = PhysicsEngine.Version, maps = reports.Length, failed = failed.Length, reports }, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }) + "\n");
        }
        Console.WriteLine($"Map reachability {(failed.Length == 0 ? "PASS" : "FAIL")}: {PhysicsEngine.Version}, {reports.Length} maps, {reports.Sum(r => r.Footholds)} footholds, {reports.Sum(r => r.Ladders)} ladders, {reports.Sum(r => r.Portals)} portals, failed {failed.Length}.");
        return failed.Length == 0 ? 0 : 1;
    }

    private static bool Failed(MapReport report) =>
        report.UnreachedFootholds.Length > 0 || report.UnreachedLadders.Length > 0 || report.UnreachedPortals.Length > 0 || report.SpawnErrors.Length > 0;

    public static MapReport Check(MapContent map, IReadOnlySet<(int MapId, string PortalId)> arrivals)
    {
        var world = PhysicsWorld.FromMap(map);
        var reachedFootholds = new HashSet<int>();
        var reachedLadders = new HashSet<string>();
        var reachedPortals = new HashSet<string>();
        var explored = new HashSet<(int Foothold, int X)>();
        var ladderExplored = new HashSet<(string Ladder, int Y)>();
        var queue = new Queue<PhysicsState>();

        void Observe(PhysicsState state)
        {
            foreach (var portal in map.Portals)
                if (Math.Abs((long)state.X - PhysicsEngine.ToFixed(portal.X)) <= PhysicsEngine.ToFixed(PortalRangeX) &&
                    Math.Abs((long)state.Y - PhysicsEngine.ToFixed(portal.Y)) <= PhysicsEngine.ToFixed(PortalRangeY))
                    reachedPortals.Add(portal.Id);
            if (state.ClimbingId is { } ladderId && reachedLadders.Add(ladderId))
            {
                var ladder = map.Ladders.Single(l => l.Id == ladderId);
                for (int y = ladder.Y1; y <= ladder.Y2; y += 20) EnqueueLadder(ladder, y);
                EnqueueLadder(ladder, ladder.Y2);
            }
            if (state.FootholdId != 0 && reachedFootholds.Add(state.FootholdId)) Reach(state.FootholdId);
        }
        void Reach(int footholdId)
        {
            // 지면에 닿은 발판은 걸어서 끝까지 갈 수 있다. 일정 간격과 양 끝, 겹치는 사다리 위치를 출발점으로 둔다.
            var foothold = map.Footholds.Single(f => f.Id == footholdId);
            var xs = new SortedSet<int> { foothold.X1, foothold.X2 };
            for (int x = foothold.X1; x <= foothold.X2; x += SampleSpacing) xs.Add(x);
            foreach (var ladder in map.Ladders.Where(l => l.X >= foothold.X1 && l.X <= foothold.X2)) xs.Add(ladder.X);
            foreach (var portal in map.Portals.Where(p => p.X >= foothold.X1 && p.X <= foothold.X2)) xs.Add(portal.X);
            foreach (var x in xs)
            {
                var standX = Math.Clamp(x, Math.Max(foothold.X1, map.Bounds.X + world.HalfWidth), Math.Min(foothold.X2, map.Bounds.X + map.Bounds.Width - world.HalfWidth));
                if (!explored.Add((footholdId, standX))) continue;
                var y = foothold.Y1 + (int)((long)(standX - foothold.X1) * (foothold.Y2 - foothold.Y1) / (foothold.X2 - foothold.X1));
                var state = PhysicsEngine.CreateState(world, standX, y);
                if (state.FootholdId == 0) continue;
                queue.Enqueue(state);
            }
        }
        void EnqueueLadder(Ladder ladder, int y)
        {
            if (!ladderExplored.Add((ladder.Id, y))) return;
            queue.Enqueue(new PhysicsState(PhysicsEngine.ToFixed(ladder.X), PhysicsEngine.ToFixed(Math.Clamp(y, ladder.Y1, ladder.Y2)), ClimbingId: ladder.Id, Action: "climb"));
        }
        PhysicsState Settle(PhysicsState state)
        {
            for (int tick = 0; tick < MaxTicks * 2 && (state.FootholdId == 0 || state.Vx != 0) && state.ClimbingId is null; tick++)
            {
                state = PhysicsEngine.StepTick(world, state, new());
                Observe(state);
            }
            return state;
        }

        // 입장 지점: 캐릭터 spawn, spawn 종류 포탈, 어떤 포탈이 실제로 가리키는 도착 포탈이다.
        // event-box(루디 번호상자)는 서버 규칙이 다음 층으로 옮기므로 상자 위치를 입장 지점으로 둔다(물리 도달 대상이 아니다).
        var entries = map.Spawns.Where(s => s.ContentId.StartsWith("character:", StringComparison.Ordinal)).Select(s => (s.X, s.Y))
            .Concat(map.Portals.Where(p => p.Kind is "spawn" or "event-box" || arrivals.Contains((map.MapId, p.Id))).Select(p => (p.X, p.Y))).Distinct().ToArray();
        foreach (var (x, y) in entries)
        {
            var clampedX = Math.Clamp(x, map.Bounds.X + world.HalfWidth, map.Bounds.X + map.Bounds.Width - world.HalfWidth);
            var start = PhysicsEngine.CreateState(world, clampedX, Math.Clamp(y, map.Bounds.Y + world.Height, map.Bounds.Y + map.Bounds.Height));
            Observe(start);
            Observe(Settle(start));
        }

        while (queue.Count > 0)
        {
            var origin = queue.Dequeue();
            foreach (var macro in Macros(world, origin))
            {
                // 지면에 GroundedStop tick 연속 머무르면 멈춘다. 발판 위 이동은 SampleSpacing 간격 출발점이 덮는다.
                var state = origin; int grounded = 0;
                foreach (var (ticks, input) in macro)
                {
                    for (int tick = 0; tick < ticks && grounded < GroundedStop; tick++)
                    {
                        state = PhysicsEngine.StepTick(world, state, input);
                        Observe(state);
                        grounded = state.FootholdId != 0 && state.ClimbingId is null ? grounded + 1 : 0;
                    }
                    if (grounded >= GroundedStop) break;
                }
                if (grounded < GroundedStop) Observe(Settle(state));
            }
        }

        var spawnErrors = new List<string>();
        var crowded = new List<string>();
        foreach (var spawn in map.Spawns.Where(s => !s.ContentId.StartsWith("character:", StringComparison.Ordinal)))
        {
            var foothold = map.Footholds.FirstOrDefault(f => f.Id == spawn.FootholdId);
            if (foothold is null) { spawnErrors.Add($"{spawn.Id}: 발판 {spawn.FootholdId} 없음"); continue; }
            if (spawn.X < foothold.X1 || spawn.X > foothold.X2) { spawnErrors.Add($"{spawn.Id}: 발판 x 범위 밖"); continue; }
            var surface = foothold.Y1 + (int)((long)(spawn.X - foothold.X1) * (foothold.Y2 - foothold.Y1) / (foothold.X2 - foothold.X1));
            if (Math.Abs(surface - spawn.Y) > 2) spawnErrors.Add($"{spawn.Id}: 발판 위가 아님(y {spawn.Y}, 지면 {surface})");
        }
        foreach (var group in map.Spawns.Where(s => s.ContentId.StartsWith("mob:", StringComparison.Ordinal)).GroupBy(s => s.FootholdId))
        {
            var foothold = map.Footholds.FirstOrDefault(f => f.Id == group.Key);
            if (foothold is null) continue;
            // 자체 결정 기준: 몹 하나당 발판 길이 60px 미만이면 밀집으로 보고만 한다.
            if (group.Count() > 1 && (foothold.X2 - foothold.X1) / group.Count() < 60)
                crowded.Add($"발판 {group.Key} 길이 {foothold.X2 - foothold.X1}px에 몹 {group.Count()}마리");
        }
        return new MapReport(map.MapId, map.Name, map.Footholds.Length, map.Ladders.Length, map.Portals.Length,
            map.Footholds.Select(f => f.Id).Where(id => !reachedFootholds.Contains(id)).ToArray(),
            map.Ladders.Select(l => l.Id).Where(id => !reachedLadders.Contains(id)).ToArray(),
            map.Portals.Where(p => p.Kind != "spawn").Select(p => p.Id).Where(id => !reachedPortals.Contains(id)).ToArray(),
            spawnErrors.ToArray(), crowded.ToArray(), explored.Count + ladderExplored.Count);
    }

    private static IEnumerable<(int Ticks, PhysicsInput Input)[]> Macros(PhysicsWorld world, PhysicsState origin)
    {
        if (origin.ClimbingId is not null)
        {
            yield return [(MaxTicks, new(Vertical: -1))];
            yield return [(MaxTicks, new(Vertical: 1))];
            foreach (var side in new[] { -1, 0, 1 })
            {
                yield return [(1, new(Horizontal: side, Jump: true)), (MaxTicks, new(Horizontal: side))];
                yield return [(1, new(Horizontal: side, Jump: true)), (MaxTicks, new())];
            }
            yield break;
        }
        foreach (var side in new[] { -1, 1 })
        {
            // 걸어서 끝에서 떨어지기(누른 채·뗀 채), 달려서 점프(멀리), 제자리 점프 후 방향 입력, 반대 입력.
            yield return [(MaxTicks, new(Horizontal: side))];
            yield return [(3, new(Horizontal: side)), (1, new(Horizontal: side, Jump: true)), (MaxTicks, new(Horizontal: side))];
            yield return [(1, new(Horizontal: side, Jump: true)), (MaxTicks, new(Horizontal: side))];
            yield return [(3, new(Horizontal: side)), (1, new(Horizontal: side, Jump: true)), (MaxTicks, new())];
            yield return [(3, new(Horizontal: side)), (1, new(Horizontal: side, Jump: true)), (6, new()), (MaxTicks, new(Horizontal: -side))];
            if (world.Swim)
            {
                yield return [(MaxTicks, new(Horizontal: side, Vertical: -1))];
                yield return [(MaxTicks / 4, new(Vertical: -1)), (MaxTicks, new(Horizontal: side))];
            }
        }
        yield return [(1, new(Jump: true)), (MaxTicks, new())];
        yield return [(1, new(DropThrough: true)), (MaxTicks, new())];
        yield return [(1, new(Vertical: 1, DropThrough: true)), (MaxTicks, new())];
        yield return [(MaxTicks, new(Vertical: -1))];
        yield return [(MaxTicks, new(Vertical: 1))];
        if (world.Swim) yield return [(MaxTicks, new(Vertical: -1))];
    }
}
