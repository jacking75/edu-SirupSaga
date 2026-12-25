using System.Data.Common;
using System.Security.Cryptography;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static BoatPassenger BoatPassengerOf(Row r)=>new(Guid.Parse(r.Text("BoardOperationId")),r.Text("CharacterId"),r.Int("WorldId"),r.Int("ChannelId"),r.Text("RouteId"),r.Long("DepartureCycle"),r.Long("DepartureAt"),r.Long("ArrivalAt"),r.Text("Status"),r.Long("Revision"));
    private static async Task<Row?> BoatRow(DbSession s,DbTransaction tx,string cid,CancellationToken ct)=>(await ReadAsync(s,"SELECT * FROM BoatPassengers WHERE CharacterId=@cid",new{cid},tx,ct)).SingleOrDefault();
    private static void BoatRoute(BoatRouteDefinition r,long cycle)
    {
        Require(r.Id.Length is>0 and<=64&&!r.Id.Any(char.IsControl)&&r.TicketId>0&&r.TicketPrice==5000&&r.TicketNpcId>0&&r.BoardingNpcId>0&&new[]{r.TicketMapId,r.StationMapId,r.DepartureMapId,r.FlightMapId,r.ArrivalMapId}.All(m=>m>0),"boat_route_invalid");
        _=BoatScheduleRules.At(0,cycle);
    }
    private static bool BoatMap(BoatRouteDefinition r,int map)=>map==r.DepartureMapId||map==r.FlightMapId||r.CabinMapId!=0&&map==r.CabinMapId;
    private static async Task<BoatReceipt?> BoatReceiptOf(DbSession s,DbTransaction tx,Guid op,string cid,string? hash,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM BoatOperations WHERE OperationId=@id",new{id=op.ToString("N")},tx,ct);if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==cid&&(hash is null||rows[0].Text("RequestHash")==hash),"boat_payload_conflict");return JsonSerializer.Deserialize<BoatReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("boat_receipt_invalid");
    }
    private async Task<BoatExecution> BoatResult(DbSession s,DbTransaction tx,BoatReceipt receipt,bool replay,CancellationToken ct)
    {
        var row=await BoatRow(s,tx,receipt.CharacterId,ct);return new(receipt,await LoadAssets(s,tx,receipt.CharacterId,false,ct),row is null?null:BoatPassengerOf(row),replay);
    }
    private static async Task StoreBoatReceipt(DbSession s,DbTransaction tx,BoatReceipt r,string hash,long now,CancellationToken ct)
        =>await ExecuteAsync(s,"INSERT INTO BoatOperations(OperationId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@id,@cid,@hash,@json,@now)",new{id=r.OperationId.ToString("N"),cid=r.CharacterId,hash,json=JsonSerializer.Serialize(r),now},tx,ct);
    private async Task<AssetCharacterSnapshot> BoatAssets(DbSession s,DbTransaction tx,EventActor actor,long now,CancellationToken ct,bool requireAlive=true)
    {
        var a=await LoadAssets(s,tx,actor.Owner.CharacterId,false,ct);Require(a.BaseState.StatsRevision==actor.ExpectedStatsRevision&&a.Inventory.Revision==actor.ExpectedInventoryRevision,"boat_asset_revision_changed");
        (a,var vitals)=await ExpireAssets(s,tx,actor.Owner.CharacterId,a,actor.CurrentVitals,now,ct);_=Effective(AbilityState(a,vitals));Require(!requireAlive||vitals.Hp>0,"boat_dead");return a;
    }
    private static void BoatCapture(MapLeaseFence map,EventActor actor)
        =>Require(actor.Location.InstanceId==Guid.Empty&&actor.Location==map.Location&&actor.Owner.NodeId==map.Owner.OwnerId,"boat_owner_location");
    private async Task BoatEnd(DbSession s,DbTransaction tx,MapLeaseFence map,CombatOwner owner,CombatLocation location,CancellationToken ct)
    {long now=await NowAsync(s,tx,ct);await ValidateMapLease(s,tx,now,map,true,ct);await ValidateCombatOwner(s,tx,now,owner,location,ct);}
    private static async Task<bool> BoatCycle(DbSession s,DbTransaction tx,int world,int channel,long cycle,long duration,long now,CancellationToken ct)
    {
        var args=new{world,channel,cycle,duration};var rows=await ReadAsync(s,"SELECT Invasion FROM WorldBoatCycles WHERE WorldId=@world AND ChannelId=@channel AND CycleId=@cycle AND CycleMilliseconds=@duration",args,tx,ct);if(rows.Count==1)return rows[0].Int("Invasion")!=0;
        bool invasion=BoatScheduleRules.PlanInvasion(RandomNumberGenerator.GetInt32(1_000_000));
        await ExecuteAsync(s,"INSERT INTO WorldBoatCycles(WorldId,ChannelId,CycleId,CycleMilliseconds,Invasion,CreatedAt) VALUES(@world,@channel,@cycle,@duration,@invasion,@now)",new{world,channel,cycle,duration,invasion=invasion?1:0,now},tx,ct);return invasion;
    }
    public Task<BoatWorldSchedule> LoadBoatScheduleAsync(MapLeaseFence map,long cycleMs,CancellationToken ct=default)=>TransactionAsync(async(s,tx,now,token)=>
    {
        await LockSocialWorld(s,tx,map.Location.WorldId,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,map,true,token);var schedule=BoatScheduleRules.At(now,cycleMs);
        bool invasion=await BoatCycle(s,tx,map.Location.WorldId,map.Location.ChannelId,schedule.CycleId,cycleMs,now,token);await ValidateMapLease(s,tx,await NowAsync(s,tx,token),map,true,token);return new BoatWorldSchedule(map.Location.WorldId,map.Location.ChannelId,now,schedule,invasion);
    },ct);
    public Task<bool> TryStartBoatInvasionAsync(MapLeaseFence map,long cycleMs,CancellationToken ct=default)=>TransactionAsync(async(s,tx,now,token)=>
    {
        Require(map.Location.InstanceId==Guid.Empty&&map.Location.MapId is 200090010 or 200090000,"boat_invasion_location");
        await LockSocialWorld(s,tx,map.Location.WorldId,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,map,true,token);var schedule=BoatScheduleRules.At(now,cycleMs);
        bool invasion=await BoatCycle(s,tx,map.Location.WorldId,map.Location.ChannelId,schedule.CycleId,cycleMs,now,token);
        if(!invasion||!schedule.InvasionWindow)return false;
        var args=new{world=map.Location.WorldId,channel=map.Location.ChannelId,map=map.Location.MapId,cycle=schedule.CycleId,duration=cycleMs};
        if(await ScalarAsync(s,"SELECT COUNT(*) FROM WorldBoatInvasions WHERE WorldId=@world AND ChannelId=@channel AND MapId=@map AND CycleId=@cycle AND CycleMilliseconds=@duration",args,tx,token)>0)return false;
        await ExecuteAsync(s,"INSERT INTO WorldBoatInvasions(WorldId,ChannelId,MapId,CycleId,CycleMilliseconds,OwnerNodeId,MapOwnerEpoch,CreatedAt) VALUES(@world,@channel,@map,@cycle,@duration,@owner,@epoch,@now)",new{world=map.Location.WorldId,channel=map.Location.ChannelId,map=map.Location.MapId,cycle=schedule.CycleId,duration=cycleMs,owner=map.Owner.OwnerId,epoch=map.OwnerEpoch,now},tx,token);
        await ValidateMapLease(s,tx,await NowAsync(s,tx,token),map,true,token);
        var final=BoatScheduleRules.At(await NowAsync(s,tx,token),cycleMs);Require(final.CycleId==schedule.CycleId&&final.InvasionWindow,"boat_invasion_window_changed");return true;
    },ct);
    public Task<BoatPassenger?> LoadBoatPassengerAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);return TransactionAsync<BoatPassenger?>(async(s,tx,now,token)=>
        {await LockSocialWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);var row=await BoatRow(s,tx,owner.CharacterId,token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return row is null?null:BoatPassengerOf(row);},ct);
    }
    public Task<BoatExecution?> QueryBoatOperationAsync(Guid operation,CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(operation!=Guid.Empty,"boat_operation_invalid");return TransactionAsync<BoatExecution?>(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);var known=await BoatReceiptOf(s,tx,operation,owner.CharacterId,null,token);
            if(known is not null)Require(known.Source.WorldId==location.WorldId&&known.Source.ChannelId==location.ChannelId,"boat_query_channel");
            var result=known is null?null:await BoatResult(s,tx,known,true,token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return result;
        },ct);
    }
    public Task<BoatExecution> CommitBoatOperationAsync(BoatOperationCommand c,CancellationToken ct=default)
    {
        c=c with{Actor=c.Actor with{Owner=Normalize(c.Actor.Owner)}};BoatRoute(c.Route,c.CycleMilliseconds);BoatCapture(c.MapOwner,c.Actor);Require(c.OperationId!=Guid.Empty&&c.Action is 6 or 7,"boat_operation_invalid");
        string hash=CombatHash(new{c.OperationId,character=c.Actor.Owner.CharacterId,c.Route,c.Action,c.NpcId,c.CycleMilliseconds});
        return TransactionAsync(async(s,tx,now,token)=>
        {
            string cid=c.Actor.Owner.CharacterId;await LockSocialWorld(s,tx,c.Actor.Location.WorldId,token);await LockCombatOwner(s,tx,now,c.Actor.Owner,c.Actor.Location,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,c.MapOwner,true,token);
            var known=await BoatReceiptOf(s,tx,c.OperationId,cid,hash,token);if(known is not null){var replay=await BoatResult(s,tx,known,true,token);await BoatEnd(s,tx,c.MapOwner,c.Actor.Owner,c.Actor.Location,token);return replay;}
            var a=await BoatAssets(s,tx,c.Actor,now,token);var previous=await BoatRow(s,tx,cid,token);Require(previous is null||previous.Text("Status")=="Arrived","boat_passenger_active");
            var inventory=a.Inventory;BoatPassenger? passenger=null;int destination=0;string code;
            if(c.Action==6)
            {
                Require(c.NpcId==c.Route.TicketNpcId&&c.Actor.Location.MapId==c.Route.TicketMapId,"boat_ticket_npc");Require(a.BaseState.Mesos>=c.Route.TicketPrice,"boat_mesos_missing");
                var random=new StableInventoryRandom(c.OperationId,"boat-ticket");inventory=Items.PlanGrant(inventory,c.Route.TicketId,1,random.NewId,random.Next,now).Snapshot;
                await ExecuteAsync(s,"UPDATE Characters SET Mesos=Mesos-@price WHERE CharacterId=@cid AND Mesos>=@price",new{cid,price=c.Route.TicketPrice},tx,token);code="TicketPurchased";
            }
            else
            {
                Require(c.NpcId==c.Route.BoardingNpcId&&c.Actor.Location.MapId==c.Route.StationMapId,"boat_boarding_npc");var schedule=BoatScheduleRules.At(now,c.CycleMilliseconds);Require(schedule.Boarding,"boat_boarding_closed");
                Require(inventory.Items.Where(i=>i.ItemId==c.Route.TicketId&&i.Slot>0&&(i.ExpiresAt==0||i.ExpiresAt>now)).Sum(i=>(long)i.Quantity)>=1,"boat_ticket_missing");
                inventory=RemoveEventItems(inventory,c.Route.TicketId,1,now);passenger=new(c.OperationId,cid,c.Actor.Location.WorldId,c.Actor.Location.ChannelId,c.Route.Id,schedule.CycleId+1,schedule.NextDeparture,checked(schedule.NextDeparture+c.CycleMilliseconds),"Boarded",previous is null?1:checked(previous.Long("Revision")+1));
                await BoatCycle(s,tx,passenger.WorldId,passenger.ChannelId,passenger.DepartureCycle,c.CycleMilliseconds,now,token);
                if(previous is not null)await ExecuteAsync(s,"DELETE FROM BoatPassengers WHERE CharacterId=@cid",new{cid},tx,token);
                await ExecuteAsync(s,"INSERT INTO BoatPassengers(CharacterId,BoardOperationId,WorldId,ChannelId,RouteId,RouteJson,CycleMilliseconds,DepartureCycle,DepartureAt,ArrivalAt,Status,Revision,UpdatedAt) VALUES(@cid,@op,@world,@channel,@route,@json,@duration,@cycle,@departure,@arrival,'Boarded',@revision,@now)",new{cid,op=c.OperationId.ToString("N"),world=passenger.WorldId,channel=passenger.ChannelId,route=c.Route.Id,json=JsonSerializer.Serialize(c.Route),duration=c.CycleMilliseconds,cycle=passenger.DepartureCycle,departure=passenger.DepartureAt,arrival=passenger.ArrivalAt,revision=passenger.Revision,now},tx,token);
                destination=c.Route.DepartureMapId;code="BoatBoarded";
            }
            await WriteInventory(s,tx,cid,inventory with{Revision=checked(a.Inventory.Revision+1)},token);await WriteVitals(s,tx,cid,c.Actor.CurrentVitals,token);
            if(destination!=0)await BoatCharacterMap(s,tx,cid,destination,token);var receipt=new BoatReceipt(c.OperationId,cid,c.Actor.Location,c.Route.Id,c.Action,code,destination,passenger);
            await StoreBoatReceipt(s,tx,receipt,hash,now,token);await BoatEnd(s,tx,c.MapOwner,c.Actor.Owner,c.Actor.Location,token);return await BoatResult(s,tx,receipt,false,token);
        },ct);
    }
    private static async Task BoatCharacterMap(DbSession s,DbTransaction tx,string cid,int map,CancellationToken ct)
    {
        await RememberMapChange(s,tx,cid,map,ct);
        await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=0,Y=300,FixedX=NULL,FixedY=NULL,Revision=Revision+1 WHERE CharacterId=@cid",new{cid,map},tx,ct);
    }
    public Task<BoatExecution> AdvanceBoatAsync(BoatAdvanceCommand c,CancellationToken ct=default)
    {
        c=c with{Actor=c.Actor with{Owner=Normalize(c.Actor.Owner)}};BoatRoute(c.Route,c.CycleMilliseconds);BoatCapture(c.MapOwner,c.Actor);Require(c.OperationId!=Guid.Empty&&c.BoardingOperationId!=Guid.Empty&&c.ExpectedRevision>0,"boat_operation_invalid");
        string hash=CombatHash(new{c.OperationId,character=c.Actor.Owner.CharacterId,c.Route,c.BoardingOperationId,c.ExpectedRevision,c.CycleMilliseconds});
        return TransactionAsync(async(s,tx,now,token)=>
        {
            string cid=c.Actor.Owner.CharacterId;await LockSocialWorld(s,tx,c.Actor.Location.WorldId,token);await LockCombatOwner(s,tx,now,c.Actor.Owner,c.Actor.Location,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,c.MapOwner,true,token);
            var known=await BoatReceiptOf(s,tx,c.OperationId,cid,hash,token);if(known is not null){var replay=await BoatResult(s,tx,known,true,token);await BoatEnd(s,tx,c.MapOwner,c.Actor.Owner,c.Actor.Location,token);return replay;}
            var row=await BoatRow(s,tx,cid,token);Require(row is not null,"boat_passenger_missing");var p=BoatPassengerOf(row!);
            Require(p.BoardingOperationId==c.BoardingOperationId&&p.Revision==c.ExpectedRevision&&p.WorldId==c.Actor.Location.WorldId&&p.ChannelId==c.Actor.Location.ChannelId&&row!.Text("RouteJson")==JsonSerializer.Serialize(c.Route)&&row.Long("CycleMilliseconds")==c.CycleMilliseconds,"boat_passenger_changed");
            Require(p.Status!="Arrived"&&BoatMap(c.Route,c.Actor.Location.MapId),"boat_location_invalid");_=await BoatAssets(s,tx,c.Actor,now,token,false);
            bool arrival=now>=p.ArrivalAt;Require(arrival||p.Status=="Boarded"&&now>=p.DepartureAt,"boat_not_due");int action=arrival?9:8,destination=arrival?c.Route.ArrivalMapId:c.Route.FlightMapId;var next=p with{Status=arrival?"Arrived":"Flying",Revision=checked(p.Revision+1)};
            Require(await ExecuteAsync(s,"UPDATE BoatPassengers SET Status=@status,Revision=@revision,UpdatedAt=@now WHERE CharacterId=@cid AND BoardOperationId=@boarding AND Revision=@previous",new{cid,boarding=p.BoardingOperationId.ToString("N"),status=next.Status,revision=next.Revision,now,previous=p.Revision},tx,token)==1,"boat_passenger_changed");
            await WriteVitals(s,tx,cid,c.Actor.CurrentVitals,token);await BoatCharacterMap(s,tx,cid,destination,token);var receipt=new BoatReceipt(c.OperationId,cid,c.Actor.Location,c.Route.Id,action,arrival?"BoatArrived":"BoatDeparted",destination,next);await StoreBoatReceipt(s,tx,receipt,hash,now,token);
            await BoatEnd(s,tx,c.MapOwner,c.Actor.Owner,c.Actor.Location,token);return await BoatResult(s,tx,receipt,false,token);
        },ct);
    }
    private static async Task PrepareNormalBoatAdmission(DbSession s,DbTransaction tx,long now,string cid,int world,int channel,CancellationToken ct)
    {
        var row=await BoatRow(s,tx,cid,ct);if(row is null||row.Text("Status")=="Arrived")return;var p=BoatPassengerOf(row);
        Require(p.WorldId==world&&p.ChannelId==channel,"boat_reentry_channel_mismatch");var route=JsonSerializer.Deserialize<BoatRouteDefinition>(row.Text("RouteJson"))??throw new PersistenceException("boat_route_invalid");
        int map=now>=p.ArrivalAt?route.ArrivalMapId:now>=p.DepartureAt?route.FlightMapId:route.DepartureMapId;string status=now>=p.ArrivalAt?"Arrived":now>=p.DepartureAt?"Flying":"Boarded";
        await RememberMapChange(s,tx,cid,map,ct);
        Require(await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=0,Y=300,FixedX=NULL,FixedY=NULL,Revision=Revision+1 WHERE CharacterId=@cid AND NOT EXISTS(SELECT 1 FROM CharacterLeases l WHERE l.CharacterId=@cid AND l.LeaseUntil>@now)",new{cid,map,now},tx,ct)==1,"character_active");
        if(status!=p.Status)Require(await ExecuteAsync(s,"UPDATE BoatPassengers SET Status=@status,Revision=Revision+1,UpdatedAt=@now WHERE CharacterId=@cid AND Revision=@revision",new{cid,status,now,revision=p.Revision},tx,ct)==1,"boat_passenger_changed");
    }
}
