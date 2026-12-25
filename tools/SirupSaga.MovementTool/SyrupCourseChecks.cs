using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Physics;

internal static class SyrupCourseChecks
{
    public static void Run(MapContent[] maps)
    {
        const int mapId = SyrupCourse.MapId;
        var course = new SyrupCourse(100);
        Check(course.At(100).CartX == course.At(160).CartX && course.At(100).CartY == course.At(160).CartY,
            "정지한 수레가 방울을 따라 순간이동했다");
        var actor = new MovementSystem(maps, mapId, -420, 130, 7, 11);
        var other = new MovementSystem(maps, mapId, -420, 130, 8, 12);
        Check(!course.Use(actor.State, 2, 0, 100), "방울이 없는 홈을 굳혔다");
        Check(!course.Use(actor.State with { X = PhysicsEngine.ToFixed(-600) }, 1, 0, 100), "원거리에서 다리를 굳혔다");
        Check(course.Use(actor.State, 1, 0, 100), "높은 다리를 굳히지 못했다");
        actor.SetSyrupBridge(course.ActiveBridge);
        Check(!course.Use(actor.State, 1, 0, 101), "지연된 입력이 확정 상태를 되돌렸다");

        for (long tick = 101; tick <= 124; ++tick)
        {
            actor.Accept(new(tick - 100, tick, 7, 11, mapId, new(1)), tick);
            other.Accept(new(tick - 100, tick, 8, 12, mapId, new(1)), tick);
            actor.Step(tick);
            other.Step(tick);
            course.Observe(actor.State, tick);
        }
        Check(actor.State.FootholdId == 901 && other.State.FootholdId != 901 && other.State.Y > actor.State.Y,
            "양쪽 발판 연결 또는 개인 충돌 격리가 깨졌다");
        var crossing = course.At(124);
        Check(crossing.CartPhase == 1 && crossing.CartY == 130 && crossing.CartX is > -416 and < -294, "수레가 다리에서 움직이지 않았다");
        Check(!course.Use(actor.State, 1, 1, 124), "건너는 중인 수레의 다리를 녹였다");
        Check(course.At(180) is { CartPhase: 2, CartX: -294 }, "수레가 건너편에 도착하지 못했다");
        Check(course.Use(actor.State, 1, 1, 180), "높은 다리를 녹이지 못했다");
        actor.SetSyrupBridge(course.ActiveBridge);

        actor.ResetForTransition(mapId, -450, 225);
        Check(course.Use(actor.State, 2, 0, 180), "다른 높이에 다시 놓지 못했다");
        actor.SetSyrupBridge(course.ActiveBridge);
        for (long tick = 181; tick <= 186; ++tick)
        {
            actor.Accept(new(tick - 150, tick, 7, 11, mapId, new(1)), tick);
            actor.Step(tick);
            course.Observe(actor.State, tick);
        }
        var onBridge = actor.State;
        Check(onBridge.FootholdId == 905, "낮은 시럽 발판을 밟지 못했다");
        var rejoined = new MovementSystem(maps, mapId, onBridge.X / 256, onBridge.Y / 256, 9, 13, onBridge.X, onBridge.Y);
        Check(course.Use(actor.State, 2, 2, 186), "건너기 전 발밑의 시럽을 녹이지 못했다");
        actor.SetSyrupBridge(course.ActiveBridge);
        for (long tick = 187; tick <= 194; ++tick)
        {
            actor.Step(tick);
            rejoined.Step(tick);
        }
        Check(actor.State.Y > onBridge.Y && rejoined.State.Y > onBridge.Y && rejoined.State.FootholdId != 905,
            "다리가 사라지거나 재접속하면 기본 지형으로 안전하게 내려가야 한다");
        var high = new SyrupCourse(300, route: 1);
        var highBank = new MovementSystem(maps, mapId, -405, 130, 9, 13);
        Check(!high.Use(highBank.State, 1, 0, 300), "순찰 중 벌레를 무시하고 높은 다리를 굳혔다");
        Check(high.Bug(300).X != high.Bug(316).X && high.Bug(316).Motion == 0, "벌레가 받은 좌표에서 순찰하지 않았다");
        var exposed = high.Bug(324);
        Check(exposed.Motion == 1 && high.BugBump(highBank.State, 324) is { } edge && edge == -396, "가장자리 밀림과 높은 홈 타이밍");
        highBank.BumpSyrupBank(-396);
        highBank.Step(325);
        Check(highBank.State.FootholdId == 0 && highBank.State.Y > PhysicsEngine.ToFixed(130), "짧은 밀림 이후 아래로 떨어지지 않았다");
        highBank.ResetForTransition(mapId, -420, 130);
        Check(high.Use(highBank.State, 1, 0, 325) && high.Bug(329) is { Motion: 2, Y: > 130 },
            "높은 홈을 굳혀 벌레를 아래로 떨어뜨리지 못했다");
        Check(high.Bug(345).Motion == 3, "낙하한 벌레가 회복 대기로 전환되지 않았다");

        Console.WriteLine("Syrup course PASS: 서버 발판 횡단, 두 높이, 수레, 개인 충돌, 녹이기, 재접속 복구");
    }

    private static void Check(bool value, string reason)
    {
        if (!value) throw new InvalidOperationException(reason);
    }
}
