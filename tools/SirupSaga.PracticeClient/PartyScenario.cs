using System.Text;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

// 6·8장 실습: 탈퇴, 맵 이동, 재접속 뒤의 처치에서 누가 경험치를 받는지 확인한다.
// 분배 대상은 처치 다음 0에서 그 시점의 파티 투영(1초 주기 갱신)과 같은 맵의 접속자로 정해진다.
internal static class PartyScenario
{
    private const int Map = 100000000, OtherMap = 100000001;

    public static async Task<bool> RunAsync(Lab lab)
    {
        var report = new StringBuilder().AppendLine("# 6·8장 실습: 파티 구성이 바뀐 뒤의 경험치").AppendLine().AppendLine("| 처치 때의 상태 | 기대 (A, B) | 관찰 (A, B) |").AppendLine("|---|---|---|");
        bool ok = true;
        Task Sturdy(Player player) => lab.SqlAsync("UPDATE Characters SET Hp=5000,MaxHp=5000 WHERE CharacterId=@id", false,
            ("id", Guid.Parse(player.Character.CharacterId).ToString("N")));
        await using var a = await lab.JoinAsync("qa", 1, Sturdy, 900);
        var b = await lab.JoinAsync("qb", 1, Sturdy, 900);
        var bAccount = b.Player;
        string aId = Guid.Parse(a.Player.Character.CharacterId).ToString("N"), bId = Guid.Parse(b.Player.Character.CharacterId).ToString("N");
        var bTarget = Guid.Parse(b.Player.Character.CharacterId);
        Task<long> Exp(string id) => lab.SqlAsync("SELECT Exp FROM Characters WHERE CharacterId=@id", true, ("id", id));

        async Task KillAsync()
        {
            for (int attempt = 0; attempt < 60; attempt++)
            {
                a.Refresh();
                var mob = a.NearestMonster();
                if (mob is null || !await a.ApproachAsync((mob.Slot, mob.Generation), 20, 80)) { await Task.Delay(500); continue; }
                for (int swing = 0; swing < 12; swing++)
                {
                    await a.ApproachAsync((mob.Slot, mob.Generation), 20, 80);
                    var attack = a.Attack((mob.Slot, mob.Generation));
                    await a.Player.Send(PacketId.AttackUse, attack);
                    var result = await a.Player.Wait<AttackResult>(r => r.AttackId == attack.AttackId);
                    if (result.Killed) return;
                    if (result.Code is "TargetDead" or "StaleTarget") break;
                    await Task.Delay(550);
                }
            }
            throw new InvalidOperationException("처치할 몬스터를 찾지 못했다.");
        }
        async Task Case(string state, string expected, Func<long, long, bool> check)
        {
            long beforeA = await Exp(aId), beforeB = await Exp(bId);
            await KillAsync();
            await Task.Delay(2500);
            long gainA = await Exp(aId) - beforeA, gainB = await Exp(bId) - beforeB;
            bool pass = check(gainA, gainB);
            ok &= pass;
            report.AppendLine($"| {state} | {expected} | +{gainA}, +{gainB}{(pass ? "" : " (**불일치**)")} |");
            Console.WriteLine($"{(pass ? "PASS" : "FAIL")} {state}: A +{gainA}, B +{gainB}");
        }
        static long Revision(Player player) => player.Seen.OfType<SocialFull>().LastOrDefault()?.Revision ?? player.Social.Revision;
        static async Task SocialAsync(Player player, SocialIntent intent)
        {
            await player.Send(PacketId.SocialUse, player.Use(intent));
            var result = await player.Wait<SocialResult>(r => r.OperationId == intent.OperationId && r.Code != "Pending");
            if (!result.Accepted) throw new PersistenceException("social_" + result.Code);
        }
        async Task InviteAsync()
        {
            await Task.Delay(1500);
            var party = a.Player.Seen.OfType<SocialFull>().Last(s => s.PartyId != Guid.Empty);
            await SocialAsync(a.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = (int)SocialAction.PartyInvite, TargetName = b.Player.Character.Name, ExpectedRevision = party.Revision });
            var invited = await b.Player.Wait<SocialFull>(s => s.Invitations.Any(i => i.ToCharacterId == bTarget && i.PartyId == party.PartyId));
            b.Player.Social = invited;
            await SocialAsync(b.Player, new SocialIntent
            {
                OperationId = Guid.NewGuid(), Action = (int)SocialAction.PartyAccept,
                InvitationId = invited.Invitations.First(i => i.PartyId == party.PartyId).InvitationId, ExpectedRevision = Revision(b.Player)
            });
            await Task.Delay(1500);
        }
        // 접속을 끊고 저장 위치를 옮긴 뒤 다시 들어간다(실습 도구에서만 위치를 바꾼다).
        async Task MoveBAsync(int map)
        {
            var player = lab.NewPlayer(900);
            await b.Player.DisposeAsync();
            // 계정 이름과 비밀번호는 처음 만든 Player만 갖고 있다.
            await player.SignIn(bAccount);
            var ticket = await player.TicketAfterRelease(1);
            await lab.PlaceAsync(player, map, map == Map ? 0 : 100, 300);
            await player.Authenticate(lab.Content, ticket);
            b = new Bot(player);
            await Task.Delay(2000);
        }

        try
        {
            await SocialAsync(a.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = (int)SocialAction.PartyCreate, ExpectedRevision = Revision(a.Player) });
            await InviteAsync();
            await Case("파티, 둘 다 같은 맵", "2와 1로 나눔", (x, y) => x + y == 3 && x > 0 && y > 0);

            await SocialAsync(b.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = (int)SocialAction.PartyLeave, ExpectedRevision = Revision(b.Player) });
            await Task.Delay(2000);
            await Case("B가 탈퇴한 뒤", "+3, +0", (x, y) => x == 3 && y == 0);

            await InviteAsync();
            await MoveBAsync(OtherMap);
            await Case("다시 가입했고 B가 다른 맵에 있음", "+3, +0", (x, y) => x == 3 && y == 0);

            await MoveBAsync(Map);
            await Case("B가 같은 맵으로 다시 접속", "2와 1로 나눔", (x, y) => x + y == 3 && x > 0 && y > 0);
        }
        finally { await b.DisposeAsync(); }

        report.AppendLine().AppendLine(ok ? "결과: PASS" : "결과: FAIL");
        var path = lab.Runtime("party.md");
        await File.WriteAllTextAsync(path, report.ToString());
        Console.WriteLine($"{(ok ? "PASS" : "FAIL")} 저장: {path}");
        return ok;
    }
}
