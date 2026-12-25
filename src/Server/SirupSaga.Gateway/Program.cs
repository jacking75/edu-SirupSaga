using System.Net.WebSockets;
using SirupSaga.Gateway;
using SirupSaga.Transport;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton<NodeRelay>();
builder.Services.AddSingleton<AdmissionApi>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<NodeRelay>());
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
var app = builder.Build();
app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });
app.MapGet("/health", ([Microsoft.AspNetCore.Mvc.FromServices] NodeRelay relay) => Results.Json(new { ready = relay.Connected }));
app.Map("/game", async (HttpContext context, [Microsoft.AspNetCore.Mvc.FromServices] NodeRelay relay) =>
{
    if (!context.WebSockets.IsWebSocketRequest) { context.Response.StatusCode = 400; return; }
    string origin = context.Request.Headers.Origin.ToString();
    string[] allowed = (builder.Configuration["Gateway:Origins"] ?? "http://localhost:25041,http://127.0.0.1:25041").Split(',');
    if (!allowed.Contains(origin, StringComparer.Ordinal)) { context.Response.StatusCode = 403; return; }
    if (!relay.Connected) { context.Response.StatusCode = 503; return; }
    using WebSocket socket = await context.WebSockets.AcceptWebSocketAsync();
    var session = new GatewaySession(socket, relay, context.RequestAborted, context.RequestServices.GetRequiredService<ILogger<GatewaySession>>());
    await session.RunAsync();
});
app.Run();
