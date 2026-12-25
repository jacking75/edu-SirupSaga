using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Net.WebSockets;
using System.Threading.Channels;
using System.Collections.Concurrent;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal sealed class Player : IAsyncDisposable
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { NumberHandling = JsonNumberHandling.AllowReadingFromString };
    readonly Uri _wsUri;
    readonly string _origin;
    // false면 받은 메시지를 보관하지 않는다. 오래 도는 부하 실행용이다.
    public bool Record = true;
    public CharacterView Character = null!;
    readonly HttpClient _api;
    ClientWebSocket _socket = new();
    readonly List<object> _pending = [];
    Channel<object> _messages=Channel.CreateUnbounded<object>(new(){SingleReader=true,SingleWriter=true});
    readonly CancellationTokenSource _deadline;
    public readonly ConcurrentQueue<object> Seen = [];
    uint _sequence;
    public AuthResult Auth = null!;
    public MapEnter Map = null!;
    public InventoryFull Inventory = null!;
    public AbilityFull Ability = null!;
    public SocialFull Social = null!;
    public Player(CancellationToken cancellation=default, string api="http://127.0.0.1:6500", string ws="ws://127.0.0.1:6502/game", string origin="http://127.0.0.1:6500", double lifetimeSeconds=240)
    {
        _deadline=CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        _wsUri=new(ws);_origin=origin;
        _deadline.CancelAfter(TimeSpan.FromSeconds(lifetimeSeconds));
        _api = new(new HttpClientHandler { CookieContainer = new CookieContainer() }) { BaseAddress = new(api), Timeout = TimeSpan.FromSeconds(5) };
        _api.DefaultRequestHeaders.Add("Origin", origin); _socket.Options.SetRequestHeader("Origin", origin);
    }
    public async Task Create(string prefix)
    {
        var csrf = await _api.GetFromJsonAsync<System.Text.Json.JsonDocument>("/api/auth/csrf",_deadline.Token); _api.DefaultRequestHeaders.Add("X-CSRF-Token", csrf!.RootElement.GetProperty("csrfToken").GetString());
        var name = prefix + Guid.NewGuid().ToString("N")[..12]; var password = Guid.NewGuid().ToString("N");
        await Post<object>("/api/accounts/register", new { username = name, password, eulaAccepted = true, pin = (string?)null });
        await Post<object>("/api/auth/login", new { username = name, password, pin = (string?)null });
        Character = await Post<CharacterView>("/api/characters", new { worldId = 1, name, skin = 0, face = 20000, hair = 30000, gender = 0 });
    }
    async Task<T> Post<T>(string path, object payload)
    {
        using var response = await _api.PostAsJsonAsync(path, payload,_deadline.Token);
        if (!response.IsSuccessStatusCode) throw new PersistenceException("ordinary_api_" + path.Split('/').Last() + "_" + (int)response.StatusCode);
        return await response.Content.ReadFromJsonAsync<T>(Json,_deadline.Token) ?? throw new PersistenceException("ordinary_api_missing_result");
    }
    public async Task Join(ContentCatalog content, int channel)
    {
        var ticket = await Post<TicketResult>("/api/admissions", new { worldId = 1, characterId = Character.CharacterId, channelId = channel });
        await Authenticate(content,ticket.Ticket);
    }
    public async Task<TransferResumeTicket> IssueResume(Guid transferId,int channel) => await Post<TransferResumeTicket>("/api/transfers/"+transferId+"/resume",new {channelId=channel});
    public async Task RejectAdmission(int channel,string code)
    {
        using var response=await _api.PostAsJsonAsync("/api/admissions",new{worldId=1,characterId=Character.CharacterId,channelId=channel});var body=await response.Content.ReadAsStringAsync();
        if(response.IsSuccessStatusCode||!body.Contains(code,StringComparison.Ordinal))throw new PersistenceException("admission_rejection_"+code+"_"+(int)response.StatusCode);
    }
    public async Task RejectResume(Guid transferId,int channel,string code)
    {
        using var response=await _api.PostAsJsonAsync("/api/transfers/"+transferId+"/resume",new {channelId=channel});
        var body=await response.Content.ReadAsStringAsync();
        if(response.IsSuccessStatusCode || !body.Contains(code,StringComparison.Ordinal)) throw new PersistenceException("resume_rejection_"+code+"_"+(int)response.StatusCode);
    }
    public void ResetSocket()
    {
        _socket.Abort();_socket.Dispose();_socket=new();_socket.Options.SetRequestHeader("Origin",_origin);
        _pending.Clear();Seen.Clear();_sequence=0;
        _messages=Channel.CreateUnbounded<object>(new(){SingleReader=true,SingleWriter=true});
    }
    public async Task Authenticate(ContentCatalog content,string ticket)
    {
        await _socket.ConnectAsync(_wsUri, _deadline.Token);
        StartReceive();
        await Send(PacketId.Hello, new Hello { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Hash });
        if (!(await Wait<HelloResult>()).Accepted) throw new PersistenceException("hello_rejected");
        await Send(PacketId.Authenticate, new Authenticate { Ticket = ticket });
        Auth = await Wait<AuthResult>(); if (!Auth.Accepted) throw new PersistenceException("auth_" + Auth.Code);
        Map = await Wait<MapEnter>(); Inventory = await Wait<InventoryFull>(); Ability = await Wait<AbilityFull>(); Social = await Wait<SocialFull>();
    }
    public async Task RejectTicket(ContentCatalog content,string ticket)
    {
        await _socket.ConnectAsync(_wsUri,_deadline.Token);
        StartReceive();
        await Send(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});
        if(!(await Wait<HelloResult>()).Accepted)throw new PersistenceException("replay_hello_rejected");
        await Send(PacketId.Authenticate,new Authenticate{Ticket=ticket});
        if((await Wait<AuthResult>()).Accepted)throw new PersistenceException("replayed_resume_ticket_accepted");
    }
    public Task Send<T>(PacketId id, T body) => _socket.SendAsync(PacketCodec.Encode(id, ++_sequence, 0, body), WebSocketMessageType.Binary, true, _deadline.Token);
    public async Task<T> Wait<T>(Func<T, bool>? predicate = null) where T : class
    {
        using var wait = CancellationTokenSource.CreateLinkedTokenSource(_deadline.Token); wait.CancelAfter(TimeSpan.FromSeconds(15));
        while (true)
        {
            var index = _pending.FindIndex(v => v is T typed && (predicate?.Invoke(typed) ?? true));
            if (index >= 0) { var result = (T)_pending[index]; _pending.RemoveAt(index); return result; }
            try{_pending.Add(await _messages.Reader.ReadAsync(wait.Token));}
            catch(ChannelClosedException e){throw e.InnerException??new PersistenceException("websocket_closed_waiting_"+typeof(T).Name);}
            catch(OperationCanceledException){Console.WriteLine("Wire timeout transfer states: "+string.Join(",",Seen.OfType<TransferResult>().Select(r=>r.State+":"+r.Code)));throw new PersistenceException("websocket_timeout_waiting_"+typeof(T).Name);}
        }
    }
    void StartReceive()
    {
        var socket=_socket;var messages=_messages;var seen=Seen;
        _=Read();
        async Task Read()
        {
            uint previous=0;
            try{while(true)
            {
            var buffer = new byte[65536]; int length = 0; ValueWebSocketReceiveResult received;
            do
            {
                received = await socket.ReceiveAsync(buffer.AsMemory(length),_deadline.Token);
                if (received.MessageType == WebSocketMessageType.Close) throw new PersistenceException("websocket_closed");
                length += received.Count;
            } while (!received.EndOfMessage);
            var decoded = PacketCodec.Decode(buffer.AsSpan(0, length));
            if (decoded.Body is ProtocolError error) throw new PersistenceException("wire_" + error.Code);
            if (decoded.Header.Sequence <= previous) throw new PersistenceException("gateway_out_sequence_not_monotonic");previous=decoded.Header.Sequence;
            if(Record){seen.Enqueue(decoded.Body);messages.Writer.TryWrite(decoded.Body);}
            }}
            catch(Exception error)when(error is WebSocketException or OperationCanceledException or PersistenceException or ObjectDisposedException){messages.Writer.TryComplete(error);}
        }
    }
    public SocialUse Use(SocialIntent intent) => new() { Intent = intent, MapId = Map.MapId, BaselineId = Map.BaselineId, SessionGeneration = Auth.SessionGeneration, OwnerEpoch = Map.OwnerEpoch };
    public SocialIntent Chat(int scope, string text, string target = "") => new() { OperationId = Guid.NewGuid(), Action = 10, ChatChannel = scope, Text = text, TargetName = target, ExpectedRevision = Social.Revision };
    public async Task RequestAssets()
    {
        await Send(PacketId.InventoryRequest, new InventoryRequest { MapId = Map.MapId, BaselineId = Map.BaselineId, SessionGeneration = Auth.SessionGeneration, OwnerEpoch = Map.OwnerEpoch });
        Inventory = await Wait<InventoryFull>(v => v.BaselineId == Map.BaselineId && v.OwnerEpoch == Map.OwnerEpoch);
        await Send(PacketId.AbilityRequest, new AbilityRequest { MapId = Map.MapId, BaselineId = Map.BaselineId, SessionGeneration = Auth.SessionGeneration, OwnerEpoch = Map.OwnerEpoch });
        Ability = await Wait<AbilityFull>(v => v.BaselineId == Map.BaselineId && v.OwnerEpoch == Map.OwnerEpoch);
    }
    // 보관한 메시지를 버린다. 연결은 유지한다.
    public void Discard(){while(_messages.Reader.TryRead(out _)){}_pending.Clear();Seen.Clear();}
    public async ValueTask DisposeAsync()
    {
        try { if (_socket.State == WebSocketState.Open) await _socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "checks_end", CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(2)); }
        catch (Exception error) when (error is WebSocketException or TimeoutException or OperationCanceledException) { _socket.Abort(); }
        _socket.Dispose(); _api.Dispose(); _deadline.Dispose();
    }
}
