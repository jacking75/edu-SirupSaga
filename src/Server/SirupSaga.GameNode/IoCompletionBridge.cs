using System.Collections.Concurrent;

namespace SirupSaga.GameNode;

public sealed record IoContext(Guid SessionId, long Generation, long OwnerEpoch, Guid RequestToken);
public sealed record IoCompletion(IoContext Context, object? Result, Exception? Error);

// Capacity is reserved before starting I/O and remains reserved until Admin
// observes the result. Slow frame consumption cannot drop committed receipts.
public sealed class IoCompletionBridge(int capacity = 1024)
{
    private readonly Dictionary<Guid, Action<IoCompletion>> _waiting = [];
    private readonly ConcurrentQueue<IoCompletion> _ready = new();
    private readonly ConcurrentDictionary<Guid, Task> _workers = new();
    public int InFlight => _waiting.Count;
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
