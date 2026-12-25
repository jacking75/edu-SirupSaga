using Microsoft.AspNetCore.ResponseCompression;
using SirupSaga.Content;
using SirupSaga.Api;
using SirupSaga.Persistence;
using Mmo.Data;
using System.Text.Json;
using SirupSaga.Transport;

if (args.Length == 2 && args[0] == "--export-api-schema")
{
    var path = Path.GetFullPath(args[1]);
    Directory.CreateDirectory(Path.GetDirectoryName(path)!);
    await File.WriteAllTextAsync(path, ApiSchema.Build().ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + "\n");
    return;
}
var migrate = args.Contains("--migrate");
var builder = WebApplication.CreateBuilder(args.Where(value => value != "--migrate").ToArray());
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 8192);
var contentRoot = builder.Configuration["ContentCatalogRoot"] ?? FindContentRoot();
builder.Services.AddSingleton(ContentCatalog.Load(contentRoot));
var database = new DbOptions { AutoMigrate = false, ConnectionString = "Data Source=" + Path.Combine(Path.GetDirectoryName(contentRoot)!, ".runtime", "sirupsaga-p02.sqlite") };
Directory.CreateDirectory(Path.Combine(Path.GetDirectoryName(contentRoot)!, ".runtime"));
builder.Configuration.GetSection("Database").Bind(database);
database.AutoMigrate = false;
builder.Services.AddSingleton(PersistenceSetup.Create(database));
builder.Services.AddSingleton(service => new GameRepository(service.GetRequiredService<IDbSessionFactory>(), service.GetRequiredService<ContentCatalog>().Items, service.GetRequiredService<ContentCatalog>().Abilities));
builder.Services.AddSingleton(_=>new ServiceClient(builder.Configuration["Coordinator:BaseUrl"],builder.Configuration.GetSection("Coordinator:Replicas").Get<string[]>()));
builder.Services.ConfigureHttpJsonOptions(options => options.SerializerOptions.Converters.Add(new Int64StringConverter()));
ApiRateLimits.Add(builder.Services, builder.Configuration);
// 콘텐츠 pack 응답 압축(CL27): 규칙 JSON이 합계 약 17MB라 압축 없이는 로그인 화면까지 전송량 예산(6MB)을 넘는다.
// 인증·세션 응답에는 쓰지 않고 공개 콘텐츠 경로(/api/content)에만 쓴다(아래 UseWhen). Fastest(brotli 1)는 6MB를 1.5MB로만 줄여 Optimal을 쓴다(측정은 CL27 기록).
builder.Services.AddResponseCompression(options =>
{
    options.MimeTypes = ["application/json"];
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
});
builder.Services.Configure<BrotliCompressionProviderOptions>(options => options.Level = System.IO.Compression.CompressionLevel.Optimal);
builder.Services.Configure<GzipCompressionProviderOptions>(options => options.Level = System.IO.Compression.CompressionLevel.Optimal);
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
var app = builder.Build();
if (migrate)
{
    await app.Services.GetRequiredService<GameRepository>().MigrateAsync(CancellationToken.None);
    Console.WriteLine("명시적 DB migration을 완료했다.");
    return;
}
app.UseWhen(context => context.Request.Path.StartsWithSegments("/api/content"), branch => branch.UseResponseCompression());
app.UseRouting();
app.UseRateLimiter();
app.Use(async (context, next) =>
{
    try
    {
        if (context.Request.Path.StartsWithSegments("/api") && context.Request.Method is not ("GET" or "HEAD") && !RequestSecurity.CheckCsrf(context, builder.Configuration))
        {
            context.Response.StatusCode = 403;
            await context.Response.WriteAsJsonAsync(new ApiProblem("CsrfRejected", "요청 Origin과 CSRF 토큰을 확인해야 한다."));
            return;
        }
        await next(context);
    }
    catch (PersistenceException error)
    {
        context.Response.StatusCode = error.Code switch
        {
            "invalid_credentials" or "SessionInvalid" or "Unauthorized" => 401,
            "login_locked" => 429,
            "channel_full" or "character_active" or "account_active" or "character_name_exists" or "account_exists" => 409,
            _ => 400
        };
        await context.Response.WriteAsJsonAsync(new ApiProblem(error.Code, error.Code));
    }
    catch (ServiceResponseException error)
    {
        context.Response.StatusCode = 409;
        await context.Response.WriteAsJsonAsync(new ApiProblem(error.Code, error.Code));
    }
});
app.MapGet("/health", () => Results.Ok(new { service = "SirupSaga.Api", status = "ready" }));
app.MapGet("/api/openapi.json", () => Results.Json(ApiSchema.Build()));
app.MapGet("/api/auth/csrf", (HttpContext context) =>
{
    var nonce = Convert.ToHexStringLower(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
    context.Response.Cookies.Append(RequestSecurity.CsrfCookie, nonce, RequestSecurity.Cookie(context, app.Environment));
    context.Response.Headers.CacheControl = "no-store";
    return Results.Ok(new CsrfResponse(nonce));
});
app.MapGet("/api/content/preview", (ContentCatalog catalog) => Results.Json(catalog.Preview(), ContentCatalog.JsonOptions));
app.MapGet("/api/content/rules/combat", (ContentCatalog catalog) =>
{
    using var rules = catalog.ReadRuleEvidence("combat");
    return Results.Json(rules.RootElement.Clone(), ContentCatalog.JsonOptions);
});
app.MapGet("/api/content/rules/items", (ContentCatalog catalog) =>
{
    using var rules = catalog.ReadRuleEvidence("items");
    return Results.Json(rules.RootElement.Clone(), ContentCatalog.JsonOptions);
});
app.MapGet("/api/content/rules/abilities", (ContentCatalog catalog) =>
{
    using var rules = catalog.ReadRuleEvidence("abilities");
    return Results.Json(rules.RootElement.Clone());
});
app.MapGet("/api/content/rules/npcs", (ContentCatalog catalog) =>
{
    using var rules = catalog.ReadRuleEvidence("npcs");
    return Results.Json(rules.RootElement.Clone(), ContentCatalog.JsonOptions);
});
// 이벤트 규칙(PQ 입장 NPC·맵·배 노선). 정식 클라이언트의 이벤트 표현이 ID를 하드코딩하지 않고 이 pack으로 조회한다(CL21).
app.MapGet("/api/content/rules/events", (ContentCatalog catalog) =>
{
    using var rules = catalog.ReadRuleEvidence("events");
    return Results.Json(rules.RootElement.Clone(), ContentCatalog.JsonOptions);
});
app.MapGet("/api/content/evidence/{name}", (string name, ContentCatalog catalog) =>
{
    if (name is not ("source-manifest" or "migration-cards" or "references" or "source-index" or "code-reference-cards" or "runtime-content-cards"))
        return Results.NotFound();
    using var evidence = catalog.ReadEvidence(name);
    return Results.Json(evidence.RootElement.Clone(), ContentCatalog.JsonOptions);
});
async Task<AccountView> Register(RegisterRequest request, GameRepository repository, CancellationToken cancellation)
{
    if (request.Username is null || request.Password is null) throw new PersistenceException("invalid_request");
    return await repository.RegisterAsync(request.Username, request.Password, request.EulaAccepted, string.IsNullOrEmpty(request.Pin) ? null : request.Pin, cancellation);
}
app.MapPost("/api/accounts", Register).RequireRateLimiting("auth");
app.MapPost("/api/accounts/register", Register).RequireRateLimiting("auth");
async Task<IResult> Login(LoginRequest request, HttpContext context, GameRepository repository, CancellationToken cancellation)
{
    if (request.Username is null || request.Password is null) throw new PersistenceException("invalid_credentials");
    var result = await repository.LoginAsync(request.Username, request.Password, string.IsNullOrEmpty(request.Pin) ? null : request.Pin, cancellation);
    context.Response.Cookies.Append(RequestSecurity.SessionCookie, result.SessionToken, RequestSecurity.Cookie(context, app.Environment));
    context.Response.Headers.CacheControl = "no-store";
    return Results.Ok(new LoginResponse(result.Account, result.ExpiresAt));
}
app.MapPost("/api/auth/login", Login).RequireRateLimiting("auth");
app.MapPost("/api/accounts/login", Login).RequireRateLimiting("auth");
var authenticated = app.MapGroup("/api");
authenticated.AddEndpointFilter(async (context, next) =>
{
    var token = context.HttpContext.Request.Cookies[RequestSecurity.SessionCookie] ?? "";
    if (token.Length != 64 || token.Any(character => !char.IsAsciiHexDigit(character)))
        return Results.Json(new ApiProblem("SessionInvalid", "로그인이 필요하다."), statusCode: 401);
    var account = await context.HttpContext.RequestServices.GetRequiredService<GameRepository>().GetSessionAsync(token, context.HttpContext.RequestAborted);
    if (account is null) return Results.Json(new ApiProblem("SessionInvalid", "로그인이 필요하다."), statusCode: 401);
    context.HttpContext.Items["account"] = account;
    context.HttpContext.Items["session-token"] = token;
    return await next(context);
});
static string AccountId(HttpContext context) => ((AccountView)context.Items["account"]!).AccountId;
async Task<IResult> Logout(HttpContext context, GameRepository repository, CancellationToken cancellation)
{
    await repository.LogoutAsync((string)context.Items["session-token"]!, cancellation);
    context.Response.Cookies.Delete(RequestSecurity.SessionCookie, RequestSecurity.Cookie(context, app.Environment));
    return Results.Ok(new { loggedOut = true });
}
authenticated.MapPost("/auth/logout", Logout);
authenticated.MapPost("/accounts/logout", Logout);
authenticated.MapGet("/worlds", async (GameRepository repository, CancellationToken cancellation) => await repository.GetWorldsAsync(cancellation));
authenticated.MapGet("/worlds/{worldId:int}/channels", async (int worldId, GameRepository repository, CancellationToken cancellation) => await repository.GetChannelsAsync(worldId, cancellation));
authenticated.MapGet("/worlds/{worldId:int}/characters", async (int worldId, HttpContext context, GameRepository repository, CancellationToken cancellation) =>
    (await repository.GetCharactersAsync(AccountId(context), cancellation)).Where(character => character.WorldId == worldId));
authenticated.MapGet("/characters", async (HttpContext context, GameRepository repository, CancellationToken cancellation) => await repository.GetCharactersAsync(AccountId(context), cancellation));
authenticated.MapGet("/characters/{characterId}/inventory", async (string characterId, HttpContext context, GameRepository repository, CancellationToken cancellation) =>
{
    if (!Guid.TryParse(characterId, out var id) || !(await repository.GetCharactersAsync(AccountId(context), cancellation)).Any(character => Guid.Parse(character.CharacterId) == id))
        throw new PersistenceException("character_not_found");
    context.Response.Headers.CacheControl = "no-store";
    return (await repository.LoadAssetCharacterAsync(id.ToString(), cancellation)).Inventory;
});
authenticated.MapGet("/characters/appearance-options", () => GameRepository.AppearanceOptions);
authenticated.MapGet("/characters/{characterId}/ability-state", async (string characterId, HttpContext context, GameRepository repository, CancellationToken cancellation) =>
{
    if (!Guid.TryParse(characterId, out var id) || !(await repository.GetCharactersAsync(AccountId(context), cancellation)).Any(character => Guid.Parse(character.CharacterId) == id))
        throw new PersistenceException("character_not_found");
    context.Response.Headers.CacheControl = "no-store";
    var assets = await repository.LoadAssetCharacterAsync(id.ToString(), cancellation);
    return new AbilityCharacterSnapshot(assets, assets.Abilities ?? AbilitySnapshot.Empty);
});
authenticated.MapGet("/characters/{characterId}/npc-state", async (string characterId, HttpContext context, GameRepository repository, CancellationToken cancellation) =>
{
    if (!Guid.TryParse(characterId, out var id) || !(await repository.GetCharactersAsync(AccountId(context), cancellation)).Any(character => Guid.Parse(character.CharacterId) == id))
        throw new PersistenceException("character_not_found");
    context.Response.Headers.CacheControl = "no-store";
    return await repository.LoadNpcCharacterAsync(id.ToString(), cancellation);
});
authenticated.MapPost("/characters", async (CreateCharacterRequest request, HttpContext context, GameRepository repository, CancellationToken cancellation) =>
{
    if (request.Name is null) throw new PersistenceException("invalid_name");
    return await repository.CreateCharacterAsync(AccountId(context), request.Name, request.WorldId, new Appearance(request.Skin, request.Face, request.Hair, request.Gender), cancellation);
});
authenticated.MapDelete("/characters/{characterId}", async (string characterId, HttpContext context, GameRepository repository, CancellationToken cancellation) =>
{
    await repository.DeleteCharacterAsync(AccountId(context), characterId, cancellation);
    return Results.Ok(new { deleted = true });
});
async Task<TicketResult> IssueTicket(AdmissionRequest request, HttpContext context, GameRepository repository, CancellationToken cancellation)
{
    if (request.CharacterId is null) throw new PersistenceException("invalid_id");
    return await repository.IssueTicketAsync(AccountId(context), request.WorldId, request.CharacterId, request.ChannelId, cancellation);
}
authenticated.MapPost("/admissions", IssueTicket).RequireRateLimiting("ticket");
authenticated.MapPost("/game-tickets", IssueTicket).RequireRateLimiting("ticket");
authenticated.MapPost("/transfers/{transferId:guid}/resume", async (Guid transferId, ResumeTransferRequest request, HttpContext context, GameRepository repository, ServiceClient client, CancellationToken cancellation) =>
{
    if (request.ChannelId is not > 0) throw new PersistenceException("channel_required");
    var accountId = AccountId(context);
    await repository.LoadOwnedTransferAsync(accountId, transferId, request.ChannelId.Value, cancellation);
    var receipt = await client.PostAsync<TransferReceipt>(builder.Configuration["Coordinator:BaseUrl"] ?? "http://127.0.0.1:25048", "/internal/transfers/recover-for-account",
        new { accountId, transferId, channelId = request.ChannelId.Value }, cancellation);
    if (receipt is null) throw new PersistenceException("transfer_not_found");
    return await repository.IssueTransferResumeTicketAsync(accountId, transferId, request.ChannelId.Value, cancellation);
}).RequireRateLimiting("ticket");
app.MapPost("/internal/tickets/consume", async (HttpContext context, GameRepository repository, CancellationToken cancellation) =>
{
    if (!await RequestSecurity.CheckInternalAsync(context, builder.Configuration, app.Environment))
        return Results.Json(new ApiProblem("ServiceIdentityRejected", "내부 서비스 인증을 통과하지 못했다."), statusCode: 403);
    var request = await context.Request.ReadFromJsonAsync<ConsumeTicketRequest>(cancellation);
    if (request?.Ticket is null) return Results.BadRequest(new ApiProblem("TicketInvalid", "ticket body가 필요하다."));
    var resumed = await repository.ConsumeTransferResumeTicketAsync(request.Ticket, new(request.GatewayId, request.SessionId, request.SessionGeneration), request.ExpectedChannelId, cancellation);
    return Results.Ok(resumed ?? await repository.ConsumeTicketAsync(request.Ticket, request.ExpectedChannelId, cancellation));
});
app.MapPost("/internal/admissions/cancel", async (HttpContext context, GameRepository repository, CancellationToken cancellation) =>
{
    if (!await RequestSecurity.CheckInternalAsync(context, builder.Configuration, app.Environment))
        return Results.Json(new ApiProblem("ServiceIdentityRejected", "내부 서비스 인증을 통과하지 못했다."), statusCode: 403);
    var request = await context.Request.ReadFromJsonAsync<ReleaseAdmissionRequest>(cancellation);
    if (request?.AdmissionId is null) return Results.BadRequest(new ApiProblem("AdmissionInvalid", "admission body가 필요하다."));
    await repository.CancelAdmissionAsync(request.AdmissionId, cancellation);
    return Results.Ok(new { cancelled = true });
});
app.Run();

static string FindContentRoot()
{
    for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
    {
        var candidate = Path.Combine(directory.FullName, "content");
        if (File.Exists(Path.Combine(candidate, "preview.json"))) return candidate;
    }
    throw new DirectoryNotFoundException("content/preview.json을 찾을 수 없다. ContentCatalogRoot를 설정한다.");
}
