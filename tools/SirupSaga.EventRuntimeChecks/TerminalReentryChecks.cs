using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class TerminalReentryChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory db,ContentCatalog content,Services services)
    {
        // Durable terminal state with no process-local boss actor models the restart boundary.
        var retired=new ReactorState(Guid.Empty,1,1,1,9000002,350,300,1,2,true,0);
        await Checks.Sql(db,"INSERT INTO WorldReactors(WorldId,ChannelId,MapId,InstanceId,SeedId,InstanceGeneration,Revision,StateJson,UpdatedAt) VALUES(1,1,220080001,@instance,'boss2-summon',1,2,@json,0)",new{instance=Guid.Empty.ToString("N"),json=JsonSerializer.Serialize(retired)});
        await using var first=new Player();await using var second=new Player();
        foreach(var p in new[]{first,second})
        {
            await p.Create("tre");string cid=Guid.Parse(p.Character.CharacterId).ToString("N");
            await Checks.Sql(db,"UPDATE Characters SET MapId=220080001,Hp=17,MaxHp=500,Mp=50,Exp=600,Mesos=3333 WHERE CharacterId=@cid",new{cid});
            await p.Join(content,1);
            if(p.Map.MapId!=220080000)
            {var activated=await p.Wait<TransferResult>(v=>v.State=="Activated"&&v.MapId==220080000);p.Map=await p.Wait<MapEnter>(v=>v.MapId==220080000&&v.OwnerEpoch==activated.OwnerEpoch);}
            Checks.Check(p.Map.BaselineId>0&&p.Map.ChannelId==1,"terminal_reentry_published_normal_baseline");
            await p.RequestAssets();var saved=await repo.LoadAssetCharacterAsync(cid);Checks.Check(saved.BaseState.MapId==220080000&&saved.BaseState.Hp==17&&saved.BaseState.Exp==600&&saved.BaseState.Mesos==3333,"terminal_reentry_assets_preserved");
            await p.Wait<NpcFull>(v=>v.MapId==220080000&&v.BaselineId==p.Map.BaselineId);
        }
        var settled=System.Diagnostics.Stopwatch.StartNew();while((await services.NodeStatus(6503)).Sessions+(await services.NodeStatus(6505)).Sessions!=2)
        {Checks.Check(settled.ElapsedMilliseconds<5000,"terminal_reentry_two_users_live_nodes");await Task.Delay(50);}
        Checks.Check(await Checks.Sql(db,"SELECT COUNT(*) FROM ChannelAdmissions WHERE State='active'",scalar:true)==2,"terminal_reentry_two_active_admissions");
        Checks.Check(first.Seen.Concat(second.Seen).OfType<ActorSpawn>().All(a=>a.Actor.ContentId!="mob:8500000"),"terminal_reentry_no_new_boss");
        foreach(var p in new[]{first,second}){await p.Send(PacketId.LeaveWorld,new LeaveWorld());Checks.Check((await p.Wait<LeaveResult>()).Saved,"terminal_reentry_saved_leave");}
        Console.WriteLine("Terminal reentry PASS: two actual WS users, first baseline followed by server exit, typed NPC/asset Full, HP17/EXP600/mesos3333, live node and SavedLeave");
    }
}
