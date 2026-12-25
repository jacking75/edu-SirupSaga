using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class DeadMineReactorChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        await using var p=new Player();await p.Create("dm");string cid=Guid.Parse(p.Character.CharacterId).ToString("N");
        await Checks.Sql(sessions,"UPDATE Characters SET MapId=211042300,X=250,Y=300,Level=80,Hp=40,Mp=20,Mesos=3333 WHERE CharacterId=@cid",new{cid});
        await p.Join(content,1);var npcs=await Actors();var entry=npcs.Single(v=>v.ContentId=="npc:2030008");
        await p.Send(PacketId.SocialRequest,new SocialRequest{MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});
        p.Social=await p.Wait<SocialFull>(v=>v.BaselineId==p.Map.BaselineId);
        var party=Guid.NewGuid();await p.Send(PacketId.SocialUse,p.Use(new(){OperationId=party,Action=4,ExpectedRevision=p.Social.Revision}));
        var created=await p.Wait<SocialResult>(v=>v.OperationId==party&&v.Code!="Pending");Checks.Check(created.Accepted,"deadmine_solo_party_"+created.Code);p.Social=await p.Wait<SocialFull>(v=>v.Revision==created.Revision);
        var eventId=Guid.NewGuid();await p.Send(PacketId.EventUse,Use(new(){OperationId=eventId,Action=0,Kind=2,ActorSlot=entry.Slot,ActorGeneration=entry.Generation}));
        var activated=await p.Wait<TransferResult>(v=>v.InstanceId==eventId&&v.State=="Activated");p.Map=await p.Wait<MapEnter>(v=>v.InstanceId==eventId&&v.OwnerEpoch==activated.OwnerEpoch);await Actors();
        var full=await Refresh();Checks.Check(full.EventId==eventId&&full.Participants.Length==1&&p.Map.ChannelId==1&&p.Map.MapId==280010000,"deadmine_actual_solo_instance");
        foreach(int template in new[]{2112004,2112005})
        {
            full=await Refresh();var reactor=full.Reactors.First(r=>r.TemplateId==template);await Place(reactor.X,reactor.Y);
            var mutation=Intent(Guid.NewGuid(),reactor,full.InstanceGeneration);await p.Send(PacketId.EventUse,Use(mutation));var result=await Reply(mutation.OperationId);Checks.Check(result.Accepted,"deadmine_reactor_mutation_"+result.Code);
            await p.Wait<InventoryFull>(v=>v.OperationId==mutation.OperationId);await p.Wait<AbilityFull>(v=>v.OperationId==mutation.OperationId);
            var retired=await p.Wait<EventFull>(v=>v.LastOperationId==mutation.OperationId&&v.Reactors.Any(r=>r.Slot==reactor.Slot&&r.Retired));
            int item=template==2112004?4001016:4001015;var drops=await repo.LoadCombatDropsAsync(new(1,1,280010000,eventId));var drop=drops.Single(d=>d.ItemId==item&&d.KillRewardId==Guid.Empty);
            var fullDrop=await p.Wait<CombatFull>(v=>v.Drops.Any(d=>d.DropId==drop.DropId));Checks.Check(fullDrop.InstanceId==eventId&&drop.X==reactor.X&&drop.Y==reactor.Y,"deadmine_native_drop_full");
            var pickup=Guid.NewGuid();await p.Send(PacketId.DropPickup,new DropPickup{OperationId=pickup,DropId=drop.DropId,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});
            Checks.Check((await p.Wait<PickupResult>(v=>v.OperationId==pickup&&v.Status!="Pending")).Accepted,"deadmine_native_pickup");await p.RequestAssets();
            var assets=await repo.LoadAssetCharacterAsync(cid);if(p.Inventory.Revision<assets.Inventory.Revision)p.Inventory=await p.Wait<InventoryFull>(v=>v.Revision>=assets.Inventory.Revision&&v.BaselineId==p.Map.BaselineId);
            Checks.Check(p.Inventory.Items.Any(i=>i.ItemId==item&&i.Quantity==1),"deadmine_key_document_inventory");
            var respawn=await p.Wait<EventFull>(v=>v.InstanceId==eventId&&v.Reactors.Any(r=>r.Slot==reactor.Slot&&r.ActorGeneration==reactor.ActorGeneration+1&&!r.Retired));
            var current=respawn.Reactors.Single(r=>r.Slot==reactor.Slot);Checks.Check(current.Revision==reactor.Revision+2,"deadmine_real_timer_respawn");
            long operationCount=await Checks.Sql(sessions,"SELECT COUNT(*) FROM ReactorOperations",scalar:true);long dropCount=await Checks.Sql(sessions,"SELECT COUNT(*) FROM ReactorWorldDrops WHERE InstanceId=@instance",new{instance=eventId.ToString("N")},true);
            await p.Send(PacketId.EventUse,Use(mutation));Checks.Check((await Reply(mutation.OperationId)).Accepted,"deadmine_old_ID_replay_after_respawn");await p.Wait<InventoryFull>(v=>v.OperationId==mutation.OperationId);await p.Wait<AbilityFull>(v=>v.OperationId==mutation.OperationId);
            var replayFull=await p.Wait<EventFull>(v=>v.LastOperationId==mutation.OperationId&&v.Reactors.Any(r=>r.Slot==reactor.Slot&&r.ActorGeneration==current.ActorGeneration));
            await p.Send(PacketId.EventRequest,Request(mutation.OperationId));Checks.Check((await Reply(mutation.OperationId)).Accepted,"deadmine_old_ID_readonly_query");await p.Wait<InventoryFull>(v=>v.OperationId==mutation.OperationId);await p.Wait<AbilityFull>(v=>v.OperationId==mutation.OperationId);
            var queried=await p.Wait<EventFull>(v=>v.LastOperationId==mutation.OperationId&&v.Reactors.Any(r=>r.Slot==reactor.Slot&&r.Revision==current.Revision));
            Checks.Check(await Checks.Sql(sessions,"SELECT COUNT(*) FROM ReactorOperations",scalar:true)==operationCount&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM ReactorWorldDrops WHERE InstanceId=@instance",new{instance=eventId.ToString("N")},true)==dropCount&&queried.Reactors.Single(r=>r.Slot==reactor.Slot).State==0,"deadmine_past_receipt_no_extra_drop_or_state_regression");
        }
        full=await Refresh();await p.Send(PacketId.EventUse,Use(new(){OperationId=Guid.NewGuid(),Action=3,Kind=2,EventId=eventId,InstanceGeneration=full.InstanceGeneration,StageRevision=full.StageRevision}));
        var exited=await p.Wait<TransferResult>(v=>v.InstanceId==Guid.Empty&&v.State=="Activated");p.Map=await p.Wait<MapEnter>(v=>v.InstanceId==Guid.Empty&&v.OwnerEpoch==exited.OwnerEpoch);await p.RequestAssets();
        Checks.Check(p.Map.MapId==211042300&&p.Map.ChannelId==1&&!p.Inventory.Items.Any(i=>i.ItemId is 4001016 or 4001015),"deadmine_actual_exit_cleanup_channel");
        while(await Checks.Sql(sessions,"SELECT COUNT(*) FROM PartyEventExits WHERE EventId=@id AND Acknowledged=1",new{id=eventId.ToString("N")},true)!=1){long tick=p.Seen.OfType<MoveAck>().Max(v=>v.ServerTick);await p.Wait<MoveAck>(v=>v.ServerTick>tick);}
        await p.Send(PacketId.LeaveWorld,new LeaveWorld());Checks.Check((await p.Wait<LeaveResult>()).Saved,"deadmine_saved_leave");
        Console.WriteLine("Reactor runtime checkpoint: actual DeadMine PQ key/document native drop/pickup/3s respawn/old-ID replay and current query/no extra effects/cleanup/exit ack/SavedLeave PASS");

        EventUse Use(EventIntent intent)=>new(){Intent=intent,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        EventRequest Request(Guid pending=default)=>new(){PendingOperationId=pending,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        EventIntent Intent(Guid id,EventReactorView r,long gen)=>new(){OperationId=id,Action=4,EventId=eventId,InstanceGeneration=gen,StageRevision=r.Revision,ActorSlot=r.Slot,ActorGeneration=r.ActorGeneration};
        async Task<EventResult> Reply(Guid id)=>await p.Wait<EventResult>(v=>v.OperationId==id&&v.Code!="Pending");
        async Task<EventFull> Refresh(){await p.Send(PacketId.EventRequest,Request());return await p.Wait<EventFull>(v=>v.BaselineId==p.Map.BaselineId&&v.EventId==eventId&&v.Reactors.Length>0);}
        async Task<ActorView[]> Actors(){var actors=new List<ActorView>();for(int i=0;i<p.Map.ChunkCount;i++)actors.AddRange((await p.Wait<SnapshotChunk>(v=>v.SnapshotId==p.Map.SnapshotId)).Actors);return actors.ToArray();}
        async Task Place(int x,int y)
        {
            long tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
            var route=await repo.ResolveMapRouteAsync(new(1,p.Map.ChannelId,p.Map.MapId,eventId));int port=new Uri(route.Node.HttpBase).Port;
            using var queued=await services.SignedAt<JsonDocument>(port,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=p.Map.OwnerEpoch,mapId=p.Map.MapId,x,y,instanceId=eventId});
            await p.Wait<MoveAck>(v=>v.ServerTick>tick&&v.OwnerEpoch==p.Map.OwnerEpoch&&v.InstanceId==eventId&&Math.Abs(v.State.X/256-x)<3&&Math.Abs(v.State.Y/256-y)<3);
        }
    }
}
