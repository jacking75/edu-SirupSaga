namespace Mmo.Core;

/// <summary>
/// "정말로 스레드 세이프한가"를 말이 아니라 숫자로 증명하기 위한 장치.
/// 배타적으로 소유했다고 주장하는 구간에 두 스레드가 동시에 들어오면 즉시 카운트된다.
/// 동시 진입 탐지는 RACEGUARD 심볼이 정의된 빌드에서만 살아 있다(Debug 는 항상 켜짐).
///
/// 처리되지 않은 예외 카운터는 RACEGUARD 와 무관하게 항상 살아 있다.
/// 태스크 본체가 예외를 던지면 상태가 반쯤 갱신된 채로 남는데, 그걸 놓치면
/// 불변식 검사가 "통과"로 보일 수 있기 때문이다(예외 자체가 검증 실패다).
///
/// 출처: v1 <c>MmoLogicThreads/Diagnostics/RaceReport.cs</c> + <c>Docs/v1-bugfix-plan.md</c> B2.
/// </summary>
public static class RaceReport
{
    private static long _violations;
    private static string? _firstSample;
    private static long _unhandled;

    public static long Violations => Interlocked.Read(ref _violations);
    public static string? FirstSample => Volatile.Read(ref _firstSample);
    public static long Unhandled => Interlocked.Read(ref _unhandled);

    public static void Violation(SharedResource r)
    {
        if (Interlocked.Increment(ref _violations) == 1)
            Volatile.Write(ref _firstSample,
                $"resource #{r.ResourceId} ({r.GetType().Name}) 에 두 스레드가 동시 진입");
    }

    /// <summary>
    /// 태스크 본체가 삼킨 예외를 기록한다. 개수는 항상 세고,
    /// <see cref="TaskGraphOptions.OnUnhandled"/> 훅은 처음 몇 건만 호출한다.
    /// </summary>
    public static void UnhandledException(Exception ex, string where)
    {
        long n = Interlocked.Increment(ref _unhandled);
        if (n > TaskGraphOptions.UnhandledLogLimit) return;

        try { TaskGraphOptions.OnUnhandled(ex, where); }
        catch { /* 진단 훅이 터졌다고 게임 프레임을 죽일 수는 없다 */ }
    }

    public static void Reset()
    {
        Interlocked.Exchange(ref _violations, 0);
        Interlocked.Exchange(ref _unhandled, 0);
        Volatile.Write(ref _firstSample, null);
    }
}
