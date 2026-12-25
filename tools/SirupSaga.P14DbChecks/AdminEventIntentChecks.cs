using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    static async Task AdminEventIntent(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content)
    {
        var node=new NodeIdentity("p14-event-intent",Guid.NewGuid());var coordNode=new NodeIdentity("p14-event-coordinator",Guid.NewGuid());
        await repo.RegisterNodeAsync(new(node,"127.0.0.1",6671,"http://127.0.0.1:6672"));await repo.RegisterNodeAsync(new(coordNode,"127.0.0.1",6673,"http://127.0.0.1:6674",false));
        var coordinator=(await repo.AcquireCoordinatorLeaseAsync(1,coordNode)).Fence;var source=await repo.AcquireMapLeaseAsync(node,new(1,1,103000000,Guid.Empty));var owners=new List<CombatOwner>();
        for(int index=0;index<4;index++)
        {
            string name="aevt"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
            await Sql(sessions,"UPDATE Characters SET Level=25,MapId=103000000 WHERE CharacterId=@id",new{id=Guid.Parse(character.CharacterId).ToString("N")});
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);var active=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,source.Fence);var owner=new CombatOwner(character.CharacterId,ticket.AdmissionId,node.OwnerId,active.Lease.OwnerEpoch);owners.Add(owner);await repo.UpdateSocialPresenceAsync(owner,source.Location,50,50,25,0);
        }
        var gm=owners[0];Guid leader=Guid.Parse(gm.CharacterId);var members=owners.Select(o=>Guid.Parse(o.CharacterId)).Order().ToArray();var party=new SocialParty(Guid.NewGuid(),leader,members);long revision=500;
        async Task Party(SocialParty current)
        {var state=new SocialState(++revision,[],[current],[]);await Sql(sessions,"UPDATE SocialWorldState SET Revision=@revision,StateJson=@json WHERE WorldId=1",new{revision,json=JsonSerializer.Serialize(state)});}
        await Party(party);await Sql(sessions,"INSERT INTO AccountSkillAuthorities(AccountId,Revision,CanUseGmSkills,ExpiresAt) SELECT AccountId,1,1,@until FROM Characters WHERE CharacterId=@id",new{id=leader.ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000});
        gm=await AdminGuidAdmission(repo,sessions,content,node,source,gm);owners[0]=gm;
        async Task<AdminActor> Actor()
        {var a=await repo.LoadAssetCharacterAsync(gm.CharacterId);var ability=a.Abilities??AbilitySnapshot.Empty;return new(gm,source.Location,new(a.BaseState.Hp,a.BaseState.Mp),a.BaseState.StatsRevision,a.Inventory.Revision,ability.SkillRevision,ability.EffectRevision,50,50);}
        async Task<WorldAdminCommand> Queue()
        {var command=new WorldAdminCommand(Guid.NewGuid(),"eventStart","kerning");await repo.ExecuteWorldAdminAsync(gm,source.Location,command,[await Actor()],content,mapCapture:new(source.Fence,50,50,[],coordinator));return command;}
        var expired=await Queue();await Reject(()=>repo.FailWorldAdminEventStartAsync(expired.OperationId,gm,source.Location,"admin_event_start_expired"),"admin_event_not_expired");
        await Sql(sessions,"UPDATE WorldAdminEventStarts SET ExpiresAt=0 WHERE OperationId=@id",new{id=expired.OperationId.ToString("N")});await repo.FailWorldAdminEventStartAsync(expired.OperationId,gm,source.Location,"admin_event_start_expired");
        Check((await repo.LoadWorldAdminAsync(gm,source.Location)).EventStart is{Status:"Failed",Code:"admin_event_start_expired"},"admin_event_expiry_sql_time_guard");
        var changed=await Queue();await Party(party with{Members=members.Take(3).ToArray()});await repo.FailWorldAdminEventStartAsync(changed.OperationId,gm,source.Location,"admin_event_party_changed");await Party(party);
        Check((await repo.QueryWorldAdminOperationAsync(changed.OperationId,gm,source.Location))!.Current.EventStart is{Status:"Failed",Code:"admin_event_party_changed"},"admin_event_original_query_current_failed");
        var queued=await Queue();var eventId=GameRepository.WorldAdminEventId(queued.OperationId);var target=await repo.AcquireMapLeaseAsync(node,new(1,1,103000800,eventId));
        async Task<EventActor[]> Capture()=>await Task.WhenAll(owners.Select(async owner=>{var a=await repo.LoadAssetCharacterAsync(owner.CharacterId);return new EventActor(owner,source.Location,a.BaseState.StatsRevision,a.Inventory.Revision,new(a.BaseState.Hp,a.BaseState.Mp));}));
        var start=new EventStartCommand(Guid.NewGuid(),coordinator,target.Fence,eventId,1,PartyEventKind.Alley,party.PartyId,revision,leader,await Capture());
        await Reject(()=>repo.StartEventAsync(start with{Members=start.Members.Take(3).ToArray()}),"admin_event_recovery_conflict");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEvents WHERE EventId=@id",new{id=eventId.ToString("N")},true)==0,"admin_event_partial_capture_no_membership");
        var accepted=await repo.StartEventAsync(start);Check(accepted.Checkpoint.State.Members.Length==4&&(await repo.LoadWorldAdminAsync(gm,source.Location)).EventStart is{Status:"Started"},"admin_event_intent_and_checkpoint_atomic_started");
        await repo.StartEventAsync(start);await repo.QueryWorldAdminOperationAsync(queued.OperationId,gm,source.Location);
        Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEvents WHERE EventId=@id",new{id=eventId.ToString("N")},true)==1&&await Sql(sessions,"SELECT COUNT(*) FROM PartyEventMembers WHERE EventId=@id",new{id=eventId.ToString("N")},true)==4,"admin_event_original_ids_no_duplicate_instance_members");
        await repo.RecoverAbandonedEventAsync(new(Guid.NewGuid(),coordinator,target.Fence,eventId,1,leader,await Capture()));
        foreach(var owner in owners)await repo.SaveAndReleaseAsync(owner.CharacterId,owner.OwnerEpoch,(await repo.LoadAssetCharacterAsync(owner.CharacterId)).BaseState,Guid.NewGuid().ToString("N"));
        Console.WriteLine("P14 named durable GM event intent/SQL expiry/party drift/current failed query/partial capture rollback/Started+membership same TX/original IDs once PASS");
    }
}
