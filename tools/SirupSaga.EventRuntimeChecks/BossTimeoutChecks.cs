using System.Diagnostics;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class BossTimeoutChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        Checks.Check(Environment.GetEnvironmentVariable("EventBossTimeoutMilliseconds")=="8000","boss_timeout_fixture_config_required");
        await using var p=new Player();await p.Create("bt");string cid=Guid.Parse(p.Character.CharacterId).ToString("N");
        await Checks.Sql(sessions,"UPDATE Characters SET MapId=220080001,X=350,Y=300,Level=120,Hp=30000,MaxHp=30000,Mp=200,MaxMp=200,Mesos=3333 WHERE CharacterId=@cid",new{cid});
        var crack=content.Items.CreateItem(4031179,3,Guid.NewGuid(),_=>0) with{Slot=1};await Checks.Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,4031179,@category,1,3,0,0,0,0,@stats)",new{id=crack.InstanceId.ToString("N"),cid,category=crack.Category,stats=JsonSerializer.Serialize(crack.Stats)});
        await p.Join(content,1);await Place(220080001,350,300);var initial=await Refresh();var reactor=initial.Reactors.Single(r=>r.TemplateId==9000002);
        var firstDrop=await Drop();var original=Intent(Guid.NewGuid(),reactor,firstDrop);await Summon(original);var firstSpawn=await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:8500000");var timer=Stopwatch.StartNew();
        var abandonedGround=await Drop();Checks.Check(await Checks.Sql(sessions,"SELECT COUNT(*) FROM InventoryWorldDrops WHERE DropId=@id AND PickedBy IS NULL",new{id=abandonedGround.ToString("N")},true)==1,"timeout_unpicked_ground_fixture");
        await Place(220080001,100,300);
        var exit=await p.Wait<TransferResult>(v=>v.State=="Activated"&&v.MapId==220080000);p.Map=await p.Wait<MapEnter>(v=>v.MapId==220080000&&v.OwnerEpoch==exit.OwnerEpoch);var empty=Stopwatch.StartNew();
        Checks.Check(timer.ElapsedMilliseconds>=6500&&timer.ElapsedMilliseconds<15000&&p.Map.ChannelId==1,"boss_actual_8s_timer_exit_selected_channel");
        while(await Checks.Sql(sessions,"SELECT Revision FROM WorldReactors WHERE MapId=220080001 AND SeedId='boss2-summon' AND ChannelId=1",scalar:true)<3)
        {
            Checks.Check(empty.ElapsedMilliseconds<12000,"empty_map_reset_deadline");long tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();await p.Wait<MoveAck>(v=>v.ServerTick>tick&&v.MapId==220080000);
        }
        Checks.Check(empty.ElapsedMilliseconds>=3500&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM InventoryWorldDrops WHERE DropId=@id AND PickedBy IS NULL AND ExpiresAt>@now",new{id=abandonedGround.ToString("N"),now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()},true)==0,"actual_5s_empty_reset_and_drop_expiry");
        await Place(220080001,350,300);var enter=await p.Wait<TransferResult>(v=>v.State=="Activated"&&v.MapId==220080001);p.Map=await p.Wait<MapEnter>(v=>v.MapId==220080001&&v.OwnerEpoch==enter.OwnerEpoch);await p.RequestAssets();
        var reset=await Refresh();reactor=reset.Reactors.Single(r=>r.TemplateId==9000002);Checks.Check(reactor.ActorGeneration==2&&reactor.Revision==3&&!reactor.Retired,"reset_native_reactor_generation_revision");
        var secondDrop=await Drop();var next=Intent(Guid.NewGuid(),reactor,secondDrop);await Summon(next);await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:8500000"&&v.OwnerEpoch==p.Map.OwnerEpoch);
        await p.Send(PacketId.EventUse,Use(original));Checks.Check((await Reply(original.OperationId)).Accepted,"old_terminal_receipt_replay_after_reset");await p.Wait<EventFull>(v=>v.LastOperationId==original.OperationId&&v.Reactors.Single(r=>r.TemplateId==9000002).Revision==4);
        await p.Send(PacketId.EventRequest,Request(original.OperationId));Checks.Check((await Reply(original.OperationId)).Accepted,"old_terminal_receipt_current_query_after_reset");await p.Wait<EventFull>(v=>v.LastOperationId==original.OperationId&&v.Reactors.Single(r=>r.TemplateId==9000002).ActorGeneration==2);
        await p.Send(PacketId.BaselineRequest,new BaselineRequest{BaselineId=p.Map.BaselineId});p.Map=await p.Wait<MapEnter>();var actors=new List<ActorView>();for(int i=0;i<p.Map.ChunkCount;i++)actors.AddRange((await p.Wait<SnapshotChunk>(v=>v.SnapshotId==p.Map.SnapshotId)).Actors);
        Checks.Check(actors.Count(v=>v.ContentId=="mob:8500000")==1&&p.Seen.OfType<ActorSpawn>().Count(v=>v.Actor.ContentId=="mob:8500000")==2&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM ReactorOperations",scalar:true)==2&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM CombatKills",scalar:true)==0,"timeout_reset_one_new_boss_original_receipt_no_effect");
        await p.Send(PacketId.LeaveWorld,new LeaveWorld());Checks.Check((await p.Wait<LeaveResult>()).Saved,"timeout_saved_leave");
        Console.WriteLine("Boss reset checkpoint: real Development8s timeout -> selectedch1 exit -> empty5s SQL/native reset+ground expiry -> fresh crack/gen2 boss -> originalID replay/query no extra effect -> SavedLeave PASS");

        EventUse Use(EventIntent i)=>new(){Intent=i,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        EventRequest Request(Guid pending=default)=>new(){PendingOperationId=pending,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        EventIntent Intent(Guid id,EventReactorView r,Guid drop)=>new(){OperationId=id,Action=4,EventId=Guid.Empty,InstanceGeneration=1,StageRevision=r.Revision,ActorSlot=r.Slot,ActorGeneration=r.ActorGeneration,DropId=drop,ItemId=4031179,Quantity=1};
        async Task<EventResult> Reply(Guid id)=>await p.Wait<EventResult>(v=>v.OperationId==id&&v.Code!="Pending");
        async Task<EventFull> Refresh(){await p.Send(PacketId.EventRequest,Request());return await p.Wait<EventFull>(v=>v.BaselineId==p.Map.BaselineId&&v.OwnerEpoch==p.Map.OwnerEpoch&&v.Reactors.Length>0);}
        async Task Summon(EventIntent i){await p.Send(PacketId.EventUse,Use(i));var result=await Reply(i.OperationId);Checks.Check(result.Accepted,"timeout_summon_"+result.Code);await p.Wait<InventoryFull>(v=>v.OperationId==i.OperationId);await p.Wait<AbilityFull>(v=>v.OperationId==i.OperationId);}
        async Task<Guid> Drop()
        {
            var sql=await repo.LoadAssetCharacterAsync(cid);var id=Guid.NewGuid();await p.Send(PacketId.InventoryUse,new InventoryUse{MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration,Intent=new(){OperationId=id,ExpectedRevision=sql.Inventory.Revision,Action=(int)InventoryAction.DropItem,InstanceId=crack.InstanceId,Quantity=1}});var result=await p.Wait<InventoryResult>(v=>v.OperationId==id&&v.Code!="Pending");Checks.Check(result.Accepted,"timeout_inventory_drop_"+result.Code);return id;
        }
        async Task Place(int map,int x,int y)
        {
            int source=p.Map.MapId;long epoch=p.Map.OwnerEpoch,tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();var route=await repo.ResolveMapRouteAsync(new(1,1,source,Guid.Empty));
            using var queued=await services.SignedAt<JsonDocument>(new Uri(route.Node.HttpBase).Port,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=epoch,mapId=map,x,y,instanceId=Guid.Empty});
            if(map==source)await p.Wait<MoveAck>(v=>v.ServerTick>tick&&v.OwnerEpoch==epoch&&v.MapId==map&&Math.Abs(v.State.X/256-x)<3&&Math.Abs(v.State.Y/256-y)<3);
        }
    }
}
