using System.Net;
using System.Net.Sockets;

// 소유 loopback WS의 서버 방향 읽기만 정지한다. 정지 중 packet을 별도 큐에 보관하지 않는다.
internal sealed class SlowReceiverProxy(int port,int target,CancellationToken cancellation) : IAsyncDisposable
{
    readonly TcpListener _listener=new(IPAddress.Loopback,port);
    readonly CancellationTokenSource _stop=CancellationTokenSource.CreateLinkedTokenSource(cancellation);
    readonly List<TcpClient> _connections=[];
    Task? _run;
    TaskCompletionSource? _resume;
    long _forwarded;
    public long ForwardedBytes=>Interlocked.Read(ref _forwarded);
    public Uri Endpoint=>new("ws://127.0.0.1:"+port+"/game");
    public void Start(){_listener.Start(1);_run=Run();}
    public void Pause()
    {
        if(Interlocked.CompareExchange(ref _resume,new(TaskCreationOptions.RunContinuationsAsynchronously),null) is not null)
            throw new InvalidOperationException("slow_receiver_already_paused");
    }
    public void Resume()=>Interlocked.Exchange(ref _resume,null)?.TrySetResult();
    async Task Run()
    {
        try
        {
            using var client=await _listener.AcceptTcpClientAsync(_stop.Token);
            using var server=new TcpClient{NoDelay=true,ReceiveBufferSize=4096};
            lock(_connections){_connections.Add(client);_connections.Add(server);}
            client.NoDelay=true;
            await server.ConnectAsync(IPAddress.Loopback,target,_stop.Token);
            var upstream=Pump(client.GetStream(),server.GetStream(),false);
            var downstream=Pump(server.GetStream(),client.GetStream(),true);
            await Task.WhenAny(upstream,downstream);
            client.Dispose();server.Dispose();
            await Task.WhenAll(upstream,downstream);
        }
        catch(Exception error)when(error is OperationCanceledException or IOException or SocketException or ObjectDisposedException){}
    }
    async Task Pump(NetworkStream source,NetworkStream destination,bool downstream)
    {
        var buffer=new byte[4096];
        while(!_stop.IsCancellationRequested)
        {
            if(downstream&&Volatile.Read(ref _resume) is {} before)await before.Task.WaitAsync(_stop.Token);
            int count=await source.ReadAsync(buffer,_stop.Token);if(count==0)return;
            if(downstream&&Volatile.Read(ref _resume) is {} after)await after.Task.WaitAsync(_stop.Token);
            await destination.WriteAsync(buffer.AsMemory(0,count),_stop.Token);
            if(downstream)Interlocked.Add(ref _forwarded,count);
        }
    }
    public async ValueTask DisposeAsync()
    {
        _stop.Cancel();Resume();_listener.Stop();
        lock(_connections)foreach(var connection in _connections)connection.Dispose();
        if(_run is not null)await _run;
        _stop.Dispose();
    }
}
