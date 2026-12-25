using System.Text;
using SirupSaga.Physics;
using SirupSaga.Protocol;

// 5장 실습: 브라우저처럼 공유 물리로 앞서 계산(예측)하고, MoveAck를 받으면 서버 상태에서 아직 확인받지 못한 입력을
// 다시 실행한다. 다시 계산한 위치와 직전 예측의 차이가 화면이 고쳐야 하는 보정량이다.
internal static class CorrectionScenario
{
    private const int Map = 100000000;

    public static async Task<bool> RunAsync(Lab lab)
    {
        var report = new StringBuilder().AppendLine("# 5장 실습: 예측과 보정").AppendLine().AppendLine("| 구간 | 보낸 입력 | 가장 큰 보정(px) | 구간 끝의 예측 x | 같은 시점의 서버 x |").AppendLine("|---|---|---:|---:|---:|");
        await using var bot = await lab.JoinAsync("cr", 1, player => lab.PlaceAsync(player, Map, -300, 300));
        var player = bot.Player;
        var world = PhysicsWorld.FromMap(lab.Content.Preview().Maps.Single(m => m.MapId == Map));
        static PhysicsState From(PhysicsFrame f) => new(f.X, f.Y, f.Vx, f.Vy, f.FootholdId, f.ClimbingId, f.DropRemaining, f.DroppedFootholdId,
            f.JumpHeld, f.DropHeld, f.Action, f.CoyoteRemaining);

        // 가만히 서서 첫 ACK의 상태를 출발점으로 삼는다.
        await Task.Delay(500);
        var predicted = From(player.Seen.OfType<MoveAck>().Last().State);
        var server = predicted;
        var pending = new List<(long Sequence, PhysicsInput Input)>();
        long sequence = 0;
        int read = 0;
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(50));

        // 받은 ACK를 반영하고 보정량을 돌려준다.
        double Reconcile()
        {
            double largest = 0;
            foreach (var ack in player.Seen.Skip(read).ToArray())
            {
                read++;
                if (ack is not MoveAck move) continue;
                server = From(move.State);
                pending.RemoveAll(p => p.Sequence <= move.LastAcceptedInput);
                var replayed = pending.Aggregate(server, (state, p) => PhysicsEngine.StepTick(world, state, p.Input));
                largest = Math.Max(largest, Math.Abs(replayed.X - predicted.X) / (double)PhysicsEngine.UnitsPerPixel);
                predicted = replayed;
            }
            return largest;
        }

        async Task<double> PhaseAsync(string name, string description, int ticks, int horizontal, bool accepted)
        {
            double largest = 0;
            for (int i = 0; i < ticks && await timer.WaitForNextTickAsync(); i++)
            {
                largest = Math.Max(largest, Reconcile());
                var input = new PhysicsInput(horizontal);
                long now = Math.Max(player.ServerTick, player.Map.ServerTick);
                pending.Add((++sequence, input));
                predicted = PhysicsEngine.StepTick(world, predicted, input);
                // 서버는 서버 시계보다 8틱 넘게 늦은 입력을 말없이 버린다.
                await player.Send(PacketId.MoveInput, new MoveInput
                {
                    InputSequence = sequence, ClientTick = accepted ? now : Math.Max(0, now - 40), SessionGeneration = player.Auth.SessionGeneration,
                    OwnerEpoch = player.Map.OwnerEpoch, MapId = player.Map.MapId, BaselineId = player.Map.BaselineId, Horizontal = horizontal
                });
            }
            largest = Math.Max(largest, Reconcile());
            report.AppendLine($"| {name} | {description} | {largest:0.#} | {PhysicsEngine.FromFixed(predicted.X):0} | {PhysicsEngine.FromFixed(server.X):0} |");
            Console.WriteLine($"  {name}: 가장 큰 보정 {largest:0.#}px, 예측 x {PhysicsEngine.FromFixed(predicted.X):0}, 서버 x {PhysicsEngine.FromFixed(server.X):0}");
            return largest;
        }

        double normal = await PhaseAsync("정상", "오른쪽 40틱", 40, 1, true);
        await PhaseAsync("서버가 버리는 입력", "시계가 40틱 늦은 오른쪽 20틱", 20, 1, false);
        double resumed = await PhaseAsync("다시 정상", "오른쪽 20틱", 20, 1, true);
        await PhaseAsync("정지", "빈 입력 20틱", 20, 0, true);
        await Task.Delay(500);
        Reconcile();
        double gap = Math.Abs(predicted.X - server.X) / (double)PhysicsEngine.UnitsPerPixel;

        // 버린 입력은 버리는 동안이 아니라, 그 뒤의 입력이 확인돼 대기열에서 함께 빠질 때 보정으로 나타난다.
        bool ok = normal < 10 && resumed >= 50 && gap < 1;
        report.AppendLine().AppendLine($"멈춘 뒤 예측과 서버의 차이: {gap:0.#}px.").AppendLine()
            .AppendLine("정상 구간에서 예측 x가 서버 x보다 앞선 것은 아직 확인받지 못한 입력만큼이며 보정이 아니다. 서버가 버린 입력은 ACK의 순번이 오르지 않아 예측에 남아 있다가, 뒤의 입력이 확인되는 순간 함께 빠지면서 한 번에 보정된다.").AppendLine().AppendLine(ok ? "결과: PASS" : "결과: FAIL");
        var path = lab.Runtime("correction.md");
        await File.WriteAllTextAsync(path, report.ToString());
        Console.WriteLine($"{(ok ? "PASS" : "FAIL")} 정상 구간 보정 {normal:0.#}px, 버린 입력 뒤의 보정 {resumed:0.#}px, 멈춘 뒤 차이 {gap:0.#}px, 저장: {path}");
        return ok;
    }
}
