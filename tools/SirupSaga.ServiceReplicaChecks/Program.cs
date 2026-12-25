using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SirupSaga.Transport;

static void Check(bool condition,string code){if(!condition)throw new InvalidOperationException(code);}
var previous=Environment.GetEnvironmentVariable("SirupSaga__ServiceKey");
var key=RandomNumberGenerator.GetBytes(32);
Environment.SetEnvironmentVariable("SirupSaga__ServiceKey",Convert.ToBase64String(key));
try
{
    await using var primary=await Probe.Start(key);
    await using var replica=await Probe.Start(key);
    await using var node=await Probe.Start(key);
    using var client=new ServiceClient(primary.Url,[replica.Url]);
    var operation=Guid.NewGuid();var body=new{operationId=operation,value=123};
    primary.Status=503;primary.Code="coordinator_unavailable";
    var answer=await client.PostAsync<Answer>(primary.Url,"/intent",body);
    Check(answer?.OperationId==operation&&primary.Requests.Count==1&&replica.Requests.Count==1,"same_original_operation_replica_response");
    Check(primary.Requests[0].Body.SequenceEqual(replica.Requests[0].Body)&&primary.Requests[0].Nonce!=replica.Requests[0].Nonce,"replica_body_preserved_fresh_signature_nonce");
    foreach(int status in new[]{401,403})
    {
        primary.Status=status;primary.Code="coordinator_unavailable";
        try{await client.PostAsync<Answer>(primary.Url,"/intent",body);throw new InvalidOperationException("permission_response_accepted");}
        catch(ServiceResponseException error)when(error.Code=="service_rejected"){}
        Check(replica.Requests.Count==1,"permission_response_must_not_retry_replica");
    }
    primary.Status=409;primary.Code="payload_conflict";
    try{await client.PostAsync<Answer>(primary.Url,"/intent",body);throw new InvalidOperationException("payload_conflict_accepted");}
    catch(ServiceResponseException error)when(error.Code=="payload_conflict"){}
    Check(replica.Requests.Count==1,"payload_conflict_must_not_retry_replica");
    node.Status=503;node.Code="service_unavailable";
    try{await client.PostAsync<Answer>(node.Url,"/intent",body);throw new InvalidOperationException("node_request_retargeted");}
    catch(ServiceResponseException error)when(error.Code=="service_unavailable"){}
    Check(node.Requests.Count==1&&replica.Requests.Count==1,"target_node_rpc_must_not_retarget_coordinator");
    primary.Status=200;
    answer=await client.PostAsync<Answer>(primary.Url,"/intent",body);
    Check(answer?.OperationId==operation&&replica.Requests.Count==1,"healthy_primary_must_not_duplicate_intent");
    Console.WriteLine("Service replica PASS: actual signed HTTP, same original operation/body, fresh nonce, 401/403 and payload conflict no retry, node RPC no retarget, healthy primary no duplicate");
}
finally{Environment.SetEnvironmentVariable("SirupSaga__ServiceKey",previous);CryptographicOperations.ZeroMemory(key);}

internal sealed record Answer(Guid OperationId);
internal sealed record Seen(byte[] Body,string Nonce);
internal sealed class Probe(WebApplication app,string url):IAsyncDisposable
{
    public string Url{get;}=url;
    public int Status{get;set;}=200;
    public string Code{get;set;}="coordinator_unavailable";
    public List<Seen> Requests{get;}=[];
    public static async Task<Probe> Start(byte[] key)
    {
        var builder=WebApplication.CreateBuilder();builder.Logging.ClearProviders();builder.WebHost.UseUrls("http://127.0.0.1:0");
        var app=builder.Build();Probe? probe=null;
        app.MapPost("/intent",async(HttpContext context)=>
        {
            using var stream=new MemoryStream();await context.Request.Body.CopyToAsync(stream,context.RequestAborted);var bytes=stream.ToArray();
            string timestamp=context.Request.Headers["X-Service-Timestamp"].ToString(),nonce=context.Request.Headers["X-Service-Nonce"].ToString();
            var signed=Encoding.UTF8.GetBytes(timestamp+"\n"+nonce+"\n"+Convert.ToHexStringLower(SHA256.HashData(bytes)));
            bool valid=Guid.TryParse(nonce,out _)&&long.TryParse(timestamp,out var parsed)&&Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-parsed)<5000&&
                CryptographicOperations.FixedTimeEquals(Convert.FromHexString(context.Request.Headers["X-Service-Signature"].ToString()),HMACSHA256.HashData(key,signed));
            if(!valid)throw new InvalidOperationException("actual_service_signature_invalid");
            var current=probe??throw new InvalidOperationException("probe_not_started");current.Requests.Add(new(bytes,nonce));
            if(current.Status!=200)return Results.Json(new{code=current.Code},statusCode:current.Status);
            using var json=System.Text.Json.JsonDocument.Parse(bytes);
            return Results.Json(new Answer(json.RootElement.GetProperty("operationId").GetGuid()));
        });
        await app.StartAsync();
        var address=app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
        probe=new(app,address);return probe;
    }
    public async ValueTask DisposeAsync(){await app.StopAsync();await app.DisposeAsync();}
}
