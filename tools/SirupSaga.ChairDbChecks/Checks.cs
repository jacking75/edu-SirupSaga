using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    static void Check(bool value,string name){if(!value)throw new PersistenceException("check_"+name);}
    static async Task Sql(IDbSessionFactory db,string text,object values)
    {
        await using var session=await db.OpenAsync(CancellationToken.None);
        await using var command=session.Connection.CreateCommand();command.CommandText=text;
        foreach(var property in values.GetType().GetProperties())
        {var parameter=command.CreateParameter();parameter.ParameterName="@"+property.Name;parameter.Value=property.GetValue(values)??DBNull.Value;command.Parameters.Add(parameter);}
        await command.ExecuteNonQueryAsync();
    }
    static async Task Reject(Func<Task> work,string code)
    {try{await work();}catch(PersistenceException error)when(error.Code==code){return;}throw new PersistenceException("expected_"+code);}
    public static async Task Run(GameRepository repo,IDbSessionFactory db,ItemRules items)
    {
        var location=new CombatLocation(1,1,100000000,Guid.Empty);
        string name="chair"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);_=await repo.LoginAsync(name,password);
        var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);
        var consumed=await repo.ConsumeTicketAsync(ticket.Ticket,1);
        var active=await repo.ActivateAndLoadAsync(consumed.AdmissionId,"chair-check");
        var owner=new CombatOwner(character.CharacterId,consumed.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch);
        string id=Guid.Parse(character.CharacterId).ToString("N");
        var item=items.CreateItem(3010001,1,Guid.NewGuid(),_=>0) with{Slot=1};
        await Sql(db,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,3010001,3,1,1,0,0,0,0,@stats)",
            new{instance=item.InstanceId.ToString("N"),id,stats=JsonSerializer.Serialize(item.Stats)});
        await Sql(db,"UPDATE Characters SET Hp=20,MaxHp=200,Mp=17,MaxMp=100,Mesos=12345 WHERE CharacterId=@id",new{id});
        async Task<ChairCommand> Work(ChairAction action,long revision,Guid instance=default,long due=0,long sequence=0)
        {
            var current=await repo.LoadAbilityCharacterAsync(owner,location);var assets=current.Assets;
            return new(Guid.NewGuid(),action,owner,location,revision,instance,assets.Inventory.Revision,assets.BaseState.StatsRevision,
                new(assets.BaseState.Hp,assets.BaseState.Mp),100,300,true,due,sequence);
        }
        var sit=await Work(ChairAction.Sit,0,item.InstanceId);
        await Reject(()=>repo.ExecuteChairAsync(sit with{ItemInstanceId=Guid.NewGuid()}),"chair_item_not_owned");
        await Reject(()=>repo.ExecuteChairAsync(sit with{GroundedIdle=false}),"chair_position_ineligible");
        var results=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteChairAsync(sit)));
        Check(results.All(r=>r.Chair.Posture is{Sitting:true,Revision:1}&&r.Character.BaseState is{Hp:20,Mp:17,Mesos:12345}),"same_sit_only_once_assets_preserved");
        Check(results.Count(r=>!r.Replayed)==1,"sit_receipt_commit_once");
        await Reject(()=>repo.ExecuteChairAsync(sit with{Action=ChairAction.Stand}),"chair_payload_conflict");
        var pose=results[0].Chair.Posture;
        pose=pose with{NextHealAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+60000};
        await Sql(db,"UPDATE CharacterChairs SET StateJson=@json WHERE CharacterId=@id",new{id,json=JsonSerializer.Serialize(pose)});
        await Reject(async()=>await repo.ExecuteChairAsync(await Work(ChairAction.Recover,pose.Revision,due:pose.NextHealAt,sequence:pose.HealSequence)),"chair_recovery_not_due");
        // 실시간10초 대기 대신 소유 DB의 due clock을 과거로 옮긴다. 서버의 Now/권한/TX는 실제 경로다.
        pose=pose with{NextHealAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-100000};
        await Sql(db,"UPDATE CharacterChairs SET StateJson=@json WHERE CharacterId=@id",new{id,json=JsonSerializer.Serialize(pose)});
        var recover=await Work(ChairAction.Recover,pose.Revision,due:pose.NextHealAt,sequence:pose.HealSequence);
        await Reject(()=>repo.ExecuteChairAsync(recover with{X=101}),"chair_position_ineligible");
        var recovered=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteChairAsync(recover)));
        Check(recovered.All(r=>r.Character.BaseState is{Hp:70,Mp:17,Mesos:12345}&&r.Chair.Posture.HealSequence==1),"due_clock_no_offline_catchup_duplicate_hp");
        Check(recovered.Sum(r=>r.HpRecovered)==50&&recovered.Count(r=>!r.Replayed)==1,"atomic_recover_one_reward");
        await Reject(()=>repo.ExecuteChairAsync(recover with{OperationId=Guid.NewGuid(),StatsRevision=recovered[0].Character.BaseState.StatsRevision}),"chair_revision_conflict");
        pose=recovered[0].Chair.Posture with{NextHealAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-1000};
        await Sql(db,"UPDATE CharacterChairs SET StateJson=@json WHERE CharacterId=@id",new{id,json=JsonSerializer.Serialize(pose)});
        var next=await Work(ChairAction.Recover,pose.Revision,due:pose.NextHealAt,sequence:pose.HealSequence);
        await Reject(()=>repo.ExecuteChairAsync(next with{CapturedHealSequence=pose.HealSequence+1}),"chair_stale_recovery");
        await Sql(db,"UPDATE InventoryItems SET ExpiresAt=@expires WHERE InstanceId=@instance",new{expires=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-1000,instance=item.InstanceId.ToString("N")});
        await Reject(()=>repo.ExecuteChairAsync(next),"chair_item_not_owned");
        var afterExpired=await repo.QueryChairAsync(recover);
        Check(afterExpired.Character.BaseState is{Hp:70,Mp:17,Mesos:12345}&&afterExpired.Character.Inventory.Items.Any(i=>i.InstanceId==item.InstanceId),"expired_chair_recovery_transaction_rollback");
        await Sql(db,"UPDATE InventoryItems SET ExpiresAt=0 WHERE InstanceId=@instance",new{instance=item.InstanceId.ToString("N")});
        var stand=await repo.ExecuteChairAsync(await Work(ChairAction.Stand,recovered[0].Chair.Posture.Revision));
        var query=await repo.QueryChairAsync(sit);
        Check(query.Receipt is{Code:"ChairSitting"}&&!query.Chair.Posture.Sitting&&query.Character.BaseState.Hp==70,"original_sit_query_current_state_no_reinstall");
        var replay=await repo.ExecuteChairAsync(sit);
        Check(replay.Replayed&&!replay.Chair.Posture.Sitting&&replay.Character.BaseState.Hp==70&&replay.HpRecovered==0,"original_mutation_retry_current_snapshot");
        var resit=await repo.ExecuteChairAsync(await Work(ChairAction.Sit,stand.Chair.Posture.Revision,item.InstanceId));
        var snapshot=resit.Character;
        await repo.SaveAndReleaseAsync(character.CharacterId,owner.OwnerEpoch,snapshot.BaseState,Guid.NewGuid().ToString("D"));
        await Reject(()=>repo.ExecuteChairAsync(recover),"lease_lost");
        ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);
        consumed=await repo.ConsumeTicketAsync(ticket.Ticket,1);active=await repo.ActivateAndLoadAsync(consumed.AdmissionId,"chair-reentered");
        owner=new(character.CharacterId,consumed.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch);
        var reset=await repo.ExecuteChairAsync(await Work(ChairAction.ResetAdmission,0));
        Check(!reset.Chair.Posture.Sitting&&reset.Chair.OwnerEpoch==owner.OwnerEpoch&&reset.Character.BaseState is{Hp:70,Mp:17,Mesos:12345},"new_owner_reset_no_offline_healing");
        Check(reset.Character.Inventory.Items.Select(i=>i.InstanceId).Order().SequenceEqual(snapshot.Inventory.Items.Select(i=>i.InstanceId).Order()),"restart_item_identity");
        await repo.SaveAndReleaseAsync(character.CharacterId,owner.OwnerEpoch,reset.Character.BaseState,Guid.NewGuid().ToString("D"));
    }
}
