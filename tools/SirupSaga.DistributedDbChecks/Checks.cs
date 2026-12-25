using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    internal static void Ensure(bool condition, string code) { if (!condition) throw new PersistenceException("check_" + code); }
    internal static async Task Reject(Func<Task> action, string code)
    { try { await action(); } catch (PersistenceException e) when (e.Code == code) { return; } throw new PersistenceException("expected_" + code); }
    internal static async Task<long> Sql(IDbSessionFactory sessions, string sql, object? args = null, bool scalar = false)
    {
        await using var s = await sessions.OpenAsync(CancellationToken.None); await using var c = s.Connection.CreateCommand(); c.CommandText = sql;
        if (args is not null) foreach (var p in args.GetType().GetProperties()) { var parameter = c.CreateParameter(); parameter.ParameterName = "@" + p.Name; parameter.Value = p.GetValue(args) ?? DBNull.Value; c.Parameters.Add(parameter); }
        return scalar ? Convert.ToInt64(await c.ExecuteScalarAsync()) : await c.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo, IDbSessionFactory sessions, ContentCatalog content)
    {
        var a = new NodeIdentity("node-a", Guid.NewGuid()); var b = new NodeIdentity("node-b", Guid.NewGuid()); var c = new NodeIdentity("node-c", Guid.NewGuid());
        var coord = new NodeIdentity("coord-a", Guid.NewGuid());
        foreach (var n in new[] { a, b, c }) await repo.RegisterNodeAsync(new(n, "127.0.0.1", 6001, "http://127.0.0.1:6002"));
        await repo.RegisterNodeAsync(new(coord, "127.0.0.1", 6090, "http://127.0.0.1:6090", false));
        var coordinator = (await repo.AcquireCoordinatorLeaseAsync(1, coord)).Fence;
        await Reject(() => repo.RegisterNodeAsync(new(new(a.NodeId, Guid.NewGuid()), "127.0.0.1", 6001, "http://127.0.0.1:6002")), "node_incarnation_conflict");
        var source = await repo.AcquireMapLeaseAsync(a, new(1, 1, 100000000, Guid.Empty));
        var target = await repo.AcquireMapLeaseAsync(b, new(1, 2, 100000001, Guid.Empty));
        Ensure((await repo.ResolveMapRouteAsync(source.Location)).Node.Identity == a, "sticky_map_route");
        Ensure((await repo.RenewMapLeaseAsync(source.Fence)).OwnerEpoch == source.OwnerEpoch, "renew_epoch");
        await HeartbeatLockChecks.Run(repo,sessions);
        await Reject(() => repo.AcquireMapLeaseAsync(b, source.Location), "map_owned");
        await Reject(() => repo.AcquireMapLeaseAsync(coord, new(1, 1, 100000002, Guid.Empty)), "node_does_not_host_maps");
        async Task<bool> Race(NodeIdentity n)
        { try { await repo.AcquireMapLeaseAsync(n, new(1, 1, 100000010, Guid.Empty)); return true; } catch (PersistenceException e) when (e.Code == "map_owned") { return false; } }
        Ensure((await Task.WhenAll(Race(a), Race(b))).Count(v => v) == 1, "map_CAS_single_owner");
        var name = "dt" + Guid.NewGuid().ToString("N")[..12]; var password = Guid.NewGuid().ToString("N");
        var account = await repo.RegisterAsync(name, password, true); await repo.LoginAsync(name, password);
        var character = await repo.CreateCharacterAsync(account.AccountId, name, 1, new()); var cid = Guid.Parse(character.CharacterId).ToString("N");
        await Sql(sessions, "UPDATE Characters SET Mesos=123456,Ap=7 WHERE CharacterId=@cid", new { cid });
        var ticket = await repo.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1); await repo.ConsumeTicketAsync(ticket.Ticket, 1);
        Ensure((await repo.ResolveAdmissionRouteAsync(ticket.AdmissionId)).Node.Identity == a, "admission_map_selection");
        await Reject(() => repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId, b, target.Fence), "admission_route_mismatch");
        var activation = await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId, a, source.Fence);
        var originalEpoch = activation.Lease.OwnerEpoch; var owner = new CombatOwner(character.CharacterId, ticket.AdmissionId, a.OwnerId, originalEpoch);
        await Reject(() => repo.ActivateAndLoadAsync(ticket.AdmissionId, a.OwnerId), "distributed_map_fence_required");
        Ensure((await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId, a, source.Fence)).Lease.OwnerEpoch == originalEpoch, "activation_retry");
        var wrongInstance=await repo.AcquireMapLeaseAsync(a,source.Location with{InstanceId=Guid.NewGuid()});
        await Reject(()=>repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,a,wrongInstance.Fence),"character_route_conflict");
        Ensure(await Sql(sessions,"SELECT COUNT(*) FROM CharacterRoutes WHERE CharacterId=@cid AND InstanceId=@instance",new{cid,instance=Guid.Empty.ToString("N")},true)==1,"activation_replay_cannot_rewrite_instance_route");
        var asset = await repo.LoadAssetCharacterAsync(character.CharacterId);
        var command = new TransferPrepareCommand(Guid.NewGuid(), coordinator, owner, source.Fence, target.Fence,
            asset.BaseState with { Hp = 42, Mesos = 9999999, Ap = 999, Job = 900 }, asset.Inventory.Revision, 10, 20, 1, 1, new string('a', 64));
        var cancel = await repo.PrepareTransferAsync(command);
        Ensure(cancel.TargetAdmissionId != cancel.SourceAdmissionId && await Sql(sessions, "SELECT Pending FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 1, "target_capacity_reservation");
        Ensure((await repo.PrepareTransferAsync(command)).TargetAdmissionId == cancel.TargetAdmissionId, "prepare_receipt_dedup");
        await Reject(() => repo.PrepareTransferAsync(command with { TargetX = 99 }), "transfer_payload_conflict");
        await Reject(() => repo.LoadSocialAsync(owner, source.Location), "character_transferring");
        await repo.RenewLeaseAsync(character.CharacterId, a.OwnerId, originalEpoch);
        await Reject(() => repo.SaveCheckpointAsync(character.CharacterId, originalEpoch, asset.BaseState, Guid.NewGuid().ToString("D")), "character_transferring");
        await Reject(() => repo.MarkTransferTargetReadyAsync(new(command.TransferId, coordinator, a)), "transfer_target_mismatch");
        await Reject(() => repo.CancelTransferAsync(new(command.TransferId, coordinator with { OwnerEpoch = 999 }, a)), "coordinator_lease_lost");
        Ensure((await repo.CancelTransferAsync(new(command.TransferId, coordinator, a))).State == "Cancelled", "cancel_state");
        Ensure(await Sql(sessions, "SELECT Pending FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 0, "cancel_counter");
        command = command with { TransferId = Guid.NewGuid() }; var prepared = await repo.PrepareTransferAsync(command);
        await repo.MarkTransferTargetReadyAsync(new(command.TransferId, coordinator, b));
        await Sql(sessions, "UPDATE Channels SET State='maintenance' WHERE WorldId=1 AND ChannelId=2");
        await Reject(() => repo.CommitTransferAsync(new(command.TransferId, coordinator, a)), "admission_counter_conflict");
        Ensure((await repo.QueryTransferAsync(command.TransferId))!.State == "TargetReady" && await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=1", scalar: true) == 1, "commit_failure_atomic_rollback");
        await Sql(sessions, "UPDATE Channels SET State='open' WHERE WorldId=1 AND ChannelId=2");
        var committed = await repo.CommitTransferAsync(new(command.TransferId, coordinator, a));
        Ensure(committed.State == "OwnerTransferred" && committed.TargetOwnerEpoch == originalEpoch + 1 && committed.RouteEpoch == 2, "owner_linearization");
        Ensure((await repo.CommitTransferAsync(new(command.TransferId, coordinator, a))).Revision == committed.Revision, "commit_dedup");
        await Reject(() => repo.CancelTransferAsync(new(command.TransferId, coordinator, a)), "transfer_commit_irreversible");
        await Reject(() => repo.SaveAndReleaseAsync(character.CharacterId, originalEpoch, asset.BaseState, Guid.NewGuid().ToString("D")), "character_route_mismatch");
        await Reject(() => repo.RenewLeaseAsync(character.CharacterId, a.OwnerId, originalEpoch), "lease_lost");
        var loaded = await repo.LoadTransferredCharacterAsync(command.TransferId, b);
        Ensure(loaded.Transfer.State == "OwnerTransferred" && loaded.Activation.Character.State.Mesos == 123456 && loaded.Activation.Character.State.Ap == 7 && loaded.Activation.Character.State.Job == 0 && loaded.Activation.Character.State.Hp == 42 && loaded.Activation.Character.State.MapId == target.Location.MapId, "target_uses_SQL_assets");
        Ensure(loaded.Activation.Assets!.Inventory.Revision == asset.Inventory.Revision && loaded.Activation.Assets.Inventory.Items.Length == asset.Inventory.Items.Length, "inventory_preserved");
        var activated = await repo.ActivateTransferAsync(new(command.TransferId, coordinator, b)); Ensure(activated.State == "Activated", "activate_after_install");
        Ensure((await repo.ActivateTransferAsync(new(command.TransferId, coordinator, b))).Revision == activated.Revision, "activate_dedup");
        Ensure((await repo.ResolveAdmissionRouteAsync(committed.TargetAdmissionId)).Node.Identity == b, "active_route_target");
        Ensure(await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=1", scalar: true) == 0 && await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 1 && await Sql(sessions, "SELECT Pending FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 0, "channel_atomic_transfer");
        await Reject(() => repo.ReleaseEmptyMapLeaseAsync(target.Fence), "map_not_empty");
        var targetOwner = new CombatOwner(character.CharacterId, committed.TargetAdmissionId, b.OwnerId, committed.TargetOwnerEpoch);
        var sameChannelTarget = await repo.AcquireMapLeaseAsync(c, new(1, 2, 100000003, Guid.Empty));
        var sameChannel = command with { TransferId = Guid.NewGuid(), Source = targetOwner, SourceMap = target.Fence, TargetMap = sameChannelTarget.Fence, Checkpoint = loaded.Activation.Assets.BaseState };
        var pending = await repo.PrepareTransferAsync(sameChannel);
        Ensure(pending.SourceAdmissionId == pending.TargetAdmissionId && await Sql(sessions, "SELECT Pending FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 0, "same_channel_no_ticket_no_capacity_duplicate");
        await Sql(sessions, "UPDATE CharacterTransfers SET ExpiresAt=0,ResultJson=@json WHERE TransferId=@id", new { id = sameChannel.TransferId.ToString("N"), json = System.Text.Json.JsonSerializer.Serialize(pending with { ExpiresAt = 0 }) });
        Ensure((await repo.RecoverTransfersAsync(coordinator)).Single(r => r.TransferId == sameChannel.TransferId).State == "Cancelled", "recovery_precommit_cancel");
        await Sql(sessions, "UPDATE WorldCoordinatorLeases SET LeaseUntil=0 WHERE WorldId=1");
        var coord2 = new NodeIdentity("coord-b", Guid.NewGuid()); await repo.RegisterNodeAsync(new(coord2, "127.0.0.1", 6091, "http://127.0.0.1:6091", false));
        var nextCoordinator = (await repo.AcquireCoordinatorLeaseAsync(1, coord2)).Fence;
        Ensure(nextCoordinator.OwnerEpoch == coordinator.OwnerEpoch + 1, "coordinator_epoch_CAS");
        await Reject(() => repo.RecoverTransfersAsync(coordinator), "coordinator_lease_lost");
        var restartedRepo = new GameRepository(sessions, content.Items, content.Abilities);
        Ensure((await restartedRepo.QueryTransferAsync(command.TransferId))!.State == "Activated", "durable_restart_receipt");
        await Reject(() => repo.RecoverCommittedTransferAsync(new(command.TransferId, nextCoordinator, target.Fence)), "transfer_target_still_live");
        await Sql(sessions, "UPDATE GameNodes SET HeartbeatUntil=0 WHERE NodeId=@node", new { node = b.NodeId });
        var replacement = new NodeIdentity(b.NodeId, Guid.NewGuid()); await repo.RegisterNodeAsync(new(replacement, "127.0.0.1", 6001, "http://127.0.0.1:6002"));
        await Reject(() => repo.RenewNodeAsync(b), "node_lease_lost");
        var recoveredMap = await repo.AcquireMapLeaseAsync(replacement, target.Location);
        Ensure(recoveredMap.OwnerEpoch == target.OwnerEpoch + 1, "incarnation_map_takeover_epoch");
        await Reject(() => repo.RenewMapLeaseAsync(target.Fence), "node_lease_lost");
        await Reject(() => repo.LoadSocialAsync(targetOwner, target.Location), "node_lease_lost");
        await Reject(() => repo.RenewLeaseAsync(character.CharacterId, b.OwnerId, committed.TargetOwnerEpoch), "node_lease_lost");
        await Reject(() => repo.SaveCheckpointAsync(character.CharacterId, committed.TargetOwnerEpoch, loaded.Activation.Assets.BaseState, Guid.NewGuid().ToString("D")), "node_lease_lost");
        await Sql(sessions, "UPDATE Characters SET Mesos=777777,Hp=33,StatsRevision=StatsRevision+1 WHERE CharacterId=@cid", new { cid });
        var recovery = new TransferRecoveryCommand(command.TransferId, nextCoordinator, recoveredMap.Fence);
        var recovered = await repo.RecoverCommittedTransferAsync(recovery);
        Ensure(recovered.State == "OwnerTransferred" && recovered.TargetOwnerEpoch == committed.TargetOwnerEpoch + 1 && recovered.RouteEpoch == committed.RouteEpoch + 1 && recovered.TargetMap == recoveredMap.Fence, "committed_crash_recovery_epochs");
        Ensure((await repo.RecoverCommittedTransferAsync(recovery)).Revision == recovered.Revision, "committed_recovery_retry_no_increment");
        var recoveredLoad = await repo.LoadTransferredCharacterAsync(command.TransferId, replacement);
        Ensure(recoveredLoad.Activation.Character.State.Mesos == 777777 && recoveredLoad.Activation.Character.State.Hp == 33, "committed_recovery_current_assets_no_source_restore");
        Ensure((await repo.PrepareTransferAsync(command with { Coordinator = nextCoordinator })).TargetMap == recoveredMap.Fence, "original_prepare_hash_kept_after_recovery");
        await repo.ActivateTransferAsync(new(command.TransferId, nextCoordinator, replacement));
        await Sql(sessions, "UPDATE GameNodes SET HeartbeatUntil=0 WHERE NodeId=@node", new { node = replacement.NodeId });
        var thirdMap = await repo.AcquireMapLeaseAsync(c, target.Location);
        await Sql(sessions, "UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@cid", new { cid });
        await Sql(sessions, "UPDATE ChannelAdmissions SET ExpiresAt=0 WHERE AdmissionId=@aid", new { aid = Guid.Parse(committed.TargetAdmissionId).ToString("N") });
        await repo.CleanupExpiredAsync();
        Ensure(await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 0, "released_crash_capacity_removed");
        await Sql(sessions, "UPDATE Channels SET Capacity=1,Pending=1 WHERE WorldId=1 AND ChannelId=2");
        var recoveryAgain = new TransferRecoveryCommand(command.TransferId, nextCoordinator, thirdMap.Fence);
        await Reject(() => repo.RecoverCommittedTransferAsync(recoveryAgain), "channel_full");
        Ensure((await repo.QueryTransferAsync(command.TransferId))!.TargetOwnerEpoch == recovered.TargetOwnerEpoch && await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 0, "full_channel_recovery_no_partial_effect");
        await Sql(sessions, "UPDATE Channels SET Capacity=100,Pending=0 WHERE WorldId=1 AND ChannelId=2");
        var readmitted = await repo.RecoverCommittedTransferAsync(recoveryAgain);
        Ensure(readmitted.TargetOwnerEpoch == recovered.TargetOwnerEpoch + 1 && readmitted.RouteEpoch == recovered.RouteEpoch + 1 && await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 1, "released_admission_same_slot_recovery");
        Ensure((await repo.LoadTransferredCharacterAsync(command.TransferId, c)).Activation.Character.State.Mesos == 777777, "released_recovery_assets_preserved");
        await Reject(() => repo.IssueTransferResumeTicketAsync(b.Incarnation.ToString("D"), command.TransferId, 2), "transfer_not_found");
        await Reject(() => repo.IssueTransferResumeTicketAsync(account.AccountId, command.TransferId, 1), "transfer_recovery_channel_mismatch");
        var resume = await repo.IssueTransferResumeTicketAsync(account.AccountId, command.TransferId, 2);
        var competitor = await repo.IssueTransferResumeTicketAsync(account.AccountId, command.TransferId, 2);
        var expiring = await repo.IssueTransferResumeTicketAsync(account.AccountId, command.TransferId, 2);
        var claim = new TransferAttachClaim(Guid.NewGuid(), Guid.NewGuid(), readmitted.SessionGeneration);
        var consumedResume = await repo.ConsumeTransferResumeTicketAsync(resume.Ticket, claim, 2);
        Ensure(consumedResume?.TransferId == command.TransferId && consumedResume.OwnerEpoch == readmitted.TargetOwnerEpoch && consumedResume.RouteEpoch == readmitted.RouteEpoch, "resume_consumed_owner_route_capability");
        Ensure((await repo.ConsumeTransferResumeTicketAsync(resume.Ticket, claim, 2)) == consumedResume, "same_claim_consume_replay_idempotent");
        await Reject(() => repo.ConsumeTransferResumeTicketAsync(resume.Ticket, claim with { SessionId = Guid.NewGuid() }, 2), "transfer_resume_already_consumed");
        await Reject(() => repo.ConsumeTransferResumeTicketAsync(competitor.Ticket, claim with { SessionId = Guid.NewGuid() }, 2), "resume_owner_already_claimed");
        Ensure((await repo.LoadTransferForAttachAsync(command.TransferId, c, claim)).Resumed, "claim_explicit_resume_even_same_original_generation");
        await Reject(() => repo.LoadTransferForAttachAsync(command.TransferId, c, claim with { GatewayId = Guid.NewGuid() }), "transfer_resume_claim_mismatch");
        await Reject(() => repo.LoadTransferForAttachAsync(command.TransferId, c, claim with { SessionGeneration = claim.SessionGeneration + 1 }), "transfer_resume_claim_mismatch");
        var expiredHash = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(expiring.Ticket)));
        await Sql(sessions, "UPDATE TransferResumeTickets SET ExpiresAt=0 WHERE TokenHash=@hash", new { hash = expiredHash });
        await Reject(() => repo.ConsumeTransferResumeTicketAsync(expiring.Ticket, claim, 2), "transfer_resume_expired_or_channel_mismatch");
        await Reject(() => repo.IssueTransferResumeTicketAsync(account.AccountId, command.TransferId, 2), "resume_owner_already_claimed");
        await Supersession(a,c,nextCoordinator,source,sameChannelTarget);
        await repo.SetNodeDrainingAsync(a, true); await repo.ReleaseEmptyMapLeaseAsync(source.Fence);
        Ensure((await repo.ResolveMapRouteAsync(source.Location)).Node.Identity != a, "empty_drain_rebalance");
        async Task Supersession(NodeIdentity sourceNode,NodeIdentity targetNode,CoordinatorFence fence,MapLeaseView sourceRoute,MapLeaseView targetRoute)
        {
            var username="su"+Guid.NewGuid().ToString("N")[..12];var password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(username,password,true);await repo.LoginAsync(username,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,username,1,new());var cid=Guid.Parse(character.CharacterId).ToString("N");
            await Sql(sessions,"UPDATE Characters SET Hp=29,Mesos=8888 WHERE CharacterId=@cid",new{cid});
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var active=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,sourceNode,sourceRoute.Fence);var assets=active.Assets!;
            var cmd=new TransferPrepareCommand(Guid.NewGuid(),fence,new(character.CharacterId,ticket.AdmissionId,sourceNode.OwnerId,active.Lease.OwnerEpoch),sourceRoute.Fence,targetRoute.Fence,assets.BaseState,assets.Inventory.Revision,10,20,1,1,new string('a',64));
            await repo.PrepareTransferAsync(cmd);await repo.MarkTransferTargetReadyAsync(new(cmd.TransferId,fence,targetNode));
            var old=await repo.CommitTransferAsync(new(cmd.TransferId,fence,sourceNode));var resume=await repo.IssueTransferResumeTicketAsync(account.AccountId,cmd.TransferId,2);
            await Reject(()=>repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,2),"account_active_or_session_invalid");
            Ensure(await repo.QueryTransferSupersessionAsync(cmd.TransferId)==null,"live_owner_cannot_supersede");
            await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@cid",new{cid});
            await Sql(sessions,"UPDATE ChannelAdmissions SET ExpiresAt=0 WHERE AdmissionId=@aid",new{aid=Guid.Parse(old.TargetAdmissionId).ToString("N")});
            var normal=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,2);await repo.ConsumeTicketAsync(normal.Ticket,2);
            var next=await repo.ActivateDistributedAndLoadAsync(normal.AdmissionId,targetNode,targetRoute.Fence);
            var superseded=(await repo.QueryTransferAsync(cmd.TransferId))!;var receipt=(await repo.QueryTransferSupersessionAsync(cmd.TransferId))!;
            Ensure(superseded.State=="Superseded"&&receipt.AdmissionId==normal.AdmissionId&&receipt.OwnerEpoch==next.Lease.OwnerEpoch&&receipt.RouteEpoch==next.RouteEpoch&&next.Lease.OwnerEpoch==old.TargetOwnerEpoch+1,"normal_activation_supersession_atomic");
            Ensure(await Sql(sessions,"SELECT COUNT(*) FROM CharacterTransfers WHERE TransferId=@id AND State='OwnerTransferred' AND ResultJson=@json",new{id=cmd.TransferId.ToString("N"),json=System.Text.Json.JsonSerializer.Serialize(old)},true)==1,"original_receipt_immutable");
            Ensure((await repo.PrepareTransferAsync(cmd)).State=="Superseded","original_prepare_hash_replay_immutable");
            await Reject(()=>repo.PrepareTransferAsync(cmd with{TargetX=99}),"transfer_payload_conflict");
            await repo.ActivateDistributedAndLoadAsync(normal.AdmissionId,targetNode,targetRoute.Fence);
            Ensure(await Sql(sessions,"SELECT COUNT(*) FROM CharacterTransferSupersessions WHERE TransferId=@id",new{id=cmd.TransferId.ToString("N")},true)==1,"same_normal_activation_supersession_dedup");
            await Reject(()=>repo.LoadTransferredCharacterAsync(cmd.TransferId,targetNode),"transfer_superseded");
            await Reject(()=>repo.IssueTransferResumeTicketAsync(account.AccountId,cmd.TransferId,2),"transfer_superseded");
            await Reject(()=>repo.ConsumeTransferResumeTicketAsync(resume.Ticket,new(Guid.NewGuid(),Guid.NewGuid(),1),2),"transfer_superseded");
            await Reject(()=>repo.ActivateTransferAsync(new(cmd.TransferId,fence,targetNode)),"transfer_superseded");
            await Reject(()=>repo.RecoverCommittedTransferAsync(new(cmd.TransferId,fence,targetRoute.Fence)),"transfer_superseded");
            Ensure((await repo.RecoverTransfersAsync(fence)).All(r=>r.TransferId!=cmd.TransferId),"superseded_not_recovery_blocker");
            Ensure(next.Assets!.BaseState.Hp==29&&next.Assets.BaseState.Mesos==8888&&next.Assets.Inventory.Items.SequenceEqual(assets.Inventory.Items),"supersession_current_assets_preserved");
            var subsequent=cmd with{TransferId=Guid.NewGuid(),Source=new(character.CharacterId,normal.AdmissionId,targetNode.OwnerId,next.Lease.OwnerEpoch),SourceMap=targetRoute.Fence,TargetMap=sourceRoute.Fence,Checkpoint=next.Assets.BaseState};
            await repo.PrepareTransferAsync(subsequent);await repo.CancelTransferAsync(new(subsequent.TransferId,fence,targetNode));
            await repo.SaveAndReleaseAsync(character.CharacterId,next.Lease.OwnerEpoch,next.Assets.BaseState,Guid.NewGuid().ToString("D"));
            await repo.ReleaseEmptyMapLeaseAsync(targetRoute.Fence);
            Console.WriteLine("Distributed DB checkpoint: live-owner rejection/expired uninstalled target normal supersession/immutable receipt/dedup/stale attach and resume rejection/next transfer");
        }
    }
}
