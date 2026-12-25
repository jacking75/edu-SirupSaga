namespace SirupSaga.Persistence;

public enum SocialAction { BuddyInvite, BuddyAccept, BuddyReject, BuddyRemove, PartyCreate, PartyInvite, PartyAccept, PartyReject, PartyKick, PartyLeave, Chat }
public enum SocialChannel { Local, World, Whisper, Buddy, Party }
public sealed record SocialCommand(Guid OperationId, SocialAction Action, string TargetName, Guid TargetCharacterId, Guid InvitationId, SocialChannel ChatChannel, string Text, long ExpectedRevision);
public sealed record SocialOperationReceipt(Guid OperationId, bool Accepted, string Code, long Revision);
public sealed record SocialBuddy(Guid A, Guid B);
public sealed record SocialParty(Guid PartyId, Guid LeaderCharacterId, Guid[] Members);
public sealed record SocialInvitation(Guid InvitationId, int Kind, Guid FromCharacterId, Guid ToCharacterId, Guid PartyId);
public sealed record SocialState(long Revision, SocialBuddy[] Buddies, SocialParty[] Parties, SocialInvitation[] Invitations)
{
    public static SocialState Empty { get; } = new(0, [], [], []);
}
public sealed record SocialMember(Guid CharacterId, string Name, bool Online, int ChannelId, int MapId, Guid InstanceId, int Hp, int MaxHp, int Level, int Job, int BuddyCapacity = 20);
public sealed record SocialProjection(long Revision, SocialMember[] Buddies, SocialInvitation[] Invitations, SocialMember[] InvitationPlayers, Guid PartyId, Guid LeaderCharacterId, SocialMember[] PartyMembers, int BuddyCapacity = 20);
public sealed record SocialMessage(Guid EventId, Guid MessageId, Guid SenderCharacterId, string SenderName, SocialChannel Channel, string Text, long MembershipRevision, bool RefreshProjection = false);
public sealed record SocialRefreshSnapshot(SocialProjection Projection,SocialMessage[] Messages);
public sealed record SocialPlan(SocialState State, SocialOperationReceipt Receipt, Guid[] ChatRecipients);

/// <summary>World 소셜 권위의 순수 계산이다. DB·네트워크 호출과 클라이언트 cache를 사용하지 않는다.</summary>
public static class WorldSocialRules
{
    public const int MaxPartySize = 6;
    public const int DefaultBuddyCapacity = 20;
    public static SocialPlan Plan(SocialState state, Guid actor, Guid target, SocialCommand command, SocialMember[] players)
    {
        SocialPlan Reject(string code) => new(state,new(command.OperationId,false,code,state.Revision),[]);
        if(command.ExpectedRevision != state.Revision) return Reject("social_revision_conflict");
        var buddies=state.Buddies.ToList(); var parties=state.Parties.ToList(); var invites=state.Invitations.ToList();
        var party=parties.SingleOrDefault(p=>p.Members.Contains(actor));
        var invitation=invites.SingleOrDefault(i=>i.InvitationId==command.InvitationId);
        Guid[] recipients=[];
        bool Relation(Guid a,Guid b)=>buddies.Any(e=>e.A==a && e.B==b || e.A==b && e.B==a);
        int BuddyCount(Guid id)=>buddies.Count(e=>e.A==id || e.B==id);
        int Capacity(Guid id)=>players.Single(p=>p.CharacterId==id).BuddyCapacity;
        bool validTarget=target!=Guid.Empty && target!=actor && players.Any(p=>p.CharacterId==target);
        switch(command.Action)
        {
            case SocialAction.BuddyInvite:
                if(!validTarget)return Reject("social_target_invalid");
                if(Relation(actor,target))return Reject("buddy_already_related");
                if(BuddyCount(actor)>=Capacity(actor) || BuddyCount(target)>=Capacity(target))return Reject("buddy_full");
                if(invites.Any(i=>i.Kind==0 && (i.FromCharacterId==actor && i.ToCharacterId==target || i.FromCharacterId==target && i.ToCharacterId==actor)))return Reject("invitation_exists");
                if(invites.Count(i=>i.ToCharacterId==target || i.FromCharacterId==actor)>=32)return Reject("invitation_full");
                invites.Add(new(command.OperationId,0,actor,target,Guid.Empty)); break;
            case SocialAction.BuddyAccept:
            case SocialAction.BuddyReject:
                if(invitation is null || invitation.Kind!=0 || invitation.ToCharacterId!=actor)return Reject("invitation_invalid");
                if(command.Action==SocialAction.BuddyAccept)
                {
                    if(BuddyCount(actor)>=Capacity(actor) || BuddyCount(invitation.FromCharacterId)>=Capacity(invitation.FromCharacterId))return Reject("buddy_full");
                    if(!Relation(actor,invitation.FromCharacterId))buddies.Add(new(actor,invitation.FromCharacterId));
                }
                invites.Remove(invitation);break;
            case SocialAction.BuddyRemove:
                if(!Relation(actor,target))return Reject("buddy_missing");
                buddies.RemoveAll(e=>e.A==actor && e.B==target || e.A==target && e.B==actor);break;
            case SocialAction.PartyCreate:
                if(party is not null)return Reject("party_already_member");
                parties.Add(new(command.OperationId,actor,[actor]));break;
            case SocialAction.PartyInvite:
                if(party is null || party.LeaderCharacterId!=actor)return Reject("party_leader_required");
                if(!validTarget)return Reject("social_target_invalid");
                if(parties.Any(p=>p.Members.Contains(target)))return Reject("party_already_member");
                if(party.Members.Length>=MaxPartySize)return Reject("party_full");
                if(invites.Any(i=>i.Kind==1 && i.ToCharacterId==target))return Reject("invitation_exists");
                if(invites.Count(i=>i.ToCharacterId==target || i.FromCharacterId==actor)>=32)return Reject("invitation_full");
                invites.Add(new(command.OperationId,1,actor,target,party.PartyId));break;
            case SocialAction.PartyAccept:
            case SocialAction.PartyReject:
                if(invitation is null || invitation.Kind!=1 || invitation.ToCharacterId!=actor)return Reject("invitation_invalid");
                if(command.Action==SocialAction.PartyAccept)
                {
                    if(party is not null)return Reject("party_already_member");
                    var invitedParty=parties.SingleOrDefault(p=>p.PartyId==invitation.PartyId);
                    if(invitedParty is null || invitedParty.LeaderCharacterId!=invitation.FromCharacterId)return Reject("party_missing");
                    if(invitedParty.Members.Length>=MaxPartySize)return Reject("party_full");
                    parties[parties.IndexOf(invitedParty)]=invitedParty with{Members=[..invitedParty.Members,actor]};
                }
                invites.Remove(invitation);break;
            case SocialAction.PartyKick:
            case SocialAction.PartyLeave:
                if(party is null)return Reject("party_missing");
                if(command.Action==SocialAction.PartyKick && (party.LeaderCharacterId!=actor || target==actor || !party.Members.Contains(target)))return Reject("party_leader_required");
                if(command.Action==SocialAction.PartyLeave)target=actor;
                if(target==party.LeaderCharacterId)
                {parties.Remove(party);invites.RemoveAll(i=>i.PartyId==party.PartyId);}
                else parties[parties.IndexOf(party)]=party with{Members=party.Members.Where(id=>id!=target).ToArray()};
                break;
            case SocialAction.Chat:
                if(string.IsNullOrWhiteSpace(command.Text) || command.Text.Length>256 || command.Text.Any(char.IsControl))return Reject("chat_text_invalid");
                var source=players.Single(p=>p.CharacterId==actor);
                if(!source.Online)return Reject("social_sender_offline");
                recipients=command.ChatChannel switch
                {
                    SocialChannel.Local=>players.Where(p=>p.Online && p.ChannelId==source.ChannelId && p.MapId==source.MapId && p.InstanceId==source.InstanceId).Select(p=>p.CharacterId).ToArray(),
                    SocialChannel.World=>players.Where(p=>p.Online).Select(p=>p.CharacterId).ToArray(),
                    SocialChannel.Whisper=>players.Any(p=>p.CharacterId==target && p.Online)?[actor,target]:[],
                    SocialChannel.Buddy=>players.Where(p=>p.Online && (p.CharacterId==actor || Relation(actor,p.CharacterId))).Select(p=>p.CharacterId).ToArray(),
                    SocialChannel.Party=>party is null?[]:players.Where(p=>p.Online && party.Members.Contains(p.CharacterId)).Select(p=>p.CharacterId).ToArray(),
                    _=>[]
                };
                if(recipients.Length==0)return Reject(command.ChatChannel==SocialChannel.Party?"party_missing":"social_target_offline");
                return new(state,new(command.OperationId,true,"ok",state.Revision),recipients.Distinct().ToArray());
            default:return Reject("social_action_invalid");
        }
        var updated=new SocialState(checked(state.Revision+1),buddies.ToArray(),parties.ToArray(),invites.ToArray());
        return new(updated,new(command.OperationId,true,"ok",updated.Revision),recipients);
    }

    // 보상 총량을 보존하며 같은 channel/map/instance의 살아 있는 online 멤버에게 균등 분배한다.
    // 원본 party.go의 잘못된 조기 return은 보존하지 않으며, 균등 분배 수치는 자체 재구성이다.
    public static Dictionary<Guid,long> SplitExperience(long experience,Guid source,Guid[] members,SocialMember[] players)
    {
        if(experience<0)throw new ArgumentOutOfRangeException(nameof(experience));
        var origin=players.Single(p=>p.CharacterId==source);
        var eligible=players.Where(p=>members.Contains(p.CharacterId) && p.Online && p.Hp>0 && p.ChannelId==origin.ChannelId && p.MapId==origin.MapId && p.InstanceId==origin.InstanceId).OrderBy(p=>p.CharacterId).ToArray();
        if(eligible.Length==0)return [];
        return eligible.Select((p,i)=>(p.CharacterId,Amount:experience/eligible.Length+(i<experience%eligible.Length?1:0))).ToDictionary(p=>p.CharacterId,p=>p.Amount);
    }
}
