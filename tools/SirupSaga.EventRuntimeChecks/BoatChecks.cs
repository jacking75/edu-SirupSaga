using System.Diagnostics;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class BoatChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        Checks.Check(Environment.GetEnvironmentVariable("EventBoatCycleMilliseconds")=="12000","boat_runtime_fixture_cycle_required");
        var route=content.Events!.World.Boats.Single(r=>r.Id=="DeepForestCloudGarden");await using var p=new Player();await p.Create("br");string cid=Guid.Parse(p.Character.CharacterId).ToString("N");
        await Checks.Sql(sessions,"UPDATE Characters SET MapId=@map,X=250,Y=300,Job=111,Level=120,Strength=2000,Dexterity=200,Mesos=20000,Hp=30000,MaxHp=30000,Mp=200,MaxMp=200 WHERE CharacterId=@cid",new{cid,map=route.StationMapId});
        await p.Join(content,2);await Place(250,300);var full=await Full();var boat=full.Boats.Single(b=>b.RouteId==route.Id);Checks.Check(boat.TicketNpcSlot>0&&boat.BoardingNpcSlot>0&&boat.TicketId==4031045&&boat.TicketPrice==5000,"boat_native_route_npc_ticket_metadata");
        var purchase=Intent(Guid.NewGuid(),6,boat);await p.Send(PacketId.EventUse,Use(purchase));var result=await Reply(purchase.OperationId);Checks.Check(result.Accepted,"boat_actual_purchase_"+result.Code);await Assets(purchase.OperationId);
        var sql=await repo.LoadAssetCharacterAsync(cid);Checks.Check(sql.BaseState.Mesos==15000&&sql.Inventory.Items.Single(i=>i.ItemId==route.TicketId).Quantity==1,"boat_native_sql_purchase_fee_ticket");
        await p.Send(PacketId.EventUse,Use(purchase));Checks.Check((await Reply(purchase.OperationId)).Accepted,"boat_actual_purchase_replay");await Assets(purchase.OperationId);await p.Send(PacketId.EventRequest,Request(purchase.OperationId));Checks.Check((await Reply(purchase.OperationId)).Accepted,"boat_actual_purchase_query");await Assets(purchase.OperationId);Checks.Check((await repo.LoadAssetCharacterAsync(cid)).BaseState.Mesos==15000,"boat_purchase_same_id_zero_fee");
        await Place(100,300);var distant=Intent(Guid.NewGuid(),7,boat);await p.Send(PacketId.EventUse,Use(distant));Checks.Check(!(await Reply(distant.OperationId)).Accepted,"boat_board_npc_distance_reject");await Place(250,300);
        var gate=Stopwatch.StartNew();do{full=await Full();boat=full.Boats.Single(b=>b.RouteId==route.Id);Checks.Check(gate.ElapsedMilliseconds<17000,"boat_actual_boarding_window");if(!boat.BoardingAllowed||boat.NextDeparture-DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()<2500)await NextTick();}while(!boat.BoardingAllowed||boat.NextDeparture-DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()<2500);
        var boarding=Intent(Guid.NewGuid(),7,boat);await p.Send(PacketId.EventUse,Use(boarding));await Activated(route.DepartureMapId);await p.Send(PacketId.EventRequest,Request(boarding.OperationId));Checks.Check((await Reply(boarding.OperationId)).Accepted,"boat_actual_board_current_receipt");await Assets(boarding.OperationId);sql=await repo.LoadAssetCharacterAsync(cid);Checks.Check(sql.Inventory.Items.All(i=>i.ItemId!=route.TicketId)&&p.Map.ChannelId==2,"boat_board_consumed_ticket_selected_channel");
        await Activated(route.FlightMapId);Checks.Check(p.Map.ChannelId==2,"boat_depart_selected_channel");var elapsed=Stopwatch.StartNew();
        await p.Send(PacketId.EventRequest,Request(boarding.OperationId));Checks.Check((await Reply(boarding.OperationId)).Accepted,"boat_board_current_query_in_flight");await Assets(boarding.OperationId);
        await Portal(route.CabinMapId);Checks.Check(p.Map.MapId==route.CabinMapId,"boat_actual_cabin_portal");
        var channelChange=Guid.NewGuid();await p.Send(PacketId.TransferUse,new TransferUse{TransferId=channelChange,TargetChannelId=1,TargetMapId=p.Map.MapId,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});Checks.Check((await p.Wait<TransferResult>(v=>v.TransferId==channelChange)).Code=="boat_channel_change_forbidden","boat_active_channel_change_rejected");
        long previousOwner=p.Map.OwnerEpoch;p.ResetSocket();var closing=Stopwatch.StartNew();while(await Checks.Sql(sessions,"SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=@cid AND State IN('active','pending')",new{cid},true)>0){Checks.Check(closing.ElapsedMilliseconds<4000,"boat_socket_close_save");await Task.Delay(25);}await p.RejectAdmission(1,"boat_reentry_channel_mismatch");await p.Join(content,2);Checks.Check(p.Map.MapId==route.FlightMapId&&p.Map.ChannelId==2&&p.Map.OwnerEpoch>previousOwner,"boat_socket_reconnect_current_flight_original_channel");
        await Checks.Sql(sessions,"UPDATE WorldBoatCycles SET Invasion=1 WHERE WorldId=1 AND ChannelId=2 AND CycleId=@cycle AND CycleMilliseconds=12000",new{cycle=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()/12000});
        var first=(await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:8150000")).Actor;var second=(await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:8150000"&&v.Actor.Slot!=first.Slot)).Actor;long attacks=0;await Kill(first);await Kill(second);
        await p.Send(PacketId.BaselineRequest,new BaselineRequest{BaselineId=p.Map.BaselineId});p.Map=await p.Wait<MapEnter>();var actors=new List<ActorView>();for(int i=0;i<p.Map.ChunkCount;i++)actors.AddRange((await p.Wait<SnapshotChunk>(v=>v.SnapshotId==p.Map.SnapshotId)).Actors);Checks.Check(actors.All(a=>a.ContentId!="mob:8150000")&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE ChannelId=2 AND MapId=@map",new{map=route.FlightMapId},true)==2&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM WorldBoatInvasions WHERE ChannelId=2 AND MapId=@map",new{map=route.FlightMapId},true)==1,"boat_two_actual_kills_claim_once_no_respawn");
        await Activated(route.ArrivalMapId);Checks.Check(elapsed.ElapsedMilliseconds>=9000&&elapsed.ElapsedMilliseconds<16000&&p.Map.ChannelId==2,"boat_actual_12sec_flight_arrival");
        await p.Send(PacketId.EventRequest,Request(boarding.OperationId));Checks.Check((await Reply(boarding.OperationId)).Accepted,"boat_board_current_query_at_arrival");await Assets(boarding.OperationId);
        sql=await repo.LoadAssetCharacterAsync(cid);Checks.Check(sql.BaseState.MapId==route.ArrivalMapId&&sql.BaseState.Mesos==15000&&sql.Inventory.Items.All(i=>i.ItemId!=route.TicketId)&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM BoatOperations WHERE CharacterId=@cid",new{cid},true)==4&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM BoatPassengers WHERE CharacterId=@cid AND Status='Arrived'",new{cid},true)==1,"boat_arrival_original_receipt_no_extra_operation");
        await p.Send(PacketId.LeaveWorld,new LeaveWorld());Checks.Check((await p.Wait<LeaveResult>()).Saved,"boat_saved_leave");
        Console.WriteLine("Boat actual checkpoint: purchase/replay/query fee once -> NPC distance/SQL boarding window -> sameWS selectedch2 departure/flight/cabin -> channel rejection/socket reconnect/current flight -> durable invasion claim/2 real Balrog kills/replay/no respawn -> arrival/original board query Full barrier -> SavedLeave PASS");

        EventIntent Intent(Guid id,int action,EventBoatView b)=>new(){OperationId=id,Action=action,RouteId=route.Id,ActorSlot=action==6?b.TicketNpcSlot:b.BoardingNpcSlot,ActorGeneration=action==6?b.TicketNpcGeneration:b.BoardingNpcGeneration};
        EventUse Use(EventIntent i)=>new(){Intent=i,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        EventRequest Request(Guid id=default)=>new(){PendingOperationId=id,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        async Task<EventResult> Reply(Guid id)=>await p.Wait<EventResult>(v=>v.OperationId==id&&v.Code!="Pending");
        async Task Assets(Guid id){p.Inventory=await p.Wait<InventoryFull>(v=>v.OperationId==id&&v.BaselineId==p.Map.BaselineId&&v.OwnerEpoch==p.Map.OwnerEpoch);p.Ability=await p.Wait<AbilityFull>(v=>v.OperationId==id&&v.BaselineId==p.Map.BaselineId&&v.OwnerEpoch==p.Map.OwnerEpoch);await p.Wait<EventFull>(v=>v.LastOperationId==id&&v.BaselineId==p.Map.BaselineId&&v.OwnerEpoch==p.Map.OwnerEpoch);}
        async Task<EventFull> Full(){await p.Send(PacketId.EventRequest,Request());return await p.Wait<EventFull>(v=>v.MapId==p.Map.MapId&&v.BaselineId==p.Map.BaselineId&&v.OwnerEpoch==p.Map.OwnerEpoch&&v.Boats.Any(b=>b.RouteId==route.Id));}
        async Task NextTick(){long tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();await p.Wait<MoveAck>(v=>v.ServerTick>tick&&v.OwnerEpoch==p.Map.OwnerEpoch);}
        async Task Activated(int map){var result=await p.Wait<TransferResult>(v=>v.State=="Activated"&&v.MapId==map);p.Map=await p.Wait<MapEnter>(v=>v.MapId==map&&v.OwnerEpoch==result.OwnerEpoch);Checks.Check(p.Map.ChannelId==2&&p.Map.InstanceId==Guid.Empty,"boat_handoff_route_binding");}
        async Task Portal(int target)
        {var portal=content.Preview().Maps.Single(m=>m.MapId==p.Map.MapId).Portals.Single(v=>v.TargetMapId==target);await Place(portal.X,portal.Y);await p.Send(PacketId.TransferUse,new TransferUse{TransferId=Guid.NewGuid(),TargetChannelId=2,TargetMapId=target,PortalId=portal.Id,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});await Activated(target);}
        async Task Kill(ActorView actor)
        {
            await Place(actor.X-50,actor.Y);for(int tries=0;tries<20;tries++)
            {
                var input=new AttackUse{AttackId=Guid.NewGuid(),AttackSequence=++attacks,TargetSlot=actor.Slot,TargetGeneration=actor.Generation,Direction=1,Kind=0,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};await p.Send(PacketId.AttackUse,input);var result=await p.Wait<AttackResult>(v=>v.AttackId==input.AttackId);
                if(result.Killed){await p.Wait<CombatFull>(v=>v.OperationId==result.KillRewardId);await p.Send(PacketId.AttackUse,input);Checks.Check((await p.Wait<AttackResult>(v=>v.AttackId==input.AttackId)).TargetHp==0,"boat_original_kill_replay");return;}
                Checks.Check(result.Accepted||result.Code is "Cooldown" or "AssetBusy","boat_attack_"+result.Code);await p.Wait<MoveAck>(v=>v.ServerTick>=result.ServerTick+content.Combat.Policy.AttackCooldownTicks);
            }
            throw new PersistenceException("boat_balrog_kill_not_converged");
        }
        async Task Place(int x,int y)
        {
            long tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();var owner=await repo.ResolveMapRouteAsync(new(1,p.Map.ChannelId,p.Map.MapId,p.Map.InstanceId));
            using var queued=await services.SignedAt<JsonDocument>(new Uri(owner.Node.HttpBase).Port,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=p.Map.OwnerEpoch,mapId=p.Map.MapId,x,y,instanceId=Guid.Empty});
            var moved=await p.Wait<MoveAck>(v=>v.ServerTick>tick&&v.MapId==p.Map.MapId&&v.OwnerEpoch==p.Map.OwnerEpoch&&Math.Abs(v.State.X/256-x)<3&&Math.Abs(v.State.Y/256-y)<3);if(moved.BaselineId!=p.Map.BaselineId)p.Map=await p.Wait<MapEnter>(v=>v.BaselineId==moved.BaselineId);
        }
    }
}
