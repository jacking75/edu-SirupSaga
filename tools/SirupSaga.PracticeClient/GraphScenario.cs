using System.Diagnostics;
using Mmo.Core;

// 서버 없이 B 페이즈의 의존 그래프만 돌려 본다. 어느 worker가 먼저 도는지는 실행마다 다를 수 있다.
// 확인하는 것은 순서가 아니라 불변식이다: 선행 section이 끝나기 전에 후행 section이 시작하지 않고,
// 3x3 이웃이 겹치는 두 section은 동시에 돌지 않는다.
internal static class GraphScenario
{
    private const int Columns = 6, Rows = 3;

    public static bool Run(string layout)
    {
        var grid = new WavefrontGrid(Columns, Rows);
        // spread는 모든 section에 일을 고르게, hotspot은 한 section에 몰아 준다. 총량은 같다.
        int total = 36, hot = grid.IndexOf(1, 1);
        var work = new double[grid.Count];
        for (int i = 0; i < grid.Count; i++)
            work[i] = layout == "hotspot" ? (i == hot ? total : 0) : (double)total / grid.Count;

        var starts = new long[grid.Count];
        var ends = new long[grid.Count];
        var workers = new int[grid.Count];
        void Body(int section)
        {
            workers[section] = Environment.CurrentManagedThreadId;
            starts[section] = Stopwatch.GetTimestamp();
            var until = starts[section] + (long)(work[section] * Stopwatch.Frequency / 1000);
            while (Stopwatch.GetTimestamp() < until) Thread.SpinWait(20);
            ends[section] = Stopwatch.GetTimestamp();
        }
        var graph = new StaticGraph(grid.Count, grid.PredecessorsOf, Body);
        bool ok = true;
        foreach (var single in new[] { true, false })
        {
            // 첫 실행은 JIT와 ThreadPool 준비 비용이 섞이므로 버린다.
            for (int i = 0; i < 3; i++) if (single) graph.RunFrameSingleThreaded(); else graph.RunFrame();
            long begin = Stopwatch.GetTimestamp();
            if (single) graph.RunFrameSingleThreaded(); else graph.RunFrame();
            double elapsed = Stopwatch.GetElapsedTime(begin).TotalMilliseconds;
            double Ms(long value) => (value - begin) * 1000.0 / Stopwatch.Frequency;

            int early = 0, overlapping = 0;
            for (int i = 0; i < grid.Count; i++)
            {
                early += grid.PredecessorsOf(i).Count(p => ends[p] > starts[i]);
                for (int j = i + 1; j < grid.Count; j++)
                    if (grid.BlocksOverlap(i, j) && starts[i] < ends[j] && starts[j] < ends[i]) overlapping++;
            }
            ok &= early == 0 && overlapping == 0;
            Console.WriteLine($"\n{(single ? "Single" : "Graph")} / {layout}: 전체 {elapsed:F1} ms, 사용한 thread {workers.Distinct().Count()}개, 선행 위반 {early}, 겹치는 block의 동시 실행 {overlapping}");
            Console.WriteLine("section (열,행) color | 선행 | thread | 시작~끝 ms");
            foreach (int i in Enumerable.Range(0, grid.Count).OrderBy(i => starts[i]))
            {
                var (x, y) = grid.CoordsOf(i);
                Console.WriteLine($"{i,3} ({x},{y}) {WavefrontGrid.ColorOf(x, y)} | {string.Join(",", grid.PredecessorsOf(i)),-10} | {workers[i],3} | {Ms(starts[i]),6:F1}~{Ms(ends[i]),6:F1}");
            }
        }
        return ok;
    }
}
