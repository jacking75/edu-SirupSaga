using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public static class NodeWorldAdmin
{
    public static void Map(WebApplication app)
    {
        app.MapPost("/internal/admin/execute",async(HttpContext context,IConfiguration configuration,NodeMembership membership,FrameRuntime runtime)=>
        {
            if(!await NodeServiceSecurity.CheckAsync(context,configuration,app.Environment))return Results.StatusCode(403);
            var command=await context.Request.ReadFromJsonAsync<WorldAdminForwardCommand>(context.RequestAborted);
            if(!membership.Enabled||!membership.Available||runtime.Status.FatalError is not null)return Results.Json(new{code="node_not_ready"},statusCode:409);
            if(command is null||command.Command.OperationId==Guid.Empty||!Guid.TryParse(command.SourceOwner.CharacterId,out _)||!Guid.TryParse(command.SourceOwner.AdmissionId,out _)||!Guid.TryParse(command.TargetOwner.CharacterId,out _)||!Guid.TryParse(command.TargetOwner.AdmissionId,out _)||!WorldAdminCommands.RequiresTargetActor(command.Command.Name)||command.Command.Arguments.Length>512||command.Command.TargetName.Length>24||command.SourceLocation.WorldId!=command.TargetLocation.WorldId||command.SourceLocation.ChannelId!=command.TargetLocation.ChannelId||command.SourceMap?.Mobs.Length>0)
                return Results.Json(new{code="admin_forward_invalid"},statusCode:400);
            var completed=new TaskCompletionSource<WorldAdminExecution>(TaskCreationOptions.RunContinuationsAsynchronously);
            if(!runtime.TryEnqueueWorldAdmin(command,completed))return Results.Json(new{code="admin_forward_queue_full"},statusCode:429);
            try{return Results.Json(await completed.Task.WaitAsync(context.RequestAborted));}
            catch(PersistenceException error){return Results.Json(new{code=error.Code},statusCode:409);}
        });
    }
}
