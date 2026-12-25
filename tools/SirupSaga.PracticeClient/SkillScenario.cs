using System.Text;
using SirupSaga.Content;
using SirupSaga.Protocol;

// 6장 실습: tools/exercises/add-skill.mjs가 만든 콘텐츠 후보로 띄운 서버에서 추가한 공격 스킬을 확인한다.
// 두 사람의 동시 시전, 같은 요청의 재전송, 드롭 소유, 재사용 대기, 사거리 밖, 효과 만료를 관찰한다.
internal static class SkillScenario
{
    // 효과 만료는 초보자의 기존 버프 NimbleFeet(1002, 1레벨 10초)로 본다.
    private const int Skill = 1901, MpCost = 2, Buff = 1002;

    public static async Task<bool> RunAsync(Lab lab)
    {
        if (lab.Content.Abilities.Definitions.All(d => d.SkillId != Skill))
            throw new InvalidOperationException("콘텐츠 후보에 스킬 1901이 없다. tools/exercises/add-skill.mjs를 먼저 실행한다.");
        var report = new StringBuilder().AppendLine("# 6장 실습: 추가한 공격 스킬").AppendLine().AppendLine("| 단계 | 기대 | 관찰 |").AppendLine("|---|---|---|");
        bool ok = true;
        void Row(string step, string expected, string observed, bool pass)
        {
            ok &= pass;
            report.AppendLine($"| {step} | {expected} | {observed}{(pass ? "" : " (**불일치**)")} |");
            Console.WriteLine($"{(pass ? "PASS" : "FAIL")} {step}: {observed}");
        }

        // 배우는 과정은 이 실습의 대상이 아니다. 접속 전에 실습 DB에 배운 상태를 넣는다.
        async Task Prepare(Player player)
        {
            var id = ("id", (object)Guid.Parse(player.Character.CharacterId).ToString("N"));
            await lab.SqlAsync("UPDATE Characters SET Hp=5000,MaxHp=5000 WHERE CharacterId=@id", false, id);
            foreach (int skill in new[] { Skill, Buff })
                await lab.SqlAsync("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,@skill,1)", false, id, ("skill", skill));
        }
        await using var a = await lab.JoinAsync("sa", 1, Prepare);
        await using var b = await lab.JoinAsync("sb", 1, Prepare);
        Guid aId = Guid.Parse(a.Player.Character.CharacterId), bId = Guid.Parse(b.Player.Character.CharacterId);
        Task<long> Stat(string column, Guid id) => lab.SqlAsync($"SELECT {column} FROM Characters WHERE CharacterId=@id", true, ("id", id.ToString("N")));

        async Task<(int Slot, int Generation)> MeetAsync()
        {
            for (int attempt = 0; attempt < 60; attempt++)
            {
                a.Refresh(); b.Refresh();
                // 앞 단계에서 다친 달팽이는 건너뛰고 HP가 가득한 가장 가까운 것을 고른다.
                var mob = a.Actors.Values.Where(v => v.Kind == 3 && v.Hp == 8).OrderBy(v => Math.Abs(v.X - a.Self.X) + Math.Abs(v.Y - a.Self.Y)).FirstOrDefault();
                if (mob is not null && b.Actors.ContainsKey((mob.Slot, mob.Generation)) &&
                    await a.ApproachAsync((mob.Slot, mob.Generation), 20, 80) && await b.ApproachAsync((mob.Slot, mob.Generation), 20, 80))
                    return (mob.Slot, mob.Generation);
                // 다친 달팽이만 남아 있으면 기본 공격으로 마저 처치하고 다시 나타나기를 기다린다.
                if (mob is null && a.NearestMonster() is { } wounded && await a.ApproachAsync((wounded.Slot, wounded.Generation), 20, 80))
                {
                    var attack = a.Attack((wounded.Slot, wounded.Generation));
                    await a.Player.Send(PacketId.AttackUse, attack);
                    await a.Player.Wait<AttackResult>(r => r.AttackId == attack.AttackId);
                }
                await Task.Delay(700);
            }
            throw new InvalidOperationException("두 사람이 함께 때릴 달팽이를 찾지 못했다. 서버를 다시 시작한다.");
        }

        // 능력 상태의 revision을 읽어 시전 요청을 만든다. 요청은 초당 한 번만 받으므로 사이를 둔다.
        static async Task<AbilityFull> StateAsync(Bot bot)
        {
            await Task.Delay(1100);
            var player = bot.Player;
            await player.Send(PacketId.AbilityRequest, new AbilityRequest { MapId = player.Map.MapId, BaselineId = player.Map.BaselineId, SessionGeneration = player.Auth.SessionGeneration, OwnerEpoch = player.Map.OwnerEpoch });
            // 먼저 도착해 쌓인 상태가 아니라 요청 뒤의 마지막 상태를 쓴다.
            await Task.Delay(400);
            bot.Refresh();
            return player.Seen.OfType<AbilityFull>().Last();
        }
        async Task<AbilityUse> CastAsync(Bot bot, (int Slot, int Generation)? target, int skill = Skill)
        {
            var full = await StateAsync(bot);
            int direction = target is { } aimed && bot.Actors.TryGetValue(aimed, out var mob) && mob.X < bot.Self.X ? -1 : 1;
            return new AbilityUse
            {
                Intent = new AbilityInputIntent
                {
                    OperationId = Guid.NewGuid(), Action = (int)AbilityAction.Cast, SkillId = skill, CastSequence = full.LastCastSequence + 1, Direction = direction,
                    Targets = target is { } chosen ? [new AbilityTargetView { Slot = chosen.Slot, Generation = chosen.Generation }] : [],
                    ExpectedStatsRevision = full.StatsRevision, ExpectedInventoryRevision = full.InventoryRevision,
                    ExpectedSkillRevision = full.SkillRevision, ExpectedEffectRevision = full.EffectRevision
                },
                MapId = bot.Player.Map.MapId, BaselineId = bot.Player.Map.BaselineId,
                SessionGeneration = bot.Player.Auth.SessionGeneration, OwnerEpoch = bot.Player.Map.OwnerEpoch
            };
        }
        static async Task<AbilityResult> SendAsync(Bot bot, AbilityUse use)
        {
            await bot.Player.Send(PacketId.AbilityUse, use);
            return await bot.Player.Wait<AbilityResult>(r => r.OperationId == use.Intent.OperationId && r.Status != "Pending");
        }

        // 1. 동시에 시전한다. 고정 피해 5 + 5가 HP 8을 넘으므로 처치는 한 번, 기여는 5와 3이다.
        var target = await MeetAsync();
        var first = await CastAsync(a, target);
        var second = await CastAsync(b, target);
        long expA = await Stat("Exp", aId), expB = await Stat("Exp", bId), mpA = await Stat("Mp", aId);
        var results = await Task.WhenAll(SendAsync(a, first), SendAsync(b, second));
        Row("A와 B가 같은 달팽이에게 동시에 시전", "둘 다 수락", $"A {results[0].Status}, B {results[1].Status}", results.All(r => r.Accepted));
        await Task.Delay(2000);
        long gainA = await Stat("Exp", aId) - expA, gainB = await Stat("Exp", bId) - expB;
        Row("처치 경험치(파티 아님)", "먼저 반영된 쪽 3, 나중 쪽 1", $"A +{gainA}, B +{gainB}", gainA + gainB == 4 && Math.Min(gainA, gainB) == 1);

        // 2. 같은 operation을 다시 보낸다.
        long spent = mpA - await Stat("Mp", aId);
        await Task.Delay(300);
        var again = await SendAsync(a, first);
        long spentAfter = mpA - await Stat("Mp", aId);
        Row("A의 같은 요청을 다시 전송", $"MP는 한 번({MpCost})만 소비", $"{again.Status} {again.Code}, 소비 {spent} → {spentAfter}", spent == MpCost && spentAfter == MpCost);

        // 3. 드롭은 마지막 타격을 한 사람의 것이다. 다른 사람이 먼저 주우려 하면 거절된다.
        a.Refresh();
        var drop = a.Player.Seen.OfType<CombatFull>().LastOrDefault()?.Drops.FirstOrDefault(d => d.OwnerCharacterId == aId || d.OwnerCharacterId == bId);
        if (drop is null) report.AppendLine("| 드롭 줍기 | 소유자만 30초 | 이번 처치에는 드롭이 없었다 |");
        else
        {
            var (owner, other) = drop.OwnerCharacterId == aId ? (a, b) : (b, a);
            long ownerGain = drop.OwnerCharacterId == aId ? gainA : gainB;
            Row("드롭 주인", "마지막 타격을 한 쪽(경험치 1)", $"{(drop.OwnerCharacterId == aId ? "A" : "B")}, 경험치 +{ownerGain}", ownerGain == 1);
            async Task<PickupResult> PickAsync(Bot bot)
            {
                await bot.WalkToAsync(drop.X, 20);
                var pickup = new DropPickup
                {
                    OperationId = Guid.NewGuid(), DropId = drop.DropId, MapId = bot.Player.Map.MapId, BaselineId = bot.Player.Map.BaselineId,
                    SessionGeneration = bot.Player.Auth.SessionGeneration, OwnerEpoch = bot.Player.Map.OwnerEpoch
                };
                await bot.Player.Send(PacketId.DropPickup, pickup);
                return await bot.Player.Wait<PickupResult>(r => r.OperationId == pickup.OperationId && r.Status != "Pending");
            }
            var refused = await PickAsync(other);
            Row("소유자가 아닌 쪽이 먼저 줍기", "거절", refused.Code, !refused.Accepted);
            var taken = await PickAsync(owner);
            Row("소유자가 줍기", "수락", taken.Code, taken.Accepted);
        }

        // 4. 재사용 대기 3초.
        target = await MeetAsync();
        var ready = await CastAsync(a, target);
        var accepted = await SendAsync(a, ready);
        Row("재사용 대기가 끝난 뒤 다시 시전", "수락", $"{accepted.Status} {accepted.Code}", accepted.Accepted);
        // 같은 달팽이가 아직 살아 있다(8 - 5 = 3). 재사용 대기 3초 안에 다시 시전한다.
        var tooSoon = await SendAsync(a, await CastAsync(a, target));
        Row("곧바로 한 번 더 시전", "ability_cooldown", tooSoon.Code, tooSoon.Code == "ability_cooldown");

        // 5. 사거리(가로 120) 밖에서는 비용 없이 거절된다.
        a.Refresh();
        int away = a.Actors[target].X > a.Self.X ? a.Actors[target].X - 220 : a.Actors[target].X + 220;
        await a.WalkToAsync(away, 30);
        await Task.Delay(3000);
        long before = await Stat("Mp", aId);
        var far = await SendAsync(a, await CastAsync(a, target));
        long used = before - await Stat("Mp", aId);
        Row("사거리 밖에서 시전", "ability_target_out_of_range, MP 소비 없음", $"{far.Code}, 소비 {used}", far.Code == "ability_target_out_of_range" && used <= 0);

        // 6. 버프는 지속 시간이 지나면 서버가 지운다.
        var boosted = await SendAsync(a, await CastAsync(a, null, Buff));
        bool on = (await StateAsync(a)).Buffs.Any(v => v.SkillId == Buff);
        await Task.Delay(11_000);
        bool off = !(await StateAsync(a)).Buffs.Any(v => v.SkillId == Buff);
        Row("10초짜리 버프를 걸고 12초 뒤 확인", "걸렸다가 사라짐", $"{boosted.Status}, 직후 {(on ? "있음" : "없음")}, 뒤 {(off ? "없음" : "있음")}", boosted.Accepted && on && off);

        report.AppendLine().AppendLine(ok ? "결과: PASS" : "결과: FAIL");
        var path = lab.Runtime("skill.md");
        await File.WriteAllTextAsync(path, report.ToString());
        Console.WriteLine($"{(ok ? "PASS" : "FAIL")} 저장: {path}");
        return ok;
    }
}
