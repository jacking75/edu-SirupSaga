using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<NpcSocialContext> ReadNpcSocial(DbSession session, DbTransaction transaction,
        string characterId, CancellationToken cancellationToken)
    {
        var rows = await ReadAsync(session, "SELECT BuddyCapacity,Revision FROM NpcSocialStates WHERE CharacterId=@characterId",
            new { characterId }, transaction, cancellationToken);
        return rows.Count == 0 ? new() : new(rows.Single().Int("BuddyCapacity"), rows.Single().Long("Revision"));
    }

    // The caller owns the World membership lock before taking its character
    // owner lock. Capacity, mesos, NPC receipt and refresh outbox share one TX.
    private async Task WriteNpcSocial(DbSession session, DbTransaction transaction, string characterId,
        NpcSocialContext before, NpcSocialContext after, CancellationToken cancellationToken)
    {
        Require(before.BuddyCapacity is >= 20 and <= 199 && after.BuddyCapacity == before.BuddyCapacity + 5 &&
            after.Revision == checked(before.Revision + 1), "buddy_capacity_revision_conflict");
        await ExecuteAsync(session, sessions.Provider.Name == "mysql"
                ? "INSERT IGNORE INTO NpcSocialStates(CharacterId) VALUES(@characterId)"
                : "INSERT OR IGNORE INTO NpcSocialStates(CharacterId) VALUES(@characterId)",
            new { characterId }, transaction, cancellationToken);
        Require(await ExecuteAsync(session,
            "UPDATE NpcSocialStates SET BuddyCapacity=@capacity,Revision=@revision WHERE CharacterId=@characterId AND BuddyCapacity=@expectedCapacity AND Revision=@expectedRevision",
            new { characterId, capacity = after.BuddyCapacity, revision = after.Revision,
                expectedCapacity = before.BuddyCapacity, expectedRevision = before.Revision }, transaction, cancellationToken) == 1,
            "buddy_capacity_revision_conflict");
        var actor = (await ReadAsync(session, "SELECT WorldId,Name FROM Characters WHERE CharacterId=@characterId",
            new { characterId }, transaction, cancellationToken)).Single();
        int world = actor.Int("WorldId");
        var state = await ReadSocialState(session, transaction, world, cancellationToken);
        var updated = state with { Revision = checked(state.Revision + 1) };
        await WriteSocialState(session, transaction, world, state, updated, cancellationToken);
        var id = Guid.Parse(characterId);
        await EmitSocialRefresh(session, transaction, world, Guid.NewGuid(), id, actor.Text("Name"), updated.Revision,
            [id], await NowAsync(session, transaction, cancellationToken), cancellationToken);
    }
}
