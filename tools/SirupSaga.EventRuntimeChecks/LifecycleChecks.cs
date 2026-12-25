using System.Diagnostics;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class LifecycleChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory db,ContentCatalog content,Services services)
    {
        Checks.Check(Environment.GetEnvironmentVariable("EventCoordinatorReplica")=="true","lifecycle_replica_required");
        var first=await services.Signed<CoordinatorFence>("/internal/coordinator/fence",new{worldId=1});
        Checks.Check(await services.CoordinatorActive(6501)&&!await services.CoordinatorActive(6509),"lifecycle_one_active_one_standby");
        await using var player=new Player();await player.Create("life");string cid=Guid.Parse(player.Character.CharacterId).ToString("N");
        await Checks.Sql(db,"UPDATE Characters SET MapId=100000000,Hp=37,MaxHp=500,Mp=17,Mesos=12345 WHERE CharacterId=@cid",new{cid});
        await player.Join(content,1);long oldOwner=player.Map.OwnerEpoch;long oldBaseline=player.Map.BaselineId;
        await services.KillWorld();
        var takeover=Stopwatch.StartNew();
        while(!await services.CoordinatorActive(6509))
        {Checks.Check(takeover.ElapsedMilliseconds<20000,"lifecycle_replica_takeover_deadline");await Task.Delay(100);}
        var current=await services.SignedAt<CoordinatorFence>(6509,"/internal/coordinator/fence",new{worldId=1});
        Checks.Check(current.Owner.NodeId=="process-coordinator-backup"&&current.OwnerEpoch>first.OwnerEpoch,"lifecycle_fenced_replica_takeover");
        try{await repo.RenewCoordinatorLeaseAsync(first);throw new PersistenceException("lifecycle_old_coordinator_accepted");}
        catch(PersistenceException error)when(error.Code is "coordinator_lease_lost" or "node_lease_lost"){}
        await player.Send(PacketId.Ping,new Ping{Label="replica keeps game alive"});await player.Wait<Pong>(p=>p.Label=="replica keeps game alive");
        var transfer=Guid.NewGuid();
        await player.Send(PacketId.TransferUse,new TransferUse{TransferId=transfer,TargetChannelId=2,MapId=player.Map.MapId,BaselineId=player.Map.BaselineId,OwnerEpoch=oldOwner,SessionGeneration=player.Auth.SessionGeneration});
        var activated=await player.Wait<TransferResult>(result=>result.TransferId==transfer&&result.State=="Activated");
        player.Map=await player.Wait<MapEnter>(map=>map.ChannelId==2&&map.OwnerEpoch==activated.OwnerEpoch);
        Checks.Check(activated.Accepted&&player.Map.BaselineId>oldBaseline&&player.Map.OwnerEpoch>oldOwner,"lifecycle_same_ws_transfer_after_primary_loss");
        await player.RequestAssets();
        Checks.Check(player.Inventory.Stats.Mesos==12345&&player.Inventory.Stats.Mp==17,"lifecycle_replica_assets_preserved");
        var route=await repo.ResolveAdmissionRouteAsync(activated.AdmissionId.ToString("D"));
        Checks.Check(route.Node.Identity.NodeId=="node-b","lifecycle_target_node");
        var drain=new{node=route.Node.Identity,action="drain",closeSessions=false,shutdown=false};
        Checks.Check(await services.UnsignedDrainRejected(6505,drain),"lifecycle_unsigned_drain_rejected");
        try{using var ignored=await services.SignedAt<JsonDocument>(6505,"/internal/node/drain",new{node=route.Node.Identity,action="other-service-action",closeSessions=true,shutdown=true});throw new PersistenceException("lifecycle_other_body_drain_accepted");}
        catch(PersistenceException error)when(error.Code=="signed_service_400"){}
        try{using var ignored=await services.SignedAt<JsonDocument>(6505,"/internal/node/drain",new{node=new NodeIdentity(route.Node.Identity.NodeId,Guid.NewGuid()),action="drain",closeSessions=true,shutdown=true});throw new PersistenceException("lifecycle_old_incarnation_drain_accepted");}
        catch(PersistenceException error)when(error.Code=="signed_service_400"){}
        Checks.Check(await Checks.Sql(db,"SELECT Draining FROM GameNodes WHERE NodeId='node-b'",scalar:true)==0,"lifecycle_rejected_drain_no_mutation");
        using(var answer=await services.SignedAt<JsonDocument>(6505,"/internal/node/drain",drain))
            Checks.Check(answer.RootElement.GetProperty("code").GetString()=="node_draining","lifecycle_drain_started");
        try{await repo.ResolveMapRouteAsync(route.Location);throw new PersistenceException("lifecycle_draining_route_accepted");}
        catch(PersistenceException error)when(error.Code=="node_draining"){}
        await player.Send(PacketId.Ping,new Ping{Label="open drain preserves active"});await player.Wait<Pong>(p=>p.Label=="open drain preserves active");
        var asset=await repo.LoadAssetCharacterAsync(cid);long owner=player.Map.OwnerEpoch;
        using(var answer=await services.SignedAt<JsonDocument>(6505,"/internal/node/drain",new{node=route.Node.Identity,action="drain",closeSessions=true,shutdown=true}))
            Checks.Check(answer.RootElement.GetProperty("closing").GetBoolean(),"lifecycle_final_save_requested");
        await player.ExpectClosed();await services.WaitNodeExited(6505);
        var saved=await repo.LoadAssetCharacterAsync(cid);
        Checks.Check(saved.BaseState.MapId==player.Map.MapId&&saved.BaseState.Mesos==12345&&saved.BaseState.Mp==17&&saved.BaseState.Hp is>0 and<=37&&saved.BaseState.MaxHp==500&&saved.Inventory.Items.SequenceEqual(asset.Inventory.Items),"lifecycle_drain_assets_final_saved");
        Checks.Check(await Checks.Sql(db,"SELECT COUNT(*) FROM ChannelAdmissions WHERE State IN('pending','active')",scalar:true)==0&&await Checks.Sql(db,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0,"lifecycle_drain_admission_counters_zero");
        try{await repo.SaveAndReleaseAsync(cid,owner,asset.BaseState,Guid.NewGuid().ToString("D"));throw new PersistenceException("lifecycle_old_save_accepted");}
        catch(PersistenceException error)when(error.Code is "lease_lost" or "map_lease_lost" or "node_lease_lost"){}
        var afterRejectedSave=await repo.LoadAssetCharacterAsync(cid);
        Checks.Check(afterRejectedSave.BaseState==saved.BaseState&&afterRejectedSave.Inventory.Revision==saved.Inventory.Revision&&
            afterRejectedSave.Inventory.Items.SequenceEqual(saved.Inventory.Items),"lifecycle_old_save_has_no_mutation");
        Console.WriteLine("Lifecycle PASS: actual standby HTTP, natural coordinator lease takeover and old fence rejection, configured endpoint same-WS transfer, signed drain/current actor preservation/final save/host exit, item identity and admission counters");
    }
}
