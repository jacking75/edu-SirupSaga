using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class SocialSession
    {
        public Guid? WriteToken, PollToken, AckToken;
        public SocialCommand? Pending;
        public SocialProjection? Projection;
        public long NextPoll, NextWrite, NextRequest;
        public readonly HashSet<Guid> Acks = [];
        public readonly List<SocialResult> Replies = [];
        public readonly List<SocialMessage> Messages = [];
        public bool SendFull;
    }
    private sealed record SocialRefresh(SocialProjection Projection, SocialMessage[] Messages);
    private readonly Dictionary<RuntimeSession, SocialSession> _social = [];
    private SocialSession SocialState(RuntimeSession session)
    {
        if (!_social.TryGetValue(session, out var state)) _social.Add(session, state = new());
        return state;
    }
    private bool SocialCurrent(RuntimeSession session, IoContext context) =>
        _sessions.TryGetValue(context.SessionId, out var active) && ReferenceEquals(active, session) &&
        session.Binding.SessionGeneration == context.Generation && session.Lease?.OwnerEpoch == context.OwnerEpoch;
    private bool HasSocialPending(RuntimeSession session) => _social.TryGetValue(session, out var state) && state.WriteToken is not null;
    private void AcceptSocial(RuntimeSession session, SocialUse request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        var state = SocialState(session); var input = request.Intent;
        var command = new SocialCommand(input.OperationId, (SocialAction)input.Action, input.TargetName,
            input.TargetCharacterId, input.InvitationId, (SocialChannel)input.ChatChannel, input.Text, input.ExpectedRevision);
        void Reply(bool accepted, string code, long revision) => state.Replies.Add(new() { OperationId = input.OperationId, Accepted = accepted, Code = code, Revision = revision });
        if (state.Replies.Count >= 8) return;
        if (state.WriteToken is not null)
        {
            Reply(false, state.Pending == command ? "Pending" : state.Pending?.OperationId == command.OperationId ? "social_payload_conflict" : "social_busy", state.Projection?.Revision ?? 0);
            return;
        }
        if (Environment.TickCount64 < state.NextWrite) { Reply(false, "social_rate_limited", state.Projection?.Revision ?? 0); return; }
        state.NextWrite = Environment.TickCount64 + 100;
        var owner = Owner(session); var location = Location(session.Fighter!.MapKey);
        var context = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, owner.OwnerEpoch, Guid.NewGuid());
        state.WriteToken = context.RequestToken; state.Pending = command;
        if (!_io.Begin(context, () => _repository.ExecuteSocialAsync(owner, location, command), completion =>
        {
            if (state.WriteToken != completion.Context.RequestToken) return;
            state.WriteToken = null; state.Pending = null;
            if (!SocialCurrent(session, completion.Context)) return;
            if (completion.Result is SocialOperationReceipt receipt) Reply(receipt.Accepted, receipt.Code, receipt.Revision);
            else Reply(false, completion.Error is PersistenceException error ? error.Code : "social_unavailable", state.Projection?.Revision ?? 0);
            // 응답이 유실된 확정도 원래 작업 ID의 영수증으로 수렴한다.
            state.NextPoll = 0;
        })) { state.WriteToken = null; state.Pending = null; Reply(false, "social_io_busy", state.Projection?.Revision ?? 0); }
    }
    private void AcceptSocialRequest(RuntimeSession session, SocialRequest request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        var state = SocialState(session); if (Environment.TickCount64 < state.NextRequest) return;
        state.NextRequest = Environment.TickCount64 + 1000; state.NextPoll = 0;
    }
    private void AcceptSocialAck(RuntimeSession session, SocialAck request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch) || request.EventId == Guid.Empty) return;
        var state = SocialState(session); if (state.Acks.Count < 128) state.Acks.Add(request.EventId);
    }
    private void AdminSocial()
    {
        foreach (var session in _sessions.Values)
        {
            if (session.Closing || session.TransferFrozen || session.Lease is null || session.LeaseFailed || session.Fighter is not { } fighter) continue;
            var state = SocialState(session); var owner = Owner(session); var location = Location(fighter.MapKey);
            if (state.AckToken is null && state.Acks.Count > 0)
            {
                var ids = state.Acks.Take(32).ToArray(); var context = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, owner.OwnerEpoch, Guid.NewGuid());
                state.AckToken = context.RequestToken;
                if (!_io.Begin(context, async () => { foreach (var id in ids) await _repository.AcknowledgeSocialAsync(owner, location, id); return true; }, completion =>
                {
                    if (state.AckToken != completion.Context.RequestToken) return;
                    state.AckToken = null; if (completion.Error is null) foreach (var id in ids) state.Acks.Remove(id);
                })) state.AckToken = null;
            }
            if (state.PollToken is not null || Environment.TickCount64 < state.NextPoll) continue;
            var poll = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, owner.OwnerEpoch, Guid.NewGuid());
            long baseline = session.WorldBaseline; int hp = fighter.Stats.Hp, maxHp = fighter.Stats.MaxHp, level = fighter.Stats.Level, job = fighter.Stats.Job;
            state.PollToken = poll.RequestToken; state.NextPoll = NextPollAt(session.Binding.SessionId, Environment.TickCount64, 1000);
            if (!_io.Begin(poll, async () =>
            {
                var refresh=await _repository.RefreshSocialAsync(owner,location,hp,maxHp,level,job);
                return new SocialRefresh(refresh.Projection,refresh.Messages);
            }, completion =>
            {
                if (state.PollToken != completion.Context.RequestToken) return;
                state.PollToken = null;
                if (!SocialCurrent(session, completion.Context) || session.Closing || session.WorldBaseline != baseline || session.Fighter is not { } current || Location(current.MapKey) != location || completion.Result is not SocialRefresh refresh) return;
                state.Projection = refresh.Projection; state.SendFull = true;
                foreach (var message in refresh.Messages)
                    if (message.RefreshProjection) state.Acks.Add(message.EventId);
                    else if (state.Messages.Count < 32) state.Messages.Add(message);
            })) state.PollToken = null;
        }
    }
    private void CollectSocialOutputs(RuntimeSession session)
    {
        if (session.Closing || session.Lease is null || session.Projection is not { } map || !_social.TryGetValue(session, out var state)) return;
        foreach (var result in state.Replies)
        {
            result.BaselineId = session.WorldBaseline; result.SessionGeneration = session.Binding.SessionGeneration; result.OwnerEpoch = session.Lease.OwnerEpoch;
            session.Results.Add((PacketId.SocialResult, 0, result));
        }
        state.Replies.Clear();
        if (state.SendFull && state.Projection is { } projection)
        {
            state.SendFull = false;
            SocialMemberView Member(SocialMember member) => new() { CharacterId = member.CharacterId, Name = member.Name, Online = member.Online,
                ChannelId = member.ChannelId, MapId = member.MapId, InstanceId = member.InstanceId, Hp = member.Hp, MaxHp = member.MaxHp, Level = member.Level, Job = member.Job };
            string Name(Guid id) => projection.InvitationPlayers.FirstOrDefault(v => v.CharacterId == id)?.Name ?? "";
            var snapshotId=Guid.NewGuid();
            int chunkCount=Math.Max(1,(projection.Buddies.Length+63)/64);
            if(chunkCount>4 || projection.Buddies.Length>projection.BuddyCapacity)
                throw new InvalidDataException("social_buddy_capacity_invalid");
            for(int chunkIndex=0;chunkIndex<chunkCount;chunkIndex++)
            session.Results.Add((PacketId.SocialFull, 0, new SocialFull { WorldId = map.Key.WorldId, ChannelId = map.Key.ChannelId, MapId = map.Key.MapId, InstanceId = map.Key.InstanceId,
                CharacterId = session.Binding.CharacterId, BaselineId = session.WorldBaseline, SessionGeneration = session.Binding.SessionGeneration, OwnerEpoch = session.Lease.OwnerEpoch,
                Revision = projection.Revision, PartyId = projection.PartyId, LeaderCharacterId = projection.LeaderCharacterId,
                SnapshotId=snapshotId,ChunkIndex=chunkIndex,ChunkCount=chunkCount,BuddyCapacity=projection.BuddyCapacity,
                Buddies = projection.Buddies.Skip(chunkIndex*64).Take(64).Select(Member).ToArray(), PartyMembers = projection.PartyMembers.Select(Member).ToArray(),
                Invitations = projection.Invitations.Select(i => new SocialInvitationView { InvitationId = i.InvitationId, Kind = i.Kind,
                    FromCharacterId = i.FromCharacterId, ToCharacterId = i.ToCharacterId, PartyId = i.PartyId, FromName = Name(i.FromCharacterId), ToName = Name(i.ToCharacterId) }).ToArray() }));
        }
        foreach (var message in state.Messages)
        {
            var sender = message.Channel == SocialChannel.Local ? LocalChatSender(map, message.SenderCharacterId) : default;
            session.Results.Add((PacketId.SocialChat, 0, new SocialChat { EventId = message.EventId, MessageId = message.MessageId,
                SenderCharacterId = message.SenderCharacterId, SenderName = message.SenderName, Channel = (int)message.Channel, Text = message.Text, MembershipRevision = message.MembershipRevision,
                BaselineId = session.WorldBaseline, SessionGeneration = session.Binding.SessionGeneration, OwnerEpoch = session.Lease.OwnerEpoch,
                SenderSlot = sender.Slot, SenderGeneration = sender.Generation }));
        }
        state.Messages.Clear();
    }
    private void ForgetSocial(RuntimeSession session) => _social.Remove(session);
}
