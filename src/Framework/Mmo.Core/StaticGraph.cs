using System.Diagnostics;

namespace Mmo.Core;

/// <summary>
/// 정적 태스크 그래프 실행기.
///
/// 매 프레임 모양이 똑같은 DAG(예: 섹션 격자 웨이브프론트)를 위해 만든다.
/// - 그래프 구조(선행 개수, 후행 목록)는 딱 한 번 만들고 재사용한다.
/// - 매 프레임 하는 일은 int 배열 하나 복사 + 루트 큐잉이 전부다. 노드 할당이 없다.
/// - 전역 배리어가 없다. 어떤 노드든 자기 선행 k개가 끝나는 즉시 출발한다.
/// </summary>
public sealed class StaticGraph
{
    private readonly int[][] _successors;   // node -> 후행 노드 인덱스들
    private readonly int[] _depCount;       // node -> 선행 개수(불변)
    private readonly int[] _remaining;      // node -> 이번 프레임에 남은 선행 수(가변)
    private readonly int[] _roots;
    private readonly Action<int> _body;
    private readonly NodeRunner[] _runners;

    private int _outstanding;
    private int _running;
    private Exception? _fault;
    private readonly ManualResetEventSlim _frameDone = new(false);

    public int NodeCount => _depCount.Length;
    public double AverageDependencies { get; }
    public int MaxDependencies { get; }

    /// <summary>
    /// 켜면 노드마다 실행 시간(Stopwatch 틱)을 <see cref="NodeTicks"/> 에 기록한다.
    /// 페이즈 B의 병목 섹션(사람이 몰린 섹션)을 찾는 용도. 기본 off — 켜면 노드당 타임스탬프 2회 비용.
    /// 프레임 경계에서만 켜고 끈다(실행 중 토글 금지).
    /// </summary>
    public bool EnableNodeTiming { get; set; }

    /// <summary>직전 프레임의 노드별 실행 시간(Stopwatch 틱). <see cref="EnableNodeTiming"/> 이 켜져 있을 때만 갱신된다.</summary>
    public long[] NodeTicks { get; }

    public StaticGraph(int nodeCount, Func<int, int[]> predecessorsOf, Action<int> body)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(nodeCount);
        ArgumentNullException.ThrowIfNull(predecessorsOf);
        ArgumentNullException.ThrowIfNull(body);

        _body = body;
        _depCount = new int[nodeCount];
        _remaining = new int[nodeCount];

        var succLists = new List<int>[nodeCount];
        for (int i = 0; i < nodeCount; i++) succLists[i] = new List<int>();

        long total = 0; int max = 0;
        for (int i = 0; i < nodeCount; i++)
        {
            var preds = predecessorsOf(i)
                ?? throw new ArgumentException($"노드 {i}의 선행 목록이 null이다.", nameof(predecessorsOf));

            HashSet<int>? seen = preds.Length > 1 ? new HashSet<int>() : null;
            foreach (int p in preds)
            {
                if ((uint)p >= (uint)nodeCount)
                    throw new ArgumentException($"노드 {i}의 선행 인덱스 {p}가 범위를 벗어났다.", nameof(predecessorsOf));
                if (p == i)
                    throw new ArgumentException($"노드 {i}가 자신을 선행 노드로 참조한다.", nameof(predecessorsOf));
                if (seen is not null && !seen.Add(p))
                    throw new ArgumentException($"노드 {i}의 선행 인덱스 {p}가 중복됐다.", nameof(predecessorsOf));
            }

            _depCount[i] = preds.Length;
            total += preds.Length;
            if (preds.Length > max) max = preds.Length;
            foreach (var p in preds) succLists[p].Add(i);
        }
        AverageDependencies = nodeCount == 0 ? 0 : (double)total / nodeCount;
        MaxDependencies = max;

        _successors = new int[nodeCount][];
        for (int i = 0; i < nodeCount; i++) _successors[i] = succLists[i].ToArray();

        var roots = new List<int>();
        for (int i = 0; i < nodeCount; i++) if (_depCount[i] == 0) roots.Add(i);
        _roots = roots.ToArray();

        ValidateAcyclic(_depCount, _successors, _roots);

        NodeTicks = new long[nodeCount];

        _runners = new NodeRunner[nodeCount];
        for (int i = 0; i < nodeCount; i++) _runners[i] = new NodeRunner(this, i);
    }

    private static void ValidateAcyclic(int[] dependencies, int[][] successors, int[] roots)
    {
        if (dependencies.Length == 0) return;

        var remaining = (int[])dependencies.Clone();
        var ready = new Queue<int>(roots);
        int visited = 0;

        while (ready.TryDequeue(out int node))
        {
            visited++;
            foreach (int successor in successors[node])
                if (--remaining[successor] == 0) ready.Enqueue(successor);
        }

        if (visited != dependencies.Length)
            throw new ArgumentException("정적 그래프에 순환이 있다.", nameof(dependencies));
    }

    /// <summary>한 프레임 실행. 모든 노드가 끝나면 리턴한다.</summary>
    public void RunFrame()
    {
        if (Interlocked.CompareExchange(ref _running, 1, 0) != 0)
            throw new InvalidOperationException("StaticGraph 프레임을 동시에 실행할 수 없다.");

        Array.Copy(_depCount, _remaining, _depCount.Length);
        _frameDone.Reset();
        Volatile.Write(ref _fault, null);
        Volatile.Write(ref _outstanding, _depCount.Length);

        if (_depCount.Length == 0)
        {
            Volatile.Write(ref _running, 0);
            return;
        }

        try
        {
            foreach (var r in _roots)
                ThreadPool.UnsafeQueueUserWorkItem(_runners[r], preferLocal: true);

            _frameDone.Wait();
            ThrowIfFaulted();
        }
        finally
        {
            Volatile.Write(ref _running, 0);
        }
    }

    /// <summary>비교용: 같은 그래프를 호출 스레드 하나로만 처리한다(위상 순서 그대로).</summary>
    public void RunFrameSingleThreaded()
    {
        if (Interlocked.CompareExchange(ref _running, 1, 0) != 0)
            throw new InvalidOperationException("StaticGraph 프레임을 동시에 실행할 수 없다.");

        Array.Copy(_depCount, _remaining, _depCount.Length);
        Volatile.Write(ref _fault, null);
        var ready = new Stack<int>(_roots);
        try
        {
            while (ready.Count > 0)
            {
                int n = ready.Pop();
                if (Volatile.Read(ref _fault) is null)
                {
                    try { _body(n); }
                    catch (Exception ex)
                    {
                        RecordFault(ex, n);
                    }
                }
                foreach (var s in _successors[n])
                    if (--_remaining[s] == 0) ready.Push(s);
            }
            ThrowIfFaulted();
        }
        finally
        {
            Volatile.Write(ref _running, 0);
        }
    }

    private void RecordFault(Exception exception, int node)
    {
        Interlocked.CompareExchange(ref _fault, exception, null);
        RaceReport.UnhandledException(exception, $"StaticGraph node {node}");
    }

    private void ThrowIfFaulted()
    {
        var fault = Volatile.Read(ref _fault);
        if (fault is not null) throw new TaskGraphExecutionException("정적 그래프 프레임이 실패했다.", fault);
    }

    private void OnNodeFinished(int node)
    {
        foreach (var s in _successors[node])
            if (Interlocked.Decrement(ref _remaining[s]) == 0)
                ThreadPool.UnsafeQueueUserWorkItem(_runners[s], preferLocal: true);

        if (Interlocked.Decrement(ref _outstanding) == 0) _frameDone.Set();
    }

    private sealed class NodeRunner : IThreadPoolWorkItem
    {
        private readonly StaticGraph _g;
        private readonly int _index;
        public NodeRunner(StaticGraph g, int index) { _g = g; _index = index; }

        public void Execute()
        {
            long t0 = _g.EnableNodeTiming ? Stopwatch.GetTimestamp() : 0L;
            try
            {
                if (Volatile.Read(ref _g._fault) is null) _g._body(_index);
            }
            catch (Exception ex) { _g.RecordFault(ex, _index); }
            finally
            {
                if (t0 != 0L) _g.NodeTicks[_index] = Stopwatch.GetTimestamp() - t0;
                _g.OnNodeFinished(_index);
            }
        }
    }
}
