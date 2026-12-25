using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Persistence;

internal static class CoordinatorHttpChecks
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static async Task Run(GameRepository repo, IDbSessionFactory sessions, DbOptions options)
    {
        await using (var s = await sessions.OpenAsync(CancellationToken.None))
        { await using var command = s.Connection.CreateCommand(); command.CommandText = "UPDATE WorldCoordinatorLeases SET LeaseUntil=0 WHERE WorldId=1"; await command.ExecuteNonQueryAsync(); }
        var secret = RandomNumberGenerator.GetBytes(32);
        var start = new ProcessStartInfo("dotnet") { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true };
        start.ArgumentList.Add(Path.GetFullPath(".runtime/p11-server/bin/SirupSaga.World/debug/SirupSaga.World.dll"));
        start.Environment["Database__Provider"] = options.Provider.ToString(); start.Environment["Database__ConnectionString"] = options.ConnectionString;
        start.Environment["ContentCatalogRoot"] = Path.GetFullPath("content"); start.Environment["ASPNETCORE_ENVIRONMENT"] = "Development";
        start.Environment["ASPNETCORE_URLS"] = "http://127.0.0.1:6394"; start.Environment["World__PublicHttp"] = "http://127.0.0.1:6394";
        start.Environment["World__Id"] = "api-coordinator"; start.Environment["SirupSaga__ServiceKey"] = Convert.ToBase64String(secret);
        using var process = Process.Start(start) ?? throw new PersistenceException("http_process_missing");
        var stdout = process.StandardOutput.ReadToEndAsync(); var stderr = process.StandardError.ReadToEndAsync();
        try
        {
            using var client = new HttpClient { BaseAddress = new("http://127.0.0.1:6394"), Timeout = TimeSpan.FromSeconds(5) };
            bool ready = false;
            for (int i = 0; i < 100; i++)
            {
                if (process.HasExited) throw new PersistenceException("http_process_exited");
                try { ready = (await client.GetAsync("/health")).IsSuccessStatusCode; if (ready) break; } catch (HttpRequestException) { }
                await Task.Delay(100);
            }
            if (!ready) throw new PersistenceException("http_start_timeout");
            HttpRequestMessage Signed(string path, object payload, string? nonce = null)
            {
                var body = JsonSerializer.SerializeToUtf8Bytes(payload, Json); var timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(System.Globalization.CultureInfo.InvariantCulture);
                nonce ??= Guid.NewGuid().ToString("D"); var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = new ByteArrayContent(body) };
                request.Content.Headers.ContentType = new("application/json"); request.Headers.Add("X-Service-Timestamp", timestamp); request.Headers.Add("X-Service-Nonce", nonce);
                request.Headers.Add("X-Service-Signature", Convert.ToHexStringLower(HMACSHA256.HashData(secret, Encoding.UTF8.GetBytes(timestamp + "\n" + nonce + "\n" + Convert.ToHexStringLower(SHA256.HashData(body)))))); return request;
            }
            async Task<T> Post<T>(string path, object payload)
            {
                using var request = Signed(path, payload); using var response = await client.SendAsync(request);
                if (!response.IsSuccessStatusCode) throw new PersistenceException("http_" + path.Split('/').Last() + "_" + (int)response.StatusCode);
                return await response.Content.ReadFromJsonAsync<T>(Json) ?? throw new PersistenceException("http_payload_missing");
            }
            using (var rejected = await client.PostAsJsonAsync("/internal/coordinator/fence", new { worldId = 1 }))
                if (rejected.StatusCode != HttpStatusCode.Forbidden) throw new PersistenceException("http_missing_auth_allowed");
            var nonce = Guid.NewGuid().ToString("D");
            using (var first = await client.SendAsync(Signed("/internal/coordinator/fence", new { worldId = 1 }, nonce)))
                if (!first.IsSuccessStatusCode) throw new PersistenceException("http_signed_auth_failed");
            using (var replay = await client.SendAsync(Signed("/internal/coordinator/fence", new { worldId = 1 }, nonce)))
                if (replay.StatusCode != HttpStatusCode.Forbidden) throw new PersistenceException("http_nonce_replay_allowed");
            var fence = await Post<CoordinatorFence>("/internal/coordinator/fence", new { worldId = 1 });
            if (fence.Owner.NodeId != "api-coordinator") throw new PersistenceException("http_coordinator_identity");
            var node = new NodeIdentity("http-node", Guid.NewGuid());
            await Post<NodeView>("/internal/nodes/register", new NodeRegistration(node, "127.0.0.1", 6401, "http://127.0.0.1:6402"));
            await Post<NodeView>("/internal/nodes/heartbeat", node);
            var target = await repo.AcquireMapLeaseAsync(node, new(1, 2, 100000004, Guid.Empty));
            var name = "ht" + Guid.NewGuid().ToString("N")[..12]; var password = Guid.NewGuid().ToString("N");
            var account = await repo.RegisterAsync(name, password, true); await repo.LoginAsync(name, password); var character = await repo.CreateCharacterAsync(account.AccountId, name, 1, new());
            var ticket = await repo.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1); await repo.ConsumeTicketAsync(ticket.Ticket, 1);
            var source = await Post<MapLeaseView>("/internal/routes/admission", new { admissionId = ticket.AdmissionId });
            if (!source.Node.HostsMaps) throw new PersistenceException("http_coordinator_selected_as_game_node");
            var activation = await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId, source.Node.Identity, source.Fence); var assets = activation.Assets!;
            var command = new TransferPrepareCommand(Guid.NewGuid(), fence, new(character.CharacterId, ticket.AdmissionId, source.Node.Identity.OwnerId, activation.Lease.OwnerEpoch), source.Fence, target.Fence, assets.BaseState, assets.Inventory.Revision, 10, 20, 1, 1, new string('b', 64));
            var prepared = await Post<TransferReceipt>("/internal/transfers/prepare", command);
            if (prepared.State != "Prepared") throw new PersistenceException("http_prepare_state");
            await Post<TransferReceipt>("/internal/transfers/ready", new TransferStepCommand(command.TransferId, fence, node));
            await Post<TransferReceipt>("/internal/transfers/commit", new TransferStepCommand(command.TransferId, fence, source.Node.Identity));
            var loaded = await Post<TransferActivation>("/internal/transfers/load", new { transferId = command.TransferId, target = node });
            if (loaded.Transfer.State != "OwnerTransferred" || loaded.Activation.Character.State.MapId != target.Location.MapId) throw new PersistenceException("http_load_fence_state");
            await Post<TransferReceipt>("/internal/transfers/activate", new TransferStepCommand(command.TransferId, fence, node));
            var final = await Post<TransferReceipt>("/internal/transfers/query", new { transferId = command.TransferId });
            if (final.State != "Activated") throw new PersistenceException("http_query_receipt");
            await using (var s = await sessions.OpenAsync(CancellationToken.None))
            {
                await using var expired = s.Connection.CreateCommand(); expired.CommandText = "UPDATE GameNodes SET HeartbeatUntil=0 WHERE NodeId=@node";
                var p = expired.CreateParameter(); p.ParameterName = "@node"; p.Value = node.NodeId; expired.Parameters.Add(p); await expired.ExecuteNonQueryAsync();
            }
            var replacement = new NodeIdentity(node.NodeId, Guid.NewGuid());
            await Post<NodeView>("/internal/nodes/register", new NodeRegistration(replacement, "127.0.0.1", 6401, "http://127.0.0.1:6402"));
            var recoveredMap = await repo.AcquireMapLeaseAsync(replacement, target.Location);
            var recovered = await Post<TransferReceipt>("/internal/transfers/recover-committed", new TransferRecoveryCommand(command.TransferId, fence, recoveredMap.Fence));
            if (recovered.State != "OwnerTransferred" || recovered.TargetOwnerEpoch != final.TargetOwnerEpoch + 1 || recovered.RouteEpoch != final.RouteEpoch + 1) throw new PersistenceException("http_committed_recovery_epochs");
            var recoveredLoad = await Post<TransferActivation>("/internal/transfers/load", new { transferId = command.TransferId, target = replacement });
            if (recoveredLoad.Activation.Lease.OwnerNodeId != replacement.OwnerId) throw new PersistenceException("http_recovery_target_load");
            await Post<TransferReceipt[]>("/internal/transfers/recover", fence);
            Console.WriteLine("Coordinator HTTP " + sessions.Provider.Name + " PASS: missing-auth/nonce-replay 거절·fence/route·prepare/ready/commit/load/activate/query/recover/recover-committed");
        }
        finally
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
            await process.WaitForExitAsync(); await stdout; await stderr;
        }
    }
}
