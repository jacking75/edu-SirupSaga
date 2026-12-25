using System.Net;
using System.Net.Sockets;
using System.Collections.Concurrent;

// 한 GameNode의 DB TCP 연결만 차단한다. 공유 MySQL 서비스는 제어하지 않는다.
internal sealed class DatabaseProxy(string host,int targetPort,int listenPort=6510) : IAsyncDisposable
{
    readonly TcpListener _listener=new(IPAddress.Loopback,listenPort);
    readonly CancellationTokenSource _stop=new();
    readonly ConcurrentDictionary<Guid,(TcpClient Source,TcpClient Target,Task Run)> _connections=[];
    Task? _accept;
    int _available=1;
    public void Start(){_listener.Start();_accept=Accept();}
    public void SetAvailable(bool value)
    {
        Volatile.Write(ref _available,value?1:0);
        if(!value)foreach(var pair in _connections.Values){pair.Source.Dispose();pair.Target.Dispose();}
    }
    async Task Accept()
    {
        try{while(!_stop.IsCancellationRequested)
        {
            var source=await _listener.AcceptTcpClientAsync(_stop.Token);
            if(Volatile.Read(ref _available)==0){source.Dispose();continue;}
            var target=new TcpClient();var id=Guid.NewGuid();var run=Forward(source,target);
            _connections.TryAdd(id,(source,target,run));_=run.ContinueWith(_=>_connections.TryRemove(id,out var removed),TaskScheduler.Default);
        }}catch(OperationCanceledException){}catch(SocketException)when(_stop.IsCancellationRequested){}
    }
    async Task Forward(TcpClient source,TcpClient target)
    {
        using var sourceLifetime=source;using var targetLifetime=target;using var cancellation=CancellationTokenSource.CreateLinkedTokenSource(_stop.Token);
        try
        {
            source.NoDelay=true;target.NoDelay=true;await target.ConnectAsync(host,targetPort,cancellation.Token);
            if(Volatile.Read(ref _available)==0)return;
            var upstream=source.GetStream().CopyToAsync(target.GetStream(),cancellation.Token);
            var downstream=target.GetStream().CopyToAsync(source.GetStream(),cancellation.Token);
            await Task.WhenAny(upstream,downstream);await cancellation.CancelAsync();
            try{await Task.WhenAll(upstream,downstream);}catch(OperationCanceledException){}
        }
        catch(Exception error)when(error is IOException or SocketException or OperationCanceledException or ObjectDisposedException){}
    }
    public async ValueTask DisposeAsync()
    {
        await _stop.CancelAsync();_listener.Stop();SetAvailable(false);if(_accept!=null)await _accept;
        await Task.WhenAll(_connections.Values.Select(v=>v.Run));_stop.Dispose();
    }
}
