using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using SirupSaga.Transport;

namespace SirupSaga.Gateway;

public sealed record AdmissionIdentity(Guid CharacterId, Guid AdmissionId, int WorldId, int ChannelId, long ExpiresAt, long OwnerEpoch = 0,long RouteEpoch=0,Guid? TransferId=null);
public sealed record RouteNodeIdentity(string NodeId,Guid Incarnation);
public sealed record RouteNode(RouteNodeIdentity Identity,string Host,int Port,string HttpBase);
public sealed record AdmissionRoute(RouteNode Node);
public sealed record TransferMap(int WorldId,int ChannelId,int MapId,Guid InstanceId);
public sealed record TransferRouteFence(TransferMap Location,RouteNodeIdentity Owner,long OwnerEpoch);
public sealed record TransferRoute(Guid TransferId,string State,string CharacterId,string TargetAdmissionId,TransferRouteFence TargetMap,
    long TargetOwnerEpoch,long RouteEpoch,long SessionGeneration,long ExpiresAt);
public sealed class AdmissionApi(IConfiguration configuration) : IDisposable
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
    private readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web) { NumberHandling = JsonNumberHandling.AllowReadingFromString };
    private readonly ServiceClient _coordinator=new(configuration["Coordinator:BaseUrl"],configuration.GetSection("Coordinator:Replicas").Get<string[]>());
    public async Task<RouteNode?> ResolveBootstrapAsync(CancellationToken token)
    {
        var baseUrl = configuration["Coordinator:BaseUrl"]; if (string.IsNullOrWhiteSpace(baseUrl)) return null;
        try{return await _coordinator.PostAsync<RouteNode>(baseUrl,"/internal/routes/bootstrap",new{worldId=configuration.GetValue("Gateway:WorldId",1)},token);}
        catch(ServiceResponseException){return null;}
    }
    public async Task<AdmissionRoute?> ResolveRouteAsync(Guid admissionId,CancellationToken token)
    {
        var baseUrl=configuration["Coordinator:BaseUrl"];if(string.IsNullOrWhiteSpace(baseUrl))return null;
        return await _coordinator.PostAsync<AdmissionRoute>(baseUrl,"/internal/routes/admission",new{admissionId},token)??throw new InvalidDataException("Null admission route");
    }
    public async Task<(TransferRoute Transfer,AdmissionRoute Route)> ResolveTransferAsync(Guid transferId,CancellationToken token)
    {
        var baseUrl=configuration["Coordinator:BaseUrl"]??throw new InvalidDataException("Coordinator endpoint required");
        var transfer=await _coordinator.PostAsync<TransferRoute>(baseUrl,"/internal/transfers/query",new{transferId},token)??throw new InvalidDataException("Transfer not found");
        var route=await _coordinator.PostAsync<AdmissionRoute>(baseUrl,"/internal/routes/map",transfer.TargetMap.Location,token)??throw new InvalidDataException("Target route not found");
        if(route.Node.Identity!=transfer.TargetMap.Owner)throw new InvalidDataException("Transfer target incarnation changed");
        return(transfer,route);
    }
    public async Task<AdmissionIdentity?> ConsumeAsync(string ticket, Guid gatewayId, Guid sessionId, long sessionGeneration, CancellationToken token)
    {
        using var response = await PostAsync("/internal/tickets/consume", JsonSerializer.SerializeToUtf8Bytes(new { ticket, gatewayId, sessionId, sessionGeneration }), token);
        if (!response.IsSuccessStatusCode) return null;
        return await response.Content.ReadFromJsonAsync<AdmissionIdentity>(_json, token)
            ?? throw new InvalidDataException("Null consumed admission");
    }
    public async Task CancelAsync(Guid admissionId)
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        using var response = await PostAsync("/internal/admissions/cancel", JsonSerializer.SerializeToUtf8Bytes(new { admissionId }), deadline.Token);
        // An active admission belongs to the node's final-save lifecycle and
        // must not be released by a delayed Gateway cancellation.
    }
    private async Task<HttpResponseMessage> PostAsync(string path, byte[] body, CancellationToken token,string? baseUrl=null)
    {
        var endpoint = new Uri(new Uri(baseUrl??configuration["Api:BaseUrl"] ?? "http://127.0.0.1:25042"), path);
        string timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(System.Globalization.CultureInfo.InvariantCulture);
        string nonce = Guid.NewGuid().ToString("D");
        string signed = timestamp + "\n" + nonce + "\n" + Convert.ToHexStringLower(SHA256.HashData(body));
        string signature = Convert.ToHexStringLower(HMACSHA256.HashData(InternalConnection.ServiceKey(), Encoding.UTF8.GetBytes(signed)));
        using var message = new HttpRequestMessage(HttpMethod.Post, endpoint);
        message.Content = new ByteArrayContent(body);
        message.Content.Headers.ContentType = new("application/json");
        message.Headers.Add("X-Service-Timestamp", timestamp);
        message.Headers.Add("X-Service-Nonce", nonce);
        message.Headers.Add("X-Service-Signature", signature);
        return await _http.SendAsync(message, token);
    }
    public void Dispose() { _http.Dispose();_coordinator.Dispose(); }
}
