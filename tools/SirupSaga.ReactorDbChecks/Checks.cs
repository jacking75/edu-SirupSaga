using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    static void Check(bool okay,string code){if(!okay)throw new PersistenceException("reactor_check_"+code);}
    static async Task Reject(Func<Task> action,string code){try{await action();}catch(PersistenceException e)when(e.Code==code){return;}catch(InventoryException e)when(e.Code==code){return;}throw new PersistenceException("reactor_expected_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}
        return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,AbilityRules abilities)
    {
        var node=new NodeIdentity("reactor-node",Guid.NewGuid());await repo.RegisterNodeAsync(new(node,"127.0.0.1",6801,"http://127.0.0.1:6802"));
        var map=await repo.AcquireMapLeaseAsync(node,new(1,1,103000000,Guid.Empty));var owners=new List<CombatOwner>();var accounts=new List<string>();
        for(int i=0;i<2;i++)
        {
            string name="rx"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());await Sql(sessions,"UPDATE Characters SET MapId=103000000,Hp=50,Mp=20,Mesos=500 WHERE CharacterId=@id",new{id=character.CharacterId.Replace("-","")});
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);var active=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,map.Fence);
            owners.Add(new(character.CharacterId,ticket.AdmissionId,node.OwnerId,active.Lease.OwnerEpoch));accounts.Add(account.AccountId);
        }
        async Task<EventActor> Actor(int i=0){var a=await repo.LoadAssetCharacterAsync(owners[i].CharacterId);return new(owners[i],map.Location,a.BaseState.StatsRevision,a.Inventory.Revision,new(a.BaseState.Hp,a.BaseState.Mp));}
        var rules=new ReactorRules([new(100,96,1000,[new(0,1,true,2000000,1,[new(ReactorEffectKind.Drop,2000000,2,0,0),new(ReactorEffectKind.Mesos,0,100,0,0),new(ReactorEffectKind.SpawnMob,9300012,1,100,300)])]),new(101,96,0,[new(0,1,true,0,0,[new(ReactorEffectKind.Mesos,0,300,0,0)])])]);
        ReactorState Initial(int template=100,int slot=1)=>new(Guid.Empty,1,slot,1,template,100,300,0,1,false,0);
        async Task<CombatDrop> InventoryDrop(int i=0,int x=100)
        {
            var a=await repo.LoadAssetCharacterAsync(owners[i].CharacterId);var item=items.CreateItem(2000000,1,Guid.NewGuid(),_=>0) with{Slot=1};
            await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,2000000,@category,1,1,0,0,0,0,@stats)",new{instance=item.InstanceId.ToString("N"),id=owners[i].CharacterId.Replace("-",""),category=item.Category,stats=JsonSerializer.Serialize(item.Stats)});
            await Sql(sessions,"UPDATE InventoryState SET Revision=Revision+1 WHERE CharacterId=@id",new{id=owners[i].CharacterId.Replace("-","")});a=await repo.LoadAssetCharacterAsync(owners[i].CharacterId);
            var result=await repo.ExecuteInventoryAsync(new(new(Guid.NewGuid(),a.Inventory.Revision,InventoryAction.DropItem,item.InstanceId,0,1,Guid.Empty,0),owners[i],map.Location,new(a.BaseState.Hp,a.BaseState.Mp),a.BaseState.StatsRevision,Guid.NewGuid(),x,300));Check(result.Accepted&&result.Drop is not null,"real_inventory_drop");return result.Drop!;
        }
        var drop=await InventoryDrop(1);var op=Guid.NewGuid();var init=Initial();
        WorldReactorCommand Command(Guid operation,EventActor actor,CombatDrop ground,string seed="seed")=>new(operation,map.Fence,actor,seed,init,new(operation,new(Guid.Empty,1,1,1,1),100,300,actor.CurrentVitals.Hp,ground.DropId,2000000,1));
        var command=Command(op,await Actor(),drop);
        await Reject(()=>repo.CommitWorldReactorAsync(command,rules),"reactor_drop_unavailable");Check(await Sql(sessions,"SELECT COUNT(*) FROM WorldReactors",scalar:true)==0,"foreign_reserved_drop_atomic");
        await Sql(sessions,"UPDATE InventoryWorldDrops SET OwnerUntil=0 WHERE DropId=@id",new{id=drop.DropId.ToString("N")});
        await Reject(()=>repo.CommitWorldReactorAsync(command with{Input=command.Input with{PlayerX=197}},rules),"reactor_out_of_range");
        var badRules=new ReactorRules([new(100,96,1000,[new(0,1,true,2000000,1,[new(ReactorEffectKind.Drop,9999999,1,0,0)])])]);
        await Reject(()=>repo.CommitWorldReactorAsync(command,badRules),"item_definition_missing");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM InventoryWorldDrops WHERE DropId=@id AND PickedBy IS NULL",new{id=drop.DropId.ToString("N")},true)==1&&await Sql(sessions,"SELECT COUNT(*) FROM ReactorOperations",scalar:true)==0,"effect_failure_preserves_drop_state_receipt");
        command=command with{Actor=(await Actor()) with{CurrentVitals=new(17,20)}};
        var result=await repo.CommitWorldReactorAsync(command,rules);Check(result.Receipt.State.Retired&&result.Drops.Length==2&&result.Character.BaseState.Hp==17,"atomic_drop_reward_and_current_vitals");
        Check(result.Drops.All(d=>d.KillRewardId==Guid.Empty&&d.OwnerUntil<d.ExpiresAt&&d.ExpiresAt-d.OwnerUntil==120000&&d.X==100&&d.Y==300),"ffa_ttl_coordinates_without_fake_kill");
        command=command with{Actor=await Actor()};
        await Reject(()=>repo.CommitWorldReactorAsync(command with{OperationId=Guid.NewGuid(),Input=command.Input with{OperationId=Guid.NewGuid()}},rules),"reactor_input_invalid");
        var conflict=Guid.NewGuid();await Reject(()=>repo.CommitWorldReactorAsync(command with{OperationId=conflict,Input=command.Input with{OperationId=conflict}},rules),"reactor_revision_changed");
        await Reject(()=>repo.CommitWorldReactorAsync(command with{Input=command.Input with{Quantity=2}},rules),"reactor_payload_conflict");
        var itemDrop=result.Drops.Single(d=>!d.IsMesos);var a1=await Actor(1);var pickup=new DropPickupCommand(Guid.NewGuid(),itemDrop.DropId,owners[1],map.Location,100,300,a1.CurrentVitals.Hp,a1.CurrentVitals.Mp,a1.ExpectedStatsRevision);
        var filler=items.CreateItem(2000001,1,Guid.NewGuid(),_=>0) with{Slot=1};string other=owners[1].CharacterId.Replace("-","");
        await Sql(sessions,"UPDATE InventoryState SET UseCapacity=1 WHERE CharacterId=@id",new{id=other});
        await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,2000001,@category,1,1,0,0,0,0,@stats)",new{instance=filler.InstanceId.ToString("N"),id=other,category=filler.Category,stats=JsonSerializer.Serialize(filler.Stats)});
        await Reject(()=>repo.PickupCombatDropAsync(pickup),"inventory_full");Check(await Sql(sessions,"SELECT COUNT(*) FROM ReactorWorldDrops WHERE DropId=@id AND PickedBy IS NULL",new{id=itemDrop.DropId.ToString("N")},true)==1,"full_inventory_pickup_atomic");
        await Sql(sessions,"DELETE FROM InventoryItems WHERE InstanceId=@id",new{id=filler.InstanceId.ToString("N")});await Sql(sessions,"UPDATE InventoryState SET UseCapacity=24 WHERE CharacterId=@id",new{id=other});
        await repo.PickupCombatDropAsync(pickup);Check((await repo.LoadAssetCharacterAsync(owners[1].CharacterId)).Inventory.Items.Any(i=>i.ItemId==2000000&&i.Quantity==2),"other_character_ffa_pickup_union");
        var query=await repo.QueryWorldReactorAsync(op,owners[0],map.Location);Check(query is not null&&query.Drops.Length==1&&query.Character.BaseState.Hp==17,"query_current_unpicked_assets");
        var replays=await Task.WhenAll(repo.CommitWorldReactorAsync(command with{Actor=await Actor()},rules),repo.CommitWorldReactorAsync(command with{Actor=await Actor()},rules));Check(replays.All(r=>r.Drops.Length==1)&&await Sql(sessions,"SELECT COUNT(*) FROM ReactorOperations",scalar:true)==1,"same_operation_concurrent_zero_effect");
        var mesos=result.Drops.Single(d=>d.IsMesos);var a0=await Actor();await repo.PickupCombatDropAsync(new(Guid.NewGuid(),mesos.DropId,owners[0],map.Location,100,300,a0.CurrentVitals.Hp,a0.CurrentVitals.Mp,a0.ExpectedStatsRevision));
        Check((await repo.QueryWorldReactorAsync(op,owners[0],map.Location))!.Character.BaseState.Mesos==600,"query_assets_after_pickup_no_restore");
        var retired=result.Receipt.State;var token=new ReactorRespawnToken(Guid.Empty,1,1,1,retired.RespawnAt);
        await Reject(()=>repo.RespawnWorldReactorAsync(new(map.Fence,"seed",token with{ActorGeneration=2}),rules),"reactor_respawn_changed");
        var due=retired with{RespawnAt=1};await Sql(sessions,"UPDATE WorldReactors SET StateJson=@json WHERE SeedId='seed'",new{json=JsonSerializer.Serialize(due)});
        var respawn=await repo.RespawnWorldReactorAsync(new(map.Fence,"seed",token with{Deadline=1}),rules);Check(respawn!.State.ActorGeneration==2&&respawn.State.Revision==3&&!respawn.State.Retired,"durable_respawn_generation");
        query=await repo.QueryWorldReactorAsync(op,owners[0],map.Location);Check(query!.Receipt.State.ActorGeneration==1&&query.Receipt.State.Revision==2&&query.Current!.State.ActorGeneration==2&&query.Current.State.Revision==3,"original_receipt_current_state_separate");
        var hitOp=Guid.NewGuid();var hitInitial=Initial(101,2);var hit=new WorldReactorCommand(hitOp,map.Fence,await Actor(),"hit",hitInitial,new(hitOp,new(Guid.Empty,1,2,1,1),100,300,17,Guid.Empty,0,0));
        var hitResult=await repo.CommitWorldReactorAsync(hit,rules);Check(hitResult.Receipt.State.Retired,"terminal_hit");
        string caster=owners[0].CharacterId.Replace("-","");
        await Sql(sessions,"UPDATE Characters SET Job=421,Level=80,Mp=200,MaxMp=200,StatsRevision=StatsRevision+1 WHERE CharacterId=@id",new{id=caster});
        await Sql(sessions,"UPDATE InventoryItems SET ItemId=1332000 WHERE CharacterId=@id AND Slot=-11",new{id=caster});
        await Sql(sessions,"INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,4211006,20)",new{id=caster});
        await Sql(sessions,"UPDATE CharacterAbilities SET SkillRevision=SkillRevision+1 WHERE CharacterId=@id",new{id=caster});
        var casterAssets=await repo.LoadAssetCharacterAsync(caster);var mesosDrop=hitResult.Drops.Single();
        var castIntent=new AbilityIntent(Guid.NewGuid(),AbilityAction.Cast,0,4211006,0,1,1,[new(1,1)],Guid.Empty,casterAssets.BaseState.StatsRevision,casterAssets.Inventory.Revision,casterAssets.Abilities!.SkillRevision,casterAssets.Abilities.EffectRevision);
        var cast=new AbilityOperationCommand(castIntent,owners[0],map.Location,1,1,new(casterAssets.BaseState.Hp,casterAssets.BaseState.Mp),Guid.NewGuid(),new string('a',64),abilities.Version,casterAssets.Inventory.Items.Single(i=>i.Slot==-11).InstanceId,MesoDrops:[mesosDrop.DropId],CurrentX:100,CurrentY:300);
        var explosion=await repo.ExecuteAbilityAsync(cast);Check(explosion.Accepted&&explosion.RuntimeEffect!.CapturedMesos==300,"actual_meso_explosion_reactor_drop_union");
        await repo.ExecuteAbilityAsync(cast);Check(await Sql(sessions,"SELECT COUNT(*) FROM ReactorWorldDrops WHERE DropId=@id AND ConsumedBy=@operation",new{id=mesosDrop.DropId.ToString("N"),operation=castIntent.OperationId.ToString("N")},true)==1,"explosion_replay_zero_consumption");
        Check((await repo.LoadCombatDropsAsync(map.Location)).All(d=>d.DropId!=mesosDrop.DropId),"exploded_reactor_drop_removed");
        Check(await repo.ResetEmptyWorldReactorsAsync(map.Fence)==null,"empty_reset_live_route_protection");
        var resetOp=Guid.NewGuid();var resetInitial=Initial(101,3);var resetWork=new WorldReactorCommand(resetOp,map.Fence,await Actor(),"reset",resetInitial,new(resetOp,new(Guid.Empty,1,3,1,1),100,300,17,Guid.Empty,0,0));
        await repo.CommitWorldReactorAsync(resetWork,rules);
        var coordinator=(await repo.AcquireCoordinatorLeaseAsync(1,node)).Fence;var destination=await repo.AcquireMapLeaseAsync(node,new(1,1,103000001,Guid.Empty));var latest=await repo.LoadAssetCharacterAsync(caster);
        var transfer=new TransferPrepareCommand(Guid.NewGuid(),coordinator,owners[0],map.Fence,destination.Fence,latest.BaseState,latest.Inventory.Revision,0,300,1,1,new string('a',64));await repo.PrepareTransferAsync(transfer);
        await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=0");Check(await repo.ResetEmptyWorldReactorsAsync(map.Fence)==null,"empty_reset_pending_transfer_protection");
        await repo.CancelTransferAsync(new(transfer.TransferId,coordinator,node));var reset=await repo.ResetEmptyWorldReactorsAsync(map.Fence);
        Check(reset is not null&&reset.Single(r=>r.SeedId=="reset").State is{State:0,ActorGeneration:2,Revision:3,Retired:false},"empty_reset_state_generation_without_effect");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM ReactorWorldDrops WHERE PickedBy IS NULL AND ExpiresAt>@now",new{now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()},true)==0&&await Sql(sessions,"SELECT COUNT(*) FROM ReactorOperations",scalar:true)==3,"empty_reset_expires_ground_drops_preserves_receipts");
        await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=@until",new{until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+15000});
        var terminalOp=Guid.NewGuid();var terminalInitial=Initial(101,4);var terminal=await repo.CommitWorldReactorAsync(new(terminalOp,map.Fence,await Actor(),"terminal",terminalInitial,new(terminalOp,new(Guid.Empty,1,4,1,1),100,300,17,Guid.Empty,0,0)),rules);
        var newNode=new NodeIdentity("reactor-node-new",Guid.NewGuid());await repo.RegisterNodeAsync(new(newNode,"127.0.0.1",6811,"http://127.0.0.1:6812"));
        await Sql(sessions,"UPDATE MapLeases SET LeaseUntil=0");await Sql(sessions,"UPDATE GameNodes SET HeartbeatUntil=0 WHERE NodeId='reactor-node'");
        var replacement=await repo.AcquireMapLeaseAsync(newNode,map.Location);
        await Reject(()=>repo.LoadWorldReactorsAsync(map.Fence),"node_lease_lost");var loaded=await repo.LoadWorldReactorsAsync(replacement.Fence);Check(loaded.Single(r=>r.SeedId=="terminal").State==terminal.Receipt.State,"terminal_survives_map_epoch_takeover");
        Check(await repo.ResetEmptyWorldReactorsAsync(map.Fence)==null,"empty_reset_old_map_fence_no_effect");
        await Reject(()=>repo.QueryWorldReactorAsync(hitOp,owners[0],map.Location),"node_lease_lost");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM CombatKills",scalar:true)==0,"no_fake_combat_kill");
    }
}
