using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static EventCheckpoint EventOf(Row row)=>JsonSerializer.Deserialize<EventCheckpoint>(row.Text("CheckpointJson"))??throw new PersistenceException("event_checkpoint_invalid");
    private static async Task<EventCheckpoint> ReadEvent(DbSession s,DbTransaction? tx,Guid id,long generation,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM PartyEvents WHERE EventId=@id AND Generation=@generation",new{id=id.ToString("N"),generation},tx,ct);
        Require(rows.Count==1,"event_not_found");var checkpoint=EventOf(rows[0]);Require(checkpoint.State.Revision==rows[0].Long("Revision"),"event_checkpoint_revision_invalid");return checkpoint;
    }
    public async Task<EventCheckpoint?> LoadEventAsync(Guid eventId,long generation,CancellationToken ct=default)
    {
        await using var s=await sessions.OpenAsync(ct);var rows=await ReadAsync(s,"SELECT * FROM PartyEvents WHERE EventId=@id AND Generation=@generation",new{id=eventId.ToString("N"),generation},null,ct);return rows.Count==0?null:EventOf(rows[0]);
    }
    public async Task<EventReceipt?> FindEventOperationAsync(Guid operationId,CancellationToken ct=default)
    {
        await using var s=await sessions.OpenAsync(ct);var rows=await ReadAsync(s,"SELECT ResultJson FROM PartyEventOperations WHERE OperationId=@id",new{id=operationId.ToString("N")},null,ct);return rows.Count==0?null:JsonSerializer.Deserialize<EventReceipt>(rows[0].Text("ResultJson"));
    }
    public Task<EventExecution?> QueryEventOperationAsync(Guid operationId,CancellationToken ct=default)=>TransactionAsync<EventExecution?>(async(s,tx,now,token)=>
    {
        var rows=await ReadAsync(s,"SELECT ResultJson FROM PartyEventOperations WHERE OperationId=@id",new{id=operationId.ToString("N")},tx,token);if(rows.Count==0)return null;
        var receipt=JsonSerializer.Deserialize<EventReceipt>(rows[0].Text("ResultJson"))!;return await EventResult(s,tx,receipt,await ReadEvent(s,tx,receipt.EventId,receipt.Generation,token),token);
    },ct);
    public async Task<EventCheckpoint?> LoadCharacterEventAsync(Guid characterId,CancellationToken ct=default)
    {
        await using var s=await sessions.OpenAsync(ct);var rows=await ReadAsync(s,"SELECT e.* FROM PartyEventMembers m JOIN PartyEvents e ON e.EventId=m.EventId AND e.Generation=m.Generation WHERE m.CharacterId=@cid AND m.Status IN('Active','ExitPending') ORDER BY e.UpdatedAt DESC,e.Generation DESC LIMIT 1",new{cid=characterId.ToString("N")},null,ct);return rows.Count==0?null:EventOf(rows[0]);
    }
    public async Task<EventExitIntent?> LoadCharacterPendingEventExitAsync(Guid characterId,CancellationToken ct=default)
    {
        await using var s=await sessions.OpenAsync(ct);var rows=await ReadAsync(s,"SELECT * FROM PartyEventExits WHERE CharacterId=@cid AND Acknowledged=0 ORDER BY Generation DESC LIMIT 1",new{cid=characterId.ToString("N")},null,ct);
        if(rows.Count==0)return null;var r=rows[0];return new(Guid.Parse(r.Text("EventId")),r.Long("Generation"),characterId,r.Int("WorldId"),r.Int("ChannelId"),r.Int("MapId"),false);
    }
    private async Task<EventExecution> EventResult(DbSession s,DbTransaction tx,EventReceipt receipt,EventCheckpoint checkpoint,CancellationToken ct)
    {
        var members=await ReadAsync(s,"SELECT CharacterId FROM PartyEventMembers WHERE EventId=@id AND Generation=@generation ORDER BY CharacterId",new{id=receipt.EventId.ToString("N"),generation=receipt.Generation},tx,ct);
        var assets=new List<EventMemberAssets>();foreach(var row in members)assets.Add(new(Guid.Parse(row.Text("CharacterId")),await LoadAssets(s,tx,row.Text("CharacterId"),false,ct),await ReadNpcCharacter(s,tx,row.Text("CharacterId"),ct)));
        var exits=await ReadAsync(s,"SELECT * FROM PartyEventExits WHERE EventId=@id AND Generation=@generation ORDER BY CharacterId",new{id=receipt.EventId.ToString("N"),generation=receipt.Generation},tx,ct);
        var personal=await ReadAsync(s,"SELECT * FROM PartyEventPersonalRewards WHERE EventId=@id AND Generation=@generation ORDER BY CharacterId,Kind",new{id=receipt.EventId.ToString("N"),generation=receipt.Generation},tx,ct);
        return new(receipt,checkpoint,assets.ToArray(),exits.Select(r=>new EventExitIntent(receipt.EventId,receipt.Generation,Guid.Parse(r.Text("CharacterId")),r.Int("WorldId"),r.Int("ChannelId"),r.Int("MapId"),r.Int("Acknowledged")!=0)).ToArray(),personal.Select(r=>new EventPersonalRewardView(Guid.Parse(r.Text("CharacterId")),Enum.Parse<EventPersonalRewardKind>(r.Text("Kind")),r.Int("ItemId"),r.Int("Quantity"),r.Int("DestinationMapId"))).ToArray());
    }
    private Task<EventExecution> EventOperation(Guid operation,Guid eventId,long generation,CoordinatorFence coordinator,string action,object semantic,
        Func<DbSession,DbTransaction,long,CancellationToken,Task<(EventCheckpoint Checkpoint,string Code,Guid[] Rewarded)>> apply,CancellationToken ct)
    {
        Require(operation!=Guid.Empty&&eventId!=Guid.Empty&&generation>0,"event_operation_invalid");var hash=CombatHash(new{eventId,generation,action,semantic});
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,coordinator.WorldId,token);now=await NowAsync(s,tx,token);await ValidateCoordinator(s,tx,now,coordinator,token);
            var known=await ReadAsync(s,"SELECT * FROM PartyEventOperations WHERE OperationId=@id",new{id=operation.ToString("N")},tx,token);
            if(known.Count>0)
            {
                Require(known[0].Text("RequestHash")==hash,"event_payload_conflict");var receipt=JsonSerializer.Deserialize<EventReceipt>(known[0].Text("ResultJson"))!;
                return await EventResult(s,tx,receipt,await ReadEvent(s,tx,eventId,generation,token),token);
            }
            var result=await apply(s,tx,now,token);Require(result.Checkpoint.State.WorldId==coordinator.WorldId,"event_world_mismatch");
            var saved=new EventReceipt(operation,eventId,generation,action,result.Code,result.Checkpoint.State.Revision,result.Rewarded);
            now=await NowAsync(s,tx,token);await ValidateCoordinator(s,tx,now,coordinator,token);
            if(action=="BalrogComplete")Require(now<result.Checkpoint.State.Deadline,"event_expired");
            await ExecuteAsync(s,"INSERT INTO PartyEventOperations(OperationId,EventId,Generation,RequestHash,ResultJson,CreatedAt) VALUES(@operation,@id,@generation,@hash,@json,@now)",new{operation=operation.ToString("N"),id=eventId.ToString("N"),generation,hash,json=JsonSerializer.Serialize(saved),now},tx,token);
            return (await EventResult(s,tx,saved,result.Checkpoint,token)) with{Applied=true};
        },ct);
    }
    private static async Task WriteEvent(DbSession s,DbTransaction tx,EventCheckpoint before,EventCheckpoint after,long now,CancellationToken ct)
        =>Require(await ExecuteAsync(s,"UPDATE PartyEvents SET Revision=@revision,Status=@status,CheckpointJson=@json,UpdatedAt=@now WHERE EventId=@id AND Generation=@generation AND Revision=@previous",
            new{id=before.State.EventId.ToString("N"),generation=before.State.Generation,revision=after.State.Revision,status=after.Status,json=JsonSerializer.Serialize(after),now,previous=before.State.Revision},tx,ct)==1,"event_revision_conflict");
    private static async Task EventParty(DbSession s,DbTransaction tx,EventCheckpoint checkpoint,long revision,CancellationToken ct)
    {
        var social=await ReadSocialState(s,tx,checkpoint.State.WorldId,ct);var party=social.Parties.SingleOrDefault(p=>p.PartyId==checkpoint.PartyId);
        Require(social.Revision==revision&&party is not null&&party.LeaderCharacterId==checkpoint.State.LeaderId&&checkpoint.State.Members.All(id=>party.Members.Contains(id)),"event_party_revision_changed");
    }
    private static async Task EventFence(DbSession s,DbTransaction tx,long now,EventCheckpoint checkpoint,MapLeaseFence owner,PartyEventFence fence,CancellationToken ct,bool revision=true,bool deadline=true)
    {
        Require(fence.EventId==checkpoint.State.EventId&&fence.Generation==checkpoint.State.Generation,"event_generation_changed");
        Require(await ScalarAsync(s,"SELECT LatestGeneration FROM PartyEventSlots WHERE EventId=@id",new{id=fence.EventId.ToString("N")},tx,ct)==fence.Generation,"event_generation_changed");
        Require(!revision||fence.Revision==checkpoint.State.Revision,"event_revision_changed");
        Require(checkpoint.InstanceOwner==owner,"event_owner_changed");await ValidateMapLease(s,tx,now,owner,false,ct);
        Require(checkpoint.Status=="Active"&&!checkpoint.State.Finished,"event_closed");
        Require(!deadline||now<checkpoint.State.Deadline,"event_expired");
    }
    private async Task<Dictionary<Guid,AssetCharacterSnapshot>> EventActors(DbSession s,DbTransaction tx,long now,EventCheckpoint checkpoint,EventActor[] actors,CancellationToken ct,bool inside,bool revisions=true)
    {
        Require(actors.Length==checkpoint.State.Members.Length&&actors.Select(a=>Guid.Parse(a.Owner.CharacterId)).Distinct().Count()==actors.Length&&checkpoint.State.Members.All(id=>actors.Any(a=>Guid.Parse(a.Owner.CharacterId)==id)),"event_actor_set_changed");
        var result=new Dictionary<Guid,AssetCharacterSnapshot>();
        foreach(var actor in actors.OrderBy(a=>Id(a.Owner.CharacterId),StringComparer.Ordinal))
        {
            Require(actor.Location.WorldId==checkpoint.State.WorldId&&actor.Location.ChannelId==checkpoint.State.ChannelId&&(!inside||actor.Location.InstanceId==checkpoint.State.EventId),"event_actor_location");
            await LockCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,ct);var asset=await LoadAssets(s,tx,Id(actor.Owner.CharacterId),false,ct);
            Require(!revisions||asset.BaseState.StatsRevision==actor.ExpectedStatsRevision&&asset.Inventory.Revision==actor.ExpectedInventoryRevision,"event_asset_revision_changed");
            _=Effective(AbilityState(asset,actor.CurrentVitals));result.Add(Guid.Parse(actor.Owner.CharacterId),asset);
        }
        now=await NowAsync(s,tx,ct);foreach(var actor in actors)await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,ct);return result;
    }
    private static T EventRulesOf<T>(Func<T> compute)
    {try{return compute();}catch(InvalidDataException error){throw new PersistenceException(error.Message);}}
    public Task<EventExecution> StartEventAsync(EventStartCommand command,CancellationToken ct=default)=>EventOperation(command.OperationId,command.EventId,command.Generation,command.Coordinator,"Start",
        new{command.InstanceOwner,command.Kind,command.PartyId,command.PartyRevision,command.LeaderId,command.Members},async(s,tx,now,token)=>
    {
        Require(command.InstanceOwner.Location.InstanceId==command.EventId&&command.InstanceOwner.Location.MapId==EventRules.EntryMap(command.Kind),"event_instance_route_invalid");
        await ValidateAdminEventRecovery(s,tx,now,command,token);
        await ValidateMapLease(s,tx,now,command.InstanceOwner,false,token);
        if(command.Kind==PartyEventKind.ShadowLordEasy)
        {
            var active=await ReadAsync(s,"SELECT CheckpointJson FROM PartyEvents WHERE WorldId=@world AND ChannelId=@channel AND Status='Active'",
                new{world=command.InstanceOwner.Location.WorldId,channel=command.InstanceOwner.Location.ChannelId},tx,token);
            Require(!active.Any(row=>JsonSerializer.Deserialize<EventCheckpoint>(row.Text("CheckpointJson"))?.State.Kind==PartyEventKind.ShadowLordEasy),"event_instance_busy");
            Require(command.Members.All(actor=>actor.Location.MapId==BalrogEventRules.EntryMap),"event_entry_location");
        }
        var social=await ReadSocialState(s,tx,command.Coordinator.WorldId,token);var party=social.Parties.SingleOrDefault(p=>p.PartyId==command.PartyId);
        Require(social.Revision==command.PartyRevision&&party is not null&&party.LeaderCharacterId==command.LeaderId&&party.Members.Order().SequenceEqual(command.Members.Select(a=>Guid.Parse(a.Owner.CharacterId)).Order()),"event_party_revision_changed");
        var rows=await ReadAsync(s,"SELECT LatestGeneration FROM PartyEventSlots WHERE EventId=@id",new{id=command.EventId.ToString("N")},tx,token);
        if(rows.Count==0)
        {Require(command.Generation==1,"event_generation_changed");await ExecuteAsync(s,"INSERT INTO PartyEventSlots(EventId,LatestGeneration) VALUES(@id,1)",new{id=command.EventId.ToString("N")},tx,token);}
        else
        {
            Require(command.Generation==rows[0].Long("LatestGeneration")+1,"event_generation_changed");
            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM PartyEvents WHERE EventId=@id AND Status='Active'",new{id=command.EventId.ToString("N")},tx,token)==0&&await ScalarAsync(s,"SELECT COUNT(*) FROM PartyEventExits WHERE EventId=@id AND Acknowledged=0",new{id=command.EventId.ToString("N")},tx,token)==0,"event_slot_busy");
            await ExecuteAsync(s,"UPDATE PartyEventSlots SET LatestGeneration=@generation WHERE EventId=@id",new{id=command.EventId.ToString("N"),generation=command.Generation},tx,token);
        }
        var preliminary=new PartyEventState(command.EventId,command.Generation,command.Kind,command.InstanceOwner.Location.WorldId,command.InstanceOwner.Location.ChannelId,command.LeaderId,command.Members.Select(a=>Guid.Parse(a.Owner.CharacterId)).ToArray(),0,0,0,[],false,false);
        var shell=new EventCheckpoint(preliminary,command.PartyId,command.PartyRevision,command.InstanceOwner,"Active",[],[]);
        var assets=await EventActors(s,tx,now,shell,command.Members,token,false);
        foreach(var actor in command.Members)Require(await ScalarAsync(s,"SELECT COUNT(*) FROM PartyEventMembers WHERE CharacterId=@id AND Status IN('Active','ExitPending')",new{id=Id(actor.Owner.CharacterId)},tx,token)==0,"event_member_busy");
        var state=EventRulesOf(()=>EventRules.Start(command.EventId,command.Generation,command.Kind,command.LeaderId,command.Members.Select(a=>new PartyEventMember(Guid.Parse(a.Owner.CharacterId),assets[Guid.Parse(a.Owner.CharacterId)].BaseState.Level,a.Location.WorldId,a.Location.ChannelId,a.Location.MapId,a.Location.InstanceId)).ToArray(),now));
        var random=new StableInventoryRandom(command.OperationId,"event-puzzles");var patterns=new List<EventPattern>();
        foreach(var map in EventRules.Maps(command.Kind))
        {try{if(EventPuzzleRules.Requirement(command.Kind,map).Areas>0)patterns.Add(new(map,EventPuzzleRules.ChoosePattern(command.Kind,map,random.Next)));}catch(InvalidDataException error)when(error.Message=="event_stage_missing"){} }
        var checkpoint=shell with{State=state,Patterns=patterns.ToArray(),Questions=state.Kind==PartyEventKind.Alley
            ?state.Members.Where(id=>id!=state.LeaderId).Select(id=>new EventMemberQuestion(id,EventPuzzleRules.Question(random.Next))).ToArray()
            :Array.Empty<EventMemberQuestion>()};
        await ExecuteAsync(s,"INSERT INTO PartyEvents(EventId,Generation,WorldId,ChannelId,Revision,Status,CheckpointJson,UpdatedAt) VALUES(@id,@generation,@world,@channel,1,'Active',@json,@now)",new{id=state.EventId.ToString("N"),generation=state.Generation,world=state.WorldId,channel=state.ChannelId,json=JsonSerializer.Serialize(checkpoint),now},tx,token);
        await ExecuteAsync(s,"UPDATE WorldAdminEventStarts SET Status='Started',Code='Started',CompletedAt=@now WHERE EventId=@id AND Status='Pending'",new{id=state.EventId.ToString("N"),now},tx,token);
        foreach(var id in state.Members)await ExecuteAsync(s,"INSERT INTO PartyEventMembers(EventId,Generation,CharacterId,Status) VALUES(@id,@generation,@character,'Active')",new{id=state.EventId.ToString("N"),generation=state.Generation,character=id.ToString("N")},tx,token);
        now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,command.InstanceOwner,false,token);foreach(var actor in command.Members)await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);return(checkpoint,"Started",Array.Empty<Guid>());
    },ct);
    public Task<EventExecution> PortalEventAsync(EventPortalCommand command,CancellationToken ct=default)=>EventOperation(command.OperationId,command.Fence.EventId,command.Fence.Generation,command.Coordinator,"Portal",
        new{command.InstanceOwner,command.Fence,command.PartyRevision,command.CharacterId,command.SourceMap,command.TargetMap,command.Actors},async(s,tx,now,token)=>
    {
        var before=await ReadEvent(s,tx,command.Fence.EventId,command.Fence.Generation,token);await EventFence(s,tx,now,before,command.InstanceOwner,command.Fence,token);
        await EventParty(s,tx,before,command.PartyRevision,token);await EventActors(s,tx,now,before,command.Actors,token,true);
        Require(command.Actors.Any(a=>Guid.Parse(a.Owner.CharacterId)==command.CharacterId&&a.Location.MapId==command.SourceMap),"event_portal_source_changed");
        var state=EventRulesOf(()=>EventRules.Portal(before.State,command.Fence,command.CharacterId,command.SourceMap,command.TargetMap,now));var after=before with{State=state,PartyRevision=command.PartyRevision};
        await WriteEvent(s,tx,before,after,now,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,command.InstanceOwner,false,token);foreach(var actor in command.Actors)await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);return(after,"PortalAllowed",Array.Empty<Guid>());
    },ct);
    public Task<EventExecution> ClearEventStageAsync(EventStageCommand command,CombatRules rules,CancellationToken ct=default)=>EventOperation(command.OperationId,command.Fence.EventId,command.Fence.Generation,command.Coordinator,"ClearStage",
        new{command.InstanceOwner,command.Fence,command.PartyRevision,command.LeaderId,command.MapId,command.Actors,command.Occupants},async(s,tx,now,token)=>
    {
        var before=await ReadEvent(s,tx,command.Fence.EventId,command.Fence.Generation,token);bool cleared=before.State.ClearedMaps.Contains(command.MapId);
        await EventFence(s,tx,now,before,command.InstanceOwner,command.Fence,token,!cleared);await EventParty(s,tx,before,command.PartyRevision,token);
        Require(command.LeaderId==before.State.LeaderId,"event_leader_required");var assets=await EventActors(s,tx,now,before,command.Actors,token,true,!cleared);
        if(cleared)return(before,"StageAlreadyCleared",Array.Empty<Guid>());
        Require(command.Actors.Single(a=>Guid.Parse(a.Owner.CharacterId)==command.LeaderId).Location.MapId==command.MapId,"event_stage_location");
        Require(before.State.Kind!=PartyEventKind.ToyCastle || command.MapId!=LudiBoxRules.MapId,"event_box_stage_required");
        bool startLudiBonus=before.State.Kind==PartyEventKind.ToyCastle && command.MapId==922010900;
        if(startLudiBonus)Require(command.Actors.All(actor=>actor.Location.MapId==command.MapId),"event_puzzle_member_location");
        var requirement=EventRulesOf(()=>EventPuzzleRules.Requirement(before.State.Kind,command.MapId));
        if(requirement.Areas>0)
        {
            Require(command.Actors.All(a=>a.Location.MapId==command.MapId),"event_puzzle_member_location");
            Require(EventRulesOf(()=>EventPuzzleRules.Matches(requirement,before.Patterns.Single(p=>p.MapId==command.MapId).Answer,command.Occupants)),"event_puzzle_wrong");
        }
        if(requirement.Quantity>0)
        {
            var leader=assets[command.LeaderId];int consumed=before.State.Kind==PartyEventKind.Alley&&command.MapId==103000804?leader.Inventory.Items.Where(i=>i.ItemId==requirement.ItemId&&i.Slot>0&&(i.ExpiresAt==0||i.ExpiresAt>now)).Sum(i=>i.Quantity):requirement.Quantity;
            Require(consumed>=requirement.Quantity,"event_stage_items_missing");var inventory=RemoveEventItems(leader.Inventory,requirement.ItemId,consumed,now);
            await WriteInventory(s,tx,command.LeaderId.ToString("N"),inventory,token);assets[command.LeaderId]=leader with{Inventory=inventory};
        }
        var rewarded=new List<Guid>();
        foreach(var actor in command.Actors.OrderBy(a=>Id(a.Owner.CharacterId),StringComparer.Ordinal))
        {
            var id=Guid.Parse(actor.Owner.CharacterId);var asset=assets[id];var random=new StableInventoryRandom(command.OperationId,"event-exp:"+id.ToString("N"));
            bool paid=await ScalarAsync(s,"SELECT COUNT(*) FROM PartyEventRewards WHERE EventId=@eventId AND Generation=@generation AND MapId=@map AND CharacterId=@id",new{eventId=before.State.EventId.ToString("N"),generation=before.State.Generation,map=command.MapId,id=id.ToString("N")},tx,token)>0;
            var growth=AddExperience(asset,actor.CurrentVitals,rules,paid?0:requirement.ExpPerMember,()=>1+random.Next(3));
            await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp,MaxHp=@maxHp,MaxMp=@maxMp,Level=@level,Exp=@exp,Ap=@ap,Sp=@sp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@id",new{id=id.ToString("N"),hp=growth.Vitals.Hp,mp=growth.Vitals.Mp,maxHp=growth.BaseStats.MaxHp,maxMp=growth.BaseStats.MaxMp,level=growth.BaseStats.Level,exp=growth.BaseStats.Exp,ap=growth.BaseStats.Ap,sp=growth.BaseStats.Sp},tx,token);
            if(!paid){await ExecuteAsync(s,"INSERT INTO PartyEventRewards(EventId,Generation,MapId,CharacterId,OperationId,Experience,CreatedAt) VALUES(@eventId,@generation,@map,@id,@operation,@experience,@now)",new{eventId=before.State.EventId.ToString("N"),generation=before.State.Generation,map=command.MapId,id=id.ToString("N"),operation=command.OperationId.ToString("N"),experience=requirement.ExpPerMember,now},tx,token);rewarded.Add(id);}
        }
        var state=EventRulesOf(()=>EventRules.ClearStage(before.State,command.Fence,command.LeaderId,command.MapId,now));
        if(startLudiBonus)state=EventRulesOf(()=>EventRules.Portal(state,new(state.EventId,state.Generation,state.Revision),command.LeaderId,command.MapId,922011000,now));
        var after=before with{State=state,PartyRevision=command.PartyRevision};await WriteEvent(s,tx,before,after,now,token);
        now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,command.InstanceOwner,false,token);foreach(var actor in command.Actors)await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);return(after,"StageCleared",rewarded.ToArray());
    },ct);
    private InventorySnapshot RemoveEventItems(InventorySnapshot before,int itemId,int count,long now)
    {
        var matches=before.Items.Where(i=>i.ItemId==itemId&&i.Slot>0&&(i.ExpiresAt==0||i.ExpiresAt>now)).OrderBy(i=>i.Slot).ToArray();Require(matches.Sum(i=>i.Quantity)>=count,"event_stage_items_missing");var items=before.Items.ToList();int left=count;
        foreach(var item in matches){int take=Math.Min(left,item.Quantity);if(take==item.Quantity)items.Remove(item);else items[items.IndexOf(item)]=item with{Quantity=item.Quantity-take};left-=take;if(left==0)break;}
        var after=before with{Revision=checked(before.Revision+1),Items=items.ToArray()};Items.Validate(after);return after;
    }
    private async Task<EventCheckpoint> CloseEvent(DbSession s,DbTransaction tx,EventCheckpoint before,PartyEventTransition transition,string status,long now,EventActor[]? actors,CancellationToken ct,bool validateInstance=true)
    {
        foreach(var exit in transition.Exits.OrderBy(e=>e.CharacterId.ToString("N"),StringComparer.Ordinal))
        {
            var cid=exit.CharacterId.ToString("N");var capture=actors?.SingleOrDefault(a=>Guid.Parse(a.Owner.CharacterId)==exit.CharacterId);if(capture is null)Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@cid",new{cid},tx,ct)==1,"character_not_found");
            var asset=await LoadAssets(s,tx,cid,false,ct);var inventory=asset.Inventory with{Items=asset.Inventory.Items.Where(i=>!exit.RemoveItemIds.Contains(i.ItemId)).ToArray()};
            if(inventory.Items.Length!=asset.Inventory.Items.Length){inventory=inventory with{Revision=checked(inventory.Revision+1)};await WriteInventory(s,tx,cid,inventory,ct);}
            await WriteVitals(s,tx,cid,capture?.CurrentVitals??Vitals(asset.BaseState),ct);
            await ExecuteAsync(s,"UPDATE PartyEventMembers SET Status='ExitPending' WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid",new{id=before.State.EventId.ToString("N"),generation=before.State.Generation,cid},tx,ct);
            await ExecuteAsync(s,"INSERT INTO PartyEventExits(EventId,Generation,CharacterId,WorldId,ChannelId,MapId) VALUES(@id,@generation,@cid,@world,@channel,@map)",new{id=before.State.EventId.ToString("N"),generation=before.State.Generation,cid,world=exit.WorldId,channel=exit.ChannelId,map=exit.MapId},tx,ct);
        }
        var after=before with{State=transition.State,Status=transition.State.Finished?status:"Active"};await WriteEvent(s,tx,before,after,now,ct);
        if(transition.State.Finished)
            await ExecuteAsync(s,"UPDATE SackMobSeeds SET Status='Expired',Revision=Revision+1 WHERE WorldId=@world AND ChannelId=@channel AND InstanceId=@instance AND Status='Alive'",
                new{world=before.State.WorldId,channel=before.State.ChannelId,instance=before.State.EventId.ToString("N")},tx,ct);
        if(actors is not null){now=await NowAsync(s,tx,ct);if(validateInstance)await ValidateMapLease(s,tx,now,before.InstanceOwner,false,ct);foreach(var actor in actors)await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,ct);}return after;
    }
    public Task<EventExecution> LeaveEventAsync(EventLeaveCommand command,CancellationToken ct=default)=>EventOperation(command.OperationId,command.Fence.EventId,command.Fence.Generation,command.Coordinator,"Leave",
        command.BonusExit?(object)new{command.InstanceOwner,command.Fence,command.CharacterId,command.Actors,command.BonusExit}:new{command.InstanceOwner,command.Fence,command.CharacterId,command.Actors},async(s,tx,now,token)=>
    {
        var before=await ReadEvent(s,tx,command.Fence.EventId,command.Fence.Generation,token);await EventFence(s,tx,now,before,command.InstanceOwner,command.Fence,token,deadline:false);await EventActors(s,tx,now,before,command.Actors,token,true);
        if(command.BonusExit)Require(command.Actors.Single(actor=>Guid.Parse(actor.Owner.CharacterId)==command.CharacterId).Location.MapId==922011000,"event_bonus_map_required");
        var transition=EventRulesOf(()=>command.BonusExit?EventRules.LeaveBonus(before.State,command.Fence,command.CharacterId):EventRules.Leave(before.State,command.Fence,command.CharacterId));var after=await CloseEvent(s,tx,before,transition,"Closed",now,command.Actors,token);return(after,command.BonusExit?"BonusLeft":"MemberLeft",Array.Empty<Guid>());
    },ct);
    public Task<EventExecution> TimeoutEventAsync(EventTimeoutCommand command,CancellationToken ct=default)=>EventOperation(command.OperationId,command.Timer.EventId,command.Timer.Generation,command.Coordinator,"Timeout",
        new{command.InstanceOwner,command.Timer,command.Actors},async(s,tx,now,token)=>
    {
        var before=await ReadEvent(s,tx,command.Timer.EventId,command.Timer.Generation,token);await EventFence(s,tx,now,before,command.InstanceOwner,new(before.State.EventId,before.State.Generation,before.State.Revision),token,deadline:false);
        await EventActors(s,tx,now,before,command.Actors,token,true);var transition=EventRulesOf(()=>EventRules.Timeout(before.State,command.Timer,now));
        if(!transition.State.Finished)return(before,"TimerNotDue",Array.Empty<Guid>());var after=await CloseEvent(s,tx,before,transition,"TimedOut",now,command.Actors,token);return(after,"TimedOut",Array.Empty<Guid>());
    },ct);
    public Task<EventExecution> RecoverCloseEventAsync(EventCrashCloseCommand command,CancellationToken ct=default)=>EventOperation(command.OperationId,command.EventId,command.Generation,command.Coordinator,"CrashClose",
        new{command.EventId,command.Generation,command.CurrentActors},async(s,tx,now,token)=>
    {
        var before=await ReadEvent(s,tx,command.EventId,command.Generation,token);if(before.State.Finished)return(before,"AlreadyClosed",Array.Empty<Guid>());var owner=before.InstanceOwner;
        var nodes=await ScalarAsync(s,"SELECT COUNT(*) FROM GameNodes WHERE NodeId=@node AND Incarnation=@inc AND HeartbeatUntil>@now",new{node=owner.Owner.NodeId,inc=owner.Owner.Incarnation.ToString("N"),now},tx,token);
        var map=await ScalarAsync(s,"SELECT COUNT(*) FROM MapLeases WHERE "+MapWhere+" AND OwnerNodeId=@node AND OwnerIncarnation=@inc AND OwnerEpoch=@epoch AND LeaseUntil>@now",new{world=owner.Location.WorldId,channel=owner.Location.ChannelId,map=owner.Location.MapId,instance=owner.Location.InstanceId.ToString("N"),node=owner.Owner.NodeId,inc=owner.Owner.Incarnation.ToString("N"),epoch=owner.OwnerEpoch,now},tx,token);
        Require(nodes==0||map==0,"event_owner_still_live");
        var captures=command.CurrentActors??[];Require(captures.Select(a=>Id(a.Owner.CharacterId)).Distinct().Count()==captures.Length&&captures.All(a=>before.State.Members.Contains(Guid.Parse(a.Owner.CharacterId))&&a.Location.WorldId==before.State.WorldId&&a.Location.ChannelId==before.State.ChannelId),"event_actor_set_changed");
        foreach(var id in before.State.Members.OrderBy(id=>id.ToString("N"),StringComparer.Ordinal))
        {
            var capture=captures.SingleOrDefault(a=>Guid.Parse(a.Owner.CharacterId)==id);
            if(capture is null)Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@cid",new{cid=id.ToString("N")},tx,token)==1,"character_not_found");
            else
            {
                await LockCombatOwner(s,tx,now,Normalize(capture.Owner),capture.Location,token);var asset=await LoadAssets(s,tx,id.ToString("N"),false,token);
                Require(asset.BaseState.StatsRevision==capture.ExpectedStatsRevision&&asset.Inventory.Revision==capture.ExpectedInventoryRevision,"event_asset_revision_changed");_=Effective(AbilityState(asset,capture.CurrentVitals));
            }
        }
        var transition=EventRulesOf(()=>EventRules.Timeout(before.State,new(before.State.EventId,before.State.Generation,before.State.TimerToken),Math.Max(now,before.State.Deadline)));
        var after=await CloseEvent(s,tx,before,transition,"CrashedClosed",now,captures,token,false);return(after,"CrashedClosed",Array.Empty<Guid>());
    },ct);
    public Task<EventExecution> AcknowledgeEventExitAsync(EventExitAckCommand command,CancellationToken ct=default)=>EventOperation(command.OperationId,command.EventId,command.Generation,command.Coordinator,"ExitAck",
        new{command.EventId,command.Generation,command.Actor},async(s,tx,now,token)=>
    {
        var before=await ReadEvent(s,tx,command.EventId,command.Generation,token);var actor=command.Actor;var cid=Id(actor.Owner.CharacterId);
        var rows=await ReadAsync(s,"SELECT * FROM PartyEventExits WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid",new{id=command.EventId.ToString("N"),generation=command.Generation,cid},tx,token);Require(rows.Count==1,"event_exit_missing");var exit=rows[0];
        Require(actor.Location.InstanceId==Guid.Empty&&actor.Location.WorldId==exit.Int("WorldId")&&actor.Location.ChannelId==exit.Int("ChannelId")&&actor.Location.MapId==exit.Int("MapId"),"event_exit_route_mismatch");await LockCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);
        await ExecuteAsync(s,"UPDATE PartyEventExits SET Acknowledged=1 WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid",new{id=command.EventId.ToString("N"),generation=command.Generation,cid},tx,token);
        await ExecuteAsync(s,"UPDATE PartyEventMembers SET Status='Exited' WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid",new{id=command.EventId.ToString("N"),generation=command.Generation,cid},tx,token);return(before,"ExitAcknowledged",Array.Empty<Guid>());
    },ct);
}
