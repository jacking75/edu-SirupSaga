using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class DoorChecks
{
    static void Check(bool good,string code){if(!good)throw new PersistenceException("door_distributed_"+code);}
    static async Task Reject(Func<Task> action,string code){try{await action();}catch(PersistenceException error)when(error.Code==code){return;}throw new PersistenceException("door_expected_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();}
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content)
    {
        Console.WriteLine("Door distributed content="+content.Hash+" abilities="+content.Abilities.Version);Check(content.Abilities.Definition(2311002).Executable,"operating_door_not_executable");
        var a=new NodeIdentity("door-a",Guid.NewGuid());var b=new NodeIdentity("door-b",Guid.NewGuid());var c=new NodeIdentity("door-c",Guid.NewGuid());var coordinatorNode=new NodeIdentity("door-coordinator",Guid.NewGuid());
        foreach(var n in new[]{a,b,c})await repo.RegisterNodeAsync(new(n,"127.0.0.1",6801,"http://127.0.0.1:6802"));await repo.RegisterNodeAsync(new(coordinatorNode,"127.0.0.1",6809,"http://127.0.0.1:6809",false));
        var coordinator=(await repo.AcquireCoordinatorLeaseAsync(1,coordinatorNode)).Fence;var source=await repo.AcquireMapLeaseAsync(a,new(1,1,100000000,Guid.Empty));var town=await repo.AcquireMapLeaseAsync(b,new(1,1,100000001,Guid.Empty));var channelTwo=await repo.AcquireMapLeaseAsync(c,new(1,2,100000001,Guid.Empty));
        foreach(string scenario in new[]{"same","channel","crash"})
        {
            foreach(var n in new[]{a,b,c,coordinatorNode})await repo.RenewNodeAsync(n);await repo.RenewCoordinatorLeaseAsync(coordinator);foreach(var m in new[]{source,town,channelTwo})await repo.RenewMapLeaseAsync(m.Fence);
            string name="dr"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string cid=Guid.Parse(character.CharacterId).ToString("N");
            await Sql(sessions,"UPDATE Characters SET Job=231,Level=80,Hp=50,Mp=1000,MaxMp=1000,Mesos=9876 WHERE CharacterId=@cid",new{cid});await Sql(sessions,"INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@cid,2311002,1)",new{cid});await Sql(sessions,"UPDATE CharacterAbilities SET SkillRevision=SkillRevision+1 WHERE CharacterId=@cid",new{cid});
            var keptItem=content.Items.CreateItem(2000000,5,Guid.NewGuid(),_=>0) with{Slot=1};await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@cid,2000000,@category,1,5,0,0,0,0,@stats)",new{cid,instance=keptItem.InstanceId.ToString("N"),category=keptItem.Category,stats=JsonSerializer.Serialize(keptItem.Stats)});
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,cid,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);var activated=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,a,source.Fence);var owner=new CombatOwner(cid,ticket.AdmissionId,a.OwnerId,activated.Lease.OwnerEpoch);var current=source;
            var assets=await repo.LoadAssetCharacterAsync(cid);var castIntent=new AbilityIntent(Guid.NewGuid(),AbilityAction.Cast,0,2311002,0,1,1,[],Guid.Empty,assets.BaseState.StatsRevision,assets.Inventory.Revision,assets.Abilities!.SkillRevision,assets.Abilities.EffectRevision);
            var cast=new AbilityOperationCommand(castIntent,owner,current.Location,1,1,new(50,1000),Guid.NewGuid(),content.Hash,content.Abilities.Version,Door:new(450,100,town.Location.MapId,700,300));var receipt=await repo.ExecuteAbilityAsync(cast);Check(receipt.Accepted&&receipt.RuntimeEffect?.Door is not null,"cast_"+receipt.Code);var door=receipt.RuntimeEffect!.Door!;
            Check((await repo.LoadMysticDoorsAsync(source.Location)).Length==1&&(await repo.LoadMysticDoorsAsync(town.Location)).Length==1,"pair_initial_visible");var outCommand=await UseCommand(Guid.NewGuid(),450,100);var outbound=await repo.UseMysticDoorAsync(outCommand);Check(!outbound.Replayed&&outbound.MapId==town.Location.MapId,"outbound_receipt");
            await Handoff(town);
            Check(owner.OwnerEpoch==outCommand.Owner.OwnerEpoch+1&&await Sql(sessions,"SELECT COUNT(*) FROM MysticDoors WHERE OwnerCharacterId=@cid AND Active=1 AND OwnerEpoch=@epoch",new{cid,epoch=owner.OwnerEpoch},true)==1,"same_channel_owner_epoch_carry");
            Check((await repo.LoadMysticDoorsAsync(source.Location)).Length==1&&(await repo.LoadMysticDoorsAsync(town.Location)).Length==1,"same_channel_pair_still_live");
            var inboundCommand=await UseCommand(Guid.NewGuid(),700,300);var inbound=await repo.UseMysticDoorAsync(inboundCommand);Check(inbound.MapId==source.Location.MapId,"inbound_receipt");await Handoff(source);
            Check(await Sql(sessions,"SELECT OwnerEpoch FROM MysticDoors WHERE OwnerCharacterId=@cid",new{cid},true)==owner.OwnerEpoch,"inbound_owner_epoch_carry");
            if(scenario=="channel")
            {
                await Handoff(channelTwo);Check(await Sql(sessions,"SELECT Active FROM MysticDoors WHERE OwnerCharacterId=@cid",new{cid},true)==0&&(await repo.LoadMysticDoorsAsync(source.Location)).Length==0&&(await repo.LoadMysticDoorsAsync(town.Location)).Length==0&&(await repo.LoadMysticDoorsAsync(channelTwo.Location)).Length==0,"cross_channel_pair_inactive");
                await Reject(async()=>await repo.UseMysticDoorAsync(await UseCommand(Guid.NewGuid(),700,300)),"door_expired_or_owner_offline");
                // 원래 조회 의미의 world/channel을 유지한다. 현재 계정 자산만 읽고 현재 채널을 되돌리지 않는다.
                var before=await repo.LoadAssetCharacterAsync(cid);var known=await repo.FindMysticDoorUseAsync(outCommand);var replay=await repo.UseMysticDoorAsync(outCommand with{Owner=owner});Check(known!.Replayed&&replay.Replayed&&known.Character.BaseState==before.BaseState&&replay.Character.BaseState==before.BaseState&&replay.Character.Inventory.Revision==before.Inventory.Revision,"cross_channel_original_replay_query_no_warp");await Reject(()=>repo.FindMysticDoorUseAsync(outCommand with{Owner=owner,Location=current.Location}),"door_payload_conflict");
            }
            else if(scenario=="crash")
            {
                long oldEpoch=owner.OwnerEpoch;await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@cid",new{cid});await Sql(sessions,"UPDATE ChannelAdmissions SET ExpiresAt=0 WHERE CharacterId=@cid AND State='active'",new{cid});
                Check((await repo.LoadMysticDoorsAsync(source.Location)).Length==0,"expired_owner_pair_hidden");var normal=await repo.IssueTicketAsync(account.AccountId,1,cid,1);await repo.ConsumeTicketAsync(normal.Ticket,1);var next=await repo.ActivateDistributedAndLoadAsync(normal.AdmissionId,a,source.Fence);owner=new(cid,normal.AdmissionId,a.OwnerId,next.Lease.OwnerEpoch);
                Check(owner.OwnerEpoch==oldEpoch+1&&(await repo.LoadMysticDoorsAsync(source.Location)).Length==0&&(await repo.LoadMysticDoorsAsync(town.Location)).Length==0,"normal_new_owner_does_not_resurrect_pair");await Reject(async()=>await repo.UseMysticDoorAsync(await UseCommand(Guid.NewGuid(),450,100)),"door_expired_or_owner_offline");
            }
            if(scenario!="channel")
            {
                var before=await repo.LoadAssetCharacterAsync(cid);long operations=await Sql(sessions,"SELECT COUNT(*) FROM MysticDoorOperations WHERE CharacterId=@cid",new{cid},true);var replay=await repo.UseMysticDoorAsync(outCommand with{Owner=owner,Location=current.Location});var query=await repo.FindMysticDoorUseAsync(outCommand with{Owner=owner,Location=current.Location});
                Check(replay.Replayed&&query!.Replayed&&replay.MapId==outbound.MapId&&query.MapId==outbound.MapId&&replay.Character.BaseState==before.BaseState&&query.Character.BaseState==before.BaseState&&replay.Character.Inventory.Revision==before.Inventory.Revision&&replay.Character.Inventory.Items.SequenceEqual(before.Inventory.Items)&&await Sql(sessions,"SELECT COUNT(*) FROM MysticDoorOperations WHERE CharacterId=@cid",new{cid},true)==operations,"known_receipt_current_assets_no_move_cost_or_operation");
            }
            Check(await Sql(sessions,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==1,"single_admission_after_transfer_or_reentry");await repo.SaveAndReleaseAsync(cid,owner.OwnerEpoch,(await repo.LoadAssetCharacterAsync(cid)).BaseState,Guid.NewGuid().ToString("N"));Check(await Sql(sessions,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0,"saved_leave_no_admission_leak");
            Console.WriteLine("Door distributed named checkpoint: "+scenario+" / outward+inward actual transfer / epoch carry / old receipt current query no warp/cost PASS");

            async Task<MysticDoorUseCommand> UseCommand(Guid id,int x,int y){var state=await repo.LoadAssetCharacterAsync(cid);return new(id,door.InstanceId,owner,current.Location,x,y,new(state.BaseState.Hp,state.BaseState.Mp),state.BaseState.StatsRevision,state.Inventory.Revision,state.Abilities!.SkillRevision,state.Abilities.EffectRevision);}
            async Task Handoff(MapLeaseView target)
            {
                var state=await repo.LoadAssetCharacterAsync(cid);var command=new TransferPrepareCommand(Guid.NewGuid(),coordinator,owner,current.Fence,target.Fence,state.BaseState with{MapId=current.Location.MapId},state.Inventory.Revision,0,300,1,1,content.Hash);
                var prepared=await repo.PrepareTransferAsync(command);await repo.MarkTransferTargetReadyAsync(new(command.TransferId,coordinator,target.Node.Identity));var committed=await repo.CommitTransferAsync(new(command.TransferId,coordinator,current.Node.Identity));var loaded=await repo.LoadTransferredCharacterAsync(command.TransferId,target.Node.Identity);await repo.ActivateTransferAsync(new(command.TransferId,coordinator,target.Node.Identity));
                Check(committed.TargetOwnerEpoch==owner.OwnerEpoch+1&&loaded.Activation.Assets!.BaseState.Mesos==9876,"linearized_owner_assets_preserved");owner=new(cid,committed.TargetAdmissionId,target.Node.Identity.OwnerId,committed.TargetOwnerEpoch);current=target;
            }
        }
    }
}
