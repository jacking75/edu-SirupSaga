namespace Mmo.Core;

/// <summary>
/// 태스크 그래프 엔진의 정적 옵션. 프로세스 시작 시 한 번 설정하고 그 뒤에는 바꾸지 않는다.
///
/// 이 클래스가 있는 이유는 <see cref="Mmo.Core"/> 가 로깅 프레임워크를 모르기 때문이다.
/// 서버는 시작할 때 <see cref="OnUnhandled"/> 를 자기 로거로 갈아끼운다.
/// </summary>
public static class TaskGraphOptions
{
    /// <summary>
    /// 노드 본체가 예외를 던졌을 때 호출된다. 기본은 <c>Console.Error</c>.
    /// 예외가 나도 노드는 반드시 완료 처리되므로 후행 태스크가 막히지 않는다.
    ///
    /// 이 훅은 "알림"일 뿐 카운트가 아니다. 개수는 <see cref="RaceReport.Unhandled"/> 가 센다.
    /// 훅을 갈아끼워도 카운터는 그대로 동작한다.
    /// </summary>
    public static Action<Exception, string> OnUnhandled { get; set; } =
        static (ex, where) => Console.Error.WriteLine($"[{where}] unhandled: {ex}");

    /// <summary>
    /// <see cref="OnUnhandled"/> 를 실제로 호출할 최대 횟수. 초과분은 카운트만 된다.
    /// 예외가 매 프레임 쏟아질 때 콘솔/로그가 잠기는 것을 막는다.
    /// </summary>
    public static long UnhandledLogLimit { get; set; } = 5;

    /// <summary>
    /// <c>ExclusiveTask</c> 빌드 단계의 대기 상한. 넘기면 알고리즘 버그로 보고 <c>FailFast</c> 한다.
    ///
    /// 설계 문서 §8.2 는 이 값을 '스핀 횟수'(<c>DeadlockSpinLimit = 50_000_000</c>)로 적었지만,
    /// v1 에서 그게 아무것도 잡아내지 못한다는 것이 확인되어 시간 기반으로 바꿨다
    /// (<c>Docs/v1-bugfix-plan.md</c> B3). <see cref="SpinWait"/> 는 20회쯤 지나면 <c>Sleep(1)</c> 을
    /// 섞기 때문에 5천만 회는 실제로 수 시간이다.
    /// </summary>
    public static TimeSpan DeadlockTimeout { get; set; } = TimeSpan.FromSeconds(10);
}
