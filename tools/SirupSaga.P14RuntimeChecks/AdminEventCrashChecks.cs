using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class Checks
{
    static async Task AdminEventCrash(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player gm,Player second,Player third,Player fourth)
    {
        var people=new[]{gm,second,third,fourth};var channel=Guid.NewGuid();
        await fourth.Send(PacketId.TransferUse,new TransferUse{TransferId=channel,TargetChannelId=1,TargetMapId=103000000,MapId=fourth.Map.MapId,BaselineId=fourth.Map.BaselineId,OwnerEpoch=fourth.Map.OwnerEpoch,SessionGeneration=fourth.Auth.SessionGeneration});await Adopt(fourth,r=>r.TransferId==channel);
        long revision=0;
        async Task<SocialFull> Refresh(Player p)
        {await p.Send(PacketId.SocialRequest,new SocialRequest{MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});return p.Social=await p.Wait<SocialFull>(f=>f.OwnerEpoch==p.Map.OwnerEpoch&&f.BaselineId==p.Map.BaselineId&&f.Revision>=revision);}
        async Task<Guid> Party(Player p,int action,Player? target=null,Guid invitation=default)
        {await Refresh(p);var id=Guid.NewGuid();await p.Send(PacketId.SocialUse,p.Use(new(){OperationId=id,Action=action,TargetName=target?.Character.Name??"",InvitationId=invitation,ExpectedRevision=p.Social.Revision}));var reply=await p.Wait<SocialResult>(r=>r.OperationId==id&&r.Code!="Pending");Check(reply.Accepted,"event_recovery_party_"+reply.Code);revision=reply.Revision;return id;}
        await Party(gm,4);foreach(var p in people.Skip(1)){var invite=await Party(gm,5,p);await Party(p,6,invitation:invite);}foreach(var p in people)await Refresh(p);
        var route=await repo.ResolveAdmissionRouteAsync(gm.Auth.AdmissionId.ToString());Check(route.Node.Identity.NodeId=="node-a","event_recovery_source_node_a");
        var owner=new CombatOwner(gm.Character.CharacterId,gm.Auth.AdmissionId.ToString(),route.Node.Identity.OwnerId,gm.Map.OwnerEpoch);var asset=await repo.LoadAssetCharacterAsync(owner.CharacterId);var ability=asset.Abilities??AbilitySnapshot.Empty;
        var actor=new AdminActor(owner,route.Location,new(asset.BaseState.Hp,asset.BaseState.Mp),asset.BaseState.StatsRevision,asset.Inventory.Revision,ability.SkillRevision,ability.EffectRevision,450,300);var command=new WorldAdminCommand(Guid.NewGuid(),"eventStart","kerning");var eventId=GameRepository.WorldAdminEventId(command.OperationId);
        var fence=await services.Signed<CoordinatorFence>("/internal/coordinator/fence",new{worldId=1});
        using(var paused=services.PauseOwnedNode(6503,route.Node.Identity))
        {
            using var boundary=new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await repo.ExecuteWorldAdminAsync(owner,route.Location,command,[actor],content,ct:boundary.Token,mapCapture:new(route.Fence,450,300,[],fence));
            Check((await repo.LoadWorldAdminAsync(owner,route.Location,boundary.Token)).EventStart is{Status:"Pending"}&&await repo.LoadEventAsync(eventId,1,boundary.Token) is null,"event_recovery_pending_before_zero");await services.KillNode(6503);
        }
        foreach(var p in people)await p.ExpectClosed();
        string now=sessions.Provider.Name=="mysql"?"CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)":"CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
        await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM GameNodes WHERE NodeId='node-a' AND HeartbeatUntil<="+now,scalar:true)==1,"event_recovery_old_node_expired");await services.RestartNode(6503);
        gm.ResetSocket();await gm.RejectAdmission(2,"admin_event_channel_mismatch");await gm.Join(content,1);foreach(var p in people.Skip(1)){p.ResetSocket();await p.Join(content,1);}foreach(var p in people)await Adopt(p,r=>r.InstanceId==eventId&&r.MapId==103000800);
        var full=await gm.Wait<EventFull>(f=>f.EventId==eventId&&f.Status=="Active"&&f.OwnerEpoch==gm.Map.OwnerEpoch);Check(full.Participants.Length==4&&people.All(p=>p.Map.ChannelId==1),"event_recovery_native_members_same_channel");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEvents WHERE EventId=@id",new{id=eventId.ToString("N")},true)==1&&await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminEventStarts WHERE OperationId=@id AND Status='Started'",new{id=command.OperationId.ToString("N")},true)==1,"event_recovery_checkpoint_and_started_once");
        await gm.Wait<WorldAdminFull>(f=>f.Authorized&&f.OwnerEpoch==gm.Map.OwnerEpoch);await gm.Send(PacketId.WorldAdminUse,new WorldAdminUse{Intent=new(){OperationId=command.OperationId,Name=command.Name,Arguments=command.Arguments},ReadOnly=true,MapId=gm.Map.MapId,BaselineId=gm.Map.BaselineId,OwnerEpoch=gm.Map.OwnerEpoch,SessionGeneration=gm.Auth.SessionGeneration});Check((await gm.Wait<WorldAdminResult>(f=>f.OperationId==command.OperationId)).Replayed,"event_recovery_original_query_no_new_start");
        await gm.Send(PacketId.EventUse,new EventUse{Intent=new(){OperationId=Guid.NewGuid(),Action=3,Kind=0,EventId=eventId,InstanceGeneration=full.InstanceGeneration,StageRevision=full.StageRevision},MapId=gm.Map.MapId,BaselineId=gm.Map.BaselineId,OwnerEpoch=gm.Map.OwnerEpoch,SessionGeneration=gm.Auth.SessionGeneration});foreach(var p in people)await Adopt(p,r=>r.InstanceId==Guid.Empty&&r.MapId==103000890);
        await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM PartyEventExits WHERE EventId=@id AND Acknowledged=1",new{id=eventId.ToString("N")},true)==4&&await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE InstanceId=@id AND LeaseUntil>0",new{id=eventId.ToString("N")},true)==0,"event_recovery_exit_ack_and_unpin");
        foreach(var p in people){await p.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await p.Wait<LeaveResult>()).Saved,"event_recovery_saved_leave");}await repo.CleanupExpiredAsync();Check(await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels",scalar:true)==0,"event_recovery_no_admission_leak");
        Console.WriteLine("P14 direct production TX fixture: GM event Pending commit before phase0/owned child crash/new incarnation/4 same WS entries/Started once/original query/exit ack PASS");
        async Task Eventually(Func<Task<bool>> predicate,string code){for(int i=0;i<250;i++){if(await predicate())return;await Task.Delay(100);}Check(false,code);}
        async Task Adopt(Player p,Func<TransferResult,bool> predicate)
        {var transfer=await p.Wait<TransferResult>(r=>r.State=="Activated"&&predicate(r));p.Map=await p.Wait<MapEnter>(f=>f.OwnerEpoch==transfer.OwnerEpoch&&f.BaselineId==transfer.BaselineId);p.Auth.OwnerEpoch=transfer.OwnerEpoch;p.Auth.SessionGeneration=transfer.SessionGeneration;p.Auth.AdmissionId=transfer.AdmissionId;await p.Wait<InventoryFull>(f=>f.OwnerEpoch==p.Map.OwnerEpoch&&f.BaselineId==p.Map.BaselineId);await p.Wait<AbilityFull>(f=>f.OwnerEpoch==p.Map.OwnerEpoch&&f.BaselineId==p.Map.BaselineId);}
    }
}
