using System.Net;
using System.Net.Sockets;
using SirupSaga.Transport;

namespace SirupSaga.Gateway;

internal sealed record RelayEndpoint(string NodeId,string Host,int TcpPort);
internal sealed class NodeLane(RelayEndpoint endpoint,bool development,Action<NodeLane,NodeEnvelope> receive,Action<NodeLane> disconnected,ILogger log)
{
    public RelayEndpoint Endpoint => endpoint;
    private ByteQueue<NodeEnvelope> _outbound=NewQueue();
    private static ByteQueue<NodeEnvelope> NewQueue()=>new(4096,8*1024*1024,e=>e.Packet.Length+EnvelopeCodec.FixedSize);
    private int _connected;
    public bool Connected=>Volatile.Read(ref _connected)==1;
    public bool Send(NodeEnvelope envelope)=>Connected && _outbound.TryWrite(envelope);
    public async Task RunAsync(CancellationToken token)
    {
        if(development && (!IPAddress.TryParse(endpoint.Host,out var address) || !IPAddress.IsLoopback(address)))throw new InvalidOperationException("Development internal transport must use loopback");
        while(!token.IsCancellationRequested)
        {
            using var tcp=new TcpClient{NoDelay=true};using var connection=CancellationTokenSource.CreateLinkedTokenSource(token);
            try
            {
                await tcp.ConnectAsync(endpoint.Host,endpoint.TcpPort,token);
                using var auth=CancellationTokenSource.CreateLinkedTokenSource(token);auth.CancelAfter(TimeSpan.FromSeconds(5));
                await using Stream stream=await InternalConnection.ClientAsync(tcp,endpoint.Host,development,auth.Token);
                _outbound=NewQueue();Volatile.Write(ref _connected,1);
                var send=SendLoop(stream,connection);
                try{while(!connection.IsCancellationRequested)receive(this,await EnvelopeCodec.ReadAsync(stream,connection.Token));}
                finally{connection.Cancel();try{await send;}catch(OperationCanceledException){}catch(IOException){}}
            }
            // 해석할 수 없는 내부 packet 하나로 lane task가 끝나면 다시 연결하지 않는다. 연결을 버리고 새로 맺는다.
            catch(Exception error)when(error is IOException or SocketException or InvalidDataException or OperationCanceledException or System.Security.Authentication.AuthenticationException or SirupSaga.Protocol.ProtocolViolationException)
            {if(!token.IsCancellationRequested)log.LogWarning("Node {Node} connection ended: {Reason}",endpoint.NodeId,error.GetType().Name);}
            finally{Volatile.Write(ref _connected,0);disconnected(this);_outbound.Complete();}
            try{await Task.Delay(1000,token);}catch(OperationCanceledException){}
        }
    }
    private async Task SendLoop(Stream stream,CancellationTokenSource stop)
    {
        try
        {
            await foreach(var batch in _outbound.ReadBatchesAsync(64,128*1024,stop.Token))
            {
                using var deadline=CancellationTokenSource.CreateLinkedTokenSource(stop.Token);deadline.CancelAfter(TimeSpan.FromSeconds(5));
                await EnvelopeCodec.WriteBatchAsync(stream,batch,deadline.Token);
                if(AttackTrace.Enabled)foreach(var envelope in batch)GatewaySession.TraceAttack("G3.tcp-sent",envelope.SessionGeneration,envelope.Packet);
            }
        }
        catch(Exception error)when(error is IOException or OperationCanceledException or SocketException or InvalidDataException)
        {if(!stop.IsCancellationRequested)log.LogWarning("Node {Node} sender ended: {Reason}",endpoint.NodeId,error.GetType().Name);throw;}
        finally{stop.Cancel();}
    }
}
