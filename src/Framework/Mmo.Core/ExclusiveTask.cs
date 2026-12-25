using System.Diagnostics;
using System.Runtime.CompilerServices;

namespace Mmo.Core;

/// <summary>
/// 동적 태스크 그래프.
/// "이 작업은 이 공유자원들을 배타적으로 쓴다"고 선언하면,
/// 락 없이 그 자원들에 대한 상호배제와 실행 순서를 그래프로 보장한다.
///
/// 알고리즘
///   1. 자원을 ResourceId 오름차순으로 정렬(+중복 제거)한다.       ← 순환 방지 조건 (a)
///   2. 각 자원의 Tail 을 Interlocked.Exchange 로 내 노드로 바꾸고
///      이전 Tail 을 선행 태스크로 회수한다.
///   3. **클레임할 때마다 매번** 방금 회수한 선행의 "빌드 완료"를 스핀 대기한다. ← 조건 (b)
///      실행 완료가 아니라 빌드 완료(= 그 태스크가 자기 자원을 다 잡았음)만 기다린다.
///      보통 이미 true 라서 volatile 읽기 한 번으로 끝난다.
///   4. 선행들과 엣지를 연결한다. 선행이 전부 끝나면 스레드풀에서 실행된다.
///
/// ── 왜 (a)와 (b)가 둘 다, 그리고 (b)가 '마지막 자원까지' 필요한가 ──
///
/// [그래프가 비순환인 이유]
///   (b) 때문에 "M이 자원 r을 나보다 먼저 잡았다" ⇒ "M의 빌드가 내 빌드보다 먼저 끝난다".
///   모든 의존 간선은 정의상 '먼저 잡은 쪽'을 향하므로, 모든 간선이 빌드 완료 시각이
///   더 이른 노드를 가리킨다. 빌드 완료 시각이 위상 순서가 되어 순환이 불가능하다.
///
///   (b)를 마지막 자원에서 생략하면 실제로 깨진다. 반례:
///     T1={A,B}, T2={B,C}, T3={A,C}
///     T2가 B를 잡고 → T1이 A,B를 잡고(B에서 T1→T2) → T3이 A,C를 잡고(A에서 T3→T1)
///     → T2가 C를 잡으면(C에서 T2→T3) T1→T2→T3→T1 순환. 그대로 교착이다.
///     (이 반례는 이 프로젝트의 --selftest 가 실제로 잡아냈다)
///
/// [빌드 단계가 교착되지 않는 이유]
///   교착이라면 블록된 노드들의 순환 X→Y→Z→…→X 이 있어야 한다.
///   X가 자원 rX 에서 블록됐다는 건 X가 rX 까지는 다 잡았다는 뜻이고,
///   X는 Y를 기다리므로 Y가 rX 를 먼저 잡았다. 여기에 (a) 정렬을 쓰면
///     rZ <= rX <= rY <= rZ  →  모든 rX 가 같은 자원 r 이다.
///   그런데 같은 자원에서의 대기는 "직전 클레임자"를 향하는 선형 사슬이라 순환할 수 없다.
///   즉 (a) 없이 (b)만 쓰면 {A,B} 와 {B,A} 가 서로를 기다려 교착한다.
/// </summary>
public static class ExclusiveTask
{
    [ThreadStatic] private static SharedResource[]? _argBuf;
    [ThreadStatic] private static SharedResource[]? _sortBuf;

    /// <summary>
    /// 관리 객체는 stackalloc 이 안 되므로 스레드 로컬 버퍼를 쓴다(할당 0).
    ///
    /// 주의: 이 버퍼는 스레드당 하나뿐이다. 여기에 자원을 채웠으면 <b>반드시</b> 그 자리에서
    /// <see cref="RunMany"/> 로 넘겨야 한다. 채운 뒤에 <c>Run(r0, r1)</c> 같은 오버로드를
    /// 호출하면 같은 버퍼를 덮어써서 내용이 날아간다.
    /// </summary>
    public static SharedResource[] ArgBuf(int n)
    {
        var b = _argBuf;
        if (b is null || b.Length < n) b = _argBuf = new SharedResource[Math.Max(32, n * 2)];
        return b;
    }
    [ThreadStatic] private static TaskNode[]? _predBuf;

    public static void Run(Action<object?> body, object? state, PhaseLatch? latch, SharedResource r0)
    {
        // 자원 1개: 정렬도 스핀도 필요 없다. MMO 트래픽의 대부분이 이 경로다.
        var node = TaskNode.Create(body, state, latch);
        var pred = Interlocked.Exchange(ref r0.Tail, node);
        WaitBuilt(pred);                 // 보통 volatile 읽기 1회로 끝난다
        node.MarkBuildDone();
        node.Wire(MemoryMarshalOne(ref pred));
    }

    public static void Run(Action<object?> body, object? state, PhaseLatch? latch,
                           SharedResource r0, SharedResource r1)
    {
        var rs = ArgBuf(2);
        rs[0] = r0; rs[1] = r1;
        RunMany(body, state, latch, rs.AsSpan(0, 2));
    }

    public static void Run(Action<object?> body, object? state, PhaseLatch? latch,
                           SharedResource r0, SharedResource r1, SharedResource r2)
    {
        var rs = ArgBuf(3);
        rs[0] = r0; rs[1] = r1; rs[2] = r2;
        RunMany(body, state, latch, rs.AsSpan(0, 3));
    }

    public static void RunMany(Action<object?> body, object? state, PhaseLatch? latch,
                               ReadOnlySpan<SharedResource> resources)
    {
        int n = resources.Length;
        if (n == 0) throw new ArgumentException("자원이 하나도 없는 배타 태스크는 의미가 없다.");

        var buf = _sortBuf;
        if (buf is null || buf.Length < n) buf = _sortBuf = new SharedResource[Math.Max(16, n * 2)];
        resources.CopyTo(buf);

        // 1) ResourceId 오름차순 정렬 (n이 작으므로 삽입 정렬이 제일 빠르다)
        for (int i = 1; i < n; i++)
        {
            var cur = buf[i];
            int j = i - 1;
            while (j >= 0 && buf[j].ResourceId > cur.ResourceId) { buf[j + 1] = buf[j]; j--; }
            buf[j + 1] = cur;
        }
        // 중복 제거 (같은 자원을 두 번 잡으면 자기 자신을 기다리는 데드락이 된다)
        int m = 0;
        for (int i = 0; i < n; i++)
            if (i == 0 || !ReferenceEquals(buf[i], buf[m - 1])) buf[m++] = buf[i];

        var preds = _predBuf;
        if (preds is null || preds.Length < m) preds = _predBuf = new TaskNode[Math.Max(16, m * 2)];

        var node = TaskNode.Create(body, state, latch);

        // 2)(3) 낮은 ID부터 클레임. 매 클레임마다 선행의 '빌드 완료'를 확인한다.
        //       마지막 자원에서도 반드시 해야 한다. (생략하면 3-사이클이 생긴다 - 위 주석 참고)
        for (int i = 0; i < m; i++)
        {
            var pred = Interlocked.Exchange(ref buf[i].Tail, node);
            preds[i] = pred;
            WaitBuilt(pred);
        }

        node.MarkBuildDone();
        node.Wire(preds.AsSpan(0, m));

        Array.Clear(buf, 0, n);
        Array.Clear(preds, 0, m);
    }

    /// <summary>
    /// 선행 태스크가 '자기 자원을 전부 잡았는지'만 기다린다. 실행 완료를 기다리는 게 아니다.
    /// 대기 구간의 길이는 남의 클레임 루프 몇 줄이라 수십~수백 ns 수준이다.
    ///
    /// 한도를 '스핀 횟수'가 아니라 '시간'으로 두는 이유: SpinWait 는 20회쯤 지나면 Sleep(1) 을
    /// 섞기 때문에 스핀 횟수 한도(5천만 회)는 실제로는 수 시간이 되어 아무것도 잡아내지 못한다.
    ///
    /// 한도를 넘기면 예외가 아니라 FailFast 다. 이 지점에 도달했다는 건 그래프 불변식
    /// (자원 ID 오름차순 클레임 + 매 클레임마다 빌드 완료 대기)이 깨졌다는 뜻이고,
    /// 여기서 예외를 던져 봐야 호출자는 이미 TaskNode.Create(latch.Enter) 와
    /// Interlocked.Exchange(Tail) 을 마친 뒤다. 즉 (1) latch 가 영원히 안 풀려 CloseAndWait 가
    /// 멈추고 (2) 그 자원의 Tail 이 영원히 완료되지 않는 노드를 가리켜 이후 모든 태스크가 막힌다.
    /// 회수 불가능한 상태이므로 프로세스를 즉시 죽이는 편이 정직하다.
    /// </summary>
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private static void WaitBuilt(TaskNode pred)
    {
        if (pred.BuildDone) return;
        WaitBuiltSlow(pred);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void WaitBuiltSlow(TaskNode pred)
    {
        var sw = new SpinWait();
        long start = Stopwatch.GetTimestamp();
        while (!pred.BuildDone)
        {
            sw.SpinOnce();
            if ((sw.Count & 1023) != 0) continue;
            var limit = TaskGraphOptions.DeadlockTimeout;
            if (Stopwatch.GetElapsedTime(start) > limit)
                Environment.FailFast(
                    $"ExclusiveTask: 선행 태스크의 빌드가 {limit} 안에 끝나지 않았다. " +
                    "자원 정렬/대기 규칙이 깨진 알고리즘 버그이며 복구할 수 없다.");
        }
    }


    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private static ReadOnlySpan<TaskNode> MemoryMarshalOne(ref TaskNode one)
        => System.Runtime.InteropServices.MemoryMarshal.CreateReadOnlySpan(ref one, 1);
}
