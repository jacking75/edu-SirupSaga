using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    static async Task<CombatOwner> AdminGuidAdmission(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,NodeIdentity node,MapLeaseView source,CombatOwner owner)
    {
        var character=(await repo.GetCharacterAsync(owner.CharacterId))!;var instance=new WorldAdminCommand(Guid.NewGuid(),"createInstance");
        async Task<AdminActor> Actor()
        {var a=await repo.LoadAssetCharacterAsync(owner.CharacterId);var ability=a.Abilities??AbilitySnapshot.Empty;return new(owner,source.Location,new(a.BaseState.Hp,a.BaseState.Mp),a.BaseState.StatsRevision,a.Inventory.Revision,ability.SkillRevision,ability.EffectRevision,50,50);}
        await repo.ExecuteWorldAdminAsync(owner,source.Location,instance,[await Actor()],content,mapCapture:new(source.Fence,50,50,[]));
        var placement=new WorldAdminCommand(Guid.NewGuid(),"changeInstance",instance.OperationId.ToString());await repo.ExecuteWorldAdminAsync(owner,source.Location,placement,[await Actor()],content,mapCapture:new(source.Fence,50,50,[]));
        long stats=(await repo.LoadAssetCharacterAsync(owner.CharacterId)).BaseState.StatsRevision;
        await repo.SaveAndReleaseAsync(owner.CharacterId,owner.OwnerEpoch,(await repo.LoadAssetCharacterAsync(owner.CharacterId)).BaseState,Guid.NewGuid().ToString("N"));
        await Reject(()=>repo.IssueTicketAsync(character.AccountId,1,owner.CharacterId,2),"admin_placement_channel_mismatch");
        var ticket=await repo.IssueTicketAsync(character.AccountId,1,owner.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);
        await Reject(()=>repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,source.Fence),"admin_placement_destination_mismatch");
        var target=await repo.AcquireMapLeaseAsync(node,source.Location with{InstanceId=instance.OperationId});var active=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,target.Fence);owner=new(owner.CharacterId,ticket.AdmissionId,node.OwnerId,active.Lease.OwnerEpoch);
        Check(active.InstanceId==instance.OperationId&&await repo.LoadWorldAdminPlacementAsync(owner,target.Location) is null,"admin_guid_pending_admission_exact_route_ack");
        await repo.SaveAndReleaseAsync(owner.CharacterId,owner.OwnerEpoch,(await repo.LoadAssetCharacterAsync(owner.CharacterId)).BaseState,Guid.NewGuid().ToString("N"));
        await Reject(()=>repo.IssueTicketAsync(character.AccountId,1,owner.CharacterId,2),"admin_instance_channel_mismatch");ticket=await repo.IssueTicketAsync(character.AccountId,1,owner.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);
        await Reject(()=>repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,source.Fence),"admin_instance_route_mismatch");
        active=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,target.Fence);owner=new(owner.CharacterId,ticket.AdmissionId,node.OwnerId,active.Lease.OwnerEpoch);
        Check(active.InstanceId==instance.OperationId&&(await repo.LoadAssetCharacterAsync(owner.CharacterId)).BaseState.StatsRevision==stats,"admin_guid_completed_reentry_keeps_route_and_assets");
        var a=await repo.LoadAssetCharacterAsync(owner.CharacterId);var ability=a.Abilities??AbilitySnapshot.Empty;var leave=new WorldAdminCommand(Guid.NewGuid(),"changeInstance",Guid.Empty.ToString());
        await repo.ExecuteWorldAdminAsync(owner,target.Location,leave,[new(owner,target.Location,new(a.BaseState.Hp,a.BaseState.Mp),a.BaseState.StatsRevision,a.Inventory.Revision,ability.SkillRevision,ability.EffectRevision,50,50)],content,mapCapture:new(target.Fence,50,50,[]));
        await repo.SaveAndReleaseAsync(owner.CharacterId,owner.OwnerEpoch,a.BaseState,Guid.NewGuid().ToString("N"));ticket=await repo.IssueTicketAsync(character.AccountId,1,owner.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);active=await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,node,source.Fence);owner=new(owner.CharacterId,ticket.AdmissionId,node.OwnerId,active.Lease.OwnerEpoch);
        await repo.UpdateSocialPresenceAsync(owner,source.Location,50,50,25,0);
        Check(active.InstanceId==Guid.Empty&&await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminPlacements WHERE TargetCharacterId=@id AND CompletedAt IS NULL",new{id=Guid.Parse(owner.CharacterId).ToString("N")},true)==0,"admin_guid_normal_exit_admission_pending_zero");
        Console.WriteLine("P14 named GM GUID pending/completed admission selected channel/exact route guards/rollback counter/assets preserved/normal exit PASS");return owner;
    }
}
