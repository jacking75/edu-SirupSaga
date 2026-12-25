namespace Mmo.Core;

/// <summary>
/// 격자 위의 웨이브프론트 DAG 계산기. 게임 타입을 전혀 모른다.
///
/// 규칙 하나에서 전부 유도된다:
///   "액터 간 월드 상호작용의 최대 거리 = 시야 거리 = 섹션 한 변"
///   → 섹션 S의 틱은 S를 중심으로 한 3x3 블록만 만진다
///   → 두 섹션 블록이 겹치지 않으려면 체비셰프 거리 &gt;= 3
///   → 3x3 컬러링 color = (cx%3) + 3*(cy%3) 으로 9개 독립 그룹이 나온다
///
/// 흔한 구현은 "9단계를 배리어로 끊어서 순차 실행"이지만, 그러면 프레임마다 배리어가 8번 걸리고
/// 제일 무거운 섹션이 매 단계 전체를 세운다. 대신 color 오름차순을 위상 순서로 삼아 DAG를 만들면
/// 배리어가 0개가 된다. 각 섹션은 자기 선행 몇 개만 끝나면 즉시 출발한다.
///
/// 출처: v1 <c>MmoLogicThreads/World/District.cs</c> 에서 격자 계산 부분만 분리했다.
/// 알고리즘은 손대지 않았다(설계 문서 §8.1, §8.5).
/// </summary>
public sealed class WavefrontGrid
{
    public WavefrontGrid(int cols, int rows)
    {
        if (cols <= 0) throw new ArgumentOutOfRangeException(nameof(cols), cols, "격자 열 수는 1 이상이어야 한다.");
        if (rows <= 0) throw new ArgumentOutOfRangeException(nameof(rows), rows, "격자 행 수는 1 이상이어야 한다.");
        Cols = cols;
        Rows = rows;
    }

    public int Cols { get; }
    public int Rows { get; }
    public int Count => Cols * Rows;

    public int IndexOf(int cx, int cy) => cy * Cols + cx;

    public (int cx, int cy) CoordsOf(int index) => (index % Cols, index / Cols);

    /// <summary>3x3 컬러링. color 오름차순이 곧 위상 순서다.</summary>
    public static int ColorOf(int cx, int cy) => (cx % 3) + 3 * (cy % 3);

    /// <summary>
    /// 섹션 index 의 선행 섹션들.
    /// 후보 = 체비셰프 거리 &lt;= 2 이면서 color 가 더 낮은 섹션 전부.
    /// 거기서 추이적으로 함축되는 간선을 제거한다.
    /// (p 보다 color 가 높은 다른 선행 q 가 있고 p 와 q 가 서로 충돌하면, s→q→p 로 이미 순서가 잡힌다)
    ///
    /// 이 제거가 안전한지는 <c>WavefrontGrid_Safety</c> 테스트가 격자마다 전수 검사한다.
    /// </summary>
    public int[] PredecessorsOf(int index)
    {
        int sx = index % Cols, sy = index / Cols;
        int sc = ColorOf(sx, sy);

        Span<int> cand = stackalloc int[24];
        Span<int> cxs = stackalloc int[24];
        Span<int> cys = stackalloc int[24];
        int n = 0;

        for (int dy = -2; dy <= 2; dy++)
        for (int dx = -2; dx <= 2; dx++)
        {
            if (dx == 0 && dy == 0) continue;
            int px = sx + dx, py = sy + dy;
            if (px < 0 || py < 0 || px >= Cols || py >= Rows) continue;
            if (ColorOf(px, py) >= sc) continue;         // 나보다 나중/동시 그룹은 선행이 아니다
            cand[n] = IndexOf(px, py); cxs[n] = px; cys[n] = py; n++;
        }

        var keep = new List<int>(n);
        for (int i = 0; i < n; i++)
        {
            bool redundant = false;
            int ci = ColorOf(cxs[i], cys[i]);
            for (int j = 0; j < n && !redundant; j++)
            {
                if (i == j) continue;
                int cj = ColorOf(cxs[j], cys[j]);
                if (cj <= ci) continue;                                  // q 의 color 가 더 높아야 q→...→p 가능
                int ddx = Math.Abs(cxs[i] - cxs[j]), ddy = Math.Abs(cys[i] - cys[j]);
                if (Math.Max(ddx, ddy) <= 2) redundant = true;           // p 와 q 가 충돌 → p→q 간선 존재
            }
            if (!redundant) keep.Add(cand[i]);
        }
        return keep.ToArray();
    }

    /// <summary>섹션 s 의 틱이 섹션 t 를 배타적으로 소유하는가 (체비셰프 거리 &lt;= 1).</summary>
    public bool InOwnedBlock(int s, int t)
    {
        int sx = s % Cols, sy = s / Cols;
        int tx = t % Cols, ty = t / Cols;
        return Math.Abs(sx - tx) <= 1 && Math.Abs(sy - ty) <= 1;
    }

    /// <summary>
    /// 두 섹션의 3x3 블록이 겹치는가 (체비셰프 거리 &lt;= 2).
    /// 겹치면 두 틱은 절대 동시에 돌면 안 된다 = DAG 상에 순서가 있어야 한다.
    /// </summary>
    public bool BlocksOverlap(int a, int b)
    {
        int ax = a % Cols, ay = a / Cols;
        int bx = b % Cols, by = b / Cols;
        return Math.Abs(ax - bx) <= 2 && Math.Abs(ay - by) <= 2;
    }

    /// <summary>
    /// index 의 3x3 블록 이웃(자기 자신 포함)을 dst 에 담는다. 경계 밖은 건너뛴다.
    /// dst 는 9칸 이상이어야 한다.
    /// </summary>
    /// <returns>담은 개수 (1~9).</returns>
    public int NeighborsInto(int index, Span<int> dst)
    {
        if (dst.Length < 9) throw new ArgumentException("3x3 블록을 담으려면 9칸 이상이 필요하다.", nameof(dst));

        int sx = index % Cols, sy = index / Cols;
        int n = 0;
        for (int dy = -1; dy <= 1; dy++)
        {
            int ny = sy + dy;
            if (ny < 0 || ny >= Rows) continue;
            for (int dx = -1; dx <= 1; dx++)
            {
                int nx = sx + dx;
                if (nx < 0 || nx >= Cols) continue;
                dst[n++] = ny * Cols + nx;
            }
        }
        return n;
    }
}
