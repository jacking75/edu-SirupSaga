using System.Collections.Concurrent;
using System.Diagnostics.CodeAnalysis;

namespace Mmo.Core;

/// <summary>
/// 다중 생산자(IOCP 스레드들) → 단일 소비자(소유 틱). <see cref="ConcurrentQueue{T}"/> 위에
/// 상한과 카운터를 얹는다.
///
/// 왜 별도 카운터인가: <c>ConcurrentQueue.Count</c> 는 세그먼트를 순회하므로 O(n) 이다.
/// 액터 수만 개 × 매 프레임 호출이면 그것만으로 프레임 예산을 먹는다
/// (v1 에서 실제로 문제였다 — <c>Docs/v1-bugfix-plan.md</c> B9).
///
/// 여기 <c>Interlocked</c> 가 들어 있는 것은 이 클래스가 '게임 로직'이 아니라 인프라이기 때문이다.
/// "게임 로직에서 Interlocked 를 쓰지 않는다"는 규칙은 <c>Systems/</c> 아래에 적용된다(설계 문서 §8.6).
/// </summary>
public sealed class MpscInbox<T>
{
    private readonly ConcurrentQueue<T> _queue = new();
    private readonly int _capacity;
    private int _count;
    private long _dropped;

    public MpscInbox(int capacity)
    {
        if (capacity <= 0) throw new ArgumentOutOfRangeException(nameof(capacity), capacity, "상한은 1 이상이어야 한다.");
        _capacity = capacity;
    }

    public int Capacity => _capacity;

    /// <summary>
    /// 대략적인 적재 개수. 정확히 큐에 들어 있는 수가 아니라 "예약된 자리 수"다.
    /// 생산자가 자리를 잡고 아직 Enqueue 하기 전 구간이 있어서 잠시 실제보다 클 수 있다.
    /// 상한 판정에는 이 값이 쓰이므로 <see cref="Capacity"/> 를 넘지는 않는다.
    /// </summary>
    public int ApproxCount => Volatile.Read(ref _count);

    /// <summary>상한 초과로 버린 누적 개수. 0이 아니면 상한이나 소비 속도가 잘못된 것이다.</summary>
    public long DroppedTotal => Interlocked.Read(ref _dropped);

    /// <summary>
    /// 아무 스레드에서나 호출할 수 있다. 상한을 넘으면 넣지 않고 false 를 돌려준다.
    /// 호출자가 드롭을 세고 경고를 낸다(여기서는 로깅하지 않는다 — IOCP 스레드에서 돌기 때문).
    /// </summary>
    public bool TryEnqueue(in T item)
    {
        // 먼저 자리를 예약한다. 예약에 실패하면 큐를 건드리지 않으므로 상한을 절대 넘지 않는다.
        if (Interlocked.Increment(ref _count) > _capacity)
        {
            Interlocked.Decrement(ref _count);
            Interlocked.Increment(ref _dropped);
            return false;
        }

        _queue.Enqueue(item);
        return true;
    }

    /// <summary>소유자(단일 소비자)만 호출한다.</summary>
    public bool TryDequeue([MaybeNullWhen(false)] out T item)
    {
        if (_queue.TryDequeue(out item))
        {
            Interlocked.Decrement(ref _count);
            return true;
        }
        return false;
    }

    /// <summary>비어 있는지 O(1) 로 확인한다.</summary>
    public bool IsEmpty => _queue.IsEmpty;
}
