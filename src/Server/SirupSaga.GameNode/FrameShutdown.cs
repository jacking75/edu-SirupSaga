using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private int _drainRequested;
    private Action? _shutdown;
    public bool DrainRequested=>Volatile.Read(ref _drainRequested)!=0;
    public void RequestDrain(Action? shutdown=null)
    {
        if(shutdown is not null)Interlocked.CompareExchange(ref _shutdown,shutdown,null);
        Volatile.Write(ref _drainRequested,1);
    }
    // HTTP thread는 요청만 게시한다. 기존 자산 reservation·영수증 복구·최종 저장은
    // 게임의 0 페이즈와 기존 session lifecycle에서 순서대로 처리한다.
    private void ApplyDrain()
    {
        if(!DrainRequested)return;
        foreach(var session in _sessions.Values)
        {
            if(session.Closing)continue;
            session.Closing=true;session.LeaveRequested=false;CloseSocketSession(session);
        }
        if(_sessions.Count==0 && _io.InFlight==0)Interlocked.Exchange(ref _shutdown,null)?.Invoke();
    }
}
