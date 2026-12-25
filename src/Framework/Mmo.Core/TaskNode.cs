using System.Runtime.CompilerServices;

namespace Mmo.Core;

/// <summary>
/// 태스크 그래프의 노드 하나.
///
/// .NET의 Task/ContinueWith/WhenAll 대신 직접 만든 이유:
///   - Task 1개 + TCS 1개 + WhenAll 배열 + ContinueWith 클로저 = 노드당 5~6 할당
///   - 여기서는 노드 1개 + 후행 리스트만 쓴다 (선행 카운터 방식)
///   - 완료 시 후행의 카운터만 내리고, 0이 되면 스레드풀에 직접 큐잉한다
///
/// IThreadPoolWorkItem 을 구현하므로 UnsafeQueueUserWorkItem(this, preferLocal:true) 로
/// 넣으면 델리게이트 할당 없이 현재 워커의 로컬 큐에 들어간다. (= 캐시 지역성 + 컨텐션 감소)
/// </summary>
public sealed class TaskNode : IThreadPoolWorkItem
{
    /// <summary>이미 완료된 상태로 태어난 노드. 공유자원 Tail의 초기값으로 쓴다.</summary>
    public static readonly TaskNode Completed = CreateCompleted();

    private Action<object?>? _body;
    private object? _state;

    /// <summary>아직 끝나지 않은 선행 노드 수. 0이 되는 순간 실행 가능.</summary>
    private int _pending;

    /// <summary>이 노드가 "자원 클레임"을 모두 끝냈는가. 순환 그래프 방지용 스핀 대상.</summary>
    private volatile bool _buildDone;

    private readonly object _gate = new();

    /// <summary>
    /// false→true 로 한 번만 바뀌는 단방향 플래그. 락 밖에서 true 를 읽었으면 그 뒤로도 true 다.
    /// (자원 Tail 의 초기값인 전역 <see cref="Completed"/> 노드에 모든 제출 스레드가 몰려
    ///  같은 락을 잡는 것을 피하기 위해 volatile 로 둔다)
    /// </summary>
    private volatile bool _completed;
    private object? _successors;   // null | TaskNode | List<TaskNode>

    /// <summary>이 노드가 끝났을 때 감소시킬 페이즈 카운터(옵션).</summary>
    private PhaseLatch? _latch;

    public bool BuildDone
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => _buildDone;
    }

    private static TaskNode CreateCompleted()
    {
        var n = new TaskNode();
        n._completed = true;
        n._buildDone = true;
        return n;
    }

    public static TaskNode Create(Action<object?> body, object? state, PhaseLatch? latch)
    {
        var n = new TaskNode { _body = body, _state = state, _latch = latch };
        latch?.Enter();
        return n;
    }

    /// <summary>자원 클레임이 전부 끝났음을 알린다. 이후 후행 태스크들이 클레임을 이어갈 수 있다.</summary>
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public void MarkBuildDone() => _buildDone = true;

    /// <summary>
    /// 선행 노드들과 엣지를 연결하고, 준비되면 실행 큐에 넣는다.
    /// preds 는 중복이 있어도 무방하다(카운터가 그만큼 늘어날 뿐).
    /// </summary>
    public void Wire(ReadOnlySpan<TaskNode> preds)
    {
        // +1 은 "배선 중" 가드. 배선 도중 선행이 전부 끝나 조기 실행되는 것을 막는다.
        Volatile.Write(ref _pending, preds.Length + 1);

        for (int i = 0; i < preds.Length; i++)
        {
            if (!preds[i].TryAddSuccessor(this))
                Interlocked.Decrement(ref _pending);   // 이미 완료된 선행
        }

        if (Interlocked.Decrement(ref _pending) == 0)
            Schedule();
    }

    private bool TryAddSuccessor(TaskNode succ)
    {
        if (_completed) return false;              // fast path: 이미 끝난 선행이면 락도 잡지 않는다
        lock (_gate)
        {
            if (_completed) return false;          // 재확인 (락 안)
            if (_successors is null) { _successors = succ; return true; }
            if (_successors is TaskNode one)
            {
                _successors = new List<TaskNode>(4) { one, succ };
                return true;
            }
            ((List<TaskNode>)_successors).Add(succ);
            return true;
        }
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private void Schedule() => ThreadPool.UnsafeQueueUserWorkItem(this, preferLocal: true);

    /// <summary>스레드풀 워커가 호출한다.</summary>
    public void Execute()
    {
        try
        {
            if (_latch?.IsFaulted != true) _body!(_state);
        }
        catch (Exception ex)
        {
            _latch?.RecordFault(ex);
            RaceReport.UnhandledException(ex, "TaskNode");
        }
        finally
        {
            Complete();
        }
    }

    private void Complete()
    {
        _body = null;
        _state = null;

        object? succs;
        lock (_gate)
        {
            _completed = true;
            succs = _successors;
            _successors = null;
        }

        if (succs is TaskNode one)
        {
            if (Interlocked.Decrement(ref one._pending) == 0) one.Schedule();
        }
        else if (succs is List<TaskNode> many)
        {
            for (int i = 0; i < many.Count; i++)
            {
                var s = many[i];
                if (Interlocked.Decrement(ref s._pending) == 0) s.Schedule();
            }
        }

        _latch?.Leave();
        _latch = null;
    }
}

/// <summary>
/// 페이즈(프레임 단위 구간)에 속한 태스크가 전부 끝날 때까지 기다리기 위한 카운터.
/// CountdownEvent 와 달리 0에서 다시 올릴 수 있어야 하므로 직접 만든다.
/// </summary>
public sealed class PhaseLatch
{
    private int _count;                           // Reset 뒤 1 = "아직 생산 중" 가드
    private readonly ManualResetEventSlim _done = new(false);
    private Exception? _fault;

    public bool IsFaulted => Volatile.Read(ref _fault) is not null;

    public void RecordFault(Exception exception)
    {
        ArgumentNullException.ThrowIfNull(exception);
        Interlocked.CompareExchange(ref _fault, exception, null);
    }

    public void ThrowIfFaulted()
    {
        var fault = Volatile.Read(ref _fault);
        if (fault is not null) throw new TaskGraphExecutionException("페이즈 태스크가 실패했다.", fault);
    }

    public void Enter() => Interlocked.Increment(ref _count);

    public void Leave()
    {
        if (Interlocked.Decrement(ref _count) == 0) _done.Set();
    }

    /// <summary>생산을 끝내고 모든 태스크 완료를 대기한다.</summary>
    public void CloseAndWait() => CloseAndWait(Timeout.InfiniteTimeSpan);

    /// <summary>
    /// 생산을 끝내고 모든 태스크 완료를 대기한다.
    /// 교착이 생겼을 때 "실패"가 아니라 "영원히 안 끝남"이 되는 것을 막기 위해 타임아웃을 받는다.
    /// </summary>
    /// <returns>시간 안에 전부 끝났으면 true.</returns>
    public bool CloseAndWait(TimeSpan timeout)
    {
        Leave();                                  // 생산 가드 해제
        return _done.Wait(timeout);
    }

    public void Reset()
    {
        if (Volatile.Read(ref _count) != 0)
            throw new InvalidOperationException("완료되지 않은 PhaseLatch는 재사용할 수 없다.");
        _done.Reset();
        Volatile.Write(ref _fault, null);
        Volatile.Write(ref _count, 1);
    }
}

public sealed class TaskGraphExecutionException : Exception
{
    public TaskGraphExecutionException(string message, Exception innerException)
        : base(message, innerException) { }
}
