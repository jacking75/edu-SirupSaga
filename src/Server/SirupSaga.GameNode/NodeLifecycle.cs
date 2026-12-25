using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public sealed record NodeDrainCommand(NodeIdentity Node,string Action,bool CloseSessions=false,bool Shutdown=false);
public static class NodeLifecycle
{
    public static void Map(WebApplication app)
    {
        app.MapPost("/internal/node/drain",async(HttpContext context,IConfiguration configuration,NodeMembership membership,FrameRuntime runtime,GameRepository repository)=>
        {
            if(!await NodeServiceSecurity.CheckAsync(context,configuration,app.Environment))return Results.StatusCode(403);
            var command=await context.Request.ReadFromJsonAsync<NodeDrainCommand>(context.RequestAborted);
            if(command is null || command.Action!="drain" || command.Node!=membership.Identity || command.Shutdown&&!command.CloseSessions)
                return Results.Json(new{code="node_drain_invalid"},statusCode:400);
            if(!membership.Enabled || !membership.Available || runtime.Status.FatalError is not null)
                return Results.Json(new{code="node_not_ready"},statusCode:409);
            try
            {
                var node=await repository.SetNodeDrainingAsync(membership.Identity,true,context.RequestAborted);
                if(command.CloseSessions)runtime.RequestDrain(command.Shutdown?app.Lifetime.StopApplication:null);
                return Results.Json(new{code="node_draining",node,closing=runtime.DrainRequested},statusCode:202);
            }
            catch(PersistenceException error){return Results.Json(new{code=error.Code},statusCode:409);}
        });
    }
}
