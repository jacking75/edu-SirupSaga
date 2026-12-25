using System.Diagnostics;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class PerformanceChecks
{
    public static async Task RunNetworkBoundaries(GameRepository repo,IDbSessionFactory db,ContentCatalog content,Services services,Seed[] seeds,CancellationToken ct)
    {
        Checks.Check(seeds.Length==100&&Scenario=="Hotspot100","network_owned_hotspot100");
        string runId=DateTimeOffset.UtcNow.ToString("yyyyMMddTHHmmssfff")+"-"+Guid.NewGuid().ToString("N")[..8];
        var bots=seeds.Select(_=>new Bot(ct)).ToArray();
        await using var proxy=new SlowReceiverProxy(Services.Port(6511),Services.Port(6502),ct);proxy.Start();
        var whole=Stopwatch.StartNew();
        async Task<long> Count(string sql,object? values=null)
        {
            await using var session=await db.OpenAsync(ct);await using var command=session.Connection.CreateCommand();
            command.CommandText=sql;command.CommandTimeout=4;
            if(values is not null)foreach(var property in values.GetType().GetProperties())
            {var parameter=command.CreateParameter();parameter.ParameterName="@"+property.Name;parameter.Value=property.GetValue(values)??DBNull.Value;command.Parameters.Add(parameter);}
            return Convert.ToInt64(await command.ExecuteScalarAsync(ct));
        }
        async Task WaitReleased(int index)
        {
            var watch=Stopwatch.StartNew();
            while(await Count("SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=@id AND State IN('active','pending')",new{id=seeds[index].CharacterId})!=0)
            {Checks.Check(watch.ElapsedMilliseconds<18000,"network_target_admission_released");await Task.Delay(50,ct);}
        }
        async Task Rejoin(int index)
        {
            await bots[index].DisposeAsync();bots[index]=new Bot(ct);
            var seed=seeds[index];var ticket=await repo.IssueTicketAsync(seed.AccountId,1,seed.CharacterId,seed.Channel,ct);
            await bots[index].Join(content,ticket.Ticket);
        }
        async Task Drive(IEnumerable<int> members,int steps,int first)
        {
            var indices=members.ToArray();var timer=Stopwatch.StartNew();
            for(int step=0;step<steps;step++)
            {
                ct.ThrowIfCancellationRequested();await Task.WhenAll(indices.Select(i=>bots[i].Move(first+step)));
                double remaining=(step+1)*50-timer.Elapsed.TotalMilliseconds;
                if(remaining>0)await Task.Delay(TimeSpan.FromMilliseconds(remaining),ct);
            }
        }
        try
        {
            for(int offset=0;offset<bots.Length;offset+=4)
                await Task.WhenAll(Enumerable.Range(offset,Math.Min(4,bots.Length-offset)).Select(async index=>
                {var seed=seeds[index];var ticket=await repo.IssueTicketAsync(seed.AccountId,1,seed.CharacterId,seed.Channel,ct);await bots[index].Join(content,ticket.Ticket,index==0?proxy.Endpoint:null);}));
            Checks.Check(await Count("SELECT COUNT(*) FROM ChannelAdmissions WHERE State='active'")==100,"network_all100_active");
            await Drive(Enumerable.Range(0,100),20,0);
            await bots[0].Move(20,0);await bots[0].WaitInput(21,ct);
            long beforeBytes=proxy.ForwardedBytes;proxy.Pause();
            await Drive(Enumerable.Range(1,99),240,20);
            long pausedBytes=proxy.ForwardedBytes-beforeBytes;
            Checks.Check(pausedBytes<=4096,"network_paused_proxy_has_no_unbounded_buffer");
            await WaitReleased(0);
            Checks.Check(bots.Skip(1).All(bot=>bot.Fault is null&&Interlocked.Read(ref bot.LastInput)>240),"network_slow_receiver_keeps99_recent_inputs");
            proxy.Resume();await bots[0].WaitClosed(ct);await Rejoin(0);
            Checks.Check(await Count("SELECT COUNT(*) FROM ChannelAdmissions WHERE State='active'")==100,"network_slow_receiver_rejoin_population");
            Console.WriteLine("Network boundary checkpoint: slow receiver released;99 recent inputs;new admission restored");
            long[] beforeBurst=bots.Select(bot=>Interlocked.Read(ref bot.LastInput)).ToArray();
            var burst=await bots[1].Burst();Checks.Check(burst.Sent>100&&burst.First101ElapsedMs is >=0 and <1000,"network_actual_over100_burst_sent");
            await bots[1].WaitClosed(ct);await WaitReleased(1);
            await Drive(Enumerable.Range(0,100).Where(i=>i!=1),40,260);
            Checks.Check(Enumerable.Range(0,100).Where(i=>i!=1).All(i=>bots[i].Fault is null&&Interlocked.Read(ref bots[i].LastInput)>beforeBurst[i]+25),"network_burst_keeps_other99_inputs");
            await Rejoin(1);
            Checks.Check(await Count("SELECT COUNT(*) FROM CharacterRoutes")==100&&await Count("SELECT COUNT(*) FROM ChannelAdmissions WHERE State='active'")==100,"network_current_single_route_admission");
            await Task.WhenAll(bots.Select(bot=>bot.Leave()));
            var cleanup=Stopwatch.StartNew();
            while(await Count("SELECT COUNT(*) FROM ChannelAdmissions WHERE State IN('pending','active')")!=0)
            {Checks.Check(cleanup.ElapsedMilliseconds<12000,"network_final_admission_cleanup");await Task.Delay(50,ct);}
            Checks.Check(await Count("SELECT SUM(Pending+Active) FROM Channels")==0&&await Count("SELECT SUM(Mesos+Exp) FROM Characters")==0&&await Count("SELECT COUNT(*) FROM CombatKills")==0,"network_final_asset_counter_invariants");
            Directory.CreateDirectory("artifacts/frame-performance");
            await File.WriteAllTextAsync("artifacts/frame-performance/network-"+db.Provider.Name+"-"+runId+".json",JsonSerializer.Serialize(new
            {runId,provider=db.Provider.Name,protocol=ProtocolContract.Hash,content=content.Hash,sessions=100,elapsedMs=whole.ElapsedMilliseconds,pausedForwardedBytes=pausedBytes,burstSent=burst.Sent,burstFirst101Ms=burst.First101ElapsedMs,
                slowReceiverClosed=true,unaffected99RecentInputs=true,slowReceiverRejoined=true,burstSenderClosed=true,burstSenderRejoined=true,savedLeave=true,admissionsAndCountersZero=true},Services.Json),ct);
            Console.WriteLine("Network boundaries PASS: actual100WS·bounded paused TCP receiver·other99 recent inputs·over100packet/s sender close·rejoin·SavedLeave/counter0");
        }
        finally{foreach(var bot in bots)await bot.DisposeAsync();}
    }
}
