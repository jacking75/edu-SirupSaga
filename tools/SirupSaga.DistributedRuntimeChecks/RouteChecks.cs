using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using static Checks;

internal static class RouteChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player a,Player b)
    {
        var source=await repo.ResolveMapRouteAsync(new(1,1,100000000,Guid.Empty));
        var remote=await repo.ResolveMapRouteAsync(new(1,2,100000000,Guid.Empty));
        Check(source.Node.Identity.NodeId=="node-a"&&remote.Node.Identity.NodeId=="node-b","route_fixture_nodes");
        await repo.AcquireMapLeaseAsync(remote.Node.Identity,new(1,1,100000001,Guid.Empty));
        await repo.AcquireMapLeaseAsync(remote.Node.Identity,new(1,1,104000000,Guid.Empty));
        await using var portal=new Player();await portal.Create("rp");
        await Sql(sessions,"UPDATE Characters SET X=-400,Y=300 WHERE CharacterId=@cid",new{cid=Guid.Parse(portal.Character.CharacterId).ToString("N")});
        await portal.Join(content,1);long epoch=portal.Map.OwnerEpoch;
        var legacy=Guid.NewGuid();await portal.Send(PacketId.PortalUse,new PortalUse{IntentId=legacy,PortalId="west",MapId=portal.Map.MapId,BaselineId=portal.Map.BaselineId,OwnerEpoch=epoch,SessionGeneration=portal.Auth.SessionGeneration});
        Check((await portal.Wait<PortalResult>(v=>v.IntentId==legacy)).Code=="distributed_transfer_required","legacy_portal_bypass_rejected");
        var transfer=Guid.NewGuid();await portal.Send(PacketId.TransferUse,new TransferUse{TransferId=transfer,TargetChannelId=1,TargetMapId=100000001,PortalId="west",MapId=portal.Map.MapId,BaselineId=portal.Map.BaselineId,OwnerEpoch=epoch,SessionGeneration=portal.Auth.SessionGeneration});
        await Complete(portal,transfer,100000001);
        var receipt=(await repo.QueryTransferAsync(transfer))!;
        Check(receipt.SourceAdmissionId==receipt.TargetAdmissionId&&receipt.TargetMap.Owner==remote.Node.Identity&&portal.Map.ChannelId==1,"same_channel_remote_portal_admission_preserved");
        Console.WriteLine("Runtime checkpoint: legacy PortalUse rejected/actual same-channel remote portal/new baseline/same admission");
        await using var taxi=new Player();await taxi.Create("tx");
        await Sql(sessions,"UPDATE Characters SET X=600,Y=100,Mesos=1000 WHERE CharacterId=@cid",new{cid=Guid.Parse(taxi.Character.CharacterId).ToString("N")});
        await taxi.Join(content,1);
        var actors=new List<ActorView>();for(int i=0;i<taxi.Map.ChunkCount;i++)actors.AddRange((await taxi.Wait<SnapshotChunk>(v=>v.SnapshotId==taxi.Map.SnapshotId)).Actors);
        var npc=actors.Single(v=>v.ContentId=="npc:1032000");var open=Guid.NewGuid();
        await taxi.Send(PacketId.NpcOpen,new NpcOpen{Intent=new(){OperationId=open,ActorSlot=npc.Slot,ActorGeneration=npc.Generation},MapId=taxi.Map.MapId,BaselineId=taxi.Map.BaselineId,OwnerEpoch=taxi.Map.OwnerEpoch,SessionGeneration=taxi.Auth.SessionGeneration});
        Check((await taxi.Wait<NpcResult>(v=>v.OperationId==open&&v.Status!="Pending")).Accepted,"taxi_open");
        var dialog=await taxi.Wait<NpcFull>(v=>v.OperationId==open&&v.Conversation!=null);
        dialog=await Advance(NpcAction.Next,dialog);dialog=await Advance(NpcAction.Choose,dialog);
        var operation=Guid.NewGuid();var input=Input(NpcAction.Yes,dialog,operation);
        await taxi.Send(PacketId.NpcUse,Use(input));
        Check((await taxi.Wait<NpcResult>(v=>v.OperationId==operation&&v.Status!="Pending")).Accepted,"taxi_cost_committed");
        Check((await taxi.Wait<TransferResult>(v=>v.TransferId==operation&&v.Code=="ServerWarp")).ChannelId==1,"taxi_server_pending_same_channel");
        await Complete(taxi,operation,104000000);await taxi.RequestAssets();
        Check(taxi.Inventory.Stats.Mesos==920&&(await repo.QueryTransferAsync(operation))!.TargetMap.Owner==remote.Node.Identity,"taxi_cost_once_remote_handoff");
        Console.WriteLine("Runtime checkpoint: actual NPC taxi SQL cost/ServerWarp/same-channel remote node/full/mesos 920");
        await using var dead=new Player();await dead.Create("rv");
        await Sql(sessions,"UPDATE Characters SET MapId=104000000,Hp=0,Mesos=3456 WHERE CharacterId=@cid",new{cid=Guid.Parse(dead.Character.CharacterId).ToString("N")});
        await dead.Join(content,1);var revive=Guid.NewGuid();
        await dead.Send(PacketId.ReviveUse,new ReviveUse{IntentId=revive,MapId=dead.Map.MapId,BaselineId=dead.Map.BaselineId,OwnerEpoch=dead.Map.OwnerEpoch,SessionGeneration=dead.Auth.SessionGeneration});
        Check((await dead.Wait<ReviveResult>(v=>v.IntentId==revive)).Accepted,"remote_revive_committed");
        await Complete(dead,revive,100000000);await dead.RequestAssets();
        Check(dead.Inventory.Stats.Hp>0&&dead.Inventory.Stats.Mesos==3456&&(await repo.QueryTransferAsync(revive))!.TargetMap.Owner==source.Node.Identity,"revive_remote_target_assets");
        Console.WriteLine("Runtime checkpoint: actual different-map revive/ServerWarp/remote node HP and mesos");
        var closeId=Guid.NewGuid();var gate=services.CoordinatorProxy.Arm("/internal/transfers/commit");
        try
        {
            await portal.Send(PacketId.TransferUse,new TransferUse{TransferId=closeId,TargetChannelId=1,TargetMapId=100000000,PortalId="east",MapId=portal.Map.MapId,BaselineId=portal.Map.BaselineId,OwnerEpoch=portal.Map.OwnerEpoch,SessionGeneration=portal.Auth.SessionGeneration});
            await gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(10));Check((await repo.QueryTransferAsync(closeId))!.State=="TargetReady","closing_actual_target_ready");
            portal.ResetSocket();services.CoordinatorProxy.Disarm(gate);
            for(int i=0;i<120;i++){if((await repo.QueryTransferAsync(closeId))!.State=="Cancelled"&&await Sql(sessions,"SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=@cid AND State IN('pending','active')",new{cid=Guid.Parse(portal.Character.CharacterId).ToString("N")},true)==0)break;await Task.Delay(100);}
            Check((await repo.QueryTransferAsync(closeId))!.State=="Cancelled"&&(await repo.LoadAssetCharacterAsync(portal.Character.CharacterId)).BaseState.MapId==100000001,"closing_precommit_cancel_source_saved");
            await portal.Join(content,1);Check(portal.Map.MapId==100000001,"closing_explicit_source_reentry");
        }
        finally{services.CoordinatorProxy.Disarm(gate);}
        await repo.SetNodeDrainingAsync(source.Node.Identity,true);await Task.Delay(2100);
        await dead.Send(PacketId.Ping,new Ping{Label="active map remains while draining"});await dead.Wait<Pong>(v=>v.Label=="active map remains while draining");
        Check((await repo.ResolveBootstrapNodeAsync(1)).Identity==remote.Node.Identity,"draining_bootstrap_excluded");
        try{await repo.AcquireMapLeaseAsync(source.Node.Identity,new(1,1,100000002,Guid.Empty));throw new PersistenceException("draining_new_map_allowed");}catch(PersistenceException e)when(e.Code=="node_draining"){}
        Check(await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE ChannelId=1 AND MapId=100000000 AND OwnerNodeId='node-a' AND LeaseUntil>0",scalar:true)==1,"active_map_drain_not_released");
        await Leave(portal);await Leave(taxi);await Leave(dead);
        await repo.SetNodeDrainingAsync(remote.Node.Identity,true);
        for(int i=0;i<60;i++){if(await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE WorldId=1 AND ChannelId=1 AND MapId IN(100000001,104000000) AND LeaseUntil=0",scalar:true)==2)break;await Task.Delay(100);}
        Check(await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE WorldId=1 AND ChannelId=1 AND MapId IN(100000001,104000000) AND LeaseUntil=0",scalar:true)==2,"empty_map_drain_actual_release");
        await b.Send(PacketId.Ping,new Ping{Label="peer active map drain"});await b.Wait<Pong>(v=>v.Label=="peer active map drain");
        Console.WriteLine("Runtime checkpoint: actual TargetReady disconnect/cancel/source save/reentry/drain keeps active map/refuses new map");
        async Task<NpcFull> Advance(NpcAction action,NpcFull previous)
        {
            var id=Guid.NewGuid();await taxi.Send(PacketId.NpcUse,Use(Input(action,previous,id)));
            Check((await taxi.Wait<NpcResult>(v=>v.OperationId==id&&v.Status!="Pending")).Accepted,"taxi_step_"+action);
            return await taxi.Wait<NpcFull>(v=>v.OperationId==id);
        }
        NpcInputIntent Input(NpcAction action,NpcFull previous,Guid id)=>new(){OperationId=id,ConversationId=previous.Conversation!.ConversationId,ExpectedStepId=previous.Conversation.StepId,Action=(int)action,Choice=0,ExpectedInventoryRevision=previous.InventoryRevision,ExpectedStorageRevision=previous.StorageRevision};
        NpcUse Use(NpcInputIntent input)=>new(){Intent=input,MapId=taxi.Map.MapId,BaselineId=taxi.Map.BaselineId,SessionGeneration=taxi.Auth.SessionGeneration,OwnerEpoch=taxi.Map.OwnerEpoch};
    }
    static async Task Complete(Player player,Guid id,int map)
    {
        var result=await player.Wait<TransferResult>(v=>v.TransferId==id&&v.Accepted&&v.State=="Activated");
        player.Map=await player.Wait<MapEnter>(v=>v.MapId==map&&v.OwnerEpoch==result.OwnerEpoch);
        Check(player.Map.BaselineId==result.BaselineId,"remote_map_fresh_baseline");
    }
    static async Task Leave(Player player){await player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"route_fixture_saved_leave");}
}
