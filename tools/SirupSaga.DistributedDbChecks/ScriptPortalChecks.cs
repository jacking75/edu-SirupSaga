using System.Security.Cryptography;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class ScriptPortalChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory db,ContentCatalog content)
    {
        Checks.Ensure(ScriptPortalRules.InRange(100,400,0,300)&&!ScriptPortalRules.InRange(101,300,0,300)&&!ScriptPortalRules.InRange(0,401,0,300),"script_distance_100_inclusive");
        var accounts=new Dictionary<string,string>();
        async Task<CombatOwner> Local(int map,int level)
        {
            string name="sp"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);_=await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string cid=Guid.Parse(character.CharacterId).ToString("N");
            accounts[character.CharacterId]=account.AccountId;
            await Checks.Sql(db,"UPDATE Characters SET MapId=@map,X=0,Y=300,Hp=42,MaxHp=200,Mp=17,MaxMp=100,Mesos=4321,Level=@level WHERE CharacterId=@cid",new{cid,map,level});
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var active=await repo.ActivateAndLoadAsync(ticket.AdmissionId,"portal-check");return new(character.CharacterId,ticket.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch);
        }
        async Task<LocalPortalCommand> Work(CombatOwner owner,string portal,int target,bool script=true)
        {
            var asset=await repo.LoadAssetCharacterAsync(owner.CharacterId);
            return new(Guid.NewGuid(),owner,new(1,1,asset.BaseState.MapId,Guid.Empty),portal,asset.BaseState.MapId,asset.BaseState,asset.Inventory.Revision,target,0,300,script?new(portal,0,300):null);
        }
        async Task Release(CombatOwner owner)
        {var asset=await repo.LoadAssetCharacterAsync(owner.CharacterId);await repo.SaveAndReleaseAsync(owner.CharacterId,owner.OwnerEpoch,asset.BaseState,Guid.NewGuid().ToString("D"));}
        var local=await Local(100000000,9);string localId=Guid.Parse(local.CharacterId).ToString("N");
        var denied=await Work(local,"market00",910000000);
        await Checks.Reject(()=>repo.ExecuteLocalPortalAsync(denied),"script_portal_level_required");
        Checks.Ensure(await Checks.Sql(db,"SELECT COUNT(*) FROM LocalPortalOperations WHERE CharacterId=@cid",new{cid=localId},true)==0,"level_rejection_no_receipt");
        await Checks.Sql(db,"UPDATE Characters SET Level=10,StatsRevision=StatsRevision+1 WHERE CharacterId=@cid",new{cid=localId});
        var entry=await Work(local,"market00",910000000);
        await Checks.Reject(()=>repo.ExecuteLocalPortalAsync(entry with{Checkpoint=entry.Checkpoint with{X=101}}),"script_portal_too_far");
        entry=entry with{Checkpoint=entry.Checkpoint with{X=100,Y=400}};
        var admissions=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteLocalPortalAsync(entry)));
        Checks.Ensure(admissions.Count(r=>!r.Receipt.Replayed)==1&&admissions.All(r=>r.Character.BaseState is{MapId:910000000,Hp:42,Mp:17,Mesos:4321}),"fm_once_assets_preserved");
        var room=await Work(local,"fm-room",910000001,false);await repo.ExecuteLocalPortalAsync(room);
        Checks.Ensure(await Checks.Sql(db,"SELECT MapId FROM CharacterPreviousMaps WHERE CharacterId=@cid",new{cid=localId},true)==100000000,"fm_rooms_preserve_previous_non_fm");
        var leave=await Work(local,"out00",100000000);await repo.ExecuteLocalPortalAsync(leave);
        var normal=await Work(local,"east",100000001,false);await repo.ExecuteLocalPortalAsync(normal);
        var enterAgain=await Work(local,"market00",910000000);await repo.ExecuteLocalPortalAsync(enterAgain);
        var resolved=await repo.ResolveScriptPortalAsync(local,new(1,1,910000000,Guid.Empty),new("out00",0,300),0,300);
        Checks.Ensure(resolved.MapId==100000001&&resolved.PortalId=="market00","fm_return_saved_previous_actual_map");
        var returnAgain=await Work(local,"out00",100000001);await repo.ExecuteLocalPortalAsync(returnAgain);
        var current=await repo.QueryLocalPortalAsync(entry with{Source=new(1,1,100000001,Guid.Empty)});
        Checks.Ensure(current is{Receipt.Replayed:true,Character.BaseState.MapId:100000001}&&current.Character.BaseState is{Hp:42,Mp:17,Mesos:4321},"original_query_current_no_rewarp");
        await Checks.Reject(()=>repo.QueryLocalPortalAsync(entry with{PortalId="east",Source=new(1,1,100000001,Guid.Empty)}),"PortalIntentConflict");
        await Release(local);
        await Checks.Reject(()=>repo.QueryLocalPortalAsync(entry with{Source=new(1,1,100000001,Guid.Empty)}),"lease_lost");

        // 실제 새 repository/admission에서 이전 맵을 다시 읽으며 과거 local receipt를 현재 owner에 조회한다.
        var restarted=new GameRepository(db,content.Items,content.Abilities);var accountId=accounts[local.CharacterId];
        var retryTicket=await restarted.IssueTicketAsync(accountId,1,local.CharacterId,1);await restarted.ConsumeTicketAsync(retryTicket.Ticket,1);
        var retryActive=await restarted.ActivateAndLoadAsync(retryTicket.AdmissionId,"portal-restart");
        var newOwner=new CombatOwner(local.CharacterId,retryTicket.AdmissionId,"portal-restart",retryActive.Lease.OwnerEpoch);
        var replay=await restarted.ExecuteLocalPortalAsync(entry with{Owner=newOwner,Source=new(1,1,100000001,Guid.Empty)});
        Checks.Ensure(replay.Receipt.Replayed&&replay.Character.BaseState.MapId==100000001,"new_owner_old_receipt_no_warp");
        await Release(newOwner);
        foreach(var condition in new[]{("in00",220080001,119,120),("ps00",280030000,49,50)})
        {
            var person=await Local(100000000,condition.Item3);string cid=Guid.Parse(person.CharacterId).ToString("N");
            var below=await Work(person,condition.Item1,condition.Item2);
            await Checks.Reject(()=>repo.ExecuteLocalPortalAsync(below),"script_portal_level_required");
            await Checks.Sql(db,"UPDATE Characters SET Level=@level,StatsRevision=StatsRevision+1 WHERE CharacterId=@cid",new{cid,level=condition.Item4});
            var attempt=await Work(person,condition.Item1,condition.Item2);
            var location=attempt.Source with{MapId=condition.Item2};
            var active=new WorldAdminMapState(location,1,"",true,"",[],[new("eventActive","true")]);
            await Checks.Sql(db,"INSERT INTO P14MapAdministration(WorldId,ChannelId,MapId,InstanceId,Revision,StateJson) VALUES(1,1,@map,@instance,1,@json)",new{map=condition.Item2,instance=Guid.Empty.ToString("N"),json=JsonSerializer.Serialize(active)});
            await Checks.Reject(()=>repo.ExecuteLocalPortalAsync(attempt),"script_portal_boss_active");
            await Checks.Sql(db,"DELETE FROM P14MapAdministration WHERE MapId=@map",new{map=condition.Item2});
            Checks.Ensure((await repo.ExecuteLocalPortalAsync(attempt)).Character.BaseState.MapId==condition.Item2,"boss_minimum_level_allowed");await Release(person);
        }

        var node=new NodeIdentity("script-node",Guid.NewGuid());var coordinatorNode=new NodeIdentity("script-coordinator",Guid.NewGuid());
        await repo.RegisterNodeAsync(new(node,"127.0.0.1",6201,"http://127.0.0.1:6202"));await repo.RegisterNodeAsync(new(coordinatorNode,"127.0.0.1",6203,"http://127.0.0.1:6204",false));
        var fence=(await repo.AcquireCoordinatorLeaseAsync(1,coordinatorNode)).Fence;
        var source=await repo.AcquireMapLeaseAsync(node,new(1,1,100000000,Guid.Empty));var destination=await repo.AcquireMapLeaseAsync(node,new(1,1,230040420,Guid.Empty));
        async Task<TransferPrepareCommand> Distributed()
        {
            var legacy=await Local(100000000,1);await Release(legacy);
            string account=accounts[legacy.CharacterId];
            var ticket=await repo.IssueTicketAsync(account,1,legacy.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var activated=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,source.Fence);
            var owner=new CombatOwner(legacy.CharacterId,ticket.AdmissionId,node.OwnerId,activated.Lease.OwnerEpoch);
            var assets=activated.Assets!;
            return new(Guid.NewGuid(),fence,owner,source.Fence,destination.Fence,assets.BaseState,assets.Inventory.Revision,0,300,1,1,new string('a',64),new("boss00",0,300));
        }
        var reserved=await Distributed();
        await repo.PrepareTransferAsync(reserved);
        // 기존12필드 normal 인계 hash와 default-null 신규 DTO의 재조회 호환성을 검증한다.
        await repo.CancelTransferAsync(new(reserved.TransferId,fence,node));
        var ordinary=reserved with{TransferId=Guid.NewGuid(),Script=null};await repo.PrepareTransferAsync(ordinary);
        var hashed=ordinary with{Coordinator=new(fence.WorldId,new("",Guid.Empty),0),Source=ordinary.Source with
            {CharacterId=Guid.Parse(ordinary.Source.CharacterId).ToString("N"),AdmissionId=Guid.Parse(ordinary.Source.AdmissionId).ToString("N")}};
        string expected=Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new{hashed.TransferId,hashed.Coordinator,hashed.Source,hashed.SourceMap,hashed.TargetMap,hashed.Checkpoint,hashed.InventoryRevision,hashed.TargetX,hashed.TargetY,hashed.SessionGeneration,hashed.BaselineId,hashed.ContentHash})));
        Checks.Ensure(await Checks.Sql(db,"SELECT COUNT(*) FROM CharacterTransfers WHERE TransferId=@id AND PayloadHash=@hash",new{id=ordinary.TransferId.ToString("N"),hash=expected},true)==1,"legacy_transfer_hash_preserved");
        await repo.CancelTransferAsync(new(ordinary.TransferId,fence,node));
        var reservations=new List<TransferPrepareCommand>();
        for(int index=0;index<10;index++)
        {
            await repo.RenewNodeAsync(node);await repo.RenewNodeAsync(coordinatorNode);await repo.RenewCoordinatorLeaseAsync(fence);await repo.RenewMapLeaseAsync(source.Fence);await repo.RenewMapLeaseAsync(destination.Fence);
            var command=await Distributed();reservations.Add(command);
        }
        // 두 동시 호출까지 포함해 world 잠금 아래 예약 정원을 초과하지 않아야 한다.
        var baseReservation=reserved with{TransferId=Guid.NewGuid()};await repo.RenewLeaseAsync(reserved.Source.CharacterId,node.OwnerId,reserved.Source.OwnerEpoch);
        await repo.PrepareTransferAsync(baseReservation);
        var admitted=await Task.WhenAll(reservations.Select(async command=>
        {
            try{await repo.PrepareTransferAsync(command);return true;}
            catch(PersistenceException error)when(error.Code=="script_portal_room_full"){return false;}
        }));
        Checks.Ensure(admitted.Count(value=>value)==9,"pianus_reserved_plus_new_cannot_exceed_ten");
        await repo.MarkTransferTargetReadyAsync(new(baseReservation.TransferId,fence,node));
        var unexpectedMember=await Local(230040420,1);
        await Checks.Reject(()=>repo.CommitTransferAsync(new(baseReservation.TransferId,fence,node)),"script_portal_room_full");
        Checks.Ensure((await repo.QueryTransferAsync(baseReservation.TransferId))?.State=="TargetReady","commit_rechecks_current_capacity_rollback");
        await Release(unexpectedMember);
        var committed=await repo.CommitTransferAsync(new(baseReservation.TransferId,fence,node));
        var arrived=await repo.LoadTransferredCharacterAsync(baseReservation.TransferId,node);await repo.ActivateTransferAsync(new(baseReservation.TransferId,fence,node));
        Checks.Ensure(committed.TargetOwnerEpoch==reserved.Source.OwnerEpoch+1&&arrived.Activation.Assets!.BaseState is{Hp:42,Mp:17,Mesos:4321,MapId:230040420},"script_commit_route_owner_assets_preserved");
        foreach(var command in reservations)
            if(await repo.QueryTransferAsync(command.TransferId) is{} receipt)await repo.CancelTransferAsync(new(receipt.TransferId,fence,node));

        // 활성 전투와 portal-enabled는 Prepare 이후에도 바뀔 수 있으므로 Commit의 같은 TX에서 재검사한다.
        var pap=await repo.AcquireMapLeaseAsync(node,new(1,1,220080001,Guid.Empty));
        var actor=await Distributed();string actorId=Guid.Parse(actor.Source.CharacterId).ToString("N");
        await Checks.Sql(db,"UPDATE Characters SET Level=120,StatsRevision=StatsRevision+1 WHERE CharacterId=@cid",new{cid=actorId});
        var updated=await repo.LoadAssetCharacterAsync(actor.Source.CharacterId);
        actor=actor with{TargetMap=pap.Fence,Script=new("in00",0,300),Checkpoint=updated.BaseState};await repo.PrepareTransferAsync(actor);
        await repo.MarkTransferTargetReadyAsync(new(actor.TransferId,fence,node));
        var bossActive=new WorldAdminMapState(pap.Location,1,"",true,"",[],[new("eventActive","true")]);
        await Checks.Sql(db,"INSERT INTO P14MapAdministration(WorldId,ChannelId,MapId,InstanceId,Revision,StateJson) VALUES(1,1,@map,@instance,1,@json)",new{map=pap.Location.MapId,instance=Guid.Empty.ToString("N"),json=JsonSerializer.Serialize(bossActive)});
        await Checks.Reject(()=>repo.CommitTransferAsync(new(actor.TransferId,fence,node)),"script_portal_boss_active");
        Checks.Ensure((await repo.QueryTransferAsync(actor.TransferId))?.State=="TargetReady","commit_rechecks_boss_active_rollback");
        await Checks.Sql(db,"DELETE FROM P14MapAdministration WHERE MapId=@map",new{map=pap.Location.MapId});
        var disabled=new WorldAdminMapState(source.Location,1,"",true,"",[new("in00",false)],[]);
        await Checks.Sql(db,"INSERT INTO P14MapAdministration(WorldId,ChannelId,MapId,InstanceId,Revision,StateJson) VALUES(1,1,@map,@instance,1,@json)",new{map=source.Location.MapId,instance=Guid.Empty.ToString("N"),json=JsonSerializer.Serialize(disabled)});
        await Checks.Reject(()=>repo.CommitTransferAsync(new(actor.TransferId,fence,node)),"portal_disabled");
        await repo.CancelTransferAsync(new(actor.TransferId,fence,node));
        Console.WriteLine("Script portal SQL PASS: 거리100·FM레벨/이전맵·중복/현재조회·새owner복구·Pap/Zakum레벨/active·Pianus 예약정원·legacy transfer hash");
    }
}
