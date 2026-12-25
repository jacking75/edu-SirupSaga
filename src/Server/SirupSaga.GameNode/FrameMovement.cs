using SirupSaga.Physics;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private void AcceptMovement(RuntimeSession session, MoveInput input)
    {
        if (session.Fighter?.Dead == true) return;
        if (input.BaselineId != session.WorldBaseline) return;
        var accepted=session.Movement!.Accept(new(input.InputSequence, input.ClientTick, input.SessionGeneration, input.OwnerEpoch,
            input.MapId, new(input.Horizontal, input.Vertical, input.Jump, input.DropThrough)), _tick);
        if(accepted==InputAcceptance.Accepted&&(input.Horizontal!=0||input.Vertical!=0||input.Jump||input.DropThrough)&&_chairs.TryGetValue(session,out var chair))
            chair.StandWanted=true;
    }
    private void AcceptPortal(RuntimeSession session, PortalUse portal)
    {
        var movement = session.Movement!;
        if (portal.SessionGeneration != session.Binding.SessionGeneration || portal.OwnerEpoch != session.Lease!.OwnerEpoch) return;
        if(_nodeMembership?.Enabled==true&&!WorldAdminPortalEnabled(session,portal.PortalId))
        {if(session.PortalRejections.Count<4)session.PortalRejections.Add(new(portal.IntentId,false,"portal_disabled",movement.MapId,movement.State));return;}
        if (_nodeMembership?.Enabled == true)
        {
            if (portal.MapId == movement.MapId && portal.BaselineId == session.WorldBaseline && session.PortalRejections.Count < 4)
                session.PortalRejections.Add(new(portal.IntentId, false, "distributed_transfer_required", movement.MapId, movement.State));
            return;
        }
        if (session.Fighter?.Dead == true)
        {
            if (portal.MapId == movement.MapId && portal.BaselineId == session.WorldBaseline && session.PortalRejections.Count < 4)
                session.PortalRejections.Add(new(portal.IntentId, false, "Dead", movement.MapId, movement.State));
            return;
        }
        AcceptLocalPortal(session,portal);
    }
    private void PublishMovement()
    {
        if (CurrentPhase != LogicPhase.Migrate) throw new InvalidOperationException("Movement index publish requires C");
        // B writes only each session's controller. This serial C barrier is the
        // single owner of Dictionary/HashSet map indexes and section membership.
        foreach (var session in _sessions.Values)
        {
            if (session.Closing || session.Lease is null || session.Projection is null || session.Movement is not { } movement) continue;
            PublishSyrup(session);
            int x = movement.State.X / PhysicsEngine.UnitsPerPixel, y = movement.State.Y / PhysicsEngine.UnitsPerPixel;
            if(session.Projection.Key.MapId!=movement.MapId)QueueNpcClose(session);
            _world.Relocate(session.Projection, movement.MapId, x, y);
            session.Character = session.Character! with { MapId = movement.MapId, X = x, Y = y, FixedX = movement.State.X, FixedY = movement.State.Y };
            SynchronizeTopology(); SetSection(session, _world.Section(session.Projection));
        }
    }
    private void CollectMovementOutputs(RuntimeSession session)
    {
        if (session.Closing || session.Lease is null || session.Projection is null || session.Movement is not { } movement) return;
        var key = session.Projection.Key;
        // ProjectWorld has already installed any new baseline and queued all its
        // chunks. Acks and portal results carry precisely that published key.
        var ack = new MoveAck
        {
            WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
            BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch,
            SessionGeneration = session.Binding.SessionGeneration, ServerTick = _tick,
            LastAcceptedInput = movement.LastAcceptedSequence, PhysicsVersion = PhysicsEngine.Version,
            SpeedPercent = movement.SpeedPercent, JumpPercent = movement.JumpPercent,
            SkillRevision = session.Fighter!.Abilities.SkillRevision, EffectRevision = session.Fighter.Abilities.EffectRevision,
            ContentHash = _content.Preview().ContentHash, State = Frame(movement.State),
            InputOrigin = movement.InputClientOrigin is {} origin ? new MovementClockOrigin { ClientTick = origin, ServerTick = movement.InputServerOrigin } : null
        };
        if (movement.PortalResult is { } actualPortal) AddPortal(actualPortal);
        foreach (var rejected in session.PortalRejections) AddPortal(rejected);
        session.PortalRejections.Clear();
        session.Results.Add((PacketId.MoveAck, 0, ack));
        void AddPortal(PortalMovementResult portal)
        {
            session.Results.Add((PacketId.PortalResult, 0, new PortalResult
            {
                IntentId = portal.IntentId, Accepted = portal.Accepted, Code = portal.Code,
                WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
                BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch,
                ServerTick = _tick, State = Frame(movement.State)
                , SpeedPercent = movement.SpeedPercent, JumpPercent = movement.JumpPercent,
                SkillRevision = session.Fighter!.Abilities.SkillRevision, EffectRevision = session.Fighter.Abilities.EffectRevision
            }));
        }
    }
    private static PhysicsFrame Frame(PhysicsState state) => new()
    {
        X = state.X, Y = state.Y, Vx = state.Vx, Vy = state.Vy, FootholdId = state.FootholdId,
        ClimbingId = state.ClimbingId, DropRemaining = state.DropRemaining, DroppedFootholdId = state.DroppedFootholdId,
        JumpHeld = state.JumpHeld, DropHeld = state.DropHeld, Action = state.Action, CoyoteRemaining = state.CoyoteRemaining
    };
}
