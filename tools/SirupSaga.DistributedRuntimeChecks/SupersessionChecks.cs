using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using static Checks;

internal static class SupersessionChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player a,Player b)
    {
        await using var c=new Player();await c.Create("su");var cid=Guid.Parse(c.Character.CharacterId).ToString("N");
        await Sql(sessions,"UPDATE Characters SET Hp=29,Mesos=8888 WHERE CharacterId=@cid",new{cid});await c.Join(content,1);
        var assets=await repo.LoadAssetCharacterAsync(c.Character.CharacterId);var id=Guid.NewGuid();var gate=services.CoordinatorProxy.Arm("/internal/routes/map");TransferReceipt committed;
        try
        {
            await c.Send(PacketId.TransferUse,new TransferUse{TransferId=id,TargetChannelId=2,MapId=c.Map.MapId,BaselineId=c.Map.BaselineId,OwnerEpoch=c.Map.OwnerEpoch,SessionGeneration=c.Auth.SessionGeneration});
            await gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(12));committed=(await repo.QueryTransferAsync(id))!;
            Check(committed.State=="OwnerTransferred"&&(await services.NodeStatus(6505)).Sessions==2,"unattached_target_commit_gate");
            await c.RejectAdmission(2,"account_active_or_session_invalid");Check(await repo.QueryTransferSupersessionAsync(id)==null,"live_target_owner_not_superseded");
            await services.KillGateway();c.ResetSocket();a.ResetSocket();b.ResetSocket();
        }
        finally{services.CoordinatorProxy.Disarm(gate);}
        await services.RestartGateway();
        bool expired=false;
        for(int i=0;i<140;i++)
        {
            expired=await Sql(sessions,"SELECT LeaseUntil FROM CharacterLeases WHERE CharacterId=@cid",new{cid},true)<=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if(expired)break;await Task.Delay(100);
        }
        Check(expired,"unattached_target_natural_lease_expiry");
        var target=await repo.ResolveMapRouteAsync(committed.TargetMap.Location);
        Check(target.Node.Identity==committed.TargetMap.Owner,"old_target_process_and_map_remain_alive");
        await c.Join(content,2);await c.RequestAssets();var supersession=(await repo.QueryTransferSupersessionAsync(id))!;
        Check((await repo.QueryTransferAsync(id))!.State=="Superseded"&&Guid.Parse(supersession.AdmissionId)==c.Auth.AdmissionId&&supersession.OwnerEpoch==c.Map.OwnerEpoch&&supersession.RouteEpoch>committed.RouteEpoch,"normal_new_admission_supersedes_unattached_transfer");
        Check(c.Inventory.Stats.Hp==29&&c.Inventory.Stats.Mesos==8888&&c.Inventory.Items.Select(v=>v.InstanceId).Order().SequenceEqual(assets.Inventory.Items.Select(v=>v.InstanceId).Order()),"normal_supersession_preserves_assets");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM CharacterTransfers WHERE TransferId=@id AND State='OwnerTransferred' AND ResultJson=@json",new{id=id.ToString("N"),json=System.Text.Json.JsonSerializer.Serialize(committed)},true)==1,"normal_supersession_original_receipt_immutable");
        await c.RejectResume(id,2,"transfer_superseded");
        await Reject(()=>repo.LoadTransferredCharacterAsync(id,committed.TargetMap.Owner),"transfer_superseded");
        await a.Join(content,2);await b.Join(content,2);
        Check((await services.NodeStatus(6505)).Sessions==3&&await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true)==3,"new_admission_single_actor_counter");
        var nextId=Guid.NewGuid();await c.Send(PacketId.TransferUse,new TransferUse{TransferId=nextId,TargetChannelId=1,MapId=c.Map.MapId,BaselineId=c.Map.BaselineId,OwnerEpoch=c.Map.OwnerEpoch,SessionGeneration=c.Auth.SessionGeneration});
        var next=await c.Wait<TransferResult>(r=>r.TransferId==nextId&&r.State=="Activated"&&r.Accepted);c.Map=await c.Wait<MapEnter>(v=>v.OwnerEpoch==next.OwnerEpoch&&v.ChannelId==1);await c.RequestAssets();
        Check(next.OwnerEpoch>supersession.OwnerEpoch&&c.Inventory.Stats.Hp==29&&c.Inventory.Stats.Mesos==8888,"superseded_transfer_no_longer_blocks_next_handoff");
        await c.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await c.Wait<LeaveResult>()).Saved,"supersession_fixture_saved_leave");
        Console.WriteLine("Runtime checkpoint: actual Gateway kill after commit before attach/live target natural lease expiry/explicit selected-channel normal admission/atomic supersession/stale attach-resume rejection/next same-WS handoff");
    }
    static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException e)when(e.Code==code){return;}throw new PersistenceException("runtime_expected_"+code);}
}
