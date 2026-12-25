using System.Data.Common;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<long> SetCharacterRoute(DbSession s, DbTransaction tx, string characterId, MapLeaseFence map, Guid? transferId, bool advance, CancellationToken ct)
    {
        var rows = await ReadAsync(s, "SELECT * FROM CharacterRoutes WHERE CharacterId=@characterId", new { characterId }, tx, ct);
        long epoch = rows.Count == 0 ? 1 : checked(rows[0].Long("RouteEpoch") + (advance ? 1 : 0));
        if (!advance && rows.Count == 1)
            Require(rows[0].Text("OwnerNodeId") == map.Owner.NodeId && rows[0].Text("OwnerIncarnation") == map.Owner.Incarnation.ToString("N") && rows[0].Long("MapOwnerEpoch") == map.OwnerEpoch && rows[0].Int("MapId") == map.Location.MapId && rows[0].Int("ChannelId") == map.Location.ChannelId && rows[0].Int("WorldId")==map.Location.WorldId && rows[0].Text("InstanceId")==map.Location.InstanceId.ToString("N"), "character_route_conflict");
        var args = new { characterId, world = map.Location.WorldId, channel = map.Location.ChannelId, map = map.Location.MapId, instance = map.Location.InstanceId.ToString("N"), node = map.Owner.NodeId, inc = map.Owner.Incarnation.ToString("N"), mapEpoch = map.OwnerEpoch, route = epoch, transfer = transferId?.ToString("N") };
        if (rows.Count == 0) await ExecuteAsync(s, "INSERT INTO CharacterRoutes(CharacterId,WorldId,ChannelId,MapId,InstanceId,OwnerNodeId,OwnerIncarnation,MapOwnerEpoch,RouteEpoch,TransferId) VALUES(@characterId,@world,@channel,@map,@instance,@node,@inc,@mapEpoch,@route,@transfer)", args, tx, ct);
        else await ExecuteAsync(s, "UPDATE CharacterRoutes SET WorldId=@world,ChannelId=@channel,MapId=@map,InstanceId=@instance,OwnerNodeId=@node,OwnerIncarnation=@inc,MapOwnerEpoch=@mapEpoch,RouteEpoch=@route,TransferId=@transfer WHERE CharacterId=@characterId", args, tx, ct);
        return epoch;
    }
    private static async Task ValidateDistributedCharacter(DbSession s, DbTransaction tx, long now, string characterId, string? ownerId, CombatLocation? location, CancellationToken ct)
    {
        var rows = await ReadAsync(s, "SELECT * FROM CharacterRoutes WHERE CharacterId=@characterId", new { characterId }, tx, ct);
        if (rows.Count == 0) return; // 기존 단일 노드 경로다.
        var r = rows[0]; var map = new CombatLocation(r.Int("WorldId"), r.Int("ChannelId"), r.Int("MapId"), Guid.Parse(r.Text("InstanceId")));
        var identity = new NodeIdentity(r.Text("OwnerNodeId"), Guid.Parse(r.Text("OwnerIncarnation")));
        Require(ownerId is null || ownerId == identity.OwnerId, "lease_lost");
        Require(location is null || location == map, "character_route_mismatch");
        await ValidateMapLease(s, tx, now, new(map, identity, r.Long("MapOwnerEpoch")), true, ct);
        Require(await ScalarAsync(s, "SELECT COUNT(*) FROM CharacterLeases WHERE CharacterId=@characterId AND OwnerNodeId=@owner", new { characterId, owner = identity.OwnerId }, tx, ct) == 1, "lease_lost");
    }
    public async Task<MapLeaseView> ResolveAdmissionRouteAsync(string admissionId, CancellationToken ct = default)
    {
        admissionId = Id(admissionId);
        var location = await TransactionAsync(async (s, tx, now, token) =>
        {
            var rows = await ReadAsync(s, "SELECT a.*,c.MapId FROM ChannelAdmissions a JOIN Characters c ON c.CharacterId=a.CharacterId AND c.AdmissionId=a.AdmissionId JOIN Accounts account ON account.AccountId=a.AccountId JOIN AuthSessions auth ON auth.AccountId=a.AccountId WHERE a.AdmissionId=@admissionId AND a.State IN('pending','active') AND a.ExpiresAt>@now AND a.AuthRevision=account.AuthRevision AND auth.AuthRevision=account.AuthRevision AND auth.ExpiresAt>@now", new { admissionId, now }, tx, token);
            Require(rows.Count == 1, "admission_expired"); var r = rows[0];
            if (r.Text("State") == "active")
            {
                var route = await ReadAsync(s, "SELECT * FROM CharacterRoutes WHERE CharacterId=@characterId", new { characterId = r.Text("CharacterId") }, tx, token);
                Require(route.Count == 1, "character_route_missing");
                await ValidateDistributedCharacter(s, tx, now, r.Text("CharacterId"), null, null, token);
                var v = route[0];
                return (new CombatLocation(v.Int("WorldId"), v.Int("ChannelId"), v.Int("MapId"), Guid.Parse(v.Text("InstanceId"))), new MapLeaseFence(new(v.Int("WorldId"), v.Int("ChannelId"), v.Int("MapId"), Guid.Parse(v.Text("InstanceId"))), new(v.Text("OwnerNodeId"), Guid.Parse(v.Text("OwnerIncarnation"))), v.Long("MapOwnerEpoch")));
            }
            var placement=await ReadAdminPlacement(s,tx,r.Text("CharacterId"),token);
            if(placement is not null)Require(placement.Location.WorldId==r.Int("WorldId")&&placement.Location.ChannelId==r.Int("ChannelId")&&placement.Location.MapId==r.Int("MapId"),"admin_placement_route_mismatch");
            return (new CombatLocation(r.Int("WorldId"), r.Int("ChannelId"), r.Int("MapId"), placement?.Location.InstanceId??await NormalAdminInstance(s,tx,r.Text("CharacterId"),r.Int("WorldId"),r.Int("ChannelId"),token)), (MapLeaseFence?)null);
        }, ct);
        if (location.Item2 is null) return await ResolveMapRouteAsync(location.Item1, ct);
        return await TransactionAsync((s, tx, now, token) => ValidateMapLease(s, tx, now, location.Item2, true, token), ct);
    }
}
