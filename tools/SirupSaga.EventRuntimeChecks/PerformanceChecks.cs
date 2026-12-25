using System.Diagnostics;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class PerformanceChecks
{
    internal sealed record Seed(string AccountId,string CharacterId,int Channel);
    private static string Scenario=>Environment.GetEnvironmentVariable("EventPerformanceScenario")??"Distributed500";
    private static int Hotspot(int count)=>Scenario=="Hotspot100"?count:Math.Min(100,count/5);
    public static async Task<Seed[]> Prepare(GameRepository repo,IDbSessionFactory db,int count,CancellationToken ct=default)
    {
        Checks.Check(count is>=2 and<=500,"performance_count_limit");
        Checks.Check(Scenario is "Distributed500" or "Hotspot100" && (Scenario!="Hotspot100"||count==100),"performance_scenario");
        // Owned DB fixtures bypass lobby cost; the measured ticket/WS/owner paths remain production paths.
        var account=await repo.RegisterAsync("perfseed",Guid.NewGuid().ToString("N"),true,ct:ct);
        var seeds=new List<Seed>();int[] maps=[100000000,100000001,103000000,104000000,102000000,105070001];
        await using var session=await db.OpenAsync(ct);await using var tx=await session.Connection.BeginTransactionAsync(ct);
        async Task Execute(string sql,object args)
        {await using var command=session.Connection.CreateCommand();command.Transaction=tx;command.CommandText=sql;foreach(var p in args.GetType().GetProperties()){var value=command.CreateParameter();value.ParameterName="@"+p.Name;value.Value=p.GetValue(args)??DBNull.Value;command.Parameters.Add(value);}await command.ExecuteNonQueryAsync(ct);}
        await Execute("UPDATE Channels SET Capacity=600 WHERE WorldId=1 AND ChannelId IN(1,2)",new{});
        for(int i=0;i<count;i++)
        {
            string id=new Guid(SHA256.HashData(Encoding.UTF8.GetBytes("p15-actor-"+i))[..16]).ToString("N");
            string aid=new Guid(SHA256.HashData(Encoding.UTF8.GetBytes("p15-account-"+i))[..16]).ToString("N"),name="pb"+i.ToString("D4");
            int channel=i<Hotspot(count)?1:1+i%2,map=i<Hotspot(count)?100000000:maps[1+(i/2)%(maps.Length-1)];
            await Execute("INSERT INTO Accounts(AccountId,Username,NameKey,PasswordHash,EulaAccepted,CreatedAt) SELECT @aid,@name,@name,PasswordHash,1,CreatedAt FROM Accounts WHERE AccountId=@template",new{aid,name,template=Guid.Parse(account.AccountId).ToString("N")});
            await Execute("INSERT INTO AuthSessions(TokenHash,AccountId,AuthRevision,ExpiresAt) VALUES(@hash,@aid,1,@until)",new{aid,hash=Convert.ToHexStringLower(SHA256.HashData(Guid.NewGuid().ToByteArray())),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+600_000});
            await Execute("INSERT INTO Characters(CharacterId,AccountId,WorldId,Name,NameKey,Skin,Face,Hair,Gender,MapId,X,Y,Hp,MaxHp,Mp,MaxMp) VALUES(@id,@aid,1,@name,@name,0,20000,30000,0,@map,@x,300,30000,30000,500,500)",new{id,aid,name,map,x=100+(i%4)*30});
            await Execute("INSERT INTO CharacterLeases(CharacterId) VALUES(@id)",new{id});
            await Execute("INSERT INTO InventoryState(CharacterId,Imported) VALUES(@id,1)",new{id});
            await Execute("INSERT INTO CharacterAbilities(CharacterId) VALUES(@id)",new{id});seeds.Add(new(aid,id,channel));
        }
        await tx.CommitAsync(ct);Console.WriteLine("Performance owned fixture prepared: "+count+" actors, identical IDs/distribution, channel capacity600 (fixture only)");return seeds.ToArray();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory db,ContentCatalog content,Services services,Seed[] seeds)
    {
        Checks.Check(Environment.GetEnvironmentVariable("EventFrameProfile")=="true"&&Environment.GetEnvironmentVariable("EventVerificationSeed")=="20261004","performance_configuration_required");
        string runId=DateTimeOffset.UtcNow.ToString("yyyyMMddTHHmmssfff")+"-"+Guid.NewGuid().ToString("N")[..8];
        var bots=seeds.Select(_=>new Bot()).ToArray();
        try
        {
            // Bound admissions/SQL I/O while constructing the full population.
            int admissionConcurrency=int.Parse(Environment.GetEnvironmentVariable("EventAdmissionConcurrency")??"4");
            Checks.Check(admissionConcurrency is>=1 and<=32,"performance_admission_concurrency");
            for(int offset=0;offset<bots.Length;offset+=admissionConcurrency)
            {
                await Task.WhenAll(Enumerable.Range(offset,Math.Min(admissionConcurrency,bots.Length-offset)).Select(async i=>
                {var seed=seeds[i];var ticket=await repo.IssueTicketAsync(seed.AccountId,1,seed.CharacterId,seed.Channel);await bots[i].Join(content,ticket.Ticket);}));
                Console.WriteLine("Performance admission progress: "+Math.Min(offset+admissionConcurrency,bots.Length));
            }
            var statusA=await services.NodeStatus(6503);var statusB=await services.NodeStatus(6505);Checks.Check(statusA.Sessions+statusB.Sessions==bots.Length,"performance_all_sessions_active");
            async Task<double> Drive(int first,int count)
            {
                var clock=Stopwatch.StartNew();
                for(int index=0;index<count;index++)
                {
                    await Task.WhenAll(bots.Select(b=>b.Move(first+index)));
                    double remaining=(index+1)*50-clock.Elapsed.TotalMilliseconds;
                    if(remaining>0)await Task.Delay(TimeSpan.FromMilliseconds(remaining));
                }
                return count/clock.Elapsed.TotalSeconds;
            }
            await Drive(0,60);
            long startA=(await services.NodeStatus(6503)).Tick,startB=(await services.NodeStatus(6505)).Tick;var timer=Stopwatch.StartNew();
            double actualInputHz=await Drive(60,400);
            string mode=Environment.GetEnvironmentVariable("EventFrameMode")??"Graph";
            foreach(var (port,start) in new[]{(6503,startA),(6505,startB)})
            {
                using var metrics=await services.Performance(port);var samples=metrics.RootElement.GetProperty("samples").EnumerateArray().Where(s=>s.GetProperty("tick").GetInt64()>start).Select(s=>s.Clone()).ToArray();
                Checks.Check(samples.Length>=100&&(Scenario=="Hotspot100"||samples.All(s=>s.GetProperty("sessions").GetInt32()>0)),"performance_steady_samples");
                double percentile(string key,double value){var ordered=samples.Select(s=>s.GetProperty(key).GetDouble()).Order().ToArray();return ordered[Math.Min(ordered.Length-1,(int)Math.Ceiling(value*ordered.Length)-1)];}
                Directory.CreateDirectory("artifacts/frame-performance");string path="artifacts/frame-performance/ws-"+db.Provider.Name+"-"+mode+"-"+Scenario+"-"+bots.Length+"-"+port+"-"+runId+".json";
                var result=new{runId,mode,scenario=Scenario,provider=db.Provider.Name,sessions=bots.Length,hotspot=Hotspot(bots.Length),idleNode=samples.All(s=>s.GetProperty("sessions").GetInt32()==0),port,seed=20261004,steps=400,targetInputHz=20,actualInputHz,elapsedMs=timer.ElapsedMilliseconds,processorCount=metrics.RootElement.GetProperty("processorCount").GetInt32(),runtime=metrics.RootElement.GetProperty("runtime").GetString(),frameP50=percentile("frameMs",.5),frameP95=percentile("frameMs",.95),frameP99=percentile("frameMs",.99),spatialMean=samples.Average(s=>s.GetProperty("spatialMs").GetDouble()),spatialP50=percentile("spatialMs",.5),spatialP99=percentile("spatialMs",.99),overruns=samples.Count(s=>s.GetProperty("frameMs").GetDouble()>50),samples};
                await File.WriteAllTextAsync(path,JsonSerializer.Serialize(result,Services.Json));Console.WriteLine($"Performance measured: {path}, p99={result.frameP99:F3}ms, Bp50={result.spatialP50:F3}ms, overrun={result.overruns}/{samples.Length}");
            }
            Checks.Check(actualInputHz>=19.5&&actualInputHz<=20.5,"performance_measured_input_rate");
            Checks.Check(bots.All(b=>b.Fault is null&&b.Acks>100&&b.LastInput>380),"performance_actual_ws_alive_recent_input_ack");
            Checks.Check(await Checks.Sql(db,"SELECT COUNT(*) FROM ChannelAdmissions WHERE State='active'",scalar:true)==bots.Length&&await Checks.Sql(db,"SELECT COUNT(*) FROM CharacterRoutes WHERE RouteEpoch=1",scalar:true)==bots.Length,"performance_single_owner_route_population");
            await Task.WhenAll(bots.Select(b=>b.Leave()));
            var cleanup=Stopwatch.StartNew();while(await Checks.Sql(db,"SELECT COUNT(*) FROM ChannelAdmissions WHERE State IN('pending','active')",scalar:true)!=0){Checks.Check(cleanup.ElapsedMilliseconds<12000,"performance_admission_cleanup");await Task.Delay(50);}
            Checks.Check(await Checks.Sql(db,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0&&await Checks.Sql(db,"SELECT SUM(Mesos+Exp) FROM Characters",scalar:true)==0&&await Checks.Sql(db,"SELECT COUNT(*) FROM CombatKills",scalar:true)==0,"performance_asset_counter_invariants");
            Console.WriteLine("Performance WS workload PASS: actual acknowledgements, one route/owner per bot, saved leave, zero admissions and no invented asset rewards");
        }
        catch(Exception)
        {
            foreach(int port in new[]{6503,6505})
                try{Console.WriteLine("Performance failure node status "+Services.Port(port)+": "+await services.NodeStatus(port));using var metrics=await services.Performance(port);Directory.CreateDirectory("artifacts/frame-performance");await File.WriteAllTextAsync("artifacts/frame-performance/failure-"+db.Provider.Name+"-"+port+"-"+runId+".json",metrics.RootElement.GetRawText());}
                catch(Exception error){Console.WriteLine("Performance failure node status "+Services.Port(port)+": "+error.GetType().Name);}
            throw;
        }
        finally{await Task.WhenAll(bots.Select(async b=>await b.DisposeAsync()));}
    }
    private sealed class Bot(CancellationToken cancellation=default):IAsyncDisposable
    {
        readonly ClientWebSocket _socket=new();readonly CancellationTokenSource _stop=CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        readonly TaskCompletionSource _ready=new(TaskCreationOptions.RunContinuationsAsynchronously),_left=new(TaskCreationOptions.RunContinuationsAsynchronously);
        AuthResult? _auth;MapEnter? _map;uint _sequence;long _input,_lastServerTick;long? _clockOrigin;MovementClockOrigin? _inputOrigin;Task? _receive;
        public Exception? Fault;public long Acks,LastInput;
        public async Task Join(ContentCatalog content,string ticket,Uri? endpoint=null)
        {try{_stop.CancelAfter(TimeSpan.FromSeconds(240));_socket.Options.SetRequestHeader("Origin","http://127.0.0.1:"+Services.Port(6500));await _socket.ConnectAsync(endpoint??new("ws://127.0.0.1:"+Services.Port(6502)+"/game"),_stop.Token);_receive=Receive(ticket);await Send(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});await _ready.Task.WaitAsync(TimeSpan.FromSeconds(30),_stop.Token);}catch{Console.WriteLine($"Performance failed admission stage: auth={_auth?.Accepted}, map={_map?.MapId}, acks={Acks}, socket={_socket.State}, receiveFault={Fault?.GetType().Name}");throw;}}
        async Task Send<T>(PacketId id,T value)=>await _socket.SendAsync(PacketCodec.Encode(id,++_sequence,0,value),WebSocketMessageType.Binary,true,_stop.Token);
        async Task Receive(string ticket)
        {
            var bytes=new byte[ProtocolContract.MaxPacketSize];uint previous=0;
            try
            {
                while(!_stop.IsCancellationRequested)
                {
                    int size=0;ValueWebSocketReceiveResult result;do{result=await _socket.ReceiveAsync(bytes.AsMemory(size),_stop.Token);if(result.MessageType==WebSocketMessageType.Close)throw new PersistenceException("performance_socket_closed");size+=result.Count;Checks.Check(size<=bytes.Length,"performance_packet_bound");}while(!result.EndOfMessage);
                    var header=PacketCodec.ReadHeader(bytes.AsSpan(0,size));Checks.Check(header.Sequence>previous,"performance_monotonic_outbound");previous=header.Sequence;
                    // 하나의 부하 발생 프로세스가500개 렌더 클라이언트의 AOI DTO까지
                    // 만들면 서버보다 발생기의 CPU/GC가 먼저 포화된다. 모든 byte와
                    // header/sequence는 받고, 실제 제어·입력 확인 본문만 해석한다.
                    if(header.PacketId is not(PacketId.HelloResult or PacketId.AuthResult or PacketId.MapEnter or PacketId.MoveAck or PacketId.ProtocolError or PacketId.LeaveResult))continue;
                    switch(PacketCodec.Decode(bytes.AsSpan(0,size)).Body)
                    {
                        case HelloResult hello:Checks.Check(hello.Accepted,"performance_hello");await Send(PacketId.Authenticate,new Authenticate{Ticket=ticket});break;
                        case AuthResult auth:Checks.Check(auth.Accepted,"performance_auth_"+auth.Code);_auth=auth;break;
                        case MapEnter map:_map=map;break;
                        case MoveAck ack:Interlocked.Increment(ref Acks);Interlocked.Exchange(ref LastInput,ack.LastAcceptedInput);Interlocked.Exchange(ref _lastServerTick,ack.ServerTick);if(ack.InputOrigin is {} origin)Volatile.Write(ref _inputOrigin,origin);if(_map is not null)_ready.TrySetResult();break;
                        case ProtocolError error:throw new PersistenceException("performance_protocol_"+error.Code);
                        case LeaveResult leave:Checks.Check(leave.Saved,"performance_saved_leave");_left.TrySetResult();return;
                    }
                }
            }
            catch(Exception error){Fault=error;_ready.TrySetException(error);_left.TrySetException(error);}
        }
        public Task Move(int step,int? horizontal=null)
        {
            long clock=Interlocked.Read(ref _lastServerTick);_clockOrigin??=clock;
            var origin=Volatile.Read(ref _inputOrigin);
            long clientTick=origin is null?Math.Max(0,clock-_clockOrigin.Value):origin.ClientTick+Math.Max(0,clock-origin.ServerTick);
            return Send(PacketId.MoveInput,new MoveInput{InputSequence=++_input,ClientTick=clientTick,SessionGeneration=_auth!.SessionGeneration,OwnerEpoch=_map!.OwnerEpoch,MapId=_map.MapId,BaselineId=_map.BaselineId,Horizontal=horizontal??((step/20)%2==0?1:-1),Jump=step%40==0});
        }
        public async Task Leave(){await Send(PacketId.LeaveWorld,new LeaveWorld());await _left.Task.WaitAsync(TimeSpan.FromSeconds(30));}
        public async Task<(int Sent,long First101ElapsedMs)> Burst()
        {
            int sent=0;long first101=-1;var watch=Stopwatch.StartNew();
            try{for(;sent<300;sent++){await Send(PacketId.Ping,new Ping{Label="network-boundary",Samples=[]});if(sent==100)first101=watch.ElapsedMilliseconds;}}
            catch(Exception error)when(error is WebSocketException or IOException or InvalidOperationException){}
            return(sent,first101);
        }
        public async Task WaitClosed(CancellationToken ct)
        {
            while(Fault is null)await Task.Delay(20,ct);
            ct.ThrowIfCancellationRequested();
            Checks.Check(Fault is WebSocketException or IOException||Fault is PersistenceException p&&p.Code=="performance_socket_closed","network_expected_socket_close");
            try{await _left.Task;}catch(Exception error)when(error is WebSocketException or IOException or PersistenceException){}
        }
        public async Task WaitInput(long sequence,CancellationToken ct)
        {while(Interlocked.Read(ref LastInput)<sequence){Checks.Check(Fault is null,"network_input_connection_alive");await Task.Delay(20,ct);}}
        public async ValueTask DisposeAsync(){_stop.Cancel();_socket.Abort();if(_receive is not null)await _receive;_socket.Dispose();_stop.Dispose();}
    }
}
