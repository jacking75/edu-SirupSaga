using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Physics;

var root = Directory.GetCurrentDirectory();
var content = ContentCatalog.Load(Path.Combine(root, "content"));
var maps = content.Preview().Maps;
InstanceProjectionChecks.Run(content);
SyrupCourseChecks.Run(maps);
static void Check(bool value, string code) { if (!value) throw new InvalidOperationException(code); }
MovementSystem Make(int x = 0) => new(maps, 100000000, x, 300, 7, 11);
MovementIntent Input(uint sequence, long client, int axis = 1, long generation = 7, long epoch = 11) => new(sequence, client, generation, epoch, 100000000, new(axis));
// 기대 위치는 공유 물리로 직접 계산한다. 여기서 검사하는 것은 입력 시간·보류·만료 규칙이며 물리 상수(fixed-5 가감속)는 verify-physics.mjs가 맡는다.
int Walked(int heldTicks, int totalTicks, int axis = 1)
{
    var world = PhysicsWorld.FromMap(maps.Single(m => m.MapId == 100000000));
    var state = PhysicsEngine.CreateState(world, 0, 300);
    for (int tick = 0; tick < totalTicks; tick++) state = PhysicsEngine.StepTick(world, state, new(tick < heldTicks ? axis : 0));
    return state.X;
}

var movement = Make();
Check(movement.Accept(Input(1, 0), 100) == InputAcceptance.Accepted, "first_input");
Check(movement.Accept(Input(1, 0), 100) == InputAcceptance.Duplicate, "duplicate_input");
Check(movement.Accept(Input(2, 1, generation: 6), 101) == InputAcceptance.StaleOwner, "generation_fence");
Check(movement.Accept(Input(2, 1, epoch: 10), 101) == InputAcceptance.StaleOwner, "epoch_fence");
Check(movement.Accept(Input(2, 9999), 101) == InputAcceptance.Invalid, "future_input");
Check(movement.Accept(Input(200, 1), 101) == InputAcceptance.Invalid, "sequence_gap_bound");
Check(movement.Accept(Input(2, 1, 2), 101) == InputAcceptance.Invalid, "axis_bound");
movement.Step(100);
Check(movement.State.X == Walked(1, 1) && movement.State.X > 0, "one_50ms_tick");
for (long tick = 101; tick <= 106; tick++) movement.Step(tick);
int lostPosition = movement.State.X;
movement.Step(107);
Check(movement.State.X == lostPosition && lostPosition == Walked(5, 8), "lost_input_neutral_after_four_ticks");
Check(movement.Accept(Input(2, 0), 120) == InputAcceptance.Invalid, "old_input_time");
Check(movement.Accept(Input(2, 20), 120) == InputAcceptance.Accepted, "tab_resume_elapsed_ticks");

// 최초 수락 ACK가 늦게 게시되면 ACK tick으로 추정한 원점은 서버의 실제 원점과 다르다.
var clock = Make();
Check(clock.Accept(Input(1, 7), 500) == InputAcceptance.Accepted, "clock_first_input");
Check(clock.InputClientOrigin == 7 && clock.InputServerOrigin == 500, "clock_authoritative_origin");
long firstAckTick = 510, currentAckTick = 520;
long guessedTick = currentAckTick - (firstAckTick - 7);
Check(clock.Accept(Input(2, guessedTick), 520) == InputAcceptance.Invalid, "clock_late_first_ack_reproduces_stall");
long authoritativeTick = clock.InputClientOrigin!.Value + currentAckTick - clock.InputServerOrigin;
Check(clock.Accept(Input(2, authoritativeTick), 520) == InputAcceptance.Accepted, "clock_actual_origin_recovers_input");
Check(clock.Accept(Input(3, authoritativeTick - 9), 520) == InputAcceptance.Invalid, "clock_late_window_unchanged");
Check(clock.Accept(Input(3, authoritativeTick + 5), 520) == InputAcceptance.Invalid, "clock_future_window_unchanged");
Check(clock.Accept(Input(131, authoritativeTick), 520) == InputAcceptance.Invalid, "clock_sequence_gap_unchanged");

var burst = Make();
for (uint seq = 1; seq <= 4; seq++) Check(burst.Accept(Input(seq, 0, seq == 4 ? -1 : 1), 200) == InputAcceptance.Accepted, "bounded_coalesce");
Check(burst.Accept(Input(5, 0), 200) == InputAcceptance.RateLimited, "burst_limit");
burst.Step(200);
Check(burst.State.X == Walked(1, 1, -1) && burst.LastAcceptedSequence == 4, "burst_cannot_buy_time");

var far = Make();
var farId = Guid.NewGuid();
Check(far.QueuePortal(new(farId, 7, 11, 100000000, "west")) == "Queued", "far_portal_queue");
far.Step(300);
Check(far.PortalResult is { Accepted: false, Code: "PortalTooFar" } && far.MapId == 100000000, "portal_distance");
var portal = Make(-400);
var portalId = Guid.NewGuid();
Check(portal.QueuePortal(new(portalId, 7, 11, 100000000, "west")) == "Queued", "portal_queue");
Check(portal.QueuePortal(new(portalId, 7, 11, 100000000, "west")) == "Queued", "portal_pending_duplicate");
Check(portal.QueuePortal(new(Guid.NewGuid(), 7, 11, 100000000, "west")) == "PortalBusy", "portal_pending_bound");
portal.Step(400);
Check(portal.PortalResult is { Accepted: true } && portal.MapId == 100000001, "portal_destination");
int afterPortal = portal.State.X;
Check(portal.QueuePortal(new(portalId, 7, 11, 100000000, "west")) == "Accepted", "portal_receipt");
portal.Step(401);
Check(portal.MapId == 100000001 && portal.State.X == afterPortal && portal.PortalResult?.IntentId == portalId, "portal_duplicate_no_move");
Check(portal.QueuePortal(new(portalId, 7, 11, 100000000, "other")) == "PortalIntentConflict", "portal_id_payload_fence");
var teleport = Make();
teleport.Accept(Input(1, 0), 500);
teleport.Teleport(1, 120);
Check(teleport.State.X == 120 * PhysicsEngine.UnitsPerPixel && teleport.LastAcceptedSequence == 1, "teleport_server_distance_and_sequence");
Check(teleport.Accept(Input(2, 1), 501) == InputAcceptance.Accepted, "teleport_retains_input_time_origin");
for (int index = 0; index < 8; ++index) teleport.Teleport(1, 1000);
var bounds = maps.Single(m => m.MapId == 100000000).Bounds;
Check(teleport.State.X == PhysicsEngine.ToFixed(bounds.X + bounds.Width - 11), "teleport_actor_bounds");
var beforeInvalidTeleport = teleport.State;
try { teleport.Teleport(0, 120); throw new InvalidOperationException("invalid_teleport_accepted"); }
catch (PhysicsException) { Check(teleport.State == beforeInvalidTeleport, "teleport_invalid_input_preserves_position"); }
Console.WriteLine("Movement core PASS: sequence/time/generation/epoch/coalescing/bounded tick/lost input/portal distance/destination/idempotency다.");
