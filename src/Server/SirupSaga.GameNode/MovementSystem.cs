using SirupSaga.Content;
using SirupSaga.Physics;

namespace SirupSaga.GameNode;

internal enum InputAcceptance { Accepted, Duplicate, StaleOwner, Invalid, RateLimited, WrongMap }
internal sealed record MovementIntent(long Sequence, long ClientTick, long SessionGeneration, long OwnerEpoch, int MapId, PhysicsInput Input);
internal sealed record PortalMovementIntent(Guid IntentId, long SessionGeneration, long OwnerEpoch, int MapId, string PortalId);
internal sealed record PortalMovementResult(Guid IntentId, bool Accepted, string Code, int MapId, PhysicsState State);

// Admin accepts bounded input; the owning B section alone steps this state.
// Terrain is immutable content. B never edits map membership or another actor:
// C publishes the resulting position and changes the section/map index once.
internal sealed class MovementSystem
{
    private readonly IReadOnlyDictionary<int, MapContent> _maps;
    private readonly Dictionary<int, PhysicsWorld> _worlds;
    private readonly long _generation, _epoch;
    private PhysicsInput _input = new();
    private long? _clientOrigin;
    private long _serverOrigin, _lastClientTick, _lastInputServerTick = long.MinValue;
    private long _acceptFrame = -1;
    private int _acceptedThisFrame;
    private PortalMovementIntent? _portal;
    private bool _replayPortal;
    private bool _weakness;
    public void SetWeakness(bool value)=>_weakness=value;
    private readonly Dictionary<Guid, (PortalMovementIntent Intent, PortalMovementResult Result)> _portalReceipts = [];
    private readonly Queue<Guid> _portalReceiptOrder = [];
    public int MapId { get; private set; }
    public PhysicsState State { get; private set; } = null!;
    // 표현 전용 방향이다. 물리 상태와 replay 결과에는 넣지 않는다.
    public int Facing { get; private set; } = -1;
    public void Face(int direction) { if (direction is -1 or 1) Facing = direction; }
    public long LastAcceptedSequence { get; private set; }
    public long? InputClientOrigin => _clientOrigin;
    public long InputServerOrigin => _serverOrigin;
    public int SpeedPercent { get; private set; } = 100;
    public int JumpPercent { get; private set; } = 100;
    public void SetBonuses(int speed, int jump)
    {
        // Cap values are a provisional server policy, independent of client input.
        SpeedPercent = Math.Clamp(100 + speed, 1, 140);
        JumpPercent = Math.Clamp(100 + jump, 1, 123);
        foreach (int id in _worlds.Keys.ToArray()) _worlds[id] = _worlds[id] with { SpeedPercent = SpeedPercent, JumpPercent = JumpPercent };
    }
    public void SetSyrupBridge(Foothold? bridge) => SetSyrupBridge(MapId, bridge);

    public void SetSyrupBridge(int mapId, Foothold? bridge)
    {
        if (!_worlds.TryGetValue(mapId, out var world)) return;
        var banks = _maps[mapId].Footholds;
        if (bridge is not null)
        {
            banks = [.. banks.Select(bank => bank.Id == bridge.Previous ? bank with { Next = bridge.Id } :
                bank.Id == bridge.Next ? bank with { Previous = bridge.Id } : bank), bridge];
        }

        _worlds[mapId] = world with { Footholds = banks };
        if (MapId == mapId && State.FootholdId != 0 && !banks.Any(bank => bank.Id == State.FootholdId))
            State = State with { FootholdId = 0, CoyoteRemaining = 0, Action = "fall" };
    }
    public void BumpSyrupBank(int edge)
    {
        State = State with { X = PhysicsEngine.ToFixed(edge), Y = State.Y + PhysicsEngine.ToFixed(2),
            Vx = PhysicsEngine.ToFixed(40), Vy = PhysicsEngine.ToFixed(45), FootholdId = 0,
            CoyoteRemaining = 0, Action = "fall" };
    }

    public PortalMovementResult? PortalResult { get; private set; }
    public bool HasPortalReceipt(Guid intentId) => _portalReceipts.ContainsKey(intentId);

    public MovementSystem(IEnumerable<MapContent> maps, int mapId, int x, int y, long generation, long epoch, int? fixedX = null, int? fixedY = null)
    {
        _maps = maps.ToDictionary(m => m.MapId);
        _worlds = _maps.ToDictionary(m => m.Key, m => PhysicsWorld.FromMap(m.Value));
        _generation = generation; _epoch = epoch;
        ResetPosition(mapId, x, y, fixedX, fixedY);
    }

    public InputAcceptance Accept(MovementIntent intent, long serverTick)
    {
        if (intent.SessionGeneration != _generation || intent.OwnerEpoch != _epoch) return InputAcceptance.StaleOwner;
        if (intent.MapId != MapId) return InputAcceptance.WrongMap;
        if (intent.Sequence <= 0 || intent.Sequence > 9_000_000_000_000L) return InputAcceptance.Invalid;
        if (intent.Sequence <= LastAcceptedSequence) return InputAcceptance.Duplicate;
        if (intent.Sequence - LastAcceptedSequence > 128 || intent.ClientTick < 0 || intent.ClientTick > 9_000_000_000_000L ||
            intent.Input.Horizontal is < -1 or > 1 || intent.Input.Vertical is < -1 or > 1) return InputAcceptance.Invalid;
        if (_clientOrigin is { } origin)
        {
            long expectedServerTick = _serverOrigin + intent.ClientTick - origin;
            if (intent.ClientTick < _lastClientTick || expectedServerTick < serverTick - 8 || expectedServerTick > serverTick + 4)
                return InputAcceptance.Invalid;
        }
        if (_acceptFrame != serverTick) { _acceptFrame = serverTick; _acceptedThisFrame = 0; }
        if (_acceptedThisFrame >= 4) return InputAcceptance.RateLimited;
        ++_acceptedThisFrame;
        if (_clientOrigin is null) { _clientOrigin = intent.ClientTick; _serverOrigin = serverTick; }
        _lastClientTick = intent.ClientTick; _lastInputServerTick = serverTick;
        LastAcceptedSequence = intent.Sequence;
        // Coalesce inputs arriving before the same cutoff. A client cannot buy
        // simulation time by sending a backlog: B advances exactly one 50ms tick.
        _input = intent.Input;
        return InputAcceptance.Accepted;
    }

    public string QueuePortal(PortalMovementIntent intent)
    {
        if (intent.SessionGeneration != _generation || intent.OwnerEpoch != _epoch) return "StaleOwner";
        if (_portalReceipts.TryGetValue(intent.IntentId, out var previous))
        {
            if (previous.Intent.PortalId != intent.PortalId || intent.MapId != previous.Intent.MapId && intent.MapId != MapId) return "PortalIntentConflict";
            PortalResult = previous.Result with { MapId = MapId, State = State };
            _replayPortal = true; return previous.Result.Code;
        }
        if (intent.IntentId == Guid.Empty || intent.PortalId.Length is < 1 or > 64) return "InvalidPortal";
        if (intent.MapId != MapId) return "WrongMap";
        if (_portal is not null)
            return _portal.IntentId == intent.IntentId ? _portal == intent ? "Queued" : "PortalIntentConflict" : "PortalBusy";
        _portal = intent;
        return "Queued";
    }

    public void Step(long serverTick)
    {
        if (!_replayPortal) PortalResult = null;
        _replayPortal = false;
        var input = _lastInputServerTick == long.MinValue || serverTick - _lastInputServerTick > 4 ? new PhysicsInput() : _input;
        if(_weakness)input=input with{Jump=false};
        State = PhysicsEngine.StepTick(_worlds[MapId], State, input);
        if (State.ClimbingId is null) Face(input.Horizontal);
        if (_portal is not { } portal) return;
        _portal = null;
        var source = _maps[MapId].Portals.FirstOrDefault(p => p.Id == portal.PortalId);
        string? error = source is null ? "UnknownPortal" :
            Math.Abs((long)State.X - PhysicsEngine.ToFixed(source.X)) > PhysicsEngine.ToFixed(48) ||
            Math.Abs((long)State.Y - PhysicsEngine.ToFixed(source.Y)) > PhysicsEngine.ToFixed(72) ? "PortalTooFar" : null;
        MapContent? target = null;
        Portal? destination = null;
        if (error is null && source is not null)
        {
            if (!_maps.TryGetValue(source.TargetMapId, out target)) error = "MissingDestination";
            else if ((destination = target.Portals.FirstOrDefault(p => p.Id == source.TargetPortal)) is null) error = "MissingDestination";
        }
        if (error is null && target is not null && destination is not null)
        {
            ResetPosition(target.MapId, destination.X, destination.Y);
            // Portal reset creates a fresh input time origin and neutral state.
            _clientOrigin = null; _lastInputServerTick = long.MinValue; _input = new();
        }
        var result = new PortalMovementResult(portal.IntentId, error is null, error ?? "Accepted", MapId, State);
        PortalResult = result; _portalReceipts.Add(portal.IntentId, (portal, result)); _portalReceiptOrder.Enqueue(portal.IntentId);
        if (_portalReceiptOrder.Count > 32) _portalReceipts.Remove(_portalReceiptOrder.Dequeue());
    }

    public void Freeze()
    {
        State = State with { Vx = 0, Vy = 0, ClimbingId = null, JumpHeld = false, DropHeld = false, Action = "dead" };
        _input = new(); _lastInputServerTick = long.MinValue; _portal = null; _replayPortal = false; PortalResult = null;
    }
    // 시전 입력은 좌표를 지정하지 않는다. 서버 방향·거리와 actor 폭으로
    // 목적지를 제한하며, 기존 입력 sequence/time origin은 유지한다.
    public void Teleport(int direction, int distance)
    {
        if (direction is not (-1 or 1) || distance is < 1 or > 1000)
            throw new PhysicsException("invalid_teleport");
        var world = _worlds[MapId];
        int x = (int)Math.Clamp((long)State.X + (long)direction * PhysicsEngine.ToFixed(distance),
            PhysicsEngine.ToFixed(world.Bounds.X + world.HalfWidth),
            PhysicsEngine.ToFixed(world.Bounds.X + world.Bounds.Width - world.HalfWidth));
        // 현재 높이를 유지한다. 도착 발판만 다시 계산하고 사다리·낙하·속도를 비운다.
        var placed = PhysicsEngine.CreateState(world, x / PhysicsEngine.UnitsPerPixel, State.Y / PhysicsEngine.UnitsPerPixel);
        State = placed with { X = x, JumpHeld = State.JumpHeld, DropHeld = State.DropHeld };
        _portal = null; _replayPortal = false; PortalResult = null;
    }
    public void ResetForTransition(int mapId, int x, int y, int? fixedX = null, int? fixedY = null)
    {
        ResetPosition(mapId, x, y, fixedX, fixedY);
        _clientOrigin = null; _lastInputServerTick = long.MinValue; _input = new();
        _portal = null; PortalResult = null; _replayPortal = false;
    }
    public void ResetPosition(int mapId, int x, int y, int? fixedX = null, int? fixedY = null)
    {
        if (!_worlds.TryGetValue(mapId, out var world)) throw new PhysicsException("unknown_map");
        MapId = mapId;
        State = PhysicsEngine.CreateState(world, x, y);
        if (fixedX is { } fx && fixedY is { } fy)
        {
            var b = world.Bounds;
            if (fx < PhysicsEngine.ToFixed(b.X + world.HalfWidth) || fx > PhysicsEngine.ToFixed(b.X + b.Width - world.HalfWidth) ||
                fy < PhysicsEngine.ToFixed(b.Y + world.Height) || fy > PhysicsEngine.ToFixed(b.Y + b.Height))
                throw new PhysicsException("invalid_saved_position");
            State = State with { X = fx, Y = fy };
        }
    }
}
