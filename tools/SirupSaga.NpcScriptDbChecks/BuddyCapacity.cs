using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    private static async Task<SocialState> ReadMembership(IDbSessionFactory sessions)
    {
        await using var session = await sessions.OpenAsync(CancellationToken.None);
        await using var command = session.Connection.CreateCommand();
        command.CommandText = "SELECT StateJson FROM SocialWorldState WHERE WorldId=1";
        return JsonSerializer.Deserialize<SocialState>((string)(await command.ExecuteScalarAsync())!)!;
    }
    private static async Task SeedMembership(IDbSessionFactory sessions, SocialState state) =>
        await Execute(sessions, "UPDATE SocialWorldState SET Revision=@revision,StateJson=@json WHERE WorldId=1",
            new { revision = state.Revision, json = JsonSerializer.Serialize(state) });
    private static async Task HoldLease(IDbSessionFactory sessions, Player player)
    {
        var until = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 120000;
        var id = Guid.Parse(player.Character.CharacterId).ToString("N");
        await Execute(sessions, "UPDATE CharacterLeases SET LeaseUntil=@until WHERE CharacterId=@id", new { id, until });
        await Execute(sessions, "UPDATE ChannelAdmissions SET ExpiresAt=@until WHERE CharacterId=@id AND State='active'", new { id, until });
    }
    private static async Task<SocialOperationReceipt> Social(GameRepository repository, Player player, SocialAction action,
        Guid target = default, Guid invitation = default)
    {
        var revision = (await repository.LoadSocialAsync(player.Owner, Location)).Revision;
        return await repository.ExecuteSocialAsync(player.Owner, Location,
            new(Guid.NewGuid(), action, "", target, invitation, SocialChannel.Local, "", revision));
    }
    private static async Task<NpcOperationCommand> Expansion(GameRepository repository, Player player, ContentCatalog content)
    {
        var first = await Open(repository, player, content, 1002003);
        var quote = await repository.ExecuteNpcAsync(Work(player, first, NpcAction.Yes), content.Npcs);
        Ensure(quote.Accepted, "buddy_expansion_first_confirmation");
        return Work(player, quote.Snapshot, NpcAction.Yes);
    }
    private static async Task BuddyCapacity(GameRepository repository, IDbSessionFactory sessions, ContentCatalog content)
    {
        if (!content.Npcs.Definition(1002003).NeedsSocial)
            throw new PersistenceException("buddy_content_dependency_missing");
        var actor = await NewPlayer(repository); var target = await NewPlayer(repository);
        var joining = await NewPlayer(repository); var lastSlot = await NewPlayer(repository);
        var peers = new List<Guid>();
        for (int index = 0; index < 20; index++) peers.Add(Guid.Parse((await NewPlayer(repository)).Character.CharacterId));
        foreach (var player in new[] { actor, target, joining, lastSlot }) await HoldLease(sessions, player);
        Guid a = Guid.Parse(actor.Character.CharacterId), t = Guid.Parse(target.Character.CharacterId),
            j = Guid.Parse(joining.Character.CharacterId), last = Guid.Parse(lastSlot.Character.CharacterId);
        var membership = await ReadMembership(sessions);
        await SeedMembership(sessions, membership with { Revision = membership.Revision + 1,
            Buddies = [.. membership.Buddies, .. peers.Select(id => new SocialBuddy(a, id)), .. peers.Select(id => new SocialBuddy(t, id))] });
        var projection = await repository.LoadSocialAsync(actor.Owner, Location);
        Ensure(projection.BuddyCapacity == 20 && projection.Buddies.Length == 20, "new_character_default_capacity_twenty");
        var actorFull = await Social(repository, actor, SocialAction.BuddyInvite, j);
        var targetFull = await Social(repository, joining, SocialAction.BuddyInvite, t);
        Ensure(!actorFull.Accepted && actorFull.Code == "buddy_full" && !targetFull.Accepted && targetFull.Code == "buddy_full",
            "invite_checks_requester_and_recipient_individual_capacity");
        var poor = await Expansion(repository, actor, content);
        var denied = await repository.ExecuteNpcAsync(poor, content.Npcs);
        Ensure(denied.Accepted && denied.Snapshot.Character.Social!.BuddyCapacity == 20 &&
            denied.Snapshot.Character.Assets.BaseState.Mesos == 0, "source_insufficient_mesos_no_capacity_or_cost");
        await Execute(sessions, "UPDATE Characters SET Mesos=200000 WHERE CharacterId=@id", new { id = a.ToString("N") });
        var expansion = await Expansion(repository, actor, content);
        var before = (await repository.LoadSocialAsync(actor.Owner, Location)).Revision;
        var four = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.ExecuteNpcAsync(expansion, content.Npcs)));
        Ensure(four.All(result => result.Accepted && result.Snapshot.Character.Social is { BuddyCapacity: 25, Revision: 1 } &&
            result.Snapshot.Character.Assets.BaseState.Mesos == 150000), "same_id_capacity_plus_five_cost_once");
        var after = await repository.LoadSocialAsync(actor.Owner, Location);
        Ensure(after.BuddyCapacity == 25 && after.Buddies.Length == 20 && after.Revision == before + 1,
            "capacity_keeps_relations_and_refresh_revision_once");
        var query = await repository.QueryNpcAsync(new(actor.Owner, Location, 1, 1, Intent: expansion.Intent), content.Npcs);
        Ensure(query.Character.Social is { BuddyCapacity: 25, Revision: 1 } &&
            query.Character.Assets.BaseState.Mesos == 150000 && (await repository.LoadSocialAsync(actor.Owner, Location)).Revision == after.Revision,
            "readonly_original_capacity_query_no_cost_or_refresh");
        var invited = await Social(repository, actor, SocialAction.BuddyInvite, j);
        Ensure(invited.Accepted, "expanded_character_can_invite");
        membership = await ReadMembership(sessions);
        await SeedMembership(sessions, membership with { Revision = membership.Revision + 1,
            Buddies = [.. membership.Buddies, .. peers.Select(id => new SocialBuddy(j, id))] });
        var fullAtAccept = await Social(repository, joining, SocialAction.BuddyAccept, invitation: invited.OperationId);
        Ensure(!fullAtAccept.Accepted && fullAtAccept.Code == "buddy_full" &&
            (await repository.LoadSocialAsync(joining.Owner, Location)).Invitations.Any(invitation => invitation.InvitationId == invited.OperationId),
            "accept_rechecks_capacity_without_deleting_pending_invite");
        await Execute(sessions, "UPDATE Characters SET Mesos=50000 WHERE CharacterId=@id", new { id = j.ToString("N") });
        _ = await repository.ExecuteNpcAsync(await Expansion(repository, joining, content), content.Npcs);
        Ensure((await Social(repository, joining, SocialAction.BuddyAccept, invitation: invited.OperationId)).Accepted,
            "accept_after_recipient_expansion");
        membership = await ReadMembership(sessions);
        await SeedMembership(sessions, membership with { Revision = membership.Revision + 1,
            Buddies = [.. membership.Buddies, .. peers.Take(19).Select(id => new SocialBuddy(last, id))] });
        var firstInvite = await Social(repository, actor, SocialAction.BuddyInvite, last);
        var secondInvite = await Social(repository, joining, SocialAction.BuddyInvite, last);
        Ensure(firstInvite.Accepted && secondInvite.Accepted, "two_pending_invites_do_not_preconsume_capacity");
        long revision = (await repository.LoadSocialAsync(lastSlot.Owner, Location)).Revision;
        var commands = new[] { firstInvite, secondInvite }.Select(invite => new SocialCommand(Guid.NewGuid(), SocialAction.BuddyAccept,
            "", Guid.Empty, invite.OperationId, SocialChannel.Local, "", revision)).ToArray();
        var raced = await Task.WhenAll(commands.Select(command => repository.ExecuteSocialAsync(lastSlot.Owner, Location, command)));
        Ensure(raced.Count(result => result.Accepted) == 1, "last_slot_accept_world_cas_has_one_winner");
        int loser = Array.FindIndex(raced, result => !result.Accepted);
        var retry = await Social(repository, lastSlot, SocialAction.BuddyAccept, invitation: commands[loser].InvitationId);
        Ensure(!retry.Accepted && retry.Code == "buddy_full" && (await repository.LoadSocialAsync(lastSlot.Owner, Location)).Buddies.Length == 20,
            "last_slot_retry_cannot_exceed_individual_capacity");
        await Execute(sessions, "UPDATE NpcSocialStates SET BuddyCapacity=200 WHERE CharacterId=@id", new { id = a.ToString("N") });
        var maximum = await repository.ExecuteNpcAsync(await Expansion(repository, actor, content), content.Npcs);
        Ensure(maximum.Accepted && maximum.Snapshot.Character.Social!.BuddyCapacity == 200 &&
            maximum.Snapshot.Character.Assets.BaseState.Mesos == 150000, "source_capacity_above_199_no_additional_cost");

        // Re-create the owned fixture's pre-032 schema, then use the real
        // migration SQL to preserve a character with twenty-one relations.
        int expectedRelations = (await repository.LoadSocialAsync(actor.Owner, Location)).Buddies.Length;
        await Execute(sessions, "DROP TABLE NpcSocialStates", new { });
        await Execute(sessions, "DELETE FROM SirupSchemaVersions WHERE Version=32", new { });
        Ensure(await repository.MigrateAsync() == 1 && await repository.MigrateAsync() == 0, "migration32_repeat_is_noop");
        var migrated = await repository.LoadSocialAsync(actor.Owner, Location);
        Ensure(expectedRelations > 20 && migrated.BuddyCapacity == expectedRelations && migrated.Buddies.Length == expectedRelations,
            "migration32_preserves_existing_more_than_twenty_buddies");
        Console.WriteLine("NPC buddy SQL named: source cost/capacity, individual invite/accept, duplicate/query, final-slot CAS, migration preservation PASS");
    }
}
