using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class ReactorChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        await using var player=new Player();await player.Create("pr");string cid=Guid.Parse(player.Character.CharacterId).ToString("N");
        await Checks.Sql(sessions,"UPDATE Characters SET MapId=220080001,X=350,Y=300,Level=120,Hp=30000,MaxHp=30000,Mp=200,MaxMp=200,Mesos=3333 WHERE CharacterId=@cid",new{cid});
        var item=content.Items.CreateItem(4031179,2,Guid.NewGuid(),_=>0) with{Slot=1};
        await Checks.Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@item,@category,1,2,0,0,0,0,@stats)",new{id=item.InstanceId.ToString("N"),cid,item=item.ItemId,category=item.Category,stats=JsonSerializer.Serialize(item.Stats)});
        await player.Join(content,1);await Place(350,300);var full=await Refresh();var reactor=full.Reactors.Single(r=>r.TemplateId==9000002);
        Checks.Check(full.InstanceGeneration==1&&reactor.Revision==1&&!reactor.Retired,"normal_reactor_initial_full");
        var missing=Intent(Guid.NewGuid(),reactor);await player.Send(PacketId.EventUse,Use(missing));Checks.Check((await Reply(missing.OperationId)).Code=="reactor_drop_required","reactor_actual_required_drop");
        var dropOperation=Guid.NewGuid();await player.Send(PacketId.InventoryUse,new InventoryUse{MapId=player.Map.MapId,BaselineId=player.Map.BaselineId,OwnerEpoch=player.Map.OwnerEpoch,SessionGeneration=player.Auth.SessionGeneration,Intent=new(){OperationId=dropOperation,ExpectedRevision=player.Inventory.Revision,Action=(int)InventoryAction.DropItem,InstanceId=item.InstanceId,Quantity=1}});
        Checks.Check((await player.Wait<InventoryResult>(r=>r.OperationId==dropOperation&&r.Code!="Pending")).Accepted,"reactor_actual_inventory_drop");await player.RequestAssets();
        var drop=(await repo.LoadCombatDropsAsync(new(1,1,220080001,Guid.Empty))).Single(d=>d.DropId==dropOperation);Checks.Check(drop.ItemId==4031179&&drop.Quantity==1,"reactor_ground_drop_authority");
        var original=Intent(Guid.NewGuid(),reactor);original.DropId=drop.DropId;original.ItemId=4031179;original.Quantity=1;
        await Place(100,300);var far=Intent(Guid.NewGuid(),reactor);far.DropId=drop.DropId;far.ItemId=4031179;far.Quantity=1;await player.Send(PacketId.EventUse,Use(far));Checks.Check((await Reply(far.OperationId)).Code=="reactor_out_of_range","reactor_actual_distance");
        await Place(350,300);await player.Send(PacketId.EventUse,Use(original));var committed=await Reply(original.OperationId);Checks.Check(committed.Accepted,"reactor_actual_commit_"+committed.Code);
        player.Inventory=await player.Wait<InventoryFull>(v=>v.OperationId==original.OperationId);await player.Wait<AbilityFull>(v=>v.OperationId==original.OperationId);
        full=await player.Wait<EventFull>(v=>v.LastOperationId==original.OperationId&&v.Reactors.Any(r=>r.TemplateId==9000002&&r.Retired));reactor=full.Reactors.Single(r=>r.TemplateId==9000002);
        var spawned=await player.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:8500000");Checks.Check(spawned.MapId==220080001&&reactor.Revision==2&&reactor.Retired,"reactor_actual_one_pap_spawn");
        Checks.Check(await Checks.Sql(sessions,"SELECT COUNT(*) FROM InventoryWorldDrops WHERE DropId=@id AND ConsumedBy=@operation",new{id=drop.DropId.ToString("N"),operation=original.OperationId.ToString("N")},true)==1,"reactor_consumed_ground_row");
        await Place(100,300);await player.Send(PacketId.EventUse,Use(original));Checks.Check((await Reply(original.OperationId)).Accepted,"reactor_original_mutation_replay");
        await player.Wait<InventoryFull>(v=>v.OperationId==original.OperationId);await player.Wait<AbilityFull>(v=>v.OperationId==original.OperationId);
        await player.Send(PacketId.EventRequest,Request(original.OperationId));Checks.Check((await Reply(original.OperationId)).Accepted,"reactor_original_query");
        await player.Wait<InventoryFull>(v=>v.OperationId==original.OperationId);await player.Wait<AbilityFull>(v=>v.OperationId==original.OperationId);await player.Wait<EventFull>(v=>v.LastOperationId==original.OperationId&&v.Reactors.Single(r=>r.TemplateId==9000002).Revision==2);
        await player.Send(PacketId.BaselineRequest,new BaselineRequest{BaselineId=player.Map.BaselineId});player.Map=await player.Wait<MapEnter>();var actors=new List<ActorView>();for(int i=0;i<player.Map.ChunkCount;i++)actors.AddRange((await player.Wait<SnapshotChunk>(v=>v.SnapshotId==player.Map.SnapshotId)).Actors);
        Checks.Check(actors.Count(a=>a.ContentId=="mob:8500000")==1&&player.Seen.OfType<ActorSpawn>().Count(a=>a.Actor.ContentId=="mob:8500000")==1,"reactor_replay_query_zero_extra_spawn");
        Checks.Check(await Checks.Sql(sessions,"SELECT COUNT(*) FROM ReactorOperations",scalar:true)==1&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM CombatKills",scalar:true)==0,"reactor_one_sql_receipt_no_fake_kill");
        await player.Send(PacketId.LeaveWorld,new LeaveWorld());Checks.Check((await player.Wait<LeaveResult>()).Saved,"reactor_saved_leave");
        Console.WriteLine("Reactor runtime checkpoint: normal Pap required-item/drop/distance/typed Action4/SQL consume/current assets/query/replay/one actual spawn/SavedLeave PASS");
        await DeadMineReactorChecks.Run(repo,sessions,content,services);

        EventIntent Intent(Guid op,EventReactorView r)=>new(){OperationId=op,Action=4,EventId=player.Map.InstanceId,InstanceGeneration=1,StageRevision=r.Revision,ActorSlot=r.Slot,ActorGeneration=r.ActorGeneration};
        EventUse Use(EventIntent intent)=>new(){Intent=intent,MapId=player.Map.MapId,BaselineId=player.Map.BaselineId,OwnerEpoch=player.Map.OwnerEpoch,SessionGeneration=player.Auth.SessionGeneration};
        EventRequest Request(Guid pending=default)=>new(){PendingOperationId=pending,MapId=player.Map.MapId,BaselineId=player.Map.BaselineId,OwnerEpoch=player.Map.OwnerEpoch,SessionGeneration=player.Auth.SessionGeneration};
        async Task<EventResult> Reply(Guid id)=>await player.Wait<EventResult>(v=>v.OperationId==id&&v.Code!="Pending");
        async Task<EventFull> Refresh(){await player.Send(PacketId.EventRequest,Request());return await player.Wait<EventFull>(v=>v.BaselineId==player.Map.BaselineId&&v.Reactors.Length>0);}
        async Task Place(int x,int y)
        {
            long afterTick=player.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
            using var queued=await services.SignedAt<JsonDocument>(6503,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(player.Character.CharacterId),ownerEpoch=player.Map.OwnerEpoch,mapId=220080001,x,y,instanceId=Guid.Empty});
            Checks.Check(queued.RootElement.GetProperty("code").GetString()=="placement_queued","reactor_position_queued");
            var moved=await player.Wait<MoveAck>(v=>v.ServerTick>afterTick&&v.OwnerEpoch==player.Map.OwnerEpoch&&v.MapId==220080001&&Math.Abs(v.State.X/256-x)<3&&Math.Abs(v.State.Y/256-y)<3);
            if(moved.BaselineId!=player.Map.BaselineId)player.Map=await player.Wait<MapEnter>(v=>v.BaselineId==moved.BaselineId);
        }
    }
}
