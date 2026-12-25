using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace SirupSaga.Transport;

public sealed class ServiceResponseException(string code):IOException(code)
{
    public string Code{get;}=code;
}
public sealed class ServiceClient:IDisposable
{
    private readonly HttpClient _http=new(){Timeout=TimeSpan.FromSeconds(5)};
    private readonly string? _coordinatorBase;
    private readonly string[] _replicas;
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){NumberHandling=JsonNumberHandling.AllowReadingFromString};
    public ServiceClient(string? coordinatorBase=null,string[]? replicas=null)
    {
        _coordinatorBase=coordinatorBase?.TrimEnd('/');
        _replicas=(replicas??[]).Select(value=>value.TrimEnd('/')).Distinct(StringComparer.Ordinal).ToArray();
        if(_replicas.Length>3 || _replicas.Any(value=>!Uri.TryCreate(value,UriKind.Absolute,out var uri)||uri.Scheme is not("http" or "https")))throw new ArgumentException("Coordinator replica endpoints must be at most three HTTP(S) URLs.");
    }
    public async Task<T?> PostAsync<T>(string baseUrl,string path,object body,CancellationToken token=default)
    {
        var bytes=JsonSerializer.SerializeToUtf8Bytes(body,Json);
        var endpoints=baseUrl.TrimEnd('/')==_coordinatorBase?new[]{baseUrl}.Concat(_replicas).Distinct(StringComparer.Ordinal).ToArray():[baseUrl];
        using var budget=CancellationTokenSource.CreateLinkedTokenSource(token);
        if(endpoints.Length>1)budget.CancelAfter(TimeSpan.FromSeconds(5));
        for(int index=0;index<endpoints.Length;index++)
        {
            using var attempt=CancellationTokenSource.CreateLinkedTokenSource(budget.Token);
            if(endpoints.Length>1)attempt.CancelAfter(TimeSpan.FromMilliseconds(1500));
            try{return await PostOneAsync<T>(endpoints[index],path,bytes,attempt.Token);}
            catch(Exception error)when(index+1<endpoints.Length&&!budget.IsCancellationRequested&&
                (error is HttpRequestException || error is OperationCanceledException || error is ServiceResponseException response&&response.Code is "coordinator_unavailable" or "coordinator_owned" or "coordinator_lease_lost" or "service_unavailable")){}
        }
        throw new IOException("Coordinator endpoints unavailable");
    }
    private async Task<T?> PostOneAsync<T>(string baseUrl,string path,byte[] bytes,CancellationToken token)
    {
        string timestamp=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(System.Globalization.CultureInfo.InvariantCulture),nonce=Guid.NewGuid().ToString("D");
        var signed=Encoding.UTF8.GetBytes(timestamp+"\n"+nonce+"\n"+Convert.ToHexStringLower(SHA256.HashData(bytes)));
        using var request=new HttpRequestMessage(HttpMethod.Post,new Uri(new Uri(baseUrl),path));
        request.Content=new ByteArrayContent(bytes);request.Content.Headers.ContentType=new("application/json");
        request.Headers.Add("X-Service-Timestamp",timestamp);request.Headers.Add("X-Service-Nonce",nonce);
        request.Headers.Add("X-Service-Signature",Convert.ToHexStringLower(HMACSHA256.HashData(InternalConnection.ServiceKey(),signed)));
        using var response=await _http.SendAsync(request,token);
        if(!response.IsSuccessStatusCode)
        {
            string code=(int)response.StatusCode is 502 or 503 or 504?"service_unavailable":"service_rejected";
            // 권한 거절의 응답 본문이 다른 code를 담아도 복제본에서 재시도하지 않는다.
            if((int)response.StatusCode is not(401 or 403))
                try{using var problem=JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(token));if(problem.RootElement.TryGetProperty("code",out var value))code=value.GetString()??code;}catch(JsonException){}
            throw new ServiceResponseException(code);
        }
        return await response.Content.ReadFromJsonAsync<T>(Json,token);
    }
    public void Dispose()=>_http.Dispose();
}
