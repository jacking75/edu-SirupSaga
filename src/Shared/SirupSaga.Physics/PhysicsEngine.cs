namespace SirupSaga.Physics;

/// <summary>서버와 브라우저가 같은 정수 계산을 사용하는 테스트용 횡스크롤 물리다. 수치는 provisional이다.</summary>
public static class PhysicsEngine
{
    public const string Version = "sirupsaga-fixed-6";
    public const int UnitsPerPixel = 256;
    public const int TickMs = 50;
    public const int SubstepMs = 10;
    public const int Substeps = 5;
    // fixed-5(CL29): 걷기·점프·중력·낙하 상한은 공개 재구현 소스에 기록된 원작 값(inferred)이다.
    public const int WalkSpeed = 125 * UnitsPerPixel;
    public const int ClimbSpeed = 100 * UnitsPerPixel;
    public const int SwimSpeed = 90 * UnitsPerPixel;
    public const int JumpSpeed = 555 * UnitsPerPixel;
    public const int Gravity = 2000 * UnitsPerPixel;
    public const int FallSpeed = 670 * UnitsPerPixel;
    // 가감속은 자체 결정값이다. substep(10ms)당 변화량으로 둔다.
    // 지상 가속 1250px/s²(정지→125px/s 0.1초), 지상 감속 1600px/s²(약 0.08초에 정지),
    // 공중 가속 500px/s²(fixed-6, 사용자 조작감 확인 R3 반영: 200 → 500, 공중에서 방향을 바로잡을 수 있다).
    public const int GroundAccelPerSubstep = 1250 * UnitsPerPixel * SubstepMs / 1000;
    public const int GroundDecelPerSubstep = 1600 * UnitsPerPixel * SubstepMs / 1000;
    public const int AirAccelPerSubstep = 500 * UnitsPerPixel * SubstepMs / 1000;
    // fixed-6 발판 끝 유예(coyote time): 걸어서 발판을 벗어난 뒤 8 substep(80ms) 동안은 점프할 수 있다. 자체 결정값이다.
    public const int CoyoteSubsteps = 8;
    private const int MaxPixel = 32768;
    public static int ToFixed(int pixels) => Math.Abs((long)pixels) <= MaxPixel ? checked(pixels * UnitsPerPixel) : throw new PhysicsException("coordinate_out_of_range");
    public static double FromFixed(int value) => (double)value / UnitsPerPixel;

    public static void ValidateWorld(PhysicsWorld world)
    {
        Require(world.SpeedPercent is >= 1 and <= 140 && world.JumpPercent is >= 1 and <= 123, "invalid_movement_modifier");
        var bounds = world.Bounds;
        Require(world.HalfWidth is >= 1 and <= 256 && world.Height is >= 1 and <= 512 && bounds.Width > world.HalfWidth * 2 && bounds.Height > world.Height, "invalid_world");
        Require(Math.Abs((long)bounds.X + bounds.Width) <= MaxPixel && Math.Abs((long)bounds.Y + bounds.Height) <= MaxPixel, "coordinate_out_of_range");
        _ = ToFixed(bounds.X); _ = ToFixed(bounds.Y); _ = ToFixed(bounds.X + bounds.Width); _ = ToFixed(bounds.Y + bounds.Height);
        Require(world.Footholds.Length <= 4096 && world.Ladders.Length <= 1024 && world.Footholds.Select(f => f.Id).Distinct().Count() == world.Footholds.Length && world.Ladders.Select(l => l.Id).Distinct().Count() == world.Ladders.Length, "invalid_world");
        foreach (var foothold in world.Footholds)
        {
            Require(foothold.Id > 0 && foothold.X1 < foothold.X2, "invalid_world");
            _ = ToFixed(foothold.X1); _ = ToFixed(foothold.Y1); _ = ToFixed(foothold.X2); _ = ToFixed(foothold.Y2);
            foreach (var adjacent in new[] { foothold.Previous, foothold.Next }) Require(adjacent == 0 || world.Footholds.Any(f => f.Id == adjacent), "invalid_world");
        }
        foreach (var ladder in world.Ladders)
        {
            Require(ladder.Y1 < ladder.Y2 && ladder.Kind is "ladder" or "rope", "invalid_world");
            _ = ToFixed(ladder.X); _ = ToFixed(ladder.Y1); _ = ToFixed(ladder.Y2);
        }
    }

    public static PhysicsState CreateState(PhysicsWorld world, int x, int y)
    {
        var px = ToFixed(x); var py = ToFixed(y);
        var foothold = GroundAt(world, px, py);
        return new PhysicsState(px, foothold is null ? py : Surface(foothold, px), FootholdId: foothold?.Id ?? 0);
    }

    public static PhysicsState StepTick(PhysicsWorld world, PhysicsState state, PhysicsInput input)
    {
        Require(world.SpeedPercent is >= 1 and <= 140 && world.JumpPercent is >= 1 and <= 123, "invalid_movement_modifier");
        Require(input.Horizontal is >= -1 and <= 1 && input.Vertical is >= -1 and <= 1, "invalid_input");
        Require(Math.Abs((long)state.X) <= (long)MaxPixel * UnitsPerPixel && Math.Abs((long)state.Y) <= (long)MaxPixel * UnitsPerPixel && state.DropRemaining is >= 0 and <= 25 && state.CoyoteRemaining is >= 0 and <= CoyoteSubsteps, "invalid_state");
        Require(state.FootholdId == 0 || world.Footholds.Any(f => f.Id == state.FootholdId), "invalid_state");
        Require(state.ClimbingId is null || world.Ladders.Any(l => l.Id == state.ClimbingId), "invalid_state");
        var jumpPressed = input.Jump && !state.JumpHeld;
        var dropPressed = input.DropThrough && !state.DropHeld;
        for (var step = 0; step < Substeps; step++)
            state = Substep(world, state, input, jumpPressed && step == 0, dropPressed && step == 0);
        return state with { JumpHeld = input.Jump, DropHeld = input.DropThrough };
    }

    private static PhysicsState Substep(PhysicsWorld world, PhysicsState state, PhysicsInput input, bool jumpPressed, bool dropPressed)
    {
        int jumpSpeed = Divide((long)JumpSpeed * world.JumpPercent, 100);
        int maxSpeed = Divide((long)(world.Swim ? SwimSpeed : WalkSpeed) * world.SpeedPercent, 100);
        var x = state.X; var y = state.Y; var vx = Math.Clamp(state.Vx, -maxSpeed, maxSpeed);
        var vy = Math.Clamp(state.Vy, -jumpSpeed, FallSpeed);
        var footholdId = state.FootholdId; var climbingId = state.ClimbingId;
        var dropRemaining = Math.Max(0, state.DropRemaining - 1);
        var coyote = Math.Max(0, state.CoyoteRemaining - 1);
        var droppedId = dropRemaining == 0 ? 0 : state.DroppedFootholdId;
        if (dropPressed && footholdId != 0)
        {
            droppedId = footholdId; dropRemaining = 25; footholdId = 0; y += 2 * UnitsPerPixel; vy = 60 * UnitsPerPixel;
        }
        var ladder = climbingId is null ? null : world.Ladders.Single(l => l.Id == climbingId);
        if (ladder is null && input.Vertical != 0 && !jumpPressed && !input.DropThrough && dropRemaining == 0)
        {
            ladder = world.Ladders.FirstOrDefault(l => Math.Abs((long)x - ToFixed(l.X)) <= 12 * UnitsPerPixel && y >= ToFixed(l.Y1) - 4 * UnitsPerPixel && y <= ToFixed(l.Y2) + 4 * UnitsPerPixel);
            if (ladder is not null) { climbingId = ladder.Id; footholdId = 0; vx = 0; vy = 0; coyote = 0; }
        }
        if (ladder is not null)
        {
            x = ToFixed(ladder.X);
            if (jumpPressed && world.JumpAllowed)
            {
                // 사다리에서 좌우+점프로 뛰어내릴 때는 누른 방향의 최고 속도로 떨어져 나간다.
                climbingId = null; ladder = null; vy = -jumpSpeed; footholdId = 0; vx = input.Horizontal * maxSpeed;
            }
            else
            {
                vx = 0; vy = input.Vertical * ClimbSpeed; y += Divide((long)vy * SubstepMs, 1000);
                var top = ToFixed(ladder.Y1); var bottom = ToFixed(ladder.Y2);
                if (y <= top && input.Vertical < 0 || y >= bottom && input.Vertical > 0)
                {
                    y = Math.Clamp(y, top, bottom); climbingId = null; vy = 0;
                    footholdId = GroundAt(world, x, y)?.Id ?? 0;
                }
                return Clamp(world, new PhysicsState(x, y, vx, vy, footholdId, climbingId, dropRemaining, droppedId, state.JumpHeld, state.DropHeld, climbingId is null ? Prone(footholdId, input) ? "prone" : "idle" : "climb", 0));
            }
        }
        else vx = Horizontal(world, vx, maxSpeed, footholdId != 0, input);
        // fixed-6: 점프 키를 누르고 있으면 지면에 닿을 때마다 다시 뛴다(원작 동작). 발판 끝 유예 중에도 뛸 수 있다.
        // 물속 헤엄치기는 이전처럼 누른 순간에만 한 번 올라간다.
        var canJump = world.JumpAllowed && !dropPressed && !input.DropThrough;
        var groundJump = canJump && input.Jump && (footholdId != 0 || coyote > 0 && !world.Swim);
        var swimJump = canJump && jumpPressed && world.Swim && footholdId == 0;
        if (groundJump || swimJump)
        {
            vy = -(world.Swim ? 120 * UnitsPerPixel : jumpSpeed); footholdId = 0; coyote = 0;
        }
        if (world.Swim && input.Vertical != 0) { vy = input.Vertical * SwimSpeed; footholdId = 0; }
        var oldX = x; var oldY = y;
        x += Divide((long)vx * SubstepMs, 1000);
        var ground = world.Footholds.FirstOrDefault(f => f.Id == footholdId);
        if (ground is not null)
        {
            if (!Supports(ground, x)) ground = world.Footholds.FirstOrDefault(f => (f.Id == ground.Previous || f.Id == ground.Next) && Supports(f, x));
            if (ground is not null) { y = Surface(ground, x); vy = 0; footholdId = ground.Id; }
            else { footholdId = 0; coyote = world.Swim ? 0 : CoyoteSubsteps; }
        }
        if (footholdId == 0)
        {
            if (world.Swim && input.Vertical == 0) vy = Divide((long)vy * 90, 100);
            if (!world.Swim || input.Vertical == 0) vy += Divide((long)(world.Swim ? Gravity / 4 : Gravity) * SubstepMs, 1000);
            vy = Math.Clamp(vy, world.Swim ? -120 * UnitsPerPixel : -jumpSpeed, world.Swim ? 120 * UnitsPerPixel : FallSpeed);
            y += Divide((long)vy * SubstepMs, 1000);
            var candidates = world.Footholds.Where(f => f.Id != droppedId && Supports(f, x));
            if (vy >= 0)
            {
                var landed = candidates.Where(f => oldY <= Surface(f, oldX) && y >= Surface(f, x)).OrderBy(f => Surface(f, x)).ThenBy(f => f.Id).FirstOrDefault();
                if (landed is not null) { y = Surface(landed, x); vy = 0; footholdId = landed.Id; coyote = 0; }
            }
            else
            {
                var headHeight = world.Height * UnitsPerPixel;
                var ceiling = candidates.Where(f => !f.OneWay && oldY - headHeight >= Surface(f, oldX) && y - headHeight <= Surface(f, x)).OrderByDescending(f => Surface(f, x)).ThenBy(f => f.Id).FirstOrDefault();
                if (ceiling is not null) { y = Surface(ceiling, x) + headHeight; vy = 0; }
            }
        }
        // fixed-5: 지면 action은 수평 입력으로 정한다. 키를 뗀 뒤 감속하며 미끄러지는 동안은 서기 자세다.
        var action = Prone(footholdId, input) ? "prone" : footholdId != 0 ? input.Horizontal == 0 ? "idle" : "walk" : world.Swim ? "swim" : vy < 0 ? "jump" : "fall";
        return Clamp(world, new PhysicsState(x, y, vx, vy, footholdId, climbingId, dropRemaining, droppedId, state.JumpHeld, state.DropHeld, action, footholdId != 0 ? 0 : coyote));
    }

    // fixed-5 수평 속도: 지상은 목표 속도로 가속하고 입력이 없거나 반대 방향이면 감속한다. 엎드리면 즉시 멈춘다.
    // 공중은 현재 속도를 유지하고 입력 방향으로 약하게만 가속한다. 수영은 기존처럼 입력 즉시 속도다.
    private static int Horizontal(PhysicsWorld world, int vx, int maxSpeed, bool grounded, PhysicsInput input)
    {
        if (world.Swim) return input.Horizontal * maxSpeed;
        if (!grounded) return input.Horizontal == 0 ? vx : Approach(vx, input.Horizontal * maxSpeed, AirAccelPerSubstep);
        if (Prone(1, input)) return 0;
        if (input.Horizontal == 0) return Approach(vx, 0, GroundDecelPerSubstep);
        return Approach(vx, input.Horizontal * maxSpeed, vx != 0 && Math.Sign(vx) != input.Horizontal ? GroundDecelPerSubstep : GroundAccelPerSubstep);
    }
    private static int Approach(int value, int target, int step) => value < target ? Math.Min(value + step, target) : Math.Max(value - step, target);

    // fixed-4: 지면에서 수평 입력 없이 아래(+1)만 누르고 점프·아래 점프가 없으면 엎드린다.
    // 시각 action만 바꾸며 이동·충돌·피격 bounds(HalfWidth/Height)는 바꾸지 않는다.
    private static bool Prone(int footholdId, PhysicsInput input) =>
        footholdId != 0 && input.Horizontal == 0 && input.Vertical > 0 && !input.Jump && !input.DropThrough;
    private static PhysicsState Clamp(PhysicsWorld world, PhysicsState state)
    {
        var bounds = world.Bounds;
        var x = Math.Clamp(state.X, ToFixed(bounds.X + world.HalfWidth), ToFixed(bounds.X + bounds.Width - world.HalfWidth));
        var y = Math.Clamp(state.Y, ToFixed(bounds.Y + world.Height), ToFixed(bounds.Y + bounds.Height));
        return state with { X = x, Y = y, Vx = x == state.X ? state.Vx : 0, Vy = y == state.Y ? state.Vy : 0 };
    }
    private static bool Supports(SirupSaga.Content.Foothold foothold, int x) => x >= ToFixed(foothold.X1) && x <= ToFixed(foothold.X2);
    private static int Surface(SirupSaga.Content.Foothold foothold, int x)
    {
        x = Math.Clamp(x, ToFixed(foothold.X1), ToFixed(foothold.X2));
        return checked(ToFixed(foothold.Y1) + Divide((long)(x - ToFixed(foothold.X1)) * (foothold.Y2 - foothold.Y1), foothold.X2 - foothold.X1));
    }
    private static SirupSaga.Content.Foothold? GroundAt(PhysicsWorld world, int x, int y) => world.Footholds.Where(f => Supports(f, x) && Math.Abs((long)y - Surface(f, x)) <= 2 * UnitsPerPixel).OrderBy(f => Math.Abs((long)y - Surface(f, x))).ThenBy(f => f.Id).FirstOrDefault();
    private static int Divide(long value, int divisor) => checked((int)(value / divisor));
    private static void Require(bool value, string code) { if (!value) throw new PhysicsException(code); }
}
