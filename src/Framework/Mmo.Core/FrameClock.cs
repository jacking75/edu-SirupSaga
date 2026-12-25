using System.Diagnostics;

namespace Mmo.Core;

/// <summary>
/// 프레임 번호, 틱 간격, 경과 시간. 드라이버 스레드 전용이다(다른 스레드에서 호출하지 않는다).
///
/// 다음 틱 시각을 "직전 프레임 끝 + tick" 이 아니라 <b>서버 시작 시각 + Frame * tick</b> 으로
/// 잡는다. 그래야 한 프레임이 늦어져도 오차가 누적되지 않는다(드리프트 없음).
/// 늦은 프레임은 <see cref="LastFrameOverran"/> 로 알리고 따라잡기는 하지 않는다
/// — 게임 시뮬레이션에서 프레임을 몰아 돌리면 더 나빠진다.
/// </summary>
public sealed class FrameClock
{
    private readonly Stopwatch _sw = Stopwatch.StartNew();
    private readonly double _ticksPerFrame;      // Stopwatch 틱 단위의 프레임 간격
    private readonly double _maxDeltaSeconds;

    private long _frame;
    private long _frameStartTs;
    private float _delta;
    private bool _overran;

    private readonly bool _fixedDelta;

    /// <param name="tickMs">틱 간격(ms).</param>
    /// <param name="fixedDelta">
    /// true 면 <see cref="DeltaSeconds"/> 가 실측이 아니라 항상 틱 간격이다.
    ///
    /// 헤드리스 테스트와 벤치를 위한 것이다: 프레임을 최대 속도로 연달아 돌리면 실측 dt 가
    /// 마이크로초가 되어 액터가 사실상 움직이지 않고, 이동/가시성 테스트가 <b>아무것도 검증하지
    /// 못한 채 통과</b>한다. 결정적 재현이 필요한 곳에서도 같은 이유로 쓴다.
    /// </param>
    public FrameClock(int tickMs, bool fixedDelta = false)
    {
        if (tickMs <= 0) throw new ArgumentOutOfRangeException(nameof(tickMs), tickMs, "틱 간격은 1ms 이상이어야 한다.");
        TickMs = tickMs;
        _fixedDelta = fixedDelta;
        _ticksPerFrame = Stopwatch.Frequency * (tickMs / 1000.0);
        _maxDeltaSeconds = 2.0 * tickMs / 1000.0;
        _delta = tickMs / 1000f;
    }

    /// <summary>설정된 틱 간격(ms).</summary>
    public int TickMs { get; }

    /// <summary><see cref="DeltaSeconds"/> 가 실측이 아니라 고정값인가.</summary>
    public bool UsesFixedDelta => _fixedDelta;

    /// <summary>현재 프레임 번호. 첫 <see cref="BeginFrame"/> 이후 1부터 시작한다.</summary>
    public long Frame => _frame;

    /// <summary>
    /// 직전 프레임의 실제 경과 시간(초). 상한은 틱의 2배다.
    /// 상한을 두는 이유: 디버거에 걸려 있다가 재개하면 delta 가 수 초가 되어
    /// 이동/버프 계산이 한 번에 터무니없이 진행된다.
    /// </summary>
    public float DeltaSeconds => _delta;

    /// <summary>서버 시작 후 경과(ms).</summary>
    public double ElapsedMs => _sw.Elapsed.TotalMilliseconds;

    /// <summary>직전 <see cref="WaitForNextTick"/> 시점에 이미 예산을 넘겨 잘 시간이 없었는가.</summary>
    public bool LastFrameOverran => _overran;

    /// <summary>프레임 시작. 번호를 올리고 delta 를 계산한다.</summary>
    public void BeginFrame()
    {
        long now = _sw.ElapsedTicks;

        if (_frame > 0 && !_fixedDelta)
        {
            double sec = (now - _frameStartTs) / (double)Stopwatch.Frequency;
            _delta = (float)Math.Min(sec, _maxDeltaSeconds);
        }

        _frameStartTs = now;
        _frame++;
    }

    /// <summary>
    /// 다음 틱 시각까지 기다린다. 이미 지났으면 즉시 반환하고 <see cref="LastFrameOverran"/> 을 세운다.
    ///
    /// <c>Sleep</c> 은 요청보다 늦게 깨어나므로 남은 시간에서 1ms 를 빼고 자고, 나머지는 스핀으로 채운다.
    /// </summary>
    public void WaitForNextTick()
    {
        long deadline = (long)(_frame * _ticksPerFrame);
        long now = _sw.ElapsedTicks;

        if (now >= deadline)
        {
            _overran = true;
            return;
        }
        _overran = false;

        int remainMs = (int)((deadline - now) * 1000 / Stopwatch.Frequency);
        if (remainMs > 1) Thread.Sleep(remainMs - 1);

        var sw = new SpinWait();
        while (_sw.ElapsedTicks < deadline) sw.SpinOnce();
    }
}
