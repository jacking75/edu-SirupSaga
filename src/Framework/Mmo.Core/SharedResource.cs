namespace Mmo.Core;

/// <summary>
/// 태스크 그래프가 배타적으로 다루는 자원. 액터, 길드, 파티, 인벤토리 등이 이걸 상속한다.
///
/// 락을 들고 있지 않다. 대신 "나에게 마지막으로 스케줄된 태스크"(Tail)만 들고 있고,
/// 새 태스크는 Tail 을 자기 자신으로 교체하면서 이전 Tail 을 선행 태스크로 가져간다.
/// 그 결과 같은 자원을 건드리는 태스크들은 자동으로 직렬 체인이 되고,
/// 겹치지 않는 태스크들은 아무 관계도 생기지 않아 그대로 병렬 실행된다.
/// </summary>
public abstract class SharedResource
{
    private static long _idSeq;

    /// <summary>클레임 순서를 고정하기 위한 전역 단조 증가 ID. (순환 그래프 방지의 핵심)</summary>
    public readonly long ResourceId = Interlocked.Increment(ref _idSeq);

    /// <summary>이 자원에 마지막으로 스케줄된 태스크. Interlocked.Exchange 로만 갱신한다.</summary>
    internal TaskNode Tail = TaskNode.Completed;

#if RACEGUARD
    private int _inside;
#endif

    /// <summary>
    /// 이 자원을 배타적으로 쓰고 있다고 선언한다. 두 스레드가 동시에 들어오면 즉시 잡힌다.
    /// RACEGUARD 심볼이 없으면 완전히 사라지므로 릴리스 성능에 영향이 없다.
    /// </summary>
    public void EnterExclusive()
    {
#if RACEGUARD
        if (Interlocked.Increment(ref _inside) != 1)
            RaceReport.Violation(this);
#endif
    }

    public void ExitExclusive()
    {
#if RACEGUARD
        Interlocked.Decrement(ref _inside);
#endif
    }
}
