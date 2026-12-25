using System.Diagnostics;
using System.Text;
using System.Text.Json;
using SirupSaga.Protocol;

// 6장 실습: 같은 드롭을 두 사람이 주우려 하는 경우와 가방이 가득 찬 경우를 실제 서버에서 확인한다.
// 드롭은 30초 동안 주인만, 그 뒤 120초에 사라질 때까지는 누구나 주울 수 있다.
internal static class PickupScenario
{
    private const int Filler = 4000000, EtcSlots = 24;

    public static async Task<bool> RunAsync(Lab lab)
    {
        var report = new StringBuilder().AppendLine("# 6장 실습: 드롭 줍기의 경합과 가득 찬 가방").AppendLine().AppendLine("| 단계 | 기대 | 관찰 |").AppendLine("|---|---|---|");
        bool ok = true;
        void Row(string step, string expected, string observed, bool pass)
        {
            ok &= pass;
            report.AppendLine($"| {step} | {expected} | {observed}{(pass ? "" : " (**불일치**)")} |");
            Console.WriteLine($"{(pass ? "PASS" : "FAIL")} {step}: {observed}");
        }
        static string Id(Player player) => Guid.Parse(player.Character.CharacterId).ToString("N");
        Task Sturdy(Player player) => lab.SqlAsync("UPDATE Characters SET Hp=5000,MaxHp=5000 WHERE CharacterId=@id", false, ("id", Id(player)));

        // A의 기타 탭 24칸을 다른 아이템으로 채운다. 새 기타 아이템을 받을 자리가 없다.
        async Task FullBag(Player player)
        {
            await Sturdy(player);
            for (int slot = 1; slot <= EtcSlots; slot++)
            {
                var item = lab.Content.Items.CreateItem(Filler, 1, Guid.NewGuid(), _ => 0);
                await lab.SqlAsync("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) " +
                    "VALUES(@instance,@id,@item,@category,@slot,@quantity,@flags,@expires,@upgrades,@scroll,@stats)", false,
                    ("instance", item.InstanceId.ToString("N")), ("id", Id(player)), ("item", item.ItemId), ("category", item.Category), ("slot", slot),
                    ("quantity", item.Quantity), ("flags", item.Flags), ("expires", item.ExpiresAt), ("upgrades", item.UpgradeSlots),
                    ("scroll", item.ScrollLevel), ("stats", JsonSerializer.Serialize(item.Stats)));
            }
        }
        await using var a = await lab.JoinAsync("pa", 1, FullBag, 900);
        await using var b = await lab.JoinAsync("pb", 1, Sturdy, 900);
        Guid aId = Guid.Parse(a.Player.Character.CharacterId);

        Task<long> Count(Player player, int item) => lab.SqlAsync("SELECT COALESCE(SUM(Quantity),0) FROM InventoryItems WHERE CharacterId=@id AND ItemId=@item", true,
            ("id", Id(player)), ("item", item));
        Task<long> Mesos(Player player) => lab.SqlAsync("SELECT Mesos FROM Characters WHERE CharacterId=@id", true, ("id", Id(player)));

        static DropPickup Request(Bot bot, Guid dropId) => new()
        {
            OperationId = Guid.NewGuid(), DropId = dropId, MapId = bot.Player.Map.MapId, BaselineId = bot.Player.Map.BaselineId,
            SessionGeneration = bot.Player.Auth.SessionGeneration, OwnerEpoch = bot.Player.Map.OwnerEpoch
        };
        static async Task<PickupResult> SendAsync(Bot bot, DropPickup pickup)
        {
            await bot.Player.Send(PacketId.DropPickup, pickup);
            return await bot.Player.Wait<PickupResult>(r => r.OperationId == pickup.OperationId && r.Status != "Pending");
        }

        // 1. A가 달팽이를 잡아 기타 아이템과 메소가 함께 떨어질 때까지 사냥한다.
        var clock = Stopwatch.StartNew();
        var age = new Stopwatch();
        Guid itemDrop = default, mesoDrop = default;
        int itemId = 0, itemX = 0, mesoX = 0;
        long itemQuantity = 0, mesoQuantity = 0;
        var seen = new HashSet<Guid>();
        int kills = 0;
        while (itemDrop == default && clock.Elapsed.TotalSeconds < 600)
        {
            a.Refresh();
            var mob = a.NearestMonster();
            if (mob is null || !await a.ApproachAsync((mob.Slot, mob.Generation), 20, 80)) { await Task.Delay(500); continue; }
            bool killed = false;
            for (int swing = 0; swing < 12 && !killed; swing++)
            {
                await a.ApproachAsync((mob.Slot, mob.Generation), 20, 80);
                var attack = a.Attack((mob.Slot, mob.Generation));
                await a.Player.Send(PacketId.AttackUse, attack);
                var result = await a.Player.Wait<AttackResult>(r => r.AttackId == attack.AttackId);
                killed = result.Killed;
                if (result.Code is "TargetDead" or "StaleTarget") break;
                if (!killed) await Task.Delay(550);
            }
            if (!killed) continue;
            kills++;
            var born = Stopwatch.StartNew();
            await Task.Delay(1200);
            a.Refresh();
            var fresh = (a.Player.Seen.OfType<CombatFull>().LastOrDefault()?.Drops ?? []).Where(d => d.OwnerCharacterId == aId && seen.Add(d.DropId)).ToArray();
            var item = fresh.FirstOrDefault(d => !d.IsMesos && d.ItemId / 1_000_000 == 4);
            var meso = fresh.FirstOrDefault(d => d.IsMesos);
            if (item is null || meso is null) continue;
            (itemDrop, itemId, itemX, itemQuantity) = (item.DropId, item.ItemId, item.X, item.Quantity);
            (mesoDrop, mesoX, mesoQuantity) = (meso.DropId, meso.X, meso.Quantity);
            age = born;
        }
        if (itemDrop == default) { Row("기타 아이템 드롭 만들기", "600초 안에 생성", $"{kills}회 처치에서 나오지 않았다", false); return await FinishAsync(); }
        Console.WriteLine($"  처치 {kills}회, 아이템 {itemId} x{itemQuantity}, 메소 {mesoQuantity} ({clock.Elapsed.TotalSeconds:0}초)");

        // 2. 소유 시간 안: 주인은 가방이 가득 차 못 줍고, 다른 사람은 주인이 아니어서 못 줍는다.
        await a.WalkToAsync(itemX, 20);
        long aItem = await Count(a.Player, itemId), bItem = await Count(b.Player, itemId);
        var full = await SendAsync(a, Request(a, itemDrop));
        long aItemAfter = await Count(a.Player, itemId);
        Row("기타 탭이 가득 찬 주인 A가 줍기", "inventory_full, 수량 그대로", $"{full.Code}, {aItem} → {aItemAfter}", !full.Accepted && full.Code == "inventory_full" && aItemAfter == aItem);
        await b.WalkToAsync(itemX, 20);
        var foreign = await SendAsync(b, Request(b, itemDrop));
        Row("소유 시간 안에 B가 A의 드롭 줍기", "drop_owner_or_map", foreign.Code, !foreign.Accepted && foreign.Code == "drop_owner_or_map");

        // 3. 소유 시간이 지난 뒤: 두 사람이 같은 메소를 동시에 줍는다.
        await a.WalkToAsync(mesoX, 20);
        await b.WalkToAsync(mesoX, 20);
        var wait = TimeSpan.FromSeconds(33) - age.Elapsed;
        if (wait > TimeSpan.Zero) await Task.Delay(wait);
        long aMesos = await Mesos(a.Player), bMesos = await Mesos(b.Player);
        var requestA = Request(a, mesoDrop);
        var requestB = Request(b, mesoDrop);
        var race = await Task.WhenAll(SendAsync(a, requestA), SendAsync(b, requestB));
        long aGain = await Mesos(a.Player) - aMesos, bGain = await Mesos(b.Player) - bMesos;
        Row($"33초 뒤 A와 B가 같은 메소 {mesoQuantity}를 동시에 줍기", "한 사람만 수락, 메소 증가 합은 드롭 수량",
            $"A {(race[0].Accepted ? "수락" : race[0].Code)}, B {(race[1].Accepted ? "수락" : race[1].Code)}, 증가 A {aGain} + B {bGain}",
            race.Count(r => r.Accepted) == 1 && aGain + bGain == mesoQuantity);

        // 4. 가방에 자리가 있는 B가 남은 아이템을 줍고, 같은 요청을 다시 보낸다.
        await b.WalkToAsync(itemX, 20);
        var take = Request(b, itemDrop);
        var taken = await SendAsync(b, take);
        long bItemAfter = await Count(b.Player, itemId);
        Row("B가 남은 아이템 줍기", "수락, B의 수량이 드롭 수량만큼 증가", $"{(taken.Accepted ? "수락" : taken.Code)}, {bItem} → {bItemAfter}",
            taken.Accepted && bItemAfter - bItem == itemQuantity);
        await Task.Delay(500);
        var again = await SendAsync(b, take);
        long final = await Count(b.Player, itemId);
        Row("B의 같은 줍기 요청을 다시 전송", "저장된 결과, 추가 지급 없음", $"{(again.Accepted ? "수락" : again.Code)}, 수량 {final}", again.Accepted && final == bItemAfter);
        return await FinishAsync();

        async Task<bool> FinishAsync()
        {
            report.AppendLine().AppendLine(ok ? "결과: PASS" : "결과: FAIL");
            var path = lab.Runtime("pickup.md");
            await File.WriteAllTextAsync(path, report.ToString());
            Console.WriteLine($"{(ok ? "PASS" : "FAIL")} 저장: {path}");
            return ok;
        }
    }
}
