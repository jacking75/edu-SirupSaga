using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using static Checks;

internal static class ScriptPortalRuntimeChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory db,ContentCatalog content,Services services,CancellationToken ct)
    {
        if(string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("SIRUP_DISTRIBUTED_SERVICE_ROOT")))throw new PersistenceException("script_service_root_required");
        var home=await repo.ResolveMapRouteAsync(new(1,1,100000000,Guid.Empty),ct);
        var remote=await repo.ResolveMapRouteAsync(new(1,2,100000000,Guid.Empty),ct);
        Check(home.Node.Identity!=remote.Node.Identity,"script_remote_fixture_distinct_nodes");
        foreach(int map in new[]{910000000,220080001,230040420,280030000})
            await repo.AcquireMapLeaseAsync(remote.Node.Identity,new(1,1,map,Guid.Empty),ct);
        await using var ordinary=new Player(ct);await ordinary.Create("spn");await Setup(ordinary,100000000,120,-100,300);
        await using var low=new Player(ct);await low.Create("spl");await Setup(low,100000000,9,-200,300);
        await using var far=new Player(ct);await far.Create("spf");await Setup(far,100000000,120,0,300);
        await ordinary.Join(content,1);await low.Join(content,1);await far.Join(content,1);
        await Ready(ordinary);await Ready(low);await Ready(far);
        await Denied(low,"market00","script_portal_level_required");
        await Denied(far,"market00","portal_destination_invalid");
        var before=await repo.LoadAssetCharacterAsync(ordinary.Character.CharacterId,ct);
        long epoch=ordinary.Map.OwnerEpoch;var entry=await Portal(ordinary,"market00",910000000,999999999);
        var receipt=(await repo.QueryTransferAsync(entry,ct))!;
        Check(receipt.SourceAdmissionId==receipt.TargetAdmissionId&&receipt.TargetMap.Owner==remote.Node.Identity&&ordinary.Map.OwnerEpoch==epoch+1,"fm_same_ws_remote_same_admission_epoch");
        await Ready(ordinary);await Portal(ordinary,"out00",100000000,230040420);
        var returned=await repo.LoadAssetCharacterAsync(ordinary.Character.CharacterId,ct);
        Check(returned.BaseState is{Hp:42,Mp:17,Mesos:4321}&&returned.Inventory.Items.SequenceEqual(before.Inventory.Items),"fm_roundtrip_assets_preserved");
        long revision=returned.BaseState.StatsRevision,baseline=ordinary.Map.BaselineId,owner=ordinary.Map.OwnerEpoch;
        await ordinary.Send(PacketId.TransferUse,Input(ordinary,entry,"market00",999999999));
        var query=await ordinary.Wait<TransferResult>(r=>r.TransferId==entry&&(r.Code=="AlreadyCommitted"||r.State=="Rejected"));
        Console.WriteLine($"Script query checkpoint: code={query.Code} state={query.State} map={ordinary.Map.MapId} baseline={ordinary.Map.BaselineId}/{baseline} owner={ordinary.Map.OwnerEpoch}/{owner}");
        Check(query.Code=="AlreadyCommitted"&&ordinary.Map.MapId==100000000&&ordinary.Map.BaselineId==baseline&&ordinary.Map.OwnerEpoch==owner,"original_transfer_current_query_no_rewarp");
        Check((await repo.LoadAssetCharacterAsync(ordinary.Character.CharacterId,ct)).BaseState.StatsRevision==revision,"original_transfer_query_asset_revision_unchanged");
        await Leave(ordinary);await Leave(low);await Leave(far);

        // fixture는 입구 좌표/레벨만 준비한다. 각 이동·거절은 정상 wire와 생산 TX를 사용한다.
        foreach(var branch in new[]{(220080000,"in00",119,120,220080001),(211042300,"ps00",49,50,280030000)})
        {
            Console.WriteLine($"Script entrance checkpoint: {branch.Item2} reject level={branch.Item3}");
            await using var rejected=new Player(ct);await rejected.Create("spr");await Setup(rejected,branch.Item1,branch.Item3,200,300);
            await rejected.Join(content,1);await Ready(rejected);await Denied(rejected,branch.Item2,"script_portal_level_required");await Leave(rejected);
            await using var allowed=new Player(ct);await allowed.Create("spa");await Setup(allowed,branch.Item1,branch.Item4,200,300);
            Console.WriteLine($"Script entrance checkpoint: {branch.Item2} allow level={branch.Item4}");
            await allowed.Join(content,1);await Ready(allowed);await Portal(allowed,branch.Item2,branch.Item5,0);await Leave(allowed);
        }
        await using var pianus=new Player(ct);await pianus.Create("spp");await Setup(pianus,230000000,1,200,300);
        await pianus.Join(content,1);await Ready(pianus);await Portal(pianus,"boss00",230040420,0);await Leave(pianus);
        Check(await Sql(db,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true,ct:ct)==0,"script_all_saved_admission_counters_zero");
        Console.WriteLine("Script portal runtime PASS: 실제 signed 5서비스·같은WS·원격FM100거리/레벨/왕복·서버목적지·원래ID조회효과0·Pap/Zakum레벨·Pianus1레벨·SavedLeave/counter0");

        async Task Setup(Player player,int map,int level,int x,int y)
        {
            string cid=Guid.Parse(player.Character.CharacterId).ToString("N");
            await Sql(db,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,Level=@level,Hp=42,MaxHp=200,Mp=17,MaxMp=100,Mesos=4321 WHERE CharacterId=@cid",new{cid,map,level,x,y},ct:ct);
        }
        static Task<WorldAdminFull> Ready(Player player)=>player.Wait<WorldAdminFull>(r=>r.MapId==player.Map.MapId&&r.BaselineId==player.Map.BaselineId&&r.OwnerEpoch==player.Map.OwnerEpoch);
        static TransferUse Input(Player player,Guid id,string portal,int target)=>new(){TransferId=id,TargetChannelId=player.Map.ChannelId,
            TargetMapId=target,PortalId=portal,MapId=player.Map.MapId,BaselineId=player.Map.BaselineId,OwnerEpoch=player.Map.OwnerEpoch,SessionGeneration=player.Auth.SessionGeneration};
        static async Task Denied(Player player,string portal,string expected)
        {
            var id=Guid.NewGuid();await player.Send(PacketId.TransferUse,Input(player,id,portal,0));
            var result=await player.Wait<TransferResult>(r=>r.TransferId==id&&r.State=="Rejected");Check(!result.Accepted&&result.Code==expected,"script_rejected_"+expected);
        }
        static async Task<Guid> Portal(Player player,string portal,int map,int requested)
        {
            var id=Guid.NewGuid();await player.Send(PacketId.TransferUse,Input(player,id,portal,requested));
            var result=await player.Wait<TransferResult>(r=>r.TransferId==id&&(r.State=="Activated"||r.State=="Rejected"));
            Check(result.Accepted&&result.State=="Activated","script_activated_"+portal+"_"+result.Code);
            player.Map=await player.Wait<MapEnter>(r=>r.MapId==map&&r.OwnerEpoch==result.OwnerEpoch);
            Check(player.Map.BaselineId==result.BaselineId,"script_complete_target_baseline");return id;
        }
        static async Task Leave(Player player)
        {await player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"script_saved_leave");}
    }
}
