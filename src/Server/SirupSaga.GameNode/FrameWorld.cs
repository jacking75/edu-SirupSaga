using SirupSaga.Protocol;
using Mmo.Core;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private readonly MpscInbox<WorldPositionCommand> _worldCommands = new(256);
    private readonly MpscInbox<WorldPlacementCommand> _placements = new(256);
    private readonly WorldProjection _world;
    private readonly int _chunkActors;
    private int _worldTopology;
    // Internal owner/admin boundary, without an external wire or product UI.
    public bool TryEnqueueWorldPosition(WorldPositionCommand command) => _worldCommands.TryEnqueue(command);
    public bool TryEnqueueWorldPlacement(WorldPlacementCommand command)=>_placements.TryEnqueue(command);

    private void RegisterWorld(RuntimeSession session, string name,Guid instanceId=default)
    {
        session.Syrup = new();
        var state = session.Character!;
        session.Movement = new(_content.Preview().Maps, state.MapId, state.X, state.Y,
            session.Binding.SessionGeneration, session.Lease!.OwnerEpoch, state.FixedX, state.FixedY);
        session.Projection = _world.Join(new(session.Binding.WorldId, session.Binding.ChannelId, state.MapId, instanceId), name, state.X, state.Y, state.Hp, state.MaxHp);
        RegisterCombat(session);
        SynchronizeTopology(); SetSection(session, _world.Section(session.Projection));
    }
    private void UnregisterWorld(RuntimeSession session)
    {
        QueueNpcClose(session);
        if (session.Projection is null) return;
        _world.Leave(session.Projection); session.Projection = null;
        SetSection(session, (int)((uint)session.Binding.SessionId.GetHashCode() % 32));
    }
    private void SetSection(RuntimeSession session, int section)
    {
        if (session.Section == section) return;
        _sections[session.Section].Remove(session); session.Section = section; _sections[section].Add(session);
    }
    private void SynchronizeTopology()
    {
        if (_worldTopology == _world.TopologyRevision) return;
        _sections.Clear();
        for(int i=0;i<_world.SectionCount;++i)_sections.Add([]);
        foreach(var session in _sessions.Values)
        {
            session.Section=session.Projection is {} projection?_world.Section(projection):(int)((uint)session.Binding.SessionId.GetHashCode()%32);
            _sections[session.Section].Add(session);
        }
        _spatial = new StaticGraph(_world.SectionCount, _world.Predecessors, ProfileSpatial);
        _worldTopology = _world.TopologyRevision;
    }
    private void ApplyWorldCommands()
    {
        int placementCount=Math.Min(_placements.ApproxCount,256);
        for(int i=0;i<placementCount && _placements.TryDequeue(out var placement);++i)
        {
            var session=_sessions.Values.SingleOrDefault(value=>value.Binding.CharacterId==placement.CharacterId && value.Lease?.OwnerEpoch==placement.OwnerEpoch && !value.Closing);
            if(session is not null)_worldCommands.TryEnqueue(new(session.Binding.SessionId,session.Binding.SessionGeneration,placement.OwnerEpoch,placement.MapId,placement.X,placement.Y,placement.InstanceId,placement.OperationId));
        }
        int count = Math.Min(_worldCommands.ApproxCount, 256);
        for (int i = 0; i < count && _worldCommands.TryDequeue(out var command); ++i)
        {
            if (!_sessions.TryGetValue(command.SessionId, out var session) || session.Closing || session.Lease is null || session.Projection is null ||
                session.Binding.SessionGeneration != command.SessionGeneration || session.Lease.OwnerEpoch != command.OwnerEpoch) continue;
            try
            {
                if (HasTransferPending(session) || session.TransferFrozen || _nodeMembership?.Enabled == true && (session.Fighter?.AbilityContact is not null || session.Fighter?.AbilityHitRecovery is not null || session.Fighter?.AbilityComboHit is not null || session.Fighter?.AbilityDropHit is not null)) continue;
                if (!_content.Preview().Maps.Any(m => m.MapId == command.MapId && command.X >= m.Bounds.X && (long)command.X <= (long)m.Bounds.X + m.Bounds.Width && command.Y >= m.Bounds.Y && (long)command.Y <= (long)m.Bounds.Y + m.Bounds.Height)) continue;
                QueueNpcClose(session);
                if (BeginAssetTransfer(session, command.OperationId??Guid.NewGuid(), command.MapId, command.X, command.Y,command.InstanceId??session.Projection.Key.InstanceId)) continue;
                _world.Relocate(session.Projection, command.MapId, command.X, command.Y,command.InstanceId);
                session.Movement?.ResetPosition(command.MapId, command.X, command.Y);
                session.Character = session.Character! with { MapId = command.MapId, X = command.X, Y = command.Y, FixedX = null, FixedY = null };
                SynchronizeTopology(); SetSection(session, _world.Section(session.Projection));
            }
            catch (ProtocolViolationException) { /* Invalid owner control cannot change state. */ }
        }
    }
    private void ProjectWorld(RuntimeSession session)
    {
        var projection = session.Projection;
        if (projection is null || session.Closing || session.TransferFrozen || session.Lease is null) return;
        var key = projection.Key; long epoch = session.Lease.OwnerEpoch;
        var visible = _world.Visible(projection,true);
        if (projection.NeedsBaseline)
        {
            ++session.WorldBaseline; Guid snapshot = Guid.NewGuid();
            int chunkSize = Math.Max(_chunkActors, (visible.Length + 63) / 64);
            int chunks = Math.Max(1, (visible.Length + chunkSize - 1) / chunkSize);
            if (chunks > 64) throw new ProtocolViolationException("snapshot chunk 상한을 초과한다.");
            string hash = _content.Preview().ContentHash;
            session.Results.Add((PacketId.MapEnter, 0, new MapEnter
            {
                WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
                BaselineId = session.WorldBaseline, OwnerEpoch = epoch, SelfSlot = projection.Handle.Slot, SelfGeneration = projection.Handle.Generation,
                ContentHash = hash, ServerTick = _tick, SnapshotId = snapshot, ChunkCount = chunks
            }));
            for (int i = 0; i < chunks; ++i)
                session.Results.Add((PacketId.SnapshotChunk, 0, new SnapshotChunk
                {
                    WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
                    BaselineId = session.WorldBaseline, OwnerEpoch = epoch, SnapshotId = snapshot, ContentHash = hash,
                    ChunkIndex = i, ChunkCount = chunks, Actors = visible.Skip(i * chunkSize).Take(chunkSize).ToArray()
                }));
            projection.Known.Clear();
            foreach (var actor in visible) projection.Known.Add(new(actor.Slot, actor.Generation), actor);
            projection.NeedsBaseline = false;
            return;
        }
        var current = visible.ToDictionary(a => new ActorHandle(a.Slot, a.Generation));
        // Ordered within each baseline: Spawn, then Delta, then Despawn.
        foreach (var (handle, actor) in current.Where(p => !projection.Known.ContainsKey(p.Key)))
            session.Results.Add((PacketId.ActorSpawn, 0, new ActorSpawn
            { WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId, BaselineId = session.WorldBaseline, OwnerEpoch = epoch, Actor = actor }));
        var deltas=new List<ActorDelta>();
        foreach (var (handle, actor) in current)
            if (projection.Known.TryGetValue(handle, out var previous) && previous.Revision != actor.Revision)
                deltas.Add(new ActorDelta
                {
                    WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId, BaselineId = session.WorldBaseline, OwnerEpoch = epoch,
                    Slot = handle.Slot, Generation = handle.Generation, X = actor.X, Y = actor.Y, FromRevision = previous.Revision, ToRevision = actor.Revision,
                    Hp = actor.Hp, MaxHp = actor.MaxHp, Action = actor.Action, Facing = actor.Facing, Equipment = WorldProjection.CopyEquipment(actor.Equipment), Appearance = WorldProjection.CopyAppearance(actor.Appearance)
                });
        if(deltas.Count==1)session.Results.Add((PacketId.ActorDelta,0,deltas[0]));
        else for(int offset=0;offset<deltas.Count;offset+=16)
            session.Results.Add((PacketId.ActorDeltaBatch,0,new ActorDeltaBatch{Deltas=deltas.Skip(offset).Take(16).ToArray()}));
        foreach (var (handle, actor) in projection.Known.Where(p => !current.ContainsKey(p.Key)))
            session.Results.Add((PacketId.ActorDespawn, 0, new ActorDespawn
            {
                WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId, BaselineId = session.WorldBaseline, OwnerEpoch = epoch,
                Slot = handle.Slot, Generation = handle.Generation, Reason = _world.IsAlive(key, handle) ? 1 : 2
            }));
        projection.Known.Clear(); foreach (var pair in current) projection.Known.Add(pair.Key, pair.Value);
    }
}
