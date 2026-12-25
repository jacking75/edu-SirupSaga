using System.Text;

// 5장 과제 확인: 발판(id 950, x 200~360, y 240)을 더하기 전과 후에 두 캐릭터가 본 위치를 비교한다.
// --content로 후보 경로를 주면 후보 서버를, 주지 않으면 운영 content 서버를 대상으로 한다.
internal static class FootholdScenario
{
    private const int Map = 100000000, Added = 950, Platform = 240, Ground = 300;

    public static async Task<bool> RunAsync(Lab lab)
    {
        bool added = lab.Content.Preview().Maps.Single(m => m.MapId == Map).Footholds.Any(f => f.Id == Added);
        int expected = added ? Platform : Ground;
        var report = new StringBuilder().AppendLine($"# 5장 과제: 발판 {(added ? "추가 후" : "추가 전")}").AppendLine().AppendLine("| 단계 | 기대 | 관찰 |").AppendLine("|---|---|---|");
        bool ok = true;
        void Row(string step, string expectation, string observed, bool pass)
        {
            ok &= pass;
            report.AppendLine($"| {step} | {expectation} | {observed}{(pass ? "" : " (**불일치**)")} |");
            Console.WriteLine($"{(pass ? "PASS" : "FAIL")} {step}: {observed}");
        }

        // A는 발판보다 위에, B는 바닥에 놓고 접속한다. 접속하면 서버의 중력이 A를 아래로 내린다.
        await using var a = await lab.JoinAsync("fa", 1, player => lab.PlaceAsync(player, Map, 280, 200));
        await using var b = await lab.JoinAsync("fb", 1, player => lab.PlaceAsync(player, Map, 280, Ground));
        var subject = (a.Player.Map.SelfSlot, a.Player.Map.SelfGeneration);
        async Task<(int Own, int Seen)> Heights()
        {
            await Task.Delay(1000);
            a.Refresh(); b.Refresh();
            return (a.Self.Y, b.Actors.TryGetValue(subject, out var view) ? view.Y : int.MinValue);
        }

        var landed = await Heights();
        Row("A가 (280, 200)에서 떨어진다", $"y={expected}에서 멈추고 B에게도 같은 높이", $"A {landed.Own}, B가 본 A {landed.Seen}", landed == (expected, expected));

        // 관심 영역은 가로 600이다. B가 700 떨어지면 A가 B의 화면에서 사라지고, 돌아오면 다시 나타난다.
        await b.WalkToAsync(-430, 20);
        await Task.Delay(500);
        b.Refresh();
        bool gone = !b.Actors.ContainsKey(subject);
        Row("B가 왼쪽으로 700 넘게 멀어진다", "B의 화면에서 A가 사라진다", gone ? "사라짐" : "남아 있음", gone);
        await b.WalkToAsync(280, 20);
        var back = await Heights();
        Row("B가 돌아온다", $"A가 y={expected}에 다시 나타난다", $"B가 본 A {(back.Seen == int.MinValue ? "없음" : back.Seen)}", back.Seen == expected);

        await a.WalkToAsync(430, 10);
        var off = await Heights();
        Row("A가 오른쪽으로 걸어 발판 밖으로 나간다", $"y={Ground}, B에게도 같은 높이", $"A {off.Own}, B가 본 A {off.Seen}", off == (Ground, Ground));

        report.AppendLine().AppendLine(ok ? "결과: PASS" : "결과: FAIL");
        var path = lab.Runtime(added ? "foothold-after.md" : "foothold-before.md");
        await File.WriteAllTextAsync(path, report.ToString());
        Console.WriteLine($"{(ok ? "PASS" : "FAIL")} 저장: {path}");
        return ok;
    }
}
