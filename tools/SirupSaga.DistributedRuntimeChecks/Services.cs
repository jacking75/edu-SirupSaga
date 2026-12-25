using System.Diagnostics;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Persistence;

internal sealed class Services(DbOptions database, bool trace = false,bool databaseOutage=false) : IAsyncDisposable
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowReadingFromString };
    public readonly byte[] Secret = RandomNumberGenerator.GetBytes(32);
    readonly List<(string Name, Process Process, Task<string> Stdout, Task<string> Stderr)> _processes = [];
    readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(3) };
    public readonly TransferProxy TargetProxy=new(6507,6505);
    public readonly TransferProxy CoordinatorProxy=new(6508,6501);
    public DatabaseProxy? SqlProxy;
    string? _nodeDatabaseConnection;
    public Task<T> Signed<T>(string path,object body)=>SignedAt<T>(6501,path,body);
    public async Task<T> SignedAt<T>(int port,string path,object body)
    {
        var bytes=JsonSerializer.SerializeToUtf8Bytes(body,Json);
        var stamp=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(System.Globalization.CultureInfo.InvariantCulture);var nonce=Guid.NewGuid().ToString("D");
        var data=System.Text.Encoding.UTF8.GetBytes(stamp+"\n"+nonce+"\n"+Convert.ToHexStringLower(SHA256.HashData(bytes)));
        using var request=new HttpRequestMessage(HttpMethod.Post,"http://127.0.0.1:"+port+path){Content=new ByteArrayContent(bytes)};
        request.Content.Headers.ContentType=new("application/json");request.Headers.Add("X-Service-Timestamp",stamp);request.Headers.Add("X-Service-Nonce",nonce);request.Headers.Add("X-Service-Signature",Convert.ToHexStringLower(HMACSHA256.HashData(Secret,data)));
        using var response=await _http.SendAsync(request);
        if(!response.IsSuccessStatusCode)throw new PersistenceException("signed_service_"+(int)response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<T>(Json))!;
    }
    public async Task StartAsync(CancellationToken ct=default)
    {
        await TargetProxy.StartAsync();await CoordinatorProxy.StartAsync();
        if(databaseOutage)
        {
            if(database.Provider!=DbProviderKind.MySql)throw new PersistenceException("database_proxy_requires_mysql");
            var connection=new MySqlConnector.MySqlConnectionStringBuilder(database.ConnectionString);
            SqlProxy=new(connection.Server,checked((int)connection.Port));SqlProxy.Start();connection.Server="127.0.0.1";connection.Port=6510;connection.ConnectionTimeout=2;connection.DefaultCommandTimeout=3;
            _nodeDatabaseConnection=connection.ConnectionString;
        }
        StartWorld();
        await Ready(6501,ct:ct);
        Start("SirupSaga.Api", 6500, new(){["Coordinator__BaseUrl"]="http://127.0.0.1:6501"}); await Ready(6500,ct:ct);
        StartNode("node-a", 6503, 6504, 1); StartNode("node-b", 6505, 6506, 2);
        await Ready(6503,ct:ct); await Ready(6505,ct:ct);
        StartGateway();
        await Ready(6502, true,ct);
    }
    void StartGateway()=>Start("SirupSaga.Gateway", 6502, new()
        {
            ["Node__Host"] = "127.0.0.1", ["Node__Port"] = "6504", ["Api__BaseUrl"] = "http://127.0.0.1:6500",
            ["Coordinator__BaseUrl"] = "http://127.0.0.1:6508", ["Gateway__Origins"] = "http://127.0.0.1:6500"
        });
    public Task KillGateway()=>Kill("SirupSaga.Gateway_6502");
    public async Task RestartGateway(){StartGateway();await Ready(6502,true);}
    void StartWorld() => Start("SirupSaga.World", 6501, new() { ["World__Id"] = "process-coordinator", ["World__PublicHttp"] = "http://127.0.0.1:6501" });
    public async Task RestartNode(int port)
    {
        StartNode(port == 6503 ? "node-a" : "node-b", port, port + 1, port == 6503 ? 1 : 2);
        await Ready(port);
    }
    public async Task RestartWorld() { StartWorld(); await Ready(6501); }
    public Task KillWorld() => Kill("SirupSaga.World_6501");
    void StartNode(string name, int http, int tcp, int channel) => Start("SirupSaga.GameNode", http, new()
    {
        ["Node__Id"] = name, ["Node__Port"] = tcp.ToString(), ["Node__HttpBase"] = "http://127.0.0.1:" + (http==6505?6507:http),
        ["Node__Channels__0"] = channel.ToString(), ["Distributed__Enabled"] = "true", ["Coordinator__BaseUrl"] = "http://127.0.0.1:6508", ["Frame__Mode"] = "Graph"
        ,["Node__Maps__0"]="100000000"
    });
    void Start(string project, int port, Dictionary<string, string> extra)
    {
        var start = new ProcessStartInfo("dotnet") { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true };
        string serviceRoot=Environment.GetEnvironmentVariable("SIRUP_DISTRIBUTED_SERVICE_ROOT")??".runtime/p11-process";
        string entry=Path.GetFullPath(Path.Combine(serviceRoot,"bin",project,"debug",project+".dll"));
        if(!File.Exists(entry))throw new PersistenceException("service_artifact_missing");start.ArgumentList.Add(entry);
        start.Environment["Database__Provider"] = database.Provider.ToString(); start.Environment["Database__ConnectionString"] = database.ConnectionString;
        start.Environment["ContentCatalogRoot"] = Path.GetFullPath(Environment.GetEnvironmentVariable("DistributedContentRoot")??"content"); start.Environment["ASPNETCORE_ENVIRONMENT"] = "Development";
        start.Environment["ASPNETCORE_URLS"] = "http://127.0.0.1:" + port; start.Environment["SirupSaga__ServiceKey"] = Convert.ToBase64String(Secret);
        foreach (var pair in extra) start.Environment[pair.Key] = pair.Value;
        if(project=="SirupSaga.GameNode"&&port==6503&&_nodeDatabaseConnection!=null)start.Environment["Database__ConnectionString"]=_nodeDatabaseConnection;
        var process = Process.Start(start) ?? throw new PersistenceException("process_start_failed"); _processes.Add((project + "_" + port, process, process.StandardOutput.ReadToEndAsync(), process.StandardError.ReadToEndAsync()));
    }
    async Task Ready(int port, bool gateway = false,CancellationToken ct=default)
    {
        for (int i = 0; i < 350; i++)
        {
            ct.ThrowIfCancellationRequested();
            if (_processes.Last(p => p.Name.EndsWith("_"+port,StringComparison.Ordinal)).Process.HasExited) throw new PersistenceException("service_exited_"+port);
            try
            {
                var response = await _http.GetAsync("http://127.0.0.1:" + port + "/health",ct);
                if (response.IsSuccessStatusCode)
                {
                    if (!gateway) return;
                    using var json = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync()); if (json.RootElement.GetProperty("ready").GetBoolean()) return;
                }
            }
            catch (HttpRequestException) { }
            await Task.Delay(100,ct);
        }
        throw new PersistenceException("service_ready_timeout_" + port);
    }
    public async Task<(int Sessions, long Tick)> NodeStatus(int port)
    {
        using var doc = await _http.GetFromJsonAsync<JsonDocument>("http://127.0.0.1:" + port + "/health"); var state = doc!.RootElement;
        if (state.GetProperty("fatalError").ValueKind != JsonValueKind.Null) throw new PersistenceException("node_fatal");
        return (state.GetProperty("sessions").GetInt32(), state.GetProperty("tick").GetInt64());
    }
    public async Task<long> HeartbeatDeferrals(int port)
    {
        using var doc=await _http.GetFromJsonAsync<JsonDocument>("http://127.0.0.1:"+port+"/health");return doc!.RootElement.GetProperty("sourceHeartbeatDeferrals").GetInt64();
    }
    public async Task<(int Maps,int Sections)> Topology(int port)
    {
        using var doc=await _http.GetFromJsonAsync<JsonDocument>("http://127.0.0.1:"+port+"/health");return(doc!.RootElement.GetProperty("mapInstances").GetInt32(),doc.RootElement.GetProperty("spatialSections").GetInt32());
    }
    public Task KillNode(int httpPort) => Kill("SirupSaga.GameNode_"+httpPort);
    async Task Kill(string name)
    {
        var item = _processes.Last(p => p.Name == name);
        item.Process.Kill(entireProcessTree: true); await item.Process.WaitForExitAsync();
    }
    public async ValueTask DisposeAsync()
    {
        foreach (var item in _processes.AsEnumerable().Reverse()) if (!item.Process.HasExited) item.Process.Kill(entireProcessTree: true);
        foreach (var item in _processes)
        {
            await item.Process.WaitForExitAsync(); var output = await item.Stdout; var error = await item.Stderr;
            if (trace)
            {
                var safe = (output + error).Replace(Convert.ToBase64String(Secret), "[redacted]", StringComparison.Ordinal).Replace(database.ConnectionString, "[redacted]", StringComparison.Ordinal);
                if(_nodeDatabaseConnection!=null)safe=safe.Replace(_nodeDatabaseConnection,"[redacted]",StringComparison.Ordinal);
                Console.WriteLine(item.Name + " diagnostic: " + string.Join("\n", safe.Split('\n').Where(line=>!line.Contains("connection ended: SocketException",StringComparison.Ordinal)).TakeLast(70)));
            }
            item.Process.Dispose();
        }
        _http.Dispose();
        await CoordinatorProxy.DisposeAsync();await TargetProxy.DisposeAsync();
        if(SqlProxy!=null)await SqlProxy.DisposeAsync();
    }
}
