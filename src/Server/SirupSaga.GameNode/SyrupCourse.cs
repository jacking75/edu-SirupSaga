using SirupSaga.Content;
using SirupSaga.Physics;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

// 한 세션에 귀속된 근교 연습 구간이다. 공용 맵과 다른 캐릭터의 발판은 바꾸지 않는다.
internal sealed class SyrupCourse
{
    internal const int MapId = 100010000;
    internal const int VillageId = 100000000;
    // 오른쪽 홈 받침(-205)과 몹 접촉 거리(30px)를 지나 사냥을 시작한다.
    internal const int HuntingStartX = -174;

    internal static PhysicsWorld MobWorld(int mapId, int spawnX, PhysicsWorld world)
    {
        var bounds = world.Bounds;
        var (left, right) = mapId switch
        {
            VillageId when spawnX < 0 => (-145 - world.HalfWidth, -31 + world.HalfWidth),
            MapId when spawnX >= HuntingStartX => (HuntingStartX - world.HalfWidth, bounds.X + bounds.Width),
            _ => (bounds.X, bounds.X + bounds.Width)
        };
        return world with { Bounds = bounds with { X = left, Width = right - left } };
    }
    private const int FlowTicks = 60;
    private const int CrossTicks = 44;
    private const int CartMargin = 16;
    private const int LiftTicks = 12;
    private const int ApproachTicks = LiftTicks + 8;
    private const int CartStagingX = -451;
    private const int CartStagingY = 225;

    private static readonly Slot[] Slots = [
        new(1, new(902, -400, 130, -310, 130, 11, 901, true)),
        new(2, new(905, -435, 225, -275, 225, 903, 904, true))
    ];
    private static readonly Slot[] TutorialSlots = [
        new(1, new(908, 210, 245, 305, 245, 906, 907, true))
    ];

    private static SyrupSlot[] ToViews(Slot[] slots) => slots.Select(slot => new SyrupSlot
    {
        Id = slot.Id, FootholdId = slot.Bridge.Id, X1 = slot.Bridge.X1, X2 = slot.Bridge.X2, Y = slot.Bridge.Y1,
        LeftBankId = slot.Bridge.Previous, RightBankId = slot.Bridge.Next
    }).ToArray();

    private Slot? _active;
    private readonly Dictionary<Guid, Traversal> _traversals = [];
    private const int BugSampleTicks = 4;
    private const int BugPatrolTicks = 64;
    private const int BugFallTicks = 20;
    private const int BugRecoverTicks = 140;
    private readonly record struct BugFall(long Started, int X, int Direction);
    internal readonly record struct BugView(int X, int Y, bool Blocking, int Motion);
    private BugFall? _bugFall;
    private readonly int _route;
    private readonly bool _tutorial;
    private readonly Slot[] _slots;
    private long _placedAt;
    private long? _cartDeparture;
    private bool _departureAuthorized;
    private readonly long _startTick;
    private sealed record Slot(int Id, Foothold Bridge);
    private readonly record struct Traversal(int StartBank, bool TouchedBridge);
    internal readonly record struct Snapshot(int Flow, int Active, int CartPhase, int CartX, int CartY);

    internal SyrupCourse(long tick, bool tutorial = false, int route = 0)
    {
        _startTick = tick;
        _tutorial = tutorial;
        _route = route;
        _departureAuthorized = route == 0;
        _slots = tutorial ? TutorialSlots : Slots;
    }

    internal Foothold? ActiveBridge => _active?.Bridge;
    internal bool DepartureScheduled => _cartDeparture is not null;
    internal void ConfirmDeparture(long tick)
    {
        if (!DepartureScheduled || _departureAuthorized) return;
        _cartDeparture = tick;
        _departureAuthorized = true;
    }
    internal BugView Bug(long tick)
    {
        if (_route == 0) return default;
        var slot = Slots[_route - 1].Bridge;
        if (_bugFall is { } fall && (tick - fall.Started < BugRecoverTicks || DepartureScheduled))
        {
            int elapsed = (int)Math.Min(BugFallTicks, tick - fall.Started) / BugSampleTicks * BugSampleTicks;
            int x = fall.X + fall.Direction * elapsed * 2;
            int y = slot.Y1 + elapsed * elapsed / 4;
            return new(x, y, false, elapsed < BugFallTicks ? 2 : 3);
        }

        int phase = (int)((tick - _startTick) % BugPatrolTicks) / BugSampleTicks * BugSampleTicks;
        int distance = Math.Min(phase, BugPatrolTicks - phase);
        int patrolX = slot.X1 - 44 + distance * 3 / 2;
        bool exposed = _route == 1 && patrolX >= slot.X1 - 8;
        return new(patrolX, slot.Y1, !exposed, exposed ? 1 : 0);
    }

    internal bool PushBug(PhysicsState state, int direction, long tick)
    {
        var bug = Bug(tick);
        int x = state.X / PhysicsEngine.UnitsPerPixel, y = state.Y / PhysicsEngine.UnitsPerPixel;
        if (_route == 0 || bug.Motion >= 2 || DepartureScheduled || Math.Abs(x - bug.X) > 68 ||
            Math.Abs(y - bug.Y) > 36 || (bug.X - x) * direction < -12) return false;
        _bugFall = new(tick, bug.X, direction);
        return true;
    }

    internal int? BugBump(PhysicsState state, long tick)
    {
        if (_route == 0 || ActiveBridge is not null) return null;
        var bug = Bug(tick);
        var bridge = Slots[_route - 1].Bridge;
        int x = state.X / PhysicsEngine.UnitsPerPixel;
        return bug.Motion < 2 && state.FootholdId == bridge.Previous && x >= bridge.X1 - 9 &&
            Math.Abs(x - bug.X) <= 12 ? bridge.X1 + 4 : null;
    }

    internal bool Use(PhysicsState state, int slotId, int expectedActive, long tick)
    {
        if (slotId < 1 || slotId > _slots.Length || expectedActive != (_active?.Id ?? 0) ||
            _route != 0 && (_cartDeparture is not null || Bug(tick).Blocking)) return false;
        var slot = _slots[slotId - 1];
        int fromLeft = Math.Abs(state.X - PhysicsEngine.ToFixed(slot.Bridge.X1));
        int fromRight = Math.Abs(state.X - PhysicsEngine.ToFixed(slot.Bridge.X2));
        if (Math.Min(fromLeft, fromRight) > PhysicsEngine.ToFixed(48) ||
            Math.Abs(state.Y - PhysicsEngine.ToFixed(slot.Bridge.Y1)) > PhysicsEngine.ToFixed(30))
            return false;

        if (_active is not null)
        {
            if (_active != slot || CartPhase(tick) == 1) return false;
            _active = null;
            _cartDeparture = null;
            return true;
        }

        if (Flow(tick) != slotId) return false;
        if (_route == 1 && Bug(tick).Motion == 1)
            _bugFall = new(tick, slot.Bridge.X1, 0);
        _active = slot;
        _traversals.Clear();
        _placedAt = tick;
        return true;
    }

    internal void Observe(PhysicsState state, long tick, Guid actor = default)
    {
        if (_active is null || _cartDeparture.HasValue) return;
        var bridge = _active.Bridge;
        bool known = _traversals.TryGetValue(actor, out var traversal);
        int observed = state.FootholdId;
        if (observed == bridge.Previous || observed == bridge.Next)
        {
            if (known && traversal.TouchedBridge && traversal.StartBank != observed)
                _cartDeparture = NeedsLift ? Math.Max(tick, _placedAt + ApproachTicks) : tick;
            else _traversals[actor] = new(observed, false);
        }
        else if (observed == bridge.Id && known)
            _traversals[actor] = traversal with { TouchedBridge = true };
        else if (observed != 0 || state.Y > PhysicsEngine.ToFixed(bridge.Y1 + 12))
            _traversals.Remove(actor);
    }

    internal Snapshot At(long tick)
    {
        int flow = Flow(tick);
        if (_active is null)
        {
            if (!_tutorial && _route == 0) return new(flow, 0, 0, CartStagingX, CartStagingY);
            var waiting = _slots[flow - 1].Bridge;
            return new(flow, 0, 0, waiting.X1 - CartMargin, waiting.Y1);
        }
        var bridge = _active.Bridge;
        int near = bridge.X1 - CartMargin, far = bridge.X2 + CartMargin;
        if (NeedsLift && tick < _placedAt + ApproachTicks)
        {
            int approach = (int)(tick - _placedAt);
            int rise = Math.Min(LiftTicks, approach);
            int roll = Math.Max(0, approach - LiftTicks);
            return new(flow, _active.Id, 0, CartStagingX + (near - CartStagingX) * roll / (ApproachTicks - LiftTicks),
                CartStagingY + (bridge.Y1 - CartStagingY) * rise / LiftTicks);
        }
        int elapsed = _departureAuthorized && _cartDeparture is long start ? (int)Math.Clamp(tick - start, 0, CrossTicks) : 0;
        return new(flow, _active.Id, CartPhase(tick), near + (far - near) * elapsed / CrossTicks, bridge.Y1);
    }

    private bool NeedsLift => !_tutorial && _route == 0 && _active?.Id == 1;
    private int Flow(long tick) => _active?.Id ?? (_route != 0 ? _route : 1 + (int)(((tick - _startTick) / FlowTicks) % _slots.Length));
    private int CartPhase(long tick) => !_departureAuthorized || _cartDeparture is not long start || tick < start ? 0 : tick - start < CrossTicks ? 1 : 2;

    private static readonly SyrupSlot[] FieldViews = ToViews(Slots);
    private static readonly SyrupSlot[] TutorialViews = ToViews(TutorialSlots);

    internal static SyrupView View(Snapshot state, int mapId, long baseline, long epoch, long generation, long tick) => new()
    {
        MapId = mapId, BaselineId = baseline, OwnerEpoch = epoch, SessionGeneration = generation, ServerTick = tick,
        Slots = mapId == VillageId ? TutorialViews : FieldViews, FlowSlotId = state.Flow, ActiveSlotId = state.Active, CartPhase = state.CartPhase,
        CartX = state.CartX, CartY = state.CartY
    };
}
