using System.Text;
using SirupSaga.Protocol;

// 7장 실습: 상점 구매가 실패하면 자산이 그대로이고, 성공한 구매를 다시 보내도 한 번만 반영되는지 확인한다.
internal static class ShopScenario
{
    private const int Sword = 1302000, Price = 50;

    public static async Task<bool> RunAsync(Lab lab)
    {
        var report = new StringBuilder().AppendLine("# 7장 실습: 상점 구매").AppendLine().AppendLine("| 단계 | 기대 | 관찰 |").AppendLine("|---|---|---|");
        bool ok = true;
        void Row(string step, string expected, string observed, bool pass)
        {
            ok &= pass;
            report.AppendLine($"| {step} | {expected} | {observed}{(pass ? "" : " (**불일치**)")} |");
            Console.WriteLine($"{(pass ? "PASS" : "FAIL")} {step}: {observed}");
        }

        // 잡화상(NPC 1001000) 옆에 캐릭터를 놓고 대화를 열어 첫 번째 상품(50 mesos)을 산다.
        async Task BuyAsync(string prefix, long mesos, Func<Bot, Func<Task<NpcResult>>, Func<Task<(long Mesos, int Swords)>>, Task> verify)
        {
            async Task Prepare(Player player)
            {
                await lab.PlaceAsync(player, 100000000, 390, 100);
                await lab.SqlAsync("UPDATE Characters SET Mesos=@mesos WHERE CharacterId=@id", false,
                    ("mesos", mesos), ("id", Guid.Parse(player.Character.CharacterId).ToString("N")));
            }
            await using var bot = await lab.JoinAsync(prefix, 1, Prepare);
            var player = bot.Player;
            bot.Refresh();
            var npc = bot.Actors.Values.First(v => v.ContentId == "npc:1001000");
            var open = new NpcOpen
            {
                Intent = new NpcOpenIntent { OperationId = Guid.NewGuid(), ActorSlot = npc.Slot, ActorGeneration = npc.Generation },
                MapId = player.Map.MapId, BaselineId = player.Map.BaselineId, SessionGeneration = player.Auth.SessionGeneration, OwnerEpoch = player.Map.OwnerEpoch
            };
            Task<NpcResult> ReplyAsync(Guid operation) => player.Wait<NpcResult>(r => r.OperationId == operation && r.Status != "Pending" && r.Code != "Pending");
            await player.Send(PacketId.NpcOpen, open);
            var opened = await ReplyAsync(open.Intent.OperationId);
            if (!opened.Accepted) throw new InvalidOperationException("상점 대화를 열지 못했다: " + opened.Code);
            var use = new NpcUse
            {
                Intent = new NpcInputIntent
                {
                    OperationId = Guid.NewGuid(), ConversationId = opened.ConversationId, ExpectedStepId = opened.StepId, Action = 7, // Buy
                    Choice = 0, Quantity = 1, ExpectedInventoryRevision = player.Inventory.Revision
                },
                MapId = player.Map.MapId, BaselineId = player.Map.BaselineId, SessionGeneration = player.Auth.SessionGeneration, OwnerEpoch = player.Map.OwnerEpoch
            };
            async Task<NpcResult> Send() { await player.Send(PacketId.NpcUse, use); return await ReplyAsync(use.Intent.OperationId); }
            // 저장된 자산을 DB와 서버의 전체 상태 양쪽에서 읽는다. 전체 상태 요청은 초당 한 번만 받는다.
            async Task<(long, int)> Assets()
            {
                await Task.Delay(1100);
                player.Discard();
                await player.RequestAssets();
                long saved = await lab.SqlAsync("SELECT Mesos FROM Characters WHERE CharacterId=@id", true,
                    ("id", Guid.Parse(player.Character.CharacterId).ToString("N")));
                return (saved, player.Inventory.Items.Count(i => i.ItemId == Sword));
            }
            await verify(bot, Send, Assets);
        }

        await BuyAsync("sp", 0, async (_, send, assets) =>
        {
            var before = await assets();
            var refused = await send();
            var after = await assets();
            Row("mesos 0으로 구매", "insufficient_mesos, mesos와 소지품 그대로", $"{refused.Code}, mesos {before.Mesos} → {after.Mesos}, 검 {before.Swords} → {after.Swords}",
                !refused.Accepted && refused.Code == "insufficient_mesos" && after == before);
        });
        await BuyAsync("sr", 100, async (_, send, assets) =>
        {
            var before = await assets();
            var bought = await send();
            var after = await assets();
            Row("mesos 100으로 구매", "Accepted, mesos 50 감소, 검 1 증가", $"{bought.Code}, mesos {before.Mesos} → {after.Mesos}, 검 {before.Swords} → {after.Swords}",
                bought.Accepted && after == (before.Mesos - Price, before.Swords + 1));
            var again = await send();
            var final = await assets();
            Row("같은 구매 요청을 다시 전송", "저장된 결과, 추가 반영 없음", $"{again.Code}, mesos {final.Mesos}, 검 {final.Swords}", again.Accepted && final == after);
        });

        report.AppendLine().AppendLine(ok ? "결과: PASS" : "결과: FAIL");
        var path = lab.Runtime("shop.md");
        await File.WriteAllTextAsync(path, report.ToString());
        Console.WriteLine($"{(ok ? "PASS" : "FAIL")} 저장: {path}");
        return ok;
    }
}
