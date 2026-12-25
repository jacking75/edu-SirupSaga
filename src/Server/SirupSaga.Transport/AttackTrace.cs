using System.Diagnostics;

namespace SirupSaga.Transport;

// 교육용 관찰 지점. SIRUP_TRACE_ATTACK=1인 실습 실행에서만 표준 출력에 한 줄씩 남긴다.
// AttackId·세션 세대·틱·결과 코드만 기록한다. ticket, 패킷 본문, 계정 정보는 넘기지 않는다.
public static class AttackTrace
{
    public static readonly bool Enabled = Environment.GetEnvironmentVariable("SIRUP_TRACE_ATTACK") == "1";

    public static void Write(string stage, long session, Guid attackId, long tick = 0, string detail = "")
    {
        if (!Enabled) return;
        // qpc는 같은 PC의 프로세스끼리만 비교할 수 있다. 다른 호스트의 값과는 섞지 않는다.
        Console.Out.WriteLine($"ATTACKTRACE qpc={Stopwatch.GetTimestamp()} stage={stage} session={session} attack={attackId:N} tick={tick} {detail}".TrimEnd());
    }
}
