using System.Text.Json;
using System.Text.Json.Nodes;
using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    private static void Check(bool accepted,string code){if(!accepted)throw new PersistenceException("check_"+code);}
    private static async Task Sql(IDbSessionFactory db,string text,params (string Name,object Value)[] values)
    {
        await using var s=await db.OpenAsync(CancellationToken.None);await using var command=s.Connection.CreateCommand();command.CommandText=text;
        foreach(var (name,value) in values){var p=command.CreateParameter();p.ParameterName="@"+name;p.Value=value;command.Parameters.Add(p);}await command.ExecuteNonQueryAsync();
    }
    private static async Task Reject(Func<Task> work,string code)
    {try{await work();}catch(PersistenceException e)when(e.Code==code){return;}catch(InventoryException e)when(e.Code==code){return;}throw new PersistenceException("expected_"+code);}
    public static async Task Run(GameRepository repo,IDbSessionFactory db)
    {
        string name="rock"+Guid.NewGuid().ToString("N")[..8],password=Guid.NewGuid().ToString("N");
        var account=await repo.RegisterAsync(name,password,true);_=await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);var active=await repo.ActivateAndLoadAsync(admission.AdmissionId,"rock-source");
        var owner=new CombatOwner(character.CharacterId,admission.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch);var location=new CombatLocation(1,1,100000000,Guid.Empty);
        string id=Guid.Parse(character.CharacterId).ToString("N");
        var initial=await repo.LoadCashPetAsync(owner,location);await Sql(db,"UPDATE CashAccounts SET Nx=10000 WHERE AccountId=@id",("id",Guid.Parse(account.AccountId).ToString("N")));
        async Task<CashPetCommand> Work(CashPetAction action,int value=0,int target=0,Guid item=default,string text="",int sn=0)
        {
            await repo.RenewLeaseAsync(owner.CharacterId,owner.NodeId,owner.OwnerEpoch);var cash=await repo.LoadCashPetAsync(owner,location);var assets=await repo.LoadAssetCharacterAsync(owner.CharacterId);
            return new(new(Guid.NewGuid(),action,cash.AccountRevision,cash.PetRevision,assets.Inventory.Revision,CashPetRules.Version,sn,0,item,text,value,target,cash.TeleportRocks!.Revision),owner,location,new(assets.BaseState.Hp,assets.BaseState.Mp),assets.BaseState.StatsRevision);
        }
        var before=await repo.LoadAssetCharacterAsync(owner.CharacterId);initial=await repo.LoadCashPetAsync(owner,location);
        var first=await Work(CashPetAction.AddTeleportMap);var same=await Task.WhenAll(Enumerable.Range(0,3).Select(_=>repo.ExecuteCashPetAsync(first)));
        Check(same.Count(r=>!r.Replayed)==1&&same.All(r=>r.CashPet.TeleportRocks!.Revision==1),"same_operation_one_saved_slot");
        for(int i=1;i<5;i++)await repo.ExecuteCashPetAsync(await Work(CashPetAction.AddTeleportMap));
        var full=await repo.ExecuteCashPetAsync(await Work(CashPetAction.AddTeleportMap));
        Check(full.Code=="Unchanged"&&full.CashPet.TeleportRocks is{Revision:5}&&full.CashPet.TeleportRocks.Regular.All(map=>map==100000000),"regular_five_duplicate_capacity");
        for(int i=0;i<10;i++)await repo.ExecuteCashPetAsync(await Work(CashPetAction.AddTeleportMap,1));
        var vip=await repo.ExecuteCashPetAsync(await Work(CashPetAction.AddTeleportMap,1));Check(vip.Code=="Unchanged"&&vip.CashPet.TeleportRocks!.Vip.All(map=>map==100000000)&&vip.CashPet.TeleportRocks.Revision==15,"vip_ten_independent_capacity");
        var deleted=await repo.ExecuteCashPetAsync(await Work(CashPetAction.DeleteTeleportMap,target:100000000));
        Check(deleted.CashPet.TeleportRocks!.Regular[0]==TeleportRockRules.EmptyMap&&deleted.CashPet.TeleportRocks.Regular.Skip(1).All(map=>map==100000000),"delete_first_only_no_compaction");
        var missing=await repo.ExecuteCashPetAsync(await Work(CashPetAction.DeleteTeleportMap,target:100000001));Check(missing.Code=="Unchanged"&&missing.CashPet.TeleportRocks!.Revision==16,"missing_delete_revision_unchanged");
        var race=await Work(CashPetAction.AddTeleportMap);var race2=race with{Intent=race.Intent with{OperationId=Guid.NewGuid()}};
        var outcomes=await Task.WhenAll(new[]{race,race2}.Select(async command=>{try{await repo.ExecuteCashPetAsync(command);return true;}catch(InventoryException error){Check(error.Code=="teleport_revision_conflict","race_expected_revision");return false;}}));
        Check(outcomes.Count(v=>v)==1,"two_operations_same_revision_one_commit");var current=await repo.ReadCashPetViewAsync(owner.CharacterId);var assetsAfter=await repo.LoadAssetCharacterAsync(owner.CharacterId);
        Check(current.TeleportRocks!.Regular.All(map=>map==100000000)&&current.TeleportRocks.Revision==17,"first_hole_reused");
        Check(current.AccountRevision==initial.AccountRevision&&current.PetRevision==initial.PetRevision&&current.Nx==initial.Nx&&assetsAfter.BaseState.Hp==before.BaseState.Hp&&assetsAfter.BaseState.Mp==before.BaseState.Mp&&assetsAfter.BaseState.Mesos==before.BaseState.Mesos&&assetsAfter.BaseState.StatsRevision==before.BaseState.StatsRevision&&assetsAfter.Inventory.Revision==before.Inventory.Revision,"save_delete_no_asset_or_pet_side_effect");
        var query=await repo.FindCashPetAsync(first);Check(query is{Replayed:true}&&query.CashPet.TeleportRocks!.Revision==17,"original_list_query_current_no_reinstall");
        await Reject(()=>repo.ExecuteCashPetAsync(first with{Intent=first.Intent with{TargetValue=123}}),"cash_payload_conflict");
        await Reject(()=>repo.ExecuteCashPetAsync((race with{Intent=race.Intent with{OperationId=Guid.NewGuid()},Owner=owner with{OwnerEpoch=owner.OwnerEpoch+1}})),"lease_lost");

        // schema 확장 전 저장된12필드 intent 영수증을 만든다. 새 목록 필드가 기존 cash hash에 섞이면 원래 Query가 payload conflict로 깨진다.
        var legacy=await Work(CashPetAction.Purchase,sn:90000100);
        var legacyIntent=JsonSerializer.SerializeToNode(legacy.Intent)!.AsObject();legacyIntent.Remove("TeleportRevision");
        var legacyEnvelope=new JsonObject{{"CharacterId",id},{"Intent",legacyIntent}};
        string legacyHash=Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(legacyEnvelope.ToJsonString())));
        var legacyReceipt=new CashPetReceipt(legacy.Intent.OperationId,true,"Applied",current,assetsAfter);
        await Sql(db,"INSERT INTO CashPetOperations(OperationId,AccountId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@operation,@account,@id,@hash,@result,1)",("operation",legacy.Intent.OperationId.ToString("N")),("account",Guid.Parse(account.AccountId).ToString("N")),("id",id),("hash",legacyHash),("result",JsonSerializer.Serialize(legacyReceipt)));
        Check(await repo.FindCashPetAsync(legacy) is{Replayed:true},"legacy_twelve_field_receipt_hash_compatible");

        string targetName="rt"+Guid.NewGuid().ToString("N")[..8],targetPassword=Guid.NewGuid().ToString("N");var targetAccount=await repo.RegisterAsync(targetName,targetPassword,true);_=await repo.LoginAsync(targetName,targetPassword);var target=await repo.CreateCharacterAsync(targetAccount.AccountId,targetName,1,new());
        var targetTicket=await repo.IssueTicketAsync(targetAccount.AccountId,1,target.CharacterId,1);var targetAdmission=await repo.ConsumeTicketAsync(targetTicket.Ticket,1);var targetActive=await repo.ActivateAndLoadAsync(targetAdmission.AdmissionId,"rock-target");
        var targetOwner=new CombatOwner(target.CharacterId,targetAdmission.AdmissionId,targetActive.Lease.OwnerNodeId,targetActive.Lease.OwnerEpoch);var targetLocation=location with{MapId=100000001};string targetId=Guid.Parse(target.CharacterId).ToString("N");
        await Sql(db,"UPDATE Characters SET MapId=100000001 WHERE CharacterId=@id",("id",targetId));await repo.UpdateSocialPresenceAsync(targetOwner,targetLocation,targetActive.Character.State.Hp,targetActive.Character.State.MaxHp,targetActive.Character.State.Level,targetActive.Character.State.Job);
        var captured=await repo.ResolveCashTeleportTargetAsync(location,targetName);Check(captured.CharacterId==targetId&&captured.MapId==100000001,"same_channel_current_presence");
        await Reject(()=>repo.ResolveCashTeleportTargetAsync(location with{ChannelId=2},targetName),"cash_teleport_target_unavailable");
        async Task<Guid> Rock()
        {
            var bought=await repo.ExecuteCashPetAsync(await Work(CashPetAction.Purchase,sn:CashPetRules.Products.Single(p=>p.ItemId==5040000).Sn));var item=bought.CashPet.Locker.Single(i=>i.ItemId==5040000);
            await repo.ExecuteCashPetAsync(await Work(CashPetAction.Withdraw,item:item.InstanceId));return item.InstanceId;
        }
        Guid rock=await Rock();var named=await Work(CashPetAction.UseCash,target:1,item:rock,text:targetName);
        named=named with{Warp=new(captured.MapId,100,300,captured.CharacterId,captured.OwnerEpoch)};
        await Reject(()=>repo.ExecuteCashPetAsync(named with{Warp=named.Warp! with{TargetOwnerEpoch=captured.OwnerEpoch+1}}),"cash_teleport_target_changed");
        Check((await repo.LoadAssetCharacterAsync(owner.CharacterId)).Inventory.Items.Any(i=>i.InstanceId==rock),"stale_target_no_consumption");
        var moved=await repo.ExecuteCashPetAsync(named);Check(moved.Character.BaseState.MapId==100000001&&!moved.Character.Inventory.Items.Any(i=>i.InstanceId==rock),"named_destination_consume_once");
        var replay=await repo.ExecuteCashPetAsync(named);var original=await repo.FindCashPetAsync(named);Check(replay.Replayed&&original is{Replayed:true}&&original.Character.Inventory.Revision==moved.Character.Inventory.Revision&&original.Character.BaseState.MapId==100000001,"named_original_query_no_rewarp_cost");
        location=location with{MapId=100000001};rock=await Rock();var direct=await Work(CashPetAction.UseCash,value:100000002,item:rock);var directResult=await repo.ExecuteCashPetAsync(direct with{Warp=new(100000002,100,300)});
        Check(directResult.Character.BaseState.MapId==100000002&&!current.TeleportRocks.Regular.Contains(100000002)&&!current.TeleportRocks.Vip.Contains(100000002),"unsaved_map_use_allowed_original_contract");
        location=location with{MapId=100000002};var saved=await repo.LoadAssetCharacterAsync(owner.CharacterId);await repo.SaveAndReleaseAsync(owner.CharacterId,owner.OwnerEpoch,saved.BaseState,Guid.NewGuid().ToString("N"));
        var oldOwner=owner;ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);active=await repo.ActivateAndLoadAsync(admission.AdmissionId,"rock-reentered");owner=new(character.CharacterId,admission.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch);
        var restored=await repo.LoadCashPetAsync(owner,location);Check(restored.TeleportRocks!.Revision==17&&restored.TeleportRocks.Regular.SequenceEqual(current.TeleportRocks.Regular)&&restored.TeleportRocks.Vip.SequenceEqual(current.TeleportRocks.Vip),"reentered_original_slots_revision");
        await Reject(()=>repo.ExecuteCashPetAsync(first with{Owner=oldOwner,Location=location,Intent=first.Intent with{OperationId=Guid.NewGuid(),TeleportRevision=17}}),"lease_lost");
    }
}
