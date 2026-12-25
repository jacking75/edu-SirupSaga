using System.Collections.Concurrent;

namespace SirupSaga.GameNode;

public sealed record IoContext(Guid SessionId, long Generation, long OwnerEpoch, Guid RequestToken);
public sealed record IoCompletion(IoContext Context, object? Result, Exception? Error);

// Capacity is reserved before starting I/O and remains reserved until Admin
// observes the result. Slow frame consumption cannot drop committed receipts.
//
// 계약
//  - Begin·ApplyReady는 0(Admin)에서만 부른다. _waiting은 그 thread만 읽고 쓰므로 잠금이 없다.
//  - work는 ThreadPool에서 실행하며 게임 객체를 만지지 않는다. 예외도 결과(Error)로 돌아온다.
//  - apply는 세션이 그대로라고 가정하지 않는다. 호출자가 IoContext의 세대·epoch·token을 다시 확인한다.
public sealed class IoCompletionBridge(int capacity = 1024)
{
    private readonly Dictionary<Guid, Action<IoCompletion>> _waiting = [];
    private readonly ConcurrentQueue<IoCompletion> _ready = new();
    private readonly ConcurrentDictionary<Guid, Task> _workers = new();
    public int InFlight => _waiting.Count;
    // false는 시작하지 않았다는 뜻이다(자리가 없음). 호출자는 다음 틱에 다시 시도하거나 요청을 거절한다.
    public bool Begin<T>(IoContext context, Func<Task<T>> work, Action<IoCompletion> apply)
    {
        AssertAdmin();
        if (_waiting.Count >= capacity) return false;
        if (!_waiting.TryAdd(context.RequestToken, apply)) throw new InvalidOperationException("Duplicate I/O request token");
        Task worker = Task.Run(async () =>
        {
            IoCompletion result;
            try { result = new(context, await work().ConfigureAwait(false), null); }
            catch (Exception ex) { result = new(context, null, ex); }
            _ready.Enqueue(result);
        });
        _workers[context.RequestToken] = worker;
        _ = worker.ContinueWith(_ => { _workers.TryRemove(context.RequestToken, out var ignored); }, TaskScheduler.Default);
        return true;
    }
    public void ApplyReady()
    {
        AssertAdmin();
        // Fixed cutoff also makes completion application independent of the
        // relative scheduling speed of calculation and network workers.
        int count = _ready.Count;
        for (int i = 0; i < count && _ready.TryDequeue(out var completion); ++i)
        {
            if (_waiting.Remove(completion.Context.RequestToken, out var apply)) apply(completion);
        }
    }
    public Task DrainWorkersAsync() => Task.WhenAll(_workers.Values);
    private static void AssertAdmin()
    {
        if (FrameRuntime.CurrentPhase != LogicPhase.Admin)
            throw new InvalidOperationException("External I/O can only be issued/applied from phase 0");
    }
}
