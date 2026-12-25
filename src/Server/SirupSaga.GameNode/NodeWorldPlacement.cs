using SirupSaga.Content;

namespace SirupSaga.GameNode;

public static class NodeWorldPlacement
{
    public static void Map(WebApplication app)
    {
        app.MapPost("/internal/world/place",async(HttpContext context,IConfiguration configuration,NodeMembership membership,FrameRuntime runtime,ContentCatalog content)=>
        {
            if(!await NodeServiceSecurity.CheckAsync(context,configuration,app.Environment))return Results.StatusCode(403);
            var command=await context.Request.ReadFromJsonAsync<WorldPlacementCommand>(context.RequestAborted);
            if(!membership.Enabled || !membership.Available || runtime.Status.FatalError is not null)return Results.Json(new{code="node_not_ready"},statusCode:409);
            if(command is null || command.OperationId==Guid.Empty || command.CharacterId==Guid.Empty || command.OwnerEpoch<=0 ||
                !content.Preview().Maps.Any(map=>map.MapId==command.MapId && command.X>=map.Bounds.X && (long)command.X<(long)map.Bounds.X+map.Bounds.Width && command.Y>=map.Bounds.Y && (long)command.Y<=(long)map.Bounds.Y+map.Bounds.Height))
                return Results.Json(new{code="placement_invalid"},statusCode:400);
            return runtime.TryEnqueueWorldPlacement(command)
                ?Results.Json(new{code="placement_queued",command.OperationId},statusCode:202)
                :Results.Json(new{code="placement_queue_full"},statusCode:429);
        });
    }
}
