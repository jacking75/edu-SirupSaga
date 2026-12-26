using System.Diagnostics;
using System.Text;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

// 종합 실습: 두 캐릭터가 파티로 달팽이를 잡아 껍질을 모으고 제작 NPC에게 반납한다.
// 마지막 확인 응답을 받기 전에 연결을 끊고 다른 채널로 옮긴 뒤 소지품과 영수증을 다시 본다.
// 서버를 collect-handin.mjs가 만든 콘텐츠 후보로 시작해야 한다.
internal static class HandinScenario
{
    private const int Shell = 4000019, Reward = 2000000, ShellsNeeded = 2;
    // NpcAction: Yes=2, Choose=4, Number=5
    private const int Yes = 2, Choose = 4, Number = 5;

    public static async Task<bool> RunAsync(Lab lab, int cutMs)
    {
        var report = new StringBuilder().AppendLine("# 종합 실습: 파티 사냥과 수집품 반납").AppendLine().AppendLine("| 단계 | 기대 | 관찰 |").AppendLine("|---|---|---|");
        bool ok = true;
        void Row(string step, string expected, string observed, bool pass)
        {
            ok &= pass;
            report.AppendLine($"| {step} | {expected} | {observed}{(pass ? "" : " (**불일치**)")} |");
            Console.WriteLine($"{(pass ? "PASS" : "FAIL")} {step}: {observed}");
        }

        // 사망은 이 실습의 대상이 아니다. 긴 사냥 동안 접촉 피해로 죽지 않도록 HP를 올려 둔다.
        Task Sturdy(Player player) => lab.SqlAsync("UPDATE Characters SET Hp=5000,MaxHp=5000 WHERE CharacterId=@id", false,
            ("id", Guid.Parse(player.Character.CharacterId).ToString("N")));
        await using var a = await lab.JoinAsync("ha", 1, Sturdy, 900);
        await using var b = await lab.JoinAsync("hb", 1, Sturdy, 900);
        var aId = Guid.Parse(a.Player.Character.CharacterId);
        var bId = Guid.Parse(b.Player.Character.CharacterId);

        // 1. 파티
        await SocialAsync(a.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = 4, ExpectedRevision = Revision(a.Player) });
        var party = await a.Player.Wait<SocialFull>(s => s.PartyId != Guid.Empty);
        a.Player.Social = party;
        await SocialAsync(a.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = 5, TargetName = b.Player.Character.Name, ExpectedRevision = party.Revision });
        var invited = await b.Player.Wait<SocialFull>(s => s.Invitations.Any(i => i.ToCharacterId == bId && i.PartyId == party.PartyId));
        b.Player.Social = invited;
        await SocialAsync(b.Player, new SocialIntent { OperationId = Guid.NewGuid(), Action = 6, InvitationId = invited.Invitations.First(i => i.PartyId == party.PartyId).InvitationId, ExpectedRevision = invited.Revision });
        var joined = await b.Player.Wait<SocialFull>(s => s.PartyId == party.PartyId && s.PartyMembers.Length == 2);
        Row("A가 파티를 만들고 B를 초대, B 수락", "파티 2명", $"{joined.PartyMembers.Length}명", joined.PartyMembers.Length == 2);
        // A의 GameNode가 파티 투영을 새로 읽을 때까지 기다린다(1초 주기).
        await Task.Delay(1500);

        // 2. 사냥과 줍기
        long expA = await Exp(lab, aId), expB = await Exp(lab, bId);
        int kills = 0, shells = 0;
        var clock = Stopwatch.StartNew();
        while (shells < ShellsNeeded && clock.Elapsed.TotalSeconds < 600)
        {
            var mob = await WaitMonsterAsync(a);
            if (!await a.ApproachAsync((mob.Slot, mob.Generation), 20, 80)) continue;
            bool killed = false;
            for (int swing = 0; swing < 12 && !killed; swing++)
            {
                await a.ApproachAsync((mob.Slot, mob.Generation), 20, 80);
                var attack = a.Attack((mob.Slot, mob.Generation));
                await a.Player.Send(PacketId.AttackUse, attack);
                var result = await a.Player.Wait<AttackResult>(r => r.AttackId == attack.AttackId);
                killed = result.Killed || result.Code is "TargetDead" or "StaleTarget";
                await Task.Delay(550);
            }
            if (!killed) continue;
            kills++;
            await Task.Delay(1200);
            a.Refresh();
            var drops = a.Player.Seen.OfType<CombatFull>().LastOrDefault()?.Drops ?? [];
            foreach (var drop in drops.Where(d => !d.IsMesos && d.ItemId == Shell && d.OwnerCharacterId == aId))
            {
                if (!await a.WalkToAsync(drop.X, 20)) continue;
                var pickup = new DropPickup
                {
                    OperationId = Guid.NewGuid(), DropId = drop.DropId, MapId = a.Player.Map.MapId, BaselineId = a.Player.Map.BaselineId,
                    SessionGeneration = a.Player.Auth.SessionGeneration, OwnerEpoch = a.Player.Map.OwnerEpoch
                };
                await a.Player.Send(PacketId.DropPickup, pickup);
                var picked = await a.Player.Wait<PickupResult>(r => r.OperationId == pickup.OperationId && r.Status != "Pending");
                if (picked.Accepted) shells++;
            }
            Console.WriteLine($"  처치 {kills}회, 껍질 {shells}개 ({clock.Elapsed.TotalSeconds:0}초)");
        }
        long gainA = await Exp(lab, aId) - expA, gainB = await Exp(lab, bId) - expB;
        Row($"달팽이 {kills}마리 처치", $"EXP 총 {kills * 3}을 파티가 나눔", $"A +{gainA}, B +{gainB}", gainA + gainB == kills * 3 && gainB > 0);
        Row("껍질 줍기", $"{ShellsNeeded}개 이상", $"{shells}개", shells >= ShellsNeeded);
        if (shells < ShellsNeeded) return Finish(lab, report, false);

        // 3. NPC 앞으로 이동. 사다리를 오르는 대신 접속을 끊고 저장 위치를 옮긴다(실습 도구에서만).
        await a.Player.DisposeAsync();
        var again = lab.NewPlayer(900);
        await again.SignIn(a.Player);
        var ticket = await again.TicketAfterRelease(1);
        await lab.PlaceAsync(again, 100000000, 440, 100);
        await again.Authenticate(lab.Content, ticket);
        var actors = await SnapshotAsync(again);
        var npc = actors.First(v => v.ContentId.Contains("1022004", StringComparison.Ordinal));
        await again.RequestAssets();
        var before = Count(again.Inventory);
        long potionsBefore = before.GetValueOrDefault(Reward), shellsBefore = before.GetValueOrDefault(Shell);
        Row("NPC 앞에서 다시 접속", "저장된 껍질이 그대로", $"껍질 {shellsBefore}, 포션 {potionsBefore}", shellsBefore >= ShellsNeeded);

        // 4. 반납 대화
        var open = new NpcOpen
        {
            Intent = new NpcOpenIntent { OperationId = Guid.NewGuid(), ActorSlot = npc.Slot, ActorGeneration = npc.Generation },
            MapId = again.Map.MapId, BaselineId = again.Map.BaselineId, SessionGeneration = again.Auth.SessionGeneration, OwnerEpoch = again.Map.OwnerEpoch
        };
        await again.Send(PacketId.NpcOpen, open);
        var reply = await NpcAsync(again, open.Intent.OperationId);
        Row("제작 NPC와 대화 열기", "Accepted", reply.Code, reply.Accepted);
        NpcUse Step(int action, int choice = 0, long number = 0) => new()
        {
            Intent = new NpcInputIntent
            {
                OperationId = Guid.NewGuid(), ConversationId = reply.ConversationId, ExpectedStepId = reply.StepId, Action = action,
                Choice = choice, Number = number, ExpectedInventoryRevision = again.Inventory.Revision
            },
            MapId = again.Map.MapId, BaselineId = again.Map.BaselineId, SessionGeneration = again.Auth.SessionGeneration, OwnerEpoch = again.Map.OwnerEpoch
        };
        foreach (var (label, action, choice, number) in new[] { ("기타 제작 선택", Choose, 2, 0), ("껍질 반납 조합식 선택", Choose, 3, 0), ("수량 1 입력", Number, 0, 1) })
        {
            var use = Step(action, choice, number);
            await again.Send(PacketId.NpcUse, use);
            reply = await NpcAsync(again, use.Intent.OperationId);
            Row(label, "Accepted", reply.Code, reply.Accepted);
        }

        // 5. 확인을 보내고 응답을 읽기 전에 연결을 끊는다.
        var confirm = Step(Yes);
        await again.Send(PacketId.NpcUse, confirm);
        // 반납 확인을 보낸 뒤 이 시간이 지나면 끊는다. 짧으면 커밋 앞, 길면 커밋 뒤가 된다.
        await Task.Delay(cutMs);
        await again.DisposeAsync();
        var moved = lab.NewPlayer(900);
        await moved.SignIn(a.Player);
        await moved.Authenticate(lab.Content, await moved.TicketAfterRelease(2));
        await moved.RequestAssets();
        var after = Count(moved.Inventory);
        var operation = confirm.Intent.OperationId.ToString("N");
        long receipts = await lab.SqlAsync("SELECT COUNT(*) FROM NpcOperations WHERE OperationId=@id", true, ("id", operation));
        bool committed = receipts == 1;
        Row("확인 직후 연결 끊기 → 채널 2로 재접속", "반납이 전부 반영되었거나 전혀 반영되지 않음",
            $"영수증 {receipts}, 껍질 {after.GetValueOrDefault(Shell)}, 포션 {after.GetValueOrDefault(Reward)}",
            receipts <= 1 && after.GetValueOrDefault(Shell) == shellsBefore - (committed ? ShellsNeeded : 0) && after.GetValueOrDefault(Reward) == potionsBefore + (committed ? 1 : 0));

        // 6. 같은 요청을 같은 OperationId로 다시 보낸다.
        var resend = new NpcUse
        {
            Intent = confirm.Intent, MapId = moved.Map.MapId, BaselineId = moved.Map.BaselineId,
            SessionGeneration = moved.Auth.SessionGeneration, OwnerEpoch = moved.Map.OwnerEpoch
        };
        await moved.Send(PacketId.NpcUse, resend);
        var replayed = await NpcAsync(moved, confirm.Intent.OperationId);
        moved.Discard();
        // 서버는 InventoryRequest를 접속마다 1초에 한 번만 받고 나머지는 응답 없이 버린다.
        await Task.Delay(1100);
        await moved.RequestAssets();
        var final = Count(moved.Inventory);
        long finalReceipts = await lab.SqlAsync("SELECT COUNT(*) FROM NpcOperations WHERE OperationId=@id", true, ("id", operation));
        Row("같은 OperationId로 다시 보내기", "보상이 두 번 지급되지 않음",
            $"{replayed.Code}, 영수증 {finalReceipts}, 껍질 {final.GetValueOrDefault(Shell)}, 포션 {final.GetValueOrDefault(Reward)}",
            finalReceipts <= 1 && final.GetValueOrDefault(Reward) <= potionsBefore + 1 && final.GetValueOrDefault(Shell) >= shellsBefore - ShellsNeeded);

        // 7. 결과를 모를 때 클라이언트가 확인하는 요청이다. 아무것도 다시 적용하지 않고 영수증을 돌려준다.
        await moved.Send(PacketId.NpcQuery, new NpcQuery
        {
            Intent = confirm.Intent, MapId = moved.Map.MapId, BaselineId = moved.Map.BaselineId,
            SessionGeneration = moved.Auth.SessionGeneration, OwnerEpoch = moved.Map.OwnerEpoch
        });
        var queried = await NpcAsync(moved, confirm.Intent.OperationId);
        Row("NpcQuery로 결과 확인", "영수증이 있으면 Committed, 없으면 NotFound", $"{queried.Status} ({queried.Code})",
            queried.Status == (finalReceipts == 1 ? "Committed" : "NotFound"));
        await moved.DisposeAsync();
        return Finish(lab, report, ok);
    }

    private static bool Finish(Lab lab, StringBuilder report, bool ok)
    {
        File.WriteAllText(lab.Runtime("handin.md"), report.ToString());
        Console.WriteLine(report.ToString());
        return ok;
    }

    private static long Revision(Player player) => player.Seen.OfType<SocialFull>().LastOrDefault()?.Revision ?? player.Social.Revision;

    private static async Task SocialAsync(Player player, SocialIntent intent)
    {
        await player.Send(PacketId.SocialUse, player.Use(intent));
        var result = await player.Wait<SocialResult>(r => r.OperationId == intent.OperationId && r.Code != "Pending");
        if (!result.Accepted) throw new PersistenceException("social_" + result.Code);
    }

    // 레벨이 오르면 Exp 열은 줄어든다. 지난 레벨의 요구량을 더한 누적값으로 센다.
    private static async Task<long> Exp(Lab lab, Guid id)
    {
        long level = await lab.SqlAsync("SELECT Level FROM Characters WHERE CharacterId=@id", true, ("id", id.ToString("N")));
        long total = await lab.SqlAsync("SELECT Exp FROM Characters WHERE CharacterId=@id", true, ("id", id.ToString("N")));
        for (int passed = 1; passed < level; passed++) total += lab.Content.Combat.ExpToNext(passed);
        return total;
    }

    private static async Task<ActorView> WaitMonsterAsync(Bot bot)
    {
        var clock = Stopwatch.StartNew();
        while (clock.Elapsed.TotalSeconds < 30)
        {
            bot.Refresh();
            if (bot.NearestMonster() is { } monster) return monster;
            // 다시 나타난 몬스터는 ActorSpawn으로 온다.
            await Task.Delay(200);
        }
        throw new InvalidOperationException("몬스터가 다시 나타나지 않았다.");
    }

    private static async Task<List<ActorView>> SnapshotAsync(Player player)
    {
        var actors = new List<ActorView>();
        for (int chunk = 0; chunk < player.Map.ChunkCount; chunk++)
            actors.AddRange((await player.Wait<SnapshotChunk>(s => s.SnapshotId == player.Map.SnapshotId)).Actors);
        return actors;
    }

    private static async Task<NpcResult> NpcAsync(Player player, Guid operation) =>
        await player.Wait<NpcResult>(r => r.OperationId == operation && r.Status != "Pending" && r.Code != "Pending");

    private static Dictionary<int, long> Count(InventoryFull inventory) =>
        inventory.Items.GroupBy(i => i.ItemId).ToDictionary(g => g.Key, g => g.Sum(i => (long)i.Quantity));
}
