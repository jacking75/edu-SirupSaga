using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class Checks
{
    static void Check(bool value,string code){if(!value)throw new PersistenceException("sack_actual_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}
        return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        await using var p=new Player();await p.Create("sk");string cid=Guid.Parse(p.Character.CharacterId).ToString("N");
        await Sql(sessions,"UPDATE Characters SET MapId=180000000,X=0,Y=300,Strength=2000,Dexterity=200,Hp=10000,MaxHp=10000 WHERE CharacterId=@cid",new{cid});
        var bag=content.Items.CreateItem(2100000,4,Guid.NewGuid(),_=>0) with{Slot=1};
        await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@item,2,1,4,0,0,0,0,@stats)",new{id=bag.InstanceId.ToString("N"),cid,item=bag.ItemId,stats=JsonSerializer.Serialize(bag.Stats)});
        await p.Join(content,1);await p.RequestAssets();
        var intent=new InventoryIntent{OperationId=Guid.NewGuid(),ExpectedRevision=p.Inventory.Revision,Action=3,InstanceId=bag.InstanceId};
        InventoryUse Use()=>new(){Intent=intent,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch};
        await p.Send(PacketId.InventoryUse,Use());var accepted=await p.Wait<InventoryResult>(v=>v.OperationId==intent.OperationId&&v.Code!="Pending");Check(accepted.Accepted,"use_"+accepted.Code);
        await p.Wait<InventoryDelta>(v=>v.OperationId==intent.OperationId&&v.Upserts.Any(item=>item.InstanceId==bag.InstanceId&&item.Quantity==3));
        var actor=(await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:100100")).Actor;
        Check(actor.Hp==content.Combat.Mob(100100).MaxHp,"native_hp");
        var receipt=(await repo.QueryInventoryAsync(new(new(intent.OperationId,intent.ExpectedRevision,InventoryAction.Use,bag.InstanceId,0,0,Guid.Empty,0),
            await Owner(),new(1,1,p.Map.MapId,Guid.Empty)))).Receipt!;
        Check(receipt.Sack is not null&&receipt.Sack.Seeds.Any(seed=>seed.TemplateId==100100),"receipt_seeds");
        long spawned=p.Seen.OfType<ActorSpawn>().Count(v=>v.Actor.ContentId.StartsWith("mob:",StringComparison.Ordinal));
        await p.Send(PacketId.InventoryUse,Use());Check((await p.Wait<InventoryResult>(v=>v.OperationId==intent.OperationId&&v.Code!="Pending")).Accepted,"replay");
        await p.Send(PacketId.InventoryQuery,new InventoryQuery{Intent=intent,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch});
        await p.Wait<InventoryFull>(v=>v.OperationId==intent.OperationId&&v.Items.Any(item=>item.InstanceId==bag.InstanceId&&item.Quantity==3));
        await p.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId);
        Check(p.Seen.OfType<ActorSpawn>().Count(v=>v.Actor.ContentId.StartsWith("mob:",StringComparison.Ordinal))==spawned,"original_id_query_no_spawn");
        Console.WriteLine("S5 native InventoryUse/one consume/Frame0 actor/old mutation+query no spawn/barrier PASS");

        long tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
        var route=await repo.ResolveMapRouteAsync(new(1,1,p.Map.MapId,Guid.Empty));
        Check(route.Node.Identity.NodeId=="node-a","fixture_map_owner");
        using var placed=await services.SignedAt<JsonDocument>(6503,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=p.Map.OwnerEpoch,mapId=p.Map.MapId,x=actor.X-50,y=actor.Y,instanceId=Guid.Empty});
        await p.Wait<MoveAck>(v=>v.ServerTick>tick&&Math.Abs(v.State.X/256-(actor.X-50))<3);
        long sequence=0;AttackUse? killed=null;AttackResult? result=null;
        for(int attempt=0;attempt<20;attempt++)
        {
            var attack=new AttackUse{AttackId=Guid.NewGuid(),AttackSequence=++sequence,TargetSlot=actor.Slot,TargetGeneration=actor.Generation,Direction=1,Kind=0,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch};
            await p.Send(PacketId.AttackUse,attack);var hit=await p.Wait<AttackResult>(v=>v.AttackId==attack.AttackId);
            if(hit.Killed){killed=attack;result=hit;break;}
            Check(hit.Accepted||hit.Code is "Cooldown" or "AssetBusy","attack_"+hit.Code);await p.Wait<MoveAck>(v=>v.ServerTick>=hit.ServerTick+content.Combat.Policy.AttackCooldownTicks);
        }
        Check(result is not null,"kill_not_converged");var reward=await p.Wait<CombatFull>(v=>v.OperationId==result!.KillRewardId);
        Check(await Sql(sessions,"SELECT COUNT(*) FROM SackMobSeeds WHERE OperationId=@id AND TemplateId=100100 AND Status='Killed'",new{id=intent.OperationId.ToString("N")},true)==1,"seed_killed");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE KillRewardId=@id",new{id=result!.KillRewardId.ToString("N")},true)==1,"normal_reward_once");
        Check(reward.Stats.Exp==content.Combat.Mob(100100).Exp,"native_exp_once");
        long dropCount=await Sql(sessions,"SELECT COUNT(*) FROM CombatDrops WHERE KillRewardId=@id",new{id=result!.KillRewardId.ToString("N")},true);
        await p.Send(PacketId.AttackUse,killed!);Check((await p.Wait<AttackResult>(v=>v.AttackId==killed!.AttackId)).TargetHp==0,"attack_replay");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM CombatDrops WHERE KillRewardId=@id",new{id=result!.KillRewardId.ToString("N")},true)==dropCount,"kill_replay_no_additional_drop");
        var mesos=reward.Drops.FirstOrDefault(v=>v.IsMesos);Check(mesos is not null,"original_snail_meso_drop");
        tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
        using var pickupPosition=await services.SignedAt<JsonDocument>(6503,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=p.Map.OwnerEpoch,mapId=p.Map.MapId,x=mesos!.X,y=mesos.Y,instanceId=Guid.Empty});
        await p.Wait<MoveAck>(v=>v.ServerTick>tick&&Math.Abs(v.State.X/256-mesos!.X)<3);
        var pickup=new DropPickup{OperationId=Guid.NewGuid(),DropId=mesos!.DropId,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
        await p.Send(PacketId.DropPickup,pickup);Check((await p.Wait<PickupResult>(v=>v.OperationId==pickup.OperationId&&v.Status!="Pending")).Accepted,"native_pickup");
        var picked=await p.Wait<CombatFull>(v=>v.OperationId==pickup.OperationId);Check(picked.Stats.Mesos==reward.Stats.Mesos+mesos.Quantity,"native_pickup_exact_mesos");
        await p.Send(PacketId.DropPickup,pickup);Check((await p.Wait<PickupResult>(v=>v.OperationId==pickup.OperationId&&v.Status!="Pending")).Accepted,"pickup_replay");
        Check((await repo.LoadAssetCharacterAsync(p.Character.CharacterId)).BaseState.Mesos==picked.Stats.Mesos,"pickup_replay_no_extra_mesos");
        Console.WriteLine("S5 native sack-mob original drop/CombatDrops/old kill duplicate0/actual Pickup/old pickup credit0 PASS");
        if(Environment.GetEnvironmentVariable("SackRuntimeRecovery")=="1")await Recovery(repo,sessions,content,services,p,bag,receipt.Sack!.Seeds.Single(v=>v.TemplateId==100100));
        await p.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await p.Wait<LeaveResult>()).Saved,"saved_leave");
        var saved=await repo.LoadAssetCharacterAsync(p.Character.CharacterId);Check(saved.Inventory.Items.Single(v=>v.InstanceId==bag.InstanceId).Quantity==(Environment.GetEnvironmentVariable("SackRuntimeRecovery")=="1"?2:3)&&saved.BaseState.Exp==reward.Stats.Exp&&saved.BaseState.Mesos==picked.Stats.Mesos,"sql_durable_consume_exp_mesos");
        Check(await Sql(sessions,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0,"counters_release");
        Console.WriteLine("S5 native normal Attack/seed Kill CAS/CombatKills+EXP once/old attack replay/SavedLeave PASS");

        async Task<CombatOwner> Owner()
        {
            var current=await repo.ResolveAdmissionRouteAsync(p.Auth.AdmissionId.ToString());
            return new(p.Character.CharacterId,p.Auth.AdmissionId.ToString(),current.Node.Identity.OwnerId,p.Map.OwnerEpoch);
        }
    }
}
