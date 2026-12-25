using System.Data.Common;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private const int DistributedLeaseMs = 15_000;
    private static void ValidateNode(NodeIdentity node) => Require(node.NodeId.Length is >= 1 and <= 40 &&
        node.NodeId.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or '.') && node.Incarnation != Guid.Empty, "invalid_node_identity");
    private static NodeView Node(Row row) => new(new(row.Text("NodeId"), Guid.Parse(row.Text("Incarnation"))),
        row.Text("Host"), row.Int("Port"), row.Text("HttpBase"), row.Long("HeartbeatUntil"), row.Int("Draining") != 0, row.Long("Revision"), row.Int("HostsMaps") != 0);
    private static object MapArgs(CombatLocation loc) => new { world = loc.WorldId, channel = loc.ChannelId, map = loc.MapId, instance = loc.InstanceId.ToString("N") };
    private const string MapWhere = "WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance";
    private static async Task<NodeView> ReadNode(DbSession s, DbTransaction tx, long now, NodeIdentity identity, bool allowDraining, CancellationToken ct)
    {
        ValidateNode(identity);
        var rows = await ReadAsync(s, "SELECT * FROM GameNodes WHERE NodeId=@node", new { node = identity.NodeId }, tx, ct);
        Require(rows.Count == 1 && rows[0].Text("Incarnation") == identity.Incarnation.ToString("N") && rows[0].Long("HeartbeatUntil") > now, "node_lease_lost");
        var view = Node(rows[0]); Require(allowDraining || !view.Draining, "node_draining"); return view;
    }
    public Task<NodeView> RegisterNodeAsync(NodeRegistration registration, CancellationToken ct = default)
    {
        ValidateNode(registration.Identity);
        Require(registration.Host.Length is >= 1 and <= 253 && !registration.Host.Any(char.IsWhiteSpace) && registration.Port is > 0 and <= 65535 &&
            registration.HttpBase.Length <= 512 && Uri.TryCreate(registration.HttpBase, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https", "invalid_node_endpoint");
        return TransactionAsync(async (s, tx, now, token) =>
        {
            await LockSocialWorld(s, tx, 1, token); now = await NowAsync(s, tx, token);
            var n = registration.Identity; var rows = await ReadAsync(s, "SELECT * FROM GameNodes WHERE NodeId=@node", new { node = n.NodeId }, tx, token);
            if (rows.Count == 1)
            {
                var old = rows[0]; bool same = old.Text("Incarnation") == n.Incarnation.ToString("N");
                Require(same ? old.Long("HeartbeatUntil") > now : old.Long("HeartbeatUntil") <= now, "node_incarnation_conflict");
                Require(!same || old.Text("Host") == registration.Host && old.Int("Port") == registration.Port && old.Text("HttpBase") == registration.HttpBase, "node_endpoint_conflict");
                await ExecuteAsync(s, "UPDATE GameNodes SET Incarnation=@inc,Host=@host,Port=@port,HttpBase=@http,HeartbeatUntil=@until,Draining=0,HostsMaps=@hosts,Revision=Revision+1 WHERE NodeId=@node",
                    new { inc = n.Incarnation.ToString("N"), host = registration.Host, port = registration.Port, http = registration.HttpBase, hosts = registration.HostsMaps ? 1 : 0, until = now + DistributedLeaseMs, node = n.NodeId }, tx, token);
            }
            else await ExecuteAsync(s, "INSERT INTO GameNodes(NodeId,Incarnation,Host,Port,HttpBase,HeartbeatUntil,Draining,Revision,HostsMaps) VALUES(@node,@inc,@host,@port,@http,@until,0,1,@hosts)",
                new { node = n.NodeId, inc = n.Incarnation.ToString("N"), host = registration.Host, port = registration.Port, http = registration.HttpBase, hosts = registration.HostsMaps ? 1 : 0, until = now + DistributedLeaseMs }, tx, token);
            return await ReadNode(s, tx, now, n, true, token);
        }, ct);
    }
    public Task<NodeView> RenewNodeAsync(NodeIdentity identity, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        await LockSocialProjectionWorld(s, tx, 1, token);
        await LockHeartbeatNode(s,tx,identity,token);now=await NowAsync(s,tx,token);
        await ReadNode(s,tx,now,identity,true,token);
        Require(await ExecuteAsync(s, "UPDATE GameNodes SET HeartbeatUntil=@until,Revision=Revision+1 WHERE NodeId=@node AND Incarnation=@inc AND HeartbeatUntil>@now", new { until = now + DistributedLeaseMs, node = identity.NodeId, inc = identity.Incarnation.ToString("N"),now }, tx, token)==1,"node_lease_lost");
        return await ReadNode(s, tx, await NowAsync(s,tx,token), identity, true, token);
    }, ct);
    // 배치·incarnation·drain 전이는 배타 world 잠금을 유지한다. 갱신만 공유 world
    // 이후 현재 node 행을 잠그고, 잠금 대기 뒤 DB 시각으로 만료/identity를 재검사한다.
    private static async Task LockHeartbeatNode(DbSession s,DbTransaction tx,NodeIdentity identity,CancellationToken ct)
    {
        ValidateNode(identity);
        Require(await ExecuteAsync(s,"UPDATE GameNodes SET Revision=Revision WHERE NodeId=@node AND Incarnation=@inc",
            new{node=identity.NodeId,inc=identity.Incarnation.ToString("N")},tx,ct)==1,"node_lease_lost");
    }
    public Task<NodeView> SetNodeDrainingAsync(NodeIdentity identity, bool draining, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        await LockSocialWorld(s, tx, 1, token); now = await NowAsync(s, tx, token); await ReadNode(s, tx, now, identity, true, token);
        await ExecuteAsync(s, "UPDATE GameNodes SET Draining=@draining,Revision=Revision+1 WHERE NodeId=@node AND Incarnation=@inc", new { draining = draining ? 1 : 0, node = identity.NodeId, inc = identity.Incarnation.ToString("N") }, tx, token);
        return await ReadNode(s, tx, now, identity, true, token);
    }, ct);
    private static async Task<MapLeaseView> ValidateMapLease(DbSession s, DbTransaction tx, long now, MapLeaseFence fence, bool allowDraining, CancellationToken ct)
    {
        ValidateLocation(fence.Location); var node = await ReadNode(s, tx, now, fence.Owner, allowDraining, ct);
        var rows = await ReadAsync(s, "SELECT * FROM MapLeases WHERE " + MapWhere, MapArgs(fence.Location), tx, ct);
        Require(rows.Count == 1 && rows[0].Text("OwnerNodeId") == fence.Owner.NodeId && rows[0].Text("OwnerIncarnation") == fence.Owner.Incarnation.ToString("N") && rows[0].Long("OwnerEpoch") == fence.OwnerEpoch && rows[0].Long("LeaseUntil") > now, "map_lease_lost");
        return new(fence.Location, node, fence.OwnerEpoch, rows[0].Long("LeaseUntil"), rows[0].Long("Revision"));
    }
    public Task<MapLeaseView> AcquireMapLeaseAsync(NodeIdentity identity, CombatLocation location, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        await LockSocialWorld(s, tx, location.WorldId, token); now = await NowAsync(s, tx, token);
        return await AcquireMap(s, tx, now, identity, location, token);
    }, ct);
    private static async Task<MapLeaseView> AcquireMap(DbSession s, DbTransaction tx, long now, NodeIdentity identity, CombatLocation loc, CancellationToken ct)
    {
        ValidateLocation(loc); Require((await ReadNode(s, tx, now, identity, false, ct)).HostsMaps, "node_does_not_host_maps");
        Require(await ScalarAsync(s, "SELECT COUNT(*) FROM Channels WHERE WorldId=@world AND ChannelId=@channel AND State='open'", MapArgs(loc), tx, ct) == 1, "channel_closed");
        var rows = await ReadAsync(s, "SELECT * FROM MapLeases WHERE " + MapWhere, MapArgs(loc), tx, ct); long epoch = 1;
        if (rows.Count == 1)
        {
            var r = rows[0]; bool same = r.Text("OwnerNodeId") == identity.NodeId && r.Text("OwnerIncarnation") == identity.Incarnation.ToString("N");
            bool currentNode = await ScalarAsync(s, "SELECT COUNT(*) FROM GameNodes WHERE NodeId=@node AND Incarnation=@inc AND HeartbeatUntil>@now", new { node = r.Text("OwnerNodeId"), inc = r.Text("OwnerIncarnation"), now }, tx, ct) == 1;
            Require(same || r.Long("LeaseUntil") <= now || !currentNode, "map_owned");
            epoch = same && r.Long("LeaseUntil") > now ? r.Long("OwnerEpoch") : checked(r.Long("OwnerEpoch") + 1);
            await ExecuteAsync(s, "UPDATE MapLeases SET OwnerNodeId=@node,OwnerIncarnation=@inc,OwnerEpoch=@epoch,LeaseUntil=@until,Revision=Revision+1 WHERE " + MapWhere,
                new { node = identity.NodeId, inc = identity.Incarnation.ToString("N"), epoch, until = now + DistributedLeaseMs, world = loc.WorldId, channel = loc.ChannelId, map = loc.MapId, instance = loc.InstanceId.ToString("N") }, tx, ct);
        }
        else await ExecuteAsync(s, "INSERT INTO MapLeases(WorldId,ChannelId,MapId,InstanceId,OwnerNodeId,OwnerIncarnation,OwnerEpoch,LeaseUntil,Revision) VALUES(@world,@channel,@map,@instance,@node,@inc,1,@until,1)",
            new { world = loc.WorldId, channel = loc.ChannelId, map = loc.MapId, instance = loc.InstanceId.ToString("N"), node = identity.NodeId, inc = identity.Incarnation.ToString("N"), until = now + DistributedLeaseMs }, tx, ct);
        return await ValidateMapLease(s, tx, now, new(loc, identity, epoch), false, ct);
    }
    public Task<MapLeaseView> RenewMapLeaseAsync(MapLeaseFence fence, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        await LockSocialProjectionWorld(s, tx, fence.Location.WorldId, token);
        await LockHeartbeatNode(s,tx,fence.Owner,token);
        await ReadNode(s,tx,await NowAsync(s,tx,token),fence.Owner,true,token);
        var loc = fence.Location;
        var values=new{world=loc.WorldId,channel=loc.ChannelId,map=loc.MapId,instance=loc.InstanceId.ToString("N"),node=fence.Owner.NodeId,inc=fence.Owner.Incarnation.ToString("N"),epoch=fence.OwnerEpoch};
        Require(await ExecuteAsync(s,"UPDATE MapLeases SET Revision=Revision WHERE "+MapWhere+" AND OwnerNodeId=@node AND OwnerIncarnation=@inc AND OwnerEpoch=@epoch",values,tx,token)==1,"map_lease_lost");
        now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,fence,true,token);
        Require(await ExecuteAsync(s, "UPDATE MapLeases SET LeaseUntil=@until,Revision=Revision+1 WHERE " + MapWhere+" AND OwnerNodeId=@node AND OwnerIncarnation=@inc AND OwnerEpoch=@epoch AND LeaseUntil>@now",
            new { until = now + DistributedLeaseMs, world = loc.WorldId, channel = loc.ChannelId, map = loc.MapId, instance = loc.InstanceId.ToString("N"),node=fence.Owner.NodeId,inc=fence.Owner.Incarnation.ToString("N"),epoch=fence.OwnerEpoch,now }, tx, token)==1,"map_lease_lost");
        return await ValidateMapLease(s, tx, await NowAsync(s,tx,token), fence, true, token);
    }, ct);
    public Task<MapLeaseView> ResolveMapRouteAsync(CombatLocation location, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        await LockSocialWorld(s, tx, location.WorldId, token); now = await NowAsync(s, tx, token); ValidateLocation(location);
        // 살아 있는 drain owner의 map을 숨기면 다른 node에서 AcquireMap을 시도해
        // map_owned로 실패한다. 현재 lease를 먼저 검증하여 신규 입장을 명확히 거절한다.
        var existing = await ReadAsync(s, "SELECT m.* FROM MapLeases m JOIN GameNodes n ON n.NodeId=m.OwnerNodeId AND n.Incarnation=m.OwnerIncarnation WHERE m.WorldId=@world AND m.ChannelId=@channel AND m.MapId=@map AND m.InstanceId=@instance AND m.LeaseUntil>@now AND n.HeartbeatUntil>@now AND n.HostsMaps=1",
            new { world = location.WorldId, channel = location.ChannelId, map = location.MapId, instance = location.InstanceId.ToString("N"), now }, tx, token);
        if (existing.Count == 1) return await ValidateMapLease(s, tx, now, new(location, new(existing[0].Text("OwnerNodeId"), Guid.Parse(existing[0].Text("OwnerIncarnation"))), existing[0].Long("OwnerEpoch")), false, token);
        var nodes = await ReadAsync(s, "SELECT n.*, (SELECT COUNT(*) FROM MapLeases m WHERE m.OwnerNodeId=n.NodeId AND m.OwnerIncarnation=n.Incarnation AND m.LeaseUntil>@now) AS MapCount FROM GameNodes n WHERE n.HeartbeatUntil>@now AND n.Draining=0 AND n.HostsMaps=1 ORDER BY MapCount,n.NodeId", new { now }, tx, token);
        Require(nodes.Count > 0, "no_available_node");
        return await AcquireMap(s, tx, now, Node(nodes[0]).Identity, location, token);
    }, ct);
    public Task<NodeView> ResolveBootstrapNodeAsync(int world, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        Require(await ScalarAsync(s, "SELECT COUNT(*) FROM Worlds WHERE WorldId=@world AND State='open'", new { world }, tx, token) == 1, "world_closed");
        var nodes = await ReadAsync(s, "SELECT * FROM GameNodes WHERE HeartbeatUntil>@now AND Draining=0 AND HostsMaps=1 ORDER BY NodeId", new { now }, tx, token);
        Require(nodes.Count > 0, "no_available_node"); return Node(nodes[0]);
    }, ct);
    public Task<CoordinatorLease> AcquireCoordinatorLeaseAsync(int world, NodeIdentity identity, CancellationToken ct = default) => TransactionAsync<CoordinatorLease>(async (s, tx, now, token) =>
    {
        await LockSocialWorld(s, tx, world, token); now = await NowAsync(s, tx, token); await ReadNode(s, tx, now, identity, false, token);
        var rows = await ReadAsync(s, "SELECT * FROM WorldCoordinatorLeases WHERE WorldId=@world", new { world }, tx, token); long epoch = 1;
        if (rows.Count == 1)
        {
            var r = rows[0]; bool same = r.Text("OwnerNodeId") == identity.NodeId && r.Text("OwnerIncarnation") == identity.Incarnation.ToString("N");
            Require(same || r.Long("LeaseUntil") <= now, "coordinator_owned"); epoch = same && r.Long("LeaseUntil") > now ? r.Long("OwnerEpoch") : checked(r.Long("OwnerEpoch") + 1);
            await ExecuteAsync(s, "UPDATE WorldCoordinatorLeases SET OwnerNodeId=@node,OwnerIncarnation=@inc,OwnerEpoch=@epoch,LeaseUntil=@until WHERE WorldId=@world", new { node = identity.NodeId, inc = identity.Incarnation.ToString("N"), epoch, until = now + DistributedLeaseMs, world }, tx, token);
        }
        else await ExecuteAsync(s, "INSERT INTO WorldCoordinatorLeases(WorldId,OwnerNodeId,OwnerIncarnation,OwnerEpoch,LeaseUntil) VALUES(@world,@node,@inc,1,@until)", new { world, node = identity.NodeId, inc = identity.Incarnation.ToString("N"), until = now + DistributedLeaseMs }, tx, token);
        return new(new(world, identity, epoch), now + DistributedLeaseMs);
    }, ct);

    public Task ReleaseEmptyMapLeaseAsync(MapLeaseFence fence, CancellationToken ct = default) => TransactionAsync(async (s, tx, now, token) =>
    {
        await LockSocialWorld(s, tx, fence.Location.WorldId, token); now = await NowAsync(s, tx, token);
        await ValidateMapLease(s, tx, now, fence, true, token);
        Require(await ScalarAsync(s, "SELECT COUNT(*) FROM CharacterRoutes r JOIN CharacterLeases l ON l.CharacterId=r.CharacterId WHERE r.WorldId=@world AND r.ChannelId=@channel AND r.MapId=@map AND r.InstanceId=@instance AND l.LeaseUntil>@now", new { world = fence.Location.WorldId, channel = fence.Location.ChannelId, map = fence.Location.MapId, instance = fence.Location.InstanceId.ToString("N"), now }, tx, token) == 0, "map_not_empty");
        var transfers = await ReadAsync(s, "SELECT * FROM CharacterTransfers WHERE WorldId=@world AND State IN('Prepared','TargetReady','OwnerTransferred') AND "+UnsupersededTransfer, new { world = fence.Location.WorldId }, tx, token);
        Require(!transfers.Select(Transfer).Any(t => t.TargetMap == fence || t.State is "Prepared" or "TargetReady" && t.SourceMap == fence), "map_transfer_pending");
        var events=await ReadAsync(s,"SELECT * FROM PartyEvents WHERE WorldId=@world AND Status='Active'",new{world=fence.Location.WorldId},tx,token);
        Require(!events.Select(EventOf).Any(e=>e.InstanceOwner==fence),"map_event_pending");
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM P14MapInstances WHERE "+MapWhere+" AND Active=1",MapArgs(fence.Location),tx,token)==0,"map_admin_instance_pending");
        await ExecuteAsync(s, "UPDATE MapLeases SET LeaseUntil=0,Revision=Revision+1 WHERE " + MapWhere, MapArgs(fence.Location), tx, token);
        return true;
    }, ct);
    private static async Task ValidateCoordinator(DbSession s, DbTransaction tx, long now, CoordinatorFence fence, CancellationToken ct)
    {
        await ReadNode(s, tx, now, fence.Owner, true, ct);
        Require(await ScalarAsync(s, "SELECT COUNT(*) FROM WorldCoordinatorLeases WHERE WorldId=@world AND OwnerNodeId=@node AND OwnerIncarnation=@inc AND OwnerEpoch=@epoch AND LeaseUntil>@now", new { world = fence.WorldId, node = fence.Owner.NodeId, inc = fence.Owner.Incarnation.ToString("N"), epoch = fence.OwnerEpoch, now }, tx, ct) == 1, "coordinator_lease_lost");
    }
    public Task<CoordinatorLease> RenewCoordinatorLeaseAsync(CoordinatorFence fence, CancellationToken ct = default) => TransactionAsync<CoordinatorLease>(async (s, tx, now, token) =>
    {
        await LockSocialWorld(s, tx, fence.WorldId, token); now = await NowAsync(s, tx, token); await ValidateCoordinator(s, tx, now, fence, token);
        await ExecuteAsync(s, "UPDATE WorldCoordinatorLeases SET LeaseUntil=@until WHERE WorldId=@world", new { until = now + DistributedLeaseMs, world = fence.WorldId }, tx, token);
        return new(fence, now + DistributedLeaseMs);
    }, ct);
}
