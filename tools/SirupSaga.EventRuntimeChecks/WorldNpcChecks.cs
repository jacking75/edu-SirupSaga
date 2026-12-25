using System.Diagnostics;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class WorldNpcChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory db,ContentCatalog content,Services services)
    {
        await using var p=new Player();await p.Create("wnr");string cid=Guid.Parse(p.Character.CharacterId).ToString("N");
        await Checks.Sql(db,"UPDATE Characters SET MapId=211042300,X=0,Y=300,Level=60,Hp=17,MaxHp=500,Mp=200,MaxMp=200 WHERE CharacterId=@cid",new{cid});
        await Grant(4031061,1,1);await Grant(4000082,30,2);await p.Join(content,1);
        var npc=await Npc(2030008);await Place(-250,300);var distant=Intent(Guid.NewGuid(),npc,0);
        await p.Send(PacketId.EventUse,Use(distant));Checks.Check(!(await Reply(distant.OperationId)).Accepted,"worldnpc_runtime_distance");
        await Place(npc.X,npc.Y);var enter=Intent(Guid.NewGuid(),npc,0);await p.Send(PacketId.EventUse,Use(enter));await Activated(280020000);
        await Query(enter.OperationId);Checks.Check((await repo.LoadAssetCharacterAsync(cid)).BaseState.Hp==17,"worldnpc_runtime_hp_preserved");
        // Signed fixture placement exercises the production fall recovery, not platform reachability.
        await Place(890,380);var fallen=await p.Wait<MoveAck>(v=>v.MapId==280020000&&v.OwnerEpoch==p.Map.OwnerEpoch&&v.State.X==0&&v.State.Y==300*256);
        if(fallen.BaselineId!=p.Map.BaselineId)p.Map=await p.Wait<MapEnter>(v=>v.BaselineId==fallen.BaselineId);
        npc=await Npc(2032003);await Place(npc.X,npc.Y);var reward=Intent(Guid.NewGuid(),npc,2);await p.Send(PacketId.EventUse,Use(reward));await Activated(211042300);await Query(reward.OperationId);
        var asset=await repo.LoadAssetCharacterAsync(cid);Checks.Check(asset.BaseState.Exp==15000&&asset.Inventory.Items.Single(i=>i.ItemId==4031062).Quantity==1,"worldnpc_runtime_jump_reward");
        npc=await Npc(2030008);await Place(npc.X,npc.Y);var exchange=Intent(Guid.NewGuid(),npc,1);await p.Send(PacketId.EventUse,Use(exchange));Checks.Check((await Reply(exchange.OperationId)).Accepted,"worldnpc_runtime_exchange");await Assets(exchange.OperationId);
        await p.Send(PacketId.EventUse,Use(exchange));Checks.Check((await Reply(exchange.OperationId)).Accepted,"worldnpc_runtime_exchange_replay");await Assets(exchange.OperationId);
        await Query(reward.OperationId);asset=await repo.LoadAssetCharacterAsync(cid);Checks.Check(asset.BaseState.MapId==211042300&&asset.BaseState.Exp==15000&&asset.Inventory.Items.Single(i=>i.ItemId==4001017).Quantity==5&&asset.Inventory.Items.All(i=>i.ItemId is not(4031061 or 4031062 or 4000082)),"worldnpc_runtime_readonly_old_reward_current_assets");
        long oldOwner=p.Map.OwnerEpoch;p.ResetSocket();var wait=Stopwatch.StartNew();while(await Checks.Sql(db,"SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=@cid AND State IN('pending','active')",new{cid},true)>0){Checks.Check(wait.ElapsedMilliseconds<5000,"worldnpc_runtime_disconnect_saved");await Task.Delay(25);}
        await p.Join(content,1);Checks.Check(p.Map.MapId==211042300&&p.Map.OwnerEpoch>oldOwner,"worldnpc_runtime_reentry");await Query(exchange.OperationId);
        Checks.Check(await Checks.Sql(db,"SELECT COUNT(*) FROM WorldNpcOperations WHERE CharacterId=@cid",new{cid},true)==3,"worldnpc_runtime_three_operations");
        if(Environment.GetEnvironmentVariable("EventFrameProfile")=="true")
        {
            foreach(int port in new[]{6503,6505})
            {
                using var metrics=await services.Performance(port);var root=metrics.RootElement;var samples=root.GetProperty("samples");
                Checks.Check(root.GetProperty("enabled").GetBoolean()&&samples.GetArrayLength()>5&&samples.GetArrayLength()<=600,"performance_bounded_live_samples");
                foreach(var sample in samples.EnumerateArray())Checks.Check(sample.GetProperty("frameMs").GetDouble()>=0&&sample.GetProperty("spatialWorkMs").GetDouble()>=0&&sample.GetProperty("criticalPathMs").GetDouble()>=0&&sample.GetProperty("peakWorkers").GetInt32()>=1,"performance_valid_actual_spans");
                Directory.CreateDirectory("artifacts/frame-performance");string output="artifacts/frame-performance/observer-"+sessionsName()+"-"+(Environment.GetEnvironmentVariable("EventFrameMode")??"Graph")+"-"+port+".json";
                await File.WriteAllTextAsync(output,root.GetRawText());Console.WriteLine("Performance observation PASS: "+output);
            }
        }
        await p.Send(PacketId.LeaveWorld,new LeaveWorld());Checks.Check((await p.Wait<LeaveResult>()).Saved,"worldnpc_runtime_saved_leave");
        Console.WriteLine("WorldNPC actual PASS: distance, same WS jump/reward transfers, HP17, fall recovery, atomic exchange/replay, old ID current assets/no warp, reconnect and SavedLeave");

        string sessionsName()=>db.Provider.Name;

        EventIntent Intent(Guid id,ActorView actor,int branch)=>new(){OperationId=id,Action=5,Answer=branch,ActorSlot=actor.Slot,ActorGeneration=actor.Generation};
        EventUse Use(EventIntent intent)=>new(){Intent=intent,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        async Task<EventResult> Reply(Guid id)=>await p.Wait<EventResult>(v=>v.OperationId==id&&v.Code!="Pending");
        async Task Assets(Guid id){p.Inventory=await p.Wait<InventoryFull>(v=>v.OperationId==id&&v.BaselineId==p.Map.BaselineId);p.Ability=await p.Wait<AbilityFull>(v=>v.OperationId==id&&v.BaselineId==p.Map.BaselineId);await p.Wait<EventFull>(v=>v.LastOperationId==id&&v.BaselineId==p.Map.BaselineId);}
        async Task Query(Guid id){await p.Send(PacketId.EventRequest,new EventRequest{PendingOperationId=id,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});Checks.Check((await Reply(id)).Accepted,"worldnpc_runtime_query");await Assets(id);}
        async Task Activated(int map){var transfer=await p.Wait<TransferResult>(v=>v.State=="Activated"&&v.MapId==map);p.Map=await p.Wait<MapEnter>(v=>v.MapId==map&&v.OwnerEpoch==transfer.OwnerEpoch);Checks.Check(p.Map.ChannelId==1&&p.Map.InstanceId==Guid.Empty,"worldnpc_runtime_channel_binding");}
        async Task<ActorView> Npc(int template)
        {await p.Send(PacketId.BaselineRequest,new BaselineRequest{BaselineId=p.Map.BaselineId});p.Map=await p.Wait<MapEnter>();var actors=new List<ActorView>();for(int i=0;i<p.Map.ChunkCount;i++)actors.AddRange((await p.Wait<SnapshotChunk>(v=>v.SnapshotId==p.Map.SnapshotId)).Actors);return actors.Single(a=>a.ContentId=="npc:"+template);}
        async Task Place(int x,int y)
        {long tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();int map=p.Map.MapId;long epoch=p.Map.OwnerEpoch;var owner=await repo.ResolveMapRouteAsync(new(1,1,map,Guid.Empty));using var queued=await services.SignedAt<JsonDocument>(new Uri(owner.Node.HttpBase).Port,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=epoch,mapId=map,x,y,instanceId=Guid.Empty});Checks.Check(queued.RootElement.GetProperty("code").GetString()=="placement_queued","worldnpc_placement");var ack=await p.Wait<MoveAck>(v=>v.ServerTick>tick&&v.MapId==map&&v.OwnerEpoch==epoch&&Math.Abs(v.State.X/256-x)<3&&Math.Abs(v.State.Y/256-y)<5);if(ack.BaselineId!=p.Map.BaselineId)p.Map=await p.Wait<MapEnter>(v=>v.BaselineId==ack.BaselineId);}
        async Task Grant(int item,int quantity,int slot)
        {var value=content.Items.CreateItem(item,quantity,Guid.NewGuid(),_=>0);await Checks.Sql(db,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@item,@category,@slot,@quantity,0,0,0,0,@stats)",new{id=value.InstanceId.ToString("N"),cid,item,category=value.Category,slot,quantity,stats=JsonSerializer.Serialize(value.Stats)});}
    }
}
