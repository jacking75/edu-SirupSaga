using SirupSaga.Persistence;

namespace SirupSaga.World;

public sealed class CoordinatorOwner(GameRepository repository, IConfiguration configuration,ILogger<CoordinatorOwner> log) : BackgroundService
{
    private NodeIdentity _identity=new(configuration["World:Id"] ?? "coordinator-1",Guid.NewGuid());
    public NodeIdentity Identity=>Volatile.Read(ref _identity);
    private CoordinatorFence? _fence;
    private long _deadline;
    private NodeRegistration? _registration;
    private readonly int _world = configuration.GetValue("World:WorldId", 1);
    public object Status => new { identity=Identity, worldId=_world, active=Volatile.Read(ref _fence) is not null && Environment.TickCount64<Interlocked.Read(ref _deadline) };
    public async Task InitializeAsync(CancellationToken ct)
    {
        var http = configuration["World:PublicHttp"] ?? "http://127.0.0.1:25048";
        var uri = new Uri(http);
        _registration=new(Identity,uri.Host,uri.Port,http,HostsMaps:false);
        long deadline = Environment.TickCount64 + 25_000;
        while (true)
        {
            try
            {
                await repository.RegisterNodeAsync(_registration, ct);
                try
                {
                    var lease=await repository.AcquireCoordinatorLeaseAsync(_world, Identity, ct);
                    Interlocked.Exchange(ref _deadline,Environment.TickCount64+8000);
                    Volatile.Write(ref _fence,lease.Fence);
                }
                catch(PersistenceException error)when(error.Code=="coordinator_owned")
                { Volatile.Write(ref _fence,null); }
                return;
            }
            catch (PersistenceException error) when (error.Code == "node_incarnation_conflict" && Environment.TickCount64 < deadline)
            { await Task.Delay(500, ct); }
        }
    }
    public async Task<CoordinatorFence> ReadFenceAsync(int world, CancellationToken ct)
    {
        var current = Volatile.Read(ref _fence);
        if (current is null || current.WorldId != world) throw new PersistenceException("coordinator_unavailable");
        try { await repository.RenewCoordinatorLeaseAsync(current, ct); }
        catch(PersistenceException error)when(error.Code is "coordinator_lease_lost" or "node_lease_lost")
        { Interlocked.CompareExchange(ref _fence,null,current);throw; }
        if(Volatile.Read(ref _fence)!=current)throw new PersistenceException("coordinator_unavailable");
        Interlocked.Exchange(ref _deadline,Environment.TickCount64+8000);
        return current;
    }
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try
                {
                    try{await repository.RenewNodeAsync(Identity, stoppingToken);}
                    catch(PersistenceException error)when(error.Code=="node_lease_lost")
                    {
                        Volatile.Write(ref _fence,null);
                        var registration=(_registration??throw new InvalidOperationException("Coordinator not initialized")) with{Identity=new(Identity.NodeId,Guid.NewGuid())};
                        await repository.RegisterNodeAsync(registration,stoppingToken);
                        _registration=registration;Volatile.Write(ref _identity,registration.Identity);
                    }
                    var fence=Volatile.Read(ref _fence);
                    if(fence is null)
                    {
                        var lease=await repository.AcquireCoordinatorLeaseAsync(_world,Identity,stoppingToken);
                        fence=lease.Fence;Volatile.Write(ref _fence,fence);
                    }
                    else await repository.RenewCoordinatorLeaseAsync(fence, stoppingToken);
                    Interlocked.Exchange(ref _deadline,Environment.TickCount64+8000);
                    await repository.RecoverTransfersAsync(fence, stoppingToken);
                }
                catch(PersistenceException error)when(error.Code=="coordinator_owned")
                { Volatile.Write(ref _fence,null); }
                catch(Exception error)when(error is not OperationCanceledException)
                {
                    if(error is PersistenceException lost&&lost.Code is "coordinator_lease_lost" or "node_lease_lost")Volatile.Write(ref _fence,null);
                    log.LogWarning("Coordinator refresh failed: {Reason}",error is PersistenceException known?known.Code:error.GetType().Name);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        finally { Volatile.Write(ref _fence, null); }
    }
}
