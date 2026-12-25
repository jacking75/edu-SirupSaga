using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace SirupSaga.Api;

public static class ApiRateLimits
{
    public static void Add(IServiceCollection services, IConfiguration configuration)
    {
        var authLimit = Limit(configuration, "Api:AuthRequestsPerMinute", 30);
        var ticketLimit = Limit(configuration, "Api:TicketRequestsPerMinute", 60);
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy("auth", context => Partition(context, authLimit));
            options.AddPolicy("ticket", context => Partition(context, ticketLimit));
            options.OnRejected = async (context, cancellation) =>
            {
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retry))
                    context.HttpContext.Response.Headers.RetryAfter = Math.Max(1, (int)Math.Ceiling(retry.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                await context.HttpContext.Response.WriteAsJsonAsync(new ApiProblem("rate_limited", "요청이 많다. 잠시 뒤 다시 시도한다."), cancellation);
            };
        });
    }

    private static RateLimitPartition<string> Partition(HttpContext context, int limit) => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = limit, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true
        });

    private static int Limit(IConfiguration configuration, string key, int fallback)
    {
        var value = configuration.GetValue<int?>(key) ?? fallback;
        if (value is < 1 or > 100_000) throw new InvalidOperationException($"{key}는 1~100000 범위여야 한다.");
        return value;
    }
}
