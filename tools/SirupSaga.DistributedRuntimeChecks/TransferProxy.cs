using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Logging;

// 실제 서비스 사이의 HTTP 전송을 보류한다. 게임이나 SQL의 시각·상태를 바꾸지 않는다.
internal sealed class TransferProxy : IAsyncDisposable
{
    readonly WebApplication _app;
    readonly HttpClient _client = new() { Timeout=TimeSpan.FromSeconds(20) };
    Gate? _gate;
    public sealed class Gate(string path,bool response)
    {
        public string Path { get; }=path;
        public bool Response { get; }=response;
        public TaskCompletionSource Arrived { get; }=new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Drop { get; }=new(TaskCreationOptions.RunContinuationsAsynchronously);
    }
    public Gate Arm(string path,bool response=false)
    {
        var gate=new Gate(path,response);if(Interlocked.CompareExchange(ref _gate,gate,null)!=null)throw new InvalidOperationException("proxy_already_armed");return gate;
    }
    public void Disarm(Gate gate) { Interlocked.CompareExchange(ref _gate,null,gate);gate.Drop.TrySetResult(); }
    public TransferProxy(int port,int target)
    {
        var builder=WebApplication.CreateSlimBuilder();builder.Logging.ClearProviders();builder.WebHost.UseUrls("http://127.0.0.1:"+port);
        _app=builder.Build();
        _app.Run(async context=>
        {
            var gate=Volatile.Read(ref _gate);
            if(gate!=null&&!gate.Response&&context.Request.Path==gate.Path)
            {
                gate.Arrived.TrySetResult();
                try{await gate.Drop.Task.WaitAsync(context.RequestAborted);}catch(OperationCanceledException){return;}
                context.Response.StatusCode=503;return;
            }
            using var request=new HttpRequestMessage(new HttpMethod(context.Request.Method),"http://127.0.0.1:"+target+context.Request.Path+context.Request.QueryString);
            using var body=new MemoryStream();await context.Request.Body.CopyToAsync(body,context.RequestAborted);request.Content=new ByteArrayContent(body.ToArray());
            foreach(var h in context.Request.Headers)if(!h.Key.Equals("Host",StringComparison.OrdinalIgnoreCase)&&!h.Key.Equals("Content-Length",StringComparison.OrdinalIgnoreCase))
                if(!request.Headers.TryAddWithoutValidation(h.Key,h.Value.ToArray()))request.Content.Headers.TryAddWithoutValidation(h.Key,h.Value.ToArray());
            try
            {
                using var response=await _client.SendAsync(request,context.RequestAborted);
                if(gate is {Response:true}&&context.Request.Path==gate.Path&&response.IsSuccessStatusCode)
                {gate.Arrived.TrySetResult();try{await gate.Drop.Task.WaitAsync(context.RequestAborted);}catch(OperationCanceledException){return;}}
                context.Response.StatusCode=(int)response.StatusCode;
                context.Response.ContentType=response.Content.Headers.ContentType?.ToString();await response.Content.CopyToAsync(context.Response.Body,context.RequestAborted);
            }
            catch(HttpRequestException){context.Response.StatusCode=503;}
        });
    }
    public Task StartAsync()=>_app.StartAsync();
    public async ValueTask DisposeAsync(){Volatile.Read(ref _gate)?.Drop.TrySetResult();await _app.StopAsync();await _app.DisposeAsync();_client.Dispose();}
}
