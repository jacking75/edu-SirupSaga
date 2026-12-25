using System.Text.Json;
using SirupSaga.Physics;

if (args.Length != 2)
{
    Console.Error.WriteLine("사용법: PhysicsTool replay-corpus.json result.json이다.");
    return 2;
}
var options = new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true };
var corpus = JsonSerializer.Deserialize<ReplayCase[]>(await File.ReadAllTextAsync(args[0]), options)!;
var results = new List<ReplayResult>();
foreach (var scenario in corpus)
{
    var frames = new List<PhysicsState>();
    try
    {
        PhysicsEngine.ValidateWorld(scenario.World);
        var state = scenario.Initial ?? PhysicsEngine.CreateState(scenario.World, scenario.StartX, scenario.StartY);
        var world = scenario.World;
        foreach (var segment in scenario.Segments)
        {
            world = world with { SpeedPercent = segment.SpeedPercent ?? world.SpeedPercent, JumpPercent = segment.JumpPercent ?? world.JumpPercent };
            if (segment.Ticks is < 1 or > 4096) throw new PhysicsException("invalid_replay_length");
            for (var tick = 0; tick < segment.Ticks; tick++)
            {
                state = PhysicsEngine.StepTick(world, state, segment.Input);
                frames.Add(state);
            }
        }
        results.Add(new ReplayResult(scenario.CaseId, null, frames));
    }
    catch (PhysicsException error) { results.Add(new ReplayResult(scenario.CaseId, error.Code, frames)); }
}
Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(args[1]))!);
await File.WriteAllTextAsync(args[1], JsonSerializer.Serialize(results, options) + "\n");
Console.WriteLine($"C# collision replay {results.Count}개를 실행했다.");
return 0;

internal sealed record ReplaySegment(int Ticks, PhysicsInput Input, int? SpeedPercent = null, int? JumpPercent = null);
internal sealed record ReplayCase(string CaseId, PhysicsWorld World, int StartX, int StartY, PhysicsState? Initial, ReplaySegment[] Segments);
internal sealed record ReplayResult(string CaseId, string? Error, List<PhysicsState> Frames);
