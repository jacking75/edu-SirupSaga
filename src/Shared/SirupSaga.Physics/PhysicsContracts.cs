using SirupSaga.Content;

namespace SirupSaga.Physics;

public sealed record PhysicsWorld(Bounds Bounds, Foothold[] Footholds, Ladder[] Ladders, bool Swim = false, bool JumpAllowed = true, int HalfWidth = 11, int Height = 46, int SpeedPercent = 100, int JumpPercent = 100)
{
    public static PhysicsWorld FromMap(MapContent map, bool? swim = null, bool? jumpAllowed = null)
    {
        var world = new PhysicsWorld(map.Bounds, map.Footholds, map.Ladders, swim ?? map.Rules?.Swim ?? false, jumpAllowed ?? map.Rules?.JumpAllowed ?? true);
        PhysicsEngine.ValidateWorld(world);
        return world;
    }
}
public sealed record PhysicsInput(int Horizontal = 0, int Vertical = 0, bool Jump = false, bool DropThrough = false);
public sealed record PhysicsState(int X, int Y, int Vx = 0, int Vy = 0, int FootholdId = 0, string? ClimbingId = null, int DropRemaining = 0, int DroppedFootholdId = 0, bool JumpHeld = false, bool DropHeld = false, string Action = "idle", int CoyoteRemaining = 0);
public sealed class PhysicsException(string code) : Exception(code)
{
    public string Code { get; } = code;
}
