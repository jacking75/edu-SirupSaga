using Mmo.Data;
using System.Text.Json;
using System.Data.Common;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed record SyrupProgress(bool TutorialDone = false, int FirstRoute = 0, int VisitStage = 0);
public enum SyrupProgressAction { Tutorial, Complete, Return, ErrandStart, ErrandFinish }
public sealed record SyrupProgressCommand(Guid OperationId, CombatLocation Location, CombatOwner[] Participants,
    Guid PartyId, SyrupProgressAction Action, int Route);
public sealed record SyrupProgressResult(Guid CharacterId, SyrupProgress Progress, long Mesos, long StatsRevision, bool Rewarded);
public sealed record SyrupProgressReceipt(SyrupProgressResult[] Participants);

public sealed partial class GameRepository
{
    public const int SyrupEpisodeReward = 100;

    public Task<SyrupProgress> LoadSyrupProgressAsync(CombatOwner owner, CombatLocation location, CancellationToken ct = default)
    {
        owner = Normalize(owner);
        return TransactionAsync(async (session, tx, now, token) =>
        {
            await LockCombatOwner(session, tx, now, owner, location, token);
            return await ReadSyrupProgress(session, tx, owner.CharacterId, token);
        }, ct);
    }

    public async Task<SyrupProgressReceipt?> FindSyrupProgressAsync(Guid operation, CancellationToken ct = default)
    {
        await using var session = await sessions.OpenAsync(ct);
        return await ReadSyrupReceipt(session, null, operation.ToString("N"), null, ct);
    }

    public Task<SyrupProgressReceipt> AdvanceSyrupProgressAsync(SyrupProgressCommand command, CancellationToken ct = default)
    {
        var owners = command.Participants.Select(Normalize).OrderBy(owner => owner.CharacterId, StringComparer.Ordinal).ToArray();
        Require(command.OperationId != Guid.Empty && Enum.IsDefined(command.Action) && owners.Length is >= 1 and <= 2 &&
            owners.Select(owner => owner.CharacterId).Distinct().Count() == owners.Length &&
            (command.Action == SyrupProgressAction.Complete ? command.Location.MapId == 100010000 && command.Route is 1 or 2 :
                command.Location.MapId == 100000000 && owners.Length == 1 && command.PartyId == Guid.Empty), "syrup_command_invalid");
        ValidateLocation(command.Location);
        var operationId = command.OperationId.ToString("N");
        var hash = CombatHash(command with { Participants = owners });
        return TransactionAsync(async (session, tx, now, token) =>
        {
            var known = await ReadSyrupReceipt(session, tx, operationId, hash, token);
            if (known is not null) return known;
            if (command.Action == SyrupProgressAction.Complete)
            {
                await LockSocialWorld(session, tx, command.Location.WorldId, token);
                var social = await ReadSocialState(session, tx, command.Location.WorldId, token);
                var ids = owners.Select(owner => Guid.Parse(owner.CharacterId)).ToHashSet();
                if (command.PartyId == Guid.Empty)
                    Require(owners.Length == 1 && !social.Parties.Any(party => party.Members.Any(ids.Contains)), "syrup_party_changed");
                else
                    Require(social.Parties.Any(party => party.PartyId == command.PartyId && ids.SetEquals(party.Members)), "syrup_party_changed");
            }

            foreach (var owner in owners) await LockCombatOwner(session, tx, now, owner, command.Location, token);
            known = await ReadSyrupReceipt(session, tx, operationId, hash, token);
            if (known is not null) return known;
            var results = new SyrupProgressResult[owners.Length];
            for (int index = 0; index < owners.Length; index++)
            {
                var id = owners[index].CharacterId;
                var before = await ReadSyrupProgress(session, tx, id, token);
                var after = Advance(before, command.Action, command.Route);
                bool reward = before.FirstRoute == 0 && after.FirstRoute > 0;
                if (after != before)
                {
                    var values = new { id, tutorial = after.TutorialDone ? 1 : 0, route = after.FirstRoute, visit = after.VisitStage };
                    if (before == new SyrupProgress())
                        await ExecuteAsync(session, "INSERT INTO CharacterSyrupProgress(CharacterId,TutorialDone,FirstRoute,VisitStage) VALUES(@id,@tutorial,@route,@visit)", values, tx, token);
                    else
                        await ExecuteAsync(session, "UPDATE CharacterSyrupProgress SET TutorialDone=@tutorial,FirstRoute=@route,VisitStage=@visit WHERE CharacterId=@id", values, tx, token);
                }
                if (reward)
                    await ExecuteAsync(session, "UPDATE Characters SET Mesos=Mesos+@quantity,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@id",
                        new { id, quantity = SyrupEpisodeReward }, tx, token);
                var rows = await ReadAsync(session, "SELECT Mesos,StatsRevision FROM Characters WHERE CharacterId=@id", new { id }, tx, token);
                results[index] = new(Guid.Parse(id), after, rows[0].Long("Mesos"), rows[0].Long("StatsRevision"), reward);
            }
            var result = new SyrupProgressReceipt(results);
            await ExecuteAsync(session, "INSERT INTO SyrupEpisodeOperations(OperationId,PayloadHash,ResultJson,CreatedAt) VALUES(@operationId,@hash,@json,@now)",
                new { operationId, hash, json = JsonSerializer.Serialize(result), now }, tx, token);
            now = await NowAsync(session, tx, token);
            foreach (var owner in owners) await ValidateCombatOwner(session, tx, now, owner, command.Location, token);
            return result;
        }, ct);
    }

    private static SyrupProgress Advance(SyrupProgress before, SyrupProgressAction action, int route)
    {
        if (action == SyrupProgressAction.Tutorial) return before with { TutorialDone = true };
        Require(before.TutorialDone, "syrup_tutorial_required");
        if (action == SyrupProgressAction.Complete)
            return before.FirstRoute > 0 ? before : before with { FirstRoute = route };
        Require(before.FirstRoute == route && route is 1 or 2, "syrup_route_mismatch");
        int stage = action switch
        {
            SyrupProgressAction.Return => 1,
            SyrupProgressAction.ErrandStart => 2,
            SyrupProgressAction.ErrandFinish => 3,
            _ => throw new PersistenceException("syrup_action_invalid")
        };
        Require(before.VisitStage >= stage - 1, "syrup_visit_order");
        return before with { VisitStage = Math.Max(before.VisitStage, stage) };
    }

    private static async Task<SyrupProgressReceipt?> ReadSyrupReceipt(DbSession session, DbTransaction? tx, string operationId,
        string? hash, CancellationToken token)
    {
        var rows = await ReadAsync(session, "SELECT PayloadHash,ResultJson FROM SyrupEpisodeOperations WHERE OperationId=@operationId",
            new { operationId }, tx, token);
        if (rows.Count == 0) return null;
        Require(hash is null || rows[0].Text("PayloadHash") == hash, "syrup_payload_conflict");
        return JsonSerializer.Deserialize<SyrupProgressReceipt>(rows[0].Text("ResultJson"))
            ?? throw new PersistenceException("syrup_receipt_invalid");
    }

    private static async Task<SyrupProgress> ReadSyrupProgress(DbSession session, DbTransaction tx, string id, CancellationToken token)
    {
        var rows = await ReadAsync(session, "SELECT TutorialDone,FirstRoute,VisitStage FROM CharacterSyrupProgress WHERE CharacterId=@id", new { id }, tx, token);
        return rows.Count == 0 ? new() : new(rows[0].Int("TutorialDone") != 0, rows[0].Int("FirstRoute"), rows[0].Int("VisitStage"));
    }
}
