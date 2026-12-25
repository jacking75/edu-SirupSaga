using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using static Checks;

internal static class InstanceChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        var normal=await repo.ResolveMapRouteAsync(new(1,1,100000000,Guid.Empty));
        var remote=await repo.ResolveMapRouteAsync(new(1,2,100000000,Guid.Empty));var instance=Guid.NewGuid();
        var instanceMap=await repo.AcquireMapLeaseAsync(remote.Node.Identity,new(1,1,100000000,instance));
        await using var c=new Player();await using var d=new Player();await c.Create("ic");await d.Create("in");var cid=Guid.Parse(c.Character.CharacterId).ToString("N");
        await Sql(sessions,"UPDATE Characters SET Hp=33,Mesos=3030 WHERE CharacterId=@cid",new{cid});
        await c.Join(content,1);await d.Join(content,1);var old=c.Map;var before=await repo.LoadAssetCharacterAsync(c.Character.CharacterId);
        long count=await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true);
        var id=Guid.NewGuid();await Place(normal.Node.HttpBase=="http://127.0.0.1:6503"?6503:6505,c,id,instance,c.Map.OwnerEpoch);
        var result=await Complete(c,id,instance);var receipt=(await repo.QueryTransferAsync(id))!;
        var actors=await Actors(c);
        Check(c.Map.OwnerEpoch>old.OwnerEpoch&&c.Map.BaselineId>old.BaselineId&&result.RouteEpoch>1&&receipt.TargetMap==instanceMap.Fence&&receipt.SourceAdmissionId==receipt.TargetAdmissionId,"instance_owner_baseline_route_admission");
        Check(actors.Count(v=>v.Name==c.Character.Name)==1&&!actors.Any(v=>v.Name==d.Character.Name),"instance_actor_isolation");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM CharacterRoutes WHERE CharacterId=@cid AND InstanceId=@instance",new{cid,instance=instance.ToString("N")},true)==1&&await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true)==count,"instance_SQL_route_and_capacity_unchanged");
        await c.RequestAssets();Check(c.Inventory.Stats.Hp==33&&c.Inventory.Stats.Mesos==3030,"instance_assets_preserved");
        var rejected=Guid.NewGuid();await c.Send(PacketId.TransferUse,new TransferUse{TransferId=rejected,TargetChannelId=2,MapId=c.Map.MapId,BaselineId=c.Map.BaselineId,OwnerEpoch=c.Map.OwnerEpoch,SessionGeneration=c.Auth.SessionGeneration});
        Check((await c.Wait<TransferResult>(v=>v.TransferId==rejected&&v.State=="Rejected")).Code=="instance_channel_change_forbidden"&&await repo.QueryTransferAsync(rejected)==null,"instance_channel_change_fenced");
        var leave=Guid.NewGuid();await Place(6505,c,leave,Guid.Empty,c.Map.OwnerEpoch);await Complete(c,leave,Guid.Empty);
        var exitActors=await Actors(c);Check(exitActors.Any(v=>v.Name==d.Character.Name)&&c.Map.OwnerEpoch>receipt.TargetOwnerEpoch,"instance_normal_exit_visibility");
        var stale=Guid.NewGuid();await Place(6503,c,stale,instance,old.OwnerEpoch);
        await c.Send(PacketId.Ping,new Ping{Label="stale trusted placement processed"});await c.Wait<Pong>(v=>v.Label=="stale trusted placement processed");
        Check(await repo.QueryTransferAsync(stale)==null&&await Sql(sessions,"SELECT COUNT(*) FROM CharacterRoutes WHERE CharacterId=@cid AND InstanceId=@empty",new{cid,empty=Guid.Empty.ToString("N")},true)==1,"old_owner_placement_no_effect");
        await Sql(sessions,"UPDATE Channels SET Capacity=Active+Pending,Revision=Revision+1 WHERE WorldId=1 AND ChannelId=2");
        var full=Guid.NewGuid();await c.Send(PacketId.TransferUse,new TransferUse{TransferId=full,TargetChannelId=2,MapId=c.Map.MapId,BaselineId=c.Map.BaselineId,OwnerEpoch=c.Map.OwnerEpoch,SessionGeneration=c.Auth.SessionGeneration});
        var fullResult=await c.Wait<TransferResult>(v=>v.TransferId==full&&v.State=="Rejected");Console.WriteLine("Instance full-channel rejection: "+fullResult.Code);
        Check(fullResult.Code=="channel_full","full_channel_transfer_rejected");
        var after=await repo.LoadAssetCharacterAsync(c.Character.CharacterId);
        Check(after.BaseState.Hp==33&&after.BaseState.Mesos==3030&&after.Inventory.Items.SequenceEqual(before.Inventory.Items)&&await repo.QueryTransferAsync(full)==null&&await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true)==count,"full_channel_no_asset_or_counter_effect");
        await Sql(sessions,"UPDATE Channels SET Capacity=100,Revision=Revision+1 WHERE WorldId=1 AND ChannelId=2");
        await Retired(instance);
        var topology=await services.Topology(6505);
        Console.WriteLine("Instance resource baseline: maps="+topology.Maps+" sections="+topology.Sections);
        for(int cycle=0;cycle<3;cycle++)
        {
            var scope=Guid.NewGuid();await repo.AcquireMapLeaseAsync(remote.Node.Identity,new(1,1,100000000,scope));var enter=Guid.NewGuid();await Place(6503,c,enter,scope,c.Map.OwnerEpoch);await Complete(c,enter,scope);
            var during=await services.Topology(6505);Check(during.Maps>topology.Maps&&during.Sections>topology.Sections,"new_instance_materialized_"+cycle);
            var exit=Guid.NewGuid();await Place(6505,c,exit,Guid.Empty,c.Map.OwnerEpoch);await Complete(c,exit,Guid.Empty);await Retired(scope);
            var afterTopology=await services.Topology(6505);Check(afterTopology==topology,"retired_instance_topology_restored_"+cycle);
            Console.WriteLine("Instance resource cycle "+cycle+": during="+during.Maps+"/"+during.Sections+" restored="+afterTopology.Maps+"/"+afterTopology.Sections);
        }
        await c.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await c.Wait<LeaveResult>()).Saved,"instance_fixture_saved_leave");
        await d.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await d.Wait<LeaveResult>()).Saved,"normal_instance_peer_saved_leave");
        Console.WriteLine("Runtime checkpoint: trusted same-map remote instance/actor isolation/SQL route/same admission/exit/old owner fence/full channel no effects");
        Console.WriteLine("Runtime checkpoint: three distinct GUID instances retire their SQL leases and restore map/section resources after normal-map exit");
        async Task Retired(Guid scope)
        {
            bool retired=false;
            for(int attempt=0;attempt<80;attempt++)
            {
                retired=await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE InstanceId=@instance AND LeaseUntil=0",new{instance=scope.ToString("N")},true)==1;
                if(retired){await c.Send(PacketId.Ping,new Ping{Label="instance retirement phase0 barrier"});await c.Wait<Pong>(p=>p.Label=="instance retirement phase0 barrier");break;}await Task.Delay(100);
            }
            Check(retired,"empty_instance_lease_released");
            long tick=(await services.NodeStatus(6505)).Tick;bool phaseCompleted=false;
            for(int attempt=0;attempt<20;attempt++){phaseCompleted=(await services.NodeStatus(6505)).Tick>tick+1;if(phaseCompleted)break;await Task.Delay(50);}
            Check(phaseCompleted,"instance_retirement_target_phase0_completed");
        }
        async Task Place(int port,Player player,Guid operation,Guid scope,long epoch)
        {
            using var queued=await services.SignedAt<JsonDocument>(port,"/internal/world/place",new {operationId=operation,characterId=Guid.Parse(player.Character.CharacterId),ownerEpoch=epoch,mapId=100000000,x=0,y=300,instanceId=scope});
            Check(queued.RootElement.GetProperty("code").GetString()=="placement_queued","trusted_placement_queued_only");
        }
    }
    static async Task<TransferResult> Complete(Player p,Guid id,Guid instance)
    {
        var result=await p.Wait<TransferResult>(v=>v.TransferId==id&&v.Accepted&&v.State=="Activated");p.Map=await p.Wait<MapEnter>(v=>v.InstanceId==instance&&v.OwnerEpoch==result.OwnerEpoch);return result;
    }
    static async Task<ActorView[]> Actors(Player p)
    {
        var actors=new List<ActorView>();for(int i=0;i<p.Map.ChunkCount;i++)actors.AddRange((await p.Wait<SnapshotChunk>(v=>v.SnapshotId==p.Map.SnapshotId)).Actors);return actors.ToArray();
    }
}
