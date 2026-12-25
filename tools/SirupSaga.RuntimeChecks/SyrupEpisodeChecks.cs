using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using Player = SocialChecks.Player;

internal static class SyrupEpisodeChecks
{
    private const int Village = 100000000;
    private const int Field = 100010000;
    private const int Unit = 256;
    private const int Generation = 31;

    public static async Task RunAsync()
    {
        Directory.CreateDirectory("artifacts/runtime-checks");
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions = PersistenceSetup.Create(new DbOptions
        { ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/runtime-checks/syrup-" + Guid.NewGuid().ToString("N") + ".sqlite") });
        var repo = new GameRepository(sessions, content.Items, content.Abilities);
        await repo.MigrateAsync();
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().Build(), NullLogger<FrameRuntime>.Instance, repo);
        await runtime.StartAsync(CancellationToken.None);

        async Task<(AccountView Account, CharacterView Character)> Create(int weapon = 0)
        {
            string name = "sy" + Guid.NewGuid().ToString("N")[..10], password = Guid.NewGuid().ToString("N");
            var account = await repo.RegisterAsync(name, password, true);
            await repo.LoginAsync(account.Username, password);
            var character = await repo.CreateCharacterAsync(account.AccountId, name, 1, new());
            if (weapon != 0)
            {
                await using var db = await sessions.OpenAsync(CancellationToken.None);
                await using var equip = db.Connection.CreateCommand();
                equip.CommandText = "UPDATE InventoryItems SET ItemId=@weapon WHERE CharacterId=@character AND Slot=-11";
                var item = equip.CreateParameter(); item.ParameterName = "@weapon"; item.Value = weapon; equip.Parameters.Add(item);
                var owner = equip.CreateParameter(); owner.ParameterName = "@character"; owner.Value = Guid.Parse(character.CharacterId).ToString("N"); equip.Parameters.Add(owner);
                Require(await equip.ExecuteNonQueryAsync() == 1, "탄약 없이 원거리 무기를 장비한 캐릭터");
            }
            return (account, character);
        }

        async Task<Player> Connect((AccountView Account, CharacterView Character) person)
        {
            var ticket = await repo.IssueTicketAsync(person.Account.AccountId, 1, person.Character.CharacterId, 1);
            var player = new Player(runtime, person.Character, await repo.ConsumeTicketAsync(ticket.Ticket, 1));
            await player.Init(content);
            return player;
        }

        async Task<MoveAck> Place(Player player, int map, int x, int y)
        {
            long before = player.Seen.OfType<MoveAck>().LastOrDefault()?.ServerTick ?? 0;
            Require(runtime.TryEnqueueWorldPosition(new(player.SessionId, Generation, player.Epoch, map, x, y)), "검증 좌표 배치");
            var ack = await player.Wait<MoveAck>(m => m.ServerTick > before && m.MapId == map && m.State.X == x * Unit && m.State.Y == y * Unit);
            player.Baseline = ack.BaselineId;
            return ack;
        }

        void Use(Player player, int map, int slot) => player.Send(PacketId.SyrupUse, new SyrupUse
        { MapId = map, BaselineId = player.Baseline, OwnerEpoch = player.Epoch, SessionGeneration = Generation, SlotId = slot });

        void Action(Player player, int map, string action, int route, long? baseline = null) =>
            player.Send(PacketId.SyrupEpisodeUse, new SyrupEpisodeUse
            { MapId = map, BaselineId = baseline ?? player.Baseline, OwnerEpoch = player.Epoch, SessionGeneration = Generation, Action = action, RouteId = route });

        async Task Walk(Player player, MoveAck ack, int target)
        {
            long minimumTick = runtime.Status.Tick;
            var initial = ack;
            ack = await player.Wait<MoveAck>(next => next.ServerTick >= minimumTick && next.BaselineId == initial.BaselineId);
            while (ack.State.X < target * Unit)
            {
                long input = ack.LastAcceptedInput + 1;
                long tick = ack.InputOrigin is { } origin ? origin.ClientTick + ack.ServerTick - origin.ServerTick : 0;
                player.Send(PacketId.MoveInput, new MoveInput
                { MapId = ack.MapId, OwnerEpoch = ack.OwnerEpoch, SessionGeneration = Generation, BaselineId = ack.BaselineId,
                    InputSequence = input, ClientTick = tick, Horizontal = 1 });
                ack = await player.Wait<MoveAck>(next => next.LastAcceptedInput == input && next.BaselineId == ack.BaselineId);
            }
        }

        async Task Tutorial(Player player)
        {
            var position = await Place(player, Village, 186, 245);
            _ = await player.Wait<SyrupView>(view => view.Mode == "tutorial");
            Use(player, Village, 1);
            _ = await player.Wait<SyrupView>(view => view.ActiveSlotId == 1);
            await Walk(player, position, 314);
            _ = await player.Wait<SyrupView>(view => view.Mode == "village" && view.TutorialCompleted);
        }

        string stage = "인증";
        try
        {
            var first = await Create(1452000);
            var second = await Create(1462000);
            var solo = await Create();
            await using var a = await Connect(first);
            await using var b = await Connect(second);
            await using var c = await Connect(solo);
            stage = "도입";
            await Tutorial(a);
            await Tutorial(b);
            stage = "파티";
            var create = a.Intent(4);
            Require((await a.Do(create)).Accepted, "파티 생성");
            a.Request();
            _ = await a.Wait<SocialFull>(full => full.PartyMembers.Length == 1);
            var invite = a.Intent(5, Guid.Parse(second.Character.CharacterId));
            Require((await a.Do(invite)).Accepted, "파티 초대");
            b.Request();
            _ = await b.Wait<SocialFull>(full => full.Invitations.Any(value => value.InvitationId == invite.OperationId));
            Require((await b.Do(b.Intent(6, invite: invite.OperationId))).Accepted, "파티 초대 수락");

            stage = "근교 입장";
            var near = await Place(a, Field, -454, 225);
            _ = await Place(b, Field, -488, 225);
            var independent = await Place(c, Field, -454, 225);
            _ = await a.Wait<SocialFull>(full => full.MapId == Field && full.PartyMembers.Length == 2);
            _ = await b.Wait<SyrupView>(view => view.MapId == Field);
            _ = await c.Wait<SyrupView>(view => view.MapId == Field && view.Mode == "practice" && view.MemberCount == 0);
            stage = "선택 및 변경";
            Action(a, Field, "choose", 1, near.BaselineId + 1);
            Action(a, Field, "choose", 1);
            _ = await a.Wait<SyrupView>(view => view.Mode == "practice" && view.ReadyCount == 1 && view.SelectedRouteId == 1);
            stage = "첫 갈래에 두 명 동의";
            Action(b, Field, "choose", 1);
            _ = await b.Wait<SyrupView>(view => view.Mode == "episode" && view.SelectedRouteId == 1 && view.ReadyCount == 2);
            await Task.Delay(250);
            stage = "다른 갈래를 제안";
            Action(a, Field, "choose", 2);
            _ = await a.Wait<SyrupView>(view => view.Mode == "practice" && view.SelectedRouteId == 2 && view.ReadyCount == 1);
            stage = "제안한 갈래에 두 명 동의";
            Action(b, Field, "choose", 2);
            var ready = await b.Wait<SyrupView>(view => view.Mode == "episode" && view.SelectedRouteId == 2);
            Require(ready.MemberNames.Length == 2 && ready.BugBlocking, "준비한 멤버와 방울 근처 벌레");

            stage = "벌레와 다리";
            var crossbowAttack = Guid.NewGuid();
            b.Send(PacketId.AttackUse, new AttackUse { MapId = Field, BaselineId = b.Baseline, OwnerEpoch = b.Epoch,
                SessionGeneration = Generation, AttackId = crossbowAttack, AttackSequence = 1, Direction = 1, Kind = 1 });
            Require((await b.Wait<AttackResult>(result => result.AttackId == crossbowAttack)).Accepted, "탄약 없는 석궁 기본 공격");
            _ = await a.Wait<SyrupView>(view => view.Mode == "episode" && view.BugMotion == 2);
            await Task.Delay(250);
            Use(a, Field, 2);
            _ = await b.Wait<SyrupView>(view => view.Mode == "episode" && view.ActiveSlotId == 2);
            stage = "개인 격리";
            await Walk(c, independent, -280);
            Require(!c.Seen.OfType<MoveAck>().Any(ack => ack.State.FootholdId == 905), "공용 맵 다른 사용자의 발판 격리");
            stage = "파티 횡단";
            await Walk(a, near, -265);
            _ = await a.Wait<SyrupView>(view => view.FirstRouteId == 2 && !view.Saving);
            _ = await b.Wait<SyrupView>(view => view.FirstRouteId == 2 && !view.Saving);
            Require((await repo.GetCharacterAsync(first.Character.CharacterId))!.State.Mesos == GameRepository.SyrupEpisodeReward &&
                (await repo.GetCharacterAsync(second.Character.CharacterId))!.State.Mesos == GameRepository.SyrupEpisodeReward, "파티원 원자 보상");
            stage = "도우미 재도전";
            _ = await a.Wait<SyrupView>(view => view.FirstRouteId == 2 && view.CartPhase == 2);
            Action(a, Field, "practice", 0);
            Action(b, Field, "practice", 0);
            _ = await a.Wait<SyrupView>(view => view.Mode == "practice" && view.FirstRouteId == 2 && view.MemberCount == 0);
            var high = await Place(a, Field, -449, 130);
            _ = await Place(b, Field, -425, 130);
            await Task.Delay(250);
            Action(a, Field, "choose", 1);
            _ = await a.Wait<SyrupView>(view => view.Mode == "practice" && view.SelectedRouteId == 1 && view.ReadyCount == 1 && view.FirstRouteId == 2);
            Action(b, Field, "choose", 1);
            _ = await b.Wait<SyrupView>(view => view.Mode == "episode" && view.SelectedRouteId == 1 && view.BugBlocking && view.FirstRouteId == 2);
            var bowAttack = Guid.NewGuid();
            a.Send(PacketId.AttackUse, new AttackUse { MapId = Field, BaselineId = a.Baseline, OwnerEpoch = a.Epoch,
                SessionGeneration = Generation, AttackId = bowAttack, AttackSequence = 1, Direction = 1, Kind = 1 });
            Require((await a.Wait<AttackResult>(result => result.AttackId == bowAttack)).Accepted, "탄약 없는 활 기본 공격");
            _ = await b.Wait<SyrupView>(view => view.SelectedRouteId == 1 && view.BugMotion == 2 && view.FirstRouteId == 2);
            await Task.Delay(250);
            Use(b, Field, 1);
            _ = await a.Wait<SyrupView>(view => view.Mode == "episode" && view.ActiveSlotId == 1);
            await Walk(a, high, -295);
            _ = await a.Wait<SyrupView>(view => view.SelectedRouteId == 1 && view.CartPhase == 1 && !view.Saving && view.FirstRouteId == 2);
            Require((await repo.GetCharacterAsync(first.Character.CharacterId))!.State.Mesos == GameRepository.SyrupEpisodeReward &&
                (await repo.GetCharacterAsync(second.Character.CharacterId))!.State.Mesos == GameRepository.SyrupEpisodeReward, "다른 갈래 재도전 추가 보상 없음");

            stage = "저장 퇴장";
            a.Send(PacketId.LeaveWorld, new LeaveWorld());
            Require((await a.Wait<LeaveResult>()).Saved, "선택 후 안전한 퇴장");

            stage = "재입장 후속";
            await using var rejoined = await Connect(first);
            _ = await rejoined.Wait<SyrupView>(view => view.FirstRouteId == 2 && view.VisitStage == 0);
            await Place(rejoined, Village, 540, 300);
            Action(rejoined, Village, "return", 2);
            _ = await rejoined.Wait<SyrupView>(view => view.VisitStage == 1 && !view.CanRevisit);
            await Place(rejoined, Field, -1120, 300);
            await Place(rejoined, Village, 540, 300);
            _ = await rejoined.Wait<SyrupView>(view => view.MapId == Village && view.VisitStage == 1 && view.CanRevisit);
            Action(rejoined, Village, "errand", 2);
            _ = await rejoined.Wait<SyrupView>(view => view.VisitStage == 2);
            await Place(rejoined, Village, 690, 300);
            await Task.Delay(250);
            Action(rejoined, Village, "errand", 2);
            _ = await rejoined.Wait<SyrupView>(view => view.VisitStage == 3);
            Require(runtime.Status.FatalError is null, "Graph 정상");
            Console.WriteLine("Syrup episode Graph PASS: 도입, 두 명 선택 변경과 방울 공유, 벌레, 다른 세션 충돌 격리, 보상, 재도전 원기록 보존, 재입장, 귀환·재방문 심부름.");
        }
        catch (Exception error) { throw new InvalidOperationException($"시럽 검증 단계: {stage}, Graph 오류: {runtime.Status.FatalError}", error); }
        finally { await runtime.StopAsync(CancellationToken.None); }
    }

    private static void Require(bool condition, string reason)
    {
        if (!condition) throw new InvalidOperationException(reason);
    }
}
