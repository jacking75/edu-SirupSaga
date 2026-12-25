using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.World;
using SirupSaga.Transport;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 8192);
var root = builder.Configuration["ContentCatalogRoot"] ?? FindContentRoot();
var content = ContentCatalog.Load(root);
var options = new DbOptions { AutoMigrate = false, ConnectionString = "Data Source=" + Path.Combine(Path.GetDirectoryName(root)!, ".runtime", "sirupsaga-p02.sqlite") };
builder.Configuration.GetSection("Database").Bind(options); options.AutoMigrate = false;
builder.Services.AddSingleton(PersistenceSetup.Create(options));
builder.Services.AddSingleton(content);
builder.Services.AddSingleton(sp => new GameRepository(sp.GetRequiredService<IDbSessionFactory>(), content.Items, content.Abilities));
builder.Services.AddSingleton<CoordinatorOwner>();
builder.Services.AddSingleton(_=>new ServiceClient(builder.Configuration["Coordinator:BaseUrl"],builder.Configuration.GetSection("Coordinator:Replicas").Get<string[]>()));
builder.Services.AddHostedService(sp => sp.GetRequiredService<CoordinatorOwner>());
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
var app = builder.Build();
app.Use(async (context, next) =>
{
    try
    {
        if (context.Request.Path.StartsWithSegments("/internal") && !await CoordinatorSecurity.CheckAsync(context, builder.Configuration, app.Environment))
        { context.Response.StatusCode = 403; await context.Response.WriteAsJsonAsync(new { code = "service_auth_rejected" }); return; }
        await next(context);
    }
    catch (PersistenceException error)
    { context.Response.StatusCode = 409; await context.Response.WriteAsJsonAsync(new { code = error.Code }); }
    catch (ServiceResponseException error)
    { context.Response.StatusCode = 409; await context.Response.WriteAsJsonAsync(new { code = error.Code }); }
});
app.MapGet("/health", (CoordinatorOwner owner) => Results.Ok(new { service = "SirupSaga.World", status = "ready",coordinator=owner.Status }));
app.MapPost("/internal/coordinator/fence", async (WorldRequest request, CoordinatorOwner owner, CancellationToken ct) => await owner.ReadFenceAsync(request.WorldId, ct));
app.MapPost("/internal/routes/admission", async (AdmissionRequest request, GameRepository repo, CancellationToken ct) => await repo.ResolveAdmissionRouteAsync(request.AdmissionId, ct));
app.MapPost("/internal/routes/bootstrap", async (WorldRequest request, GameRepository repo, CancellationToken ct) => await repo.ResolveBootstrapNodeAsync(request.WorldId, ct));
app.MapPost("/internal/routes/map", async (CombatLocation location, GameRepository repo, CancellationToken ct) => await repo.ResolveMapRouteAsync(location, ct));
app.MapPost("/internal/nodes/register", async (NodeRegistration request, GameRepository repo, CancellationToken ct) => await repo.RegisterNodeAsync(request, ct));
app.MapPost("/internal/nodes/heartbeat", async (NodeIdentity request, GameRepository repo, CancellationToken ct) => await repo.RenewNodeAsync(request, ct));
app.MapPost("/internal/nodes/drain", async (DrainRequest request, GameRepository repo, CancellationToken ct) => await repo.SetNodeDrainingAsync(request.Node, request.Draining, ct));
app.MapPost("/internal/maps/release", async (MapLeaseFence request, GameRepository repo, CancellationToken ct) => { await repo.ReleaseEmptyMapLeaseAsync(request, ct); return Results.Ok(); });
app.MapPost("/internal/transfers/prepare", async (TransferPrepareCommand request, GameRepository repo, CancellationToken ct) => await repo.PrepareTransferAsync(request, ct));
app.MapPost("/internal/transfers/ready", async (TransferStepCommand request, GameRepository repo, CancellationToken ct) => await repo.MarkTransferTargetReadyAsync(request, ct));
app.MapPost("/internal/transfers/commit", async (TransferStepCommand request, GameRepository repo, CancellationToken ct) => await repo.CommitTransferAsync(request, ct));
app.MapPost("/internal/transfers/activate", async (TransferStepCommand request, GameRepository repo, CancellationToken ct) => await repo.ActivateTransferAsync(request, ct));
app.MapPost("/internal/transfers/cancel", async (TransferStepCommand request, GameRepository repo, CancellationToken ct) => await repo.CancelTransferAsync(request, ct));
app.MapPost("/internal/transfers/query", async (TransferRequest request, GameRepository repo, CancellationToken ct) => await repo.QueryTransferAsync(request.TransferId, ct));
app.MapPost("/internal/transfers/load", async (TransferLoadRequest request, GameRepository repo, CancellationToken ct) => await repo.LoadTransferredCharacterAsync(request.TransferId, request.Target, ct));
app.MapPost("/internal/transfers/recover", async (CoordinatorFence request, GameRepository repo, CancellationToken ct) => await repo.RecoverTransfersAsync(request, ct));
app.MapPost("/internal/transfers/recover-committed", async (TransferRecoveryCommand request, GameRepository repo, CancellationToken ct) => await repo.RecoverCommittedTransferAsync(request, ct));
app.MapPost("/internal/transfers/recover-for-account", async (AccountTransferRecoveryRequest request, GameRepository repo, CoordinatorOwner owner, ServiceClient client, CancellationToken ct) =>
{
    var receipt = await repo.LoadOwnedTransferAsync(request.AccountId, request.TransferId, request.ChannelId, ct);
    var coordinator = await owner.ReadFenceAsync(receipt.TargetMap.Location.WorldId, ct);
    var target = await repo.ResolveMapRouteAsync(receipt.TargetMap.Location, ct);
    receipt = await repo.RecoverCommittedTransferAsync(new(request.TransferId, coordinator, target.Fence), ct);
    var ready = await client.PostAsync<TargetReadinessResult>(target.Node.HttpBase, "/internal/transfers/ready", new { transferId = request.TransferId, contentHash = receipt.ContentHash }, ct);
    if (ready?.Ready != true) throw new PersistenceException("target_not_ready");
    return receipt;
});
await app.Services.GetRequiredService<CoordinatorOwner>().InitializeAsync(CancellationToken.None);
await app.RunAsync();

static string FindContentRoot()
{
    for (var d = new DirectoryInfo(Environment.CurrentDirectory); d is not null; d = d.Parent)
        if (File.Exists(Path.Combine(d.FullName, "content", "manifest.json"))) return Path.Combine(d.FullName, "content");
    throw new InvalidOperationException("content_root_missing");
}
public sealed record WorldRequest(int WorldId);
public sealed record AdmissionRequest(string AdmissionId);
public sealed record DrainRequest(NodeIdentity Node, bool Draining);
public sealed record TransferRequest(Guid TransferId);
public sealed record TransferLoadRequest(Guid TransferId, NodeIdentity Target);
public sealed record AccountTransferRecoveryRequest(string AccountId, Guid TransferId, int ChannelId);
public sealed record TargetReadinessResult(bool Ready);
