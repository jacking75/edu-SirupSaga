using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public sealed record TransferReadinessRequest(Guid TransferId,string ContentHash);
public sealed record TransferReadinessResult(bool Ready);
public static class TransferReadiness
{
    public static void Map(WebApplication app)
    {
        app.MapPost("/internal/transfers/ready",async(HttpContext context,IConfiguration configuration,NodeMembership membership,FrameRuntime runtime,GameRepository repository,SirupSaga.Content.ContentCatalog content)=>
        {
            if(!await NodeServiceSecurity.CheckAsync(context,configuration,app.Environment))return Results.StatusCode(403);
            var request=await context.Request.ReadFromJsonAsync<TransferReadinessRequest>(context.RequestAborted);
            if(!membership.Enabled || !membership.Available || request is null || request.ContentHash!=content.Preview().ContentHash || runtime.Status.FatalError is not null)
                return Results.Json(new{code="target_not_ready"},statusCode:409);
            var receipt=await repository.QueryTransferAsync(request.TransferId,context.RequestAborted);
            if(receipt is null || receipt.TargetMap.Owner!=membership.Identity || receipt.ContentHash!=request.ContentHash || receipt.State is not("Prepared" or "TargetReady" or "OwnerTransferred" or "Activated"))
                return Results.Json(new{code="transfer_target_mismatch"},statusCode:409);
            var route=await repository.ResolveMapRouteAsync(receipt.TargetMap.Location,context.RequestAborted);
            if(route.Fence!=receipt.TargetMap || runtime.Status.Sessions>=configuration.GetValue("Distributed:SessionLimit",4096))
                return Results.Json(new{code="target_capacity_or_lease"},statusCode:409);
            membership.Track(route);return Results.Ok(new TransferReadinessResult(true));
        });
    }
}
