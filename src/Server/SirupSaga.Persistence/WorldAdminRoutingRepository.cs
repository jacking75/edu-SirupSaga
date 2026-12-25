using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public Task<WorldAdminTargetRoute> ResolveWorldAdminTargetAsync(CombatOwner owner,CombatLocation location,WorldAdminCommand command,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(WorldAdminCommands.RequiresTargetActor(command.Name),"admin_target_command_invalid");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14ProjectionWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            long authorityUntil=await LockSkillAuthority(s,tx,owner.CharacterId,await NowAsync(s,tx,token),token);
            string target=await ResolveAdminTarget(s,tx,owner,location.WorldId,command,token);
            var rows=await ReadAsync(s,"SELECT c.AdmissionId,l.OwnerNodeId,l.OwnerEpoch,r.WorldId,r.ChannelId,r.MapId,r.InstanceId,r.OwnerNodeId AS RouteNode,r.OwnerIncarnation,r.MapOwnerEpoch FROM Characters c JOIN CharacterLeases l ON l.CharacterId=c.CharacterId JOIN CharacterRoutes r ON r.CharacterId=c.CharacterId WHERE c.CharacterId=@target",new{target},tx,token);
            Require(rows.Count==1,"admin_target_route_missing");var row=rows.Single();var targetLocation=new CombatLocation(row.Int("WorldId"),row.Int("ChannelId"),row.Int("MapId"),Guid.Parse(row.Text("InstanceId")));
            Require(targetLocation.WorldId==location.WorldId&&targetLocation.ChannelId==location.ChannelId,"admin_target_channel_mismatch");
            var targetOwner=new CombatOwner(target,row.Text("AdmissionId"),row.Text("OwnerNodeId"),row.Long("OwnerEpoch"));var identity=new NodeIdentity(row.Text("RouteNode"),Guid.Parse(row.Text("OwnerIncarnation")));
            Require(targetOwner.NodeId==identity.OwnerId,"admin_target_route_conflict");var map=await ValidateMapLease(s,tx,await NowAsync(s,tx,token),new(targetLocation,identity,row.Long("MapOwnerEpoch")),true,token);
            now=await NowAsync(s,tx,token);Require(now<authorityUntil,"ability_gm_permission_expired");await ValidateCombatOwner(s,tx,now,targetOwner,targetLocation,token);await ValidateCombatOwner(s,tx,now,owner,location,token);
            return new WorldAdminTargetRoute(targetOwner,targetLocation,map.Node);
        },ct);
    }
}
