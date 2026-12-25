using SirupSaga.Content;
using System.Text;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static EconomyState PlanEconomyGuild(EconomyState state,Guid actor,Guid target,EconomyIntent intent,SocialMember[] players,
        Dictionary<Guid,EconomyAsset> assets,HashSet<Guid> changed,long now,Action<long> setFee)
    {
        var guilds=state.Guilds.ToList();var invites=state.Invitations.Where(i=>i.ExpiresAt>now).ToList();
        var guild=guilds.SingleOrDefault(g=>g.Members.Any(m=>m.CharacterId==actor));
        var member=guild?.Members.Single(m=>m.CharacterId==actor);
        if(intent.Action is EconomyAction.GuildCreate or EconomyAction.GuildAccept)
            Require(!state.GuildContracts.Any(c=>c.ExpiresAt>now&&c.Members.Contains(actor)),"guild_contract_pending");
        void Charge(long amount)
        {
            var asset=assets[actor];Require(asset.Mesos>=amount,"mesos_insufficient");assets[actor]=asset with{Mesos=asset.Mesos-amount};changed.Add(actor);setFee(amount);
        }
        if(intent.Action==EconomyAction.GuildCreate)
        {
            Require(guild is null,"guild_already_member");
            string name=intent.Text.Trim();Require(Encoding.UTF8.GetByteCount(name) is >=4 and <=12&&!name.Any(char.IsControl),"guild_name_invalid");
            var key=NameKey(name);Require(!guilds.Any(g=>g.NameKey==key),"guild_name_taken");
            Require(!state.GuildContracts.Any(c=>c.ExpiresAt>now&&NameKey(c.Name)==key),"guild_name_taken");
            Charge(EconomyRules.GuildCreationFee);
            guilds.Add(new(intent.OperationId,name,key,0,actor,[new(actor,1)],"",["길드장","부길드장","관리자","길드원","신입"],0,0,0,0));
        }
        else if(intent.Action is EconomyAction.GuildAccept or EconomyAction.GuildReject)
        {
            var invite=invites.SingleOrDefault(i=>i.InvitationId==intent.InvitationId && i.ToId==actor);Require(invite is not null,"guild_invitation_invalid");
            if(intent.Action==EconomyAction.GuildAccept)
            {
                Require(guild is null,"guild_already_member");var joined=guilds.SingleOrDefault(g=>g.GuildId==invite!.GuildId);Require(joined is not null,"guild_missing");
                Require(joined!.Members.Length<50,"guild_full");
                Require(joined.Members.Any(m=>m.CharacterId==invite!.FromId && m.Role<=2),"guild_inviter_permission_lost");
                guilds[guilds.IndexOf(joined)]=joined with{Revision=checked(joined.Revision+1),Members=[..joined.Members,new(actor,5)]};
            }
            invites.Remove(invite!);
        }
        else
        {
            Require(guild is not null && (intent.GroupId==Guid.Empty || intent.GroupId==guild.GuildId),"guild_member_required");
            var current=guild!;
            switch(intent.Action)
            {
                case EconomyAction.GuildInvite:
                    Require(member!.Role<=2,"guild_officer_required");Require(target!=Guid.Empty && target!=actor && players.Any(p=>p.CharacterId==target),"guild_target_invalid");
                    Require(!guilds.Any(g=>g.Members.Any(m=>m.CharacterId==target)),"guild_already_member");
                    Require(current.Members.Length<50 && invites.Count(i=>i.GuildId==current.GuildId)<50,"guild_full");
                    Require(!invites.Any(i=>i.ToId==target && i.GuildId==current.GuildId),"guild_invitation_exists");
                    invites.Add(new(intent.OperationId,current.GuildId,actor,target,now+600000));break;
                case EconomyAction.GuildLeave:
                    Require(member!.Role!=1,"guild_leader_must_disband");current=current with{Members=current.Members.Where(m=>m.CharacterId!=actor).ToArray()};break;
                case EconomyAction.GuildKick:
                    Require(member!.Role<=2,"guild_officer_required");var kicked=current.Members.SingleOrDefault(m=>m.CharacterId==target);
                    Require(kicked is not null && target!=actor && kicked.Role>member.Role,"guild_target_permission");
                    current=current with{Members=current.Members.Where(m=>m.CharacterId!=target).ToArray()};break;
                case EconomyAction.GuildRole:
                    Require(member!.Role==1,"guild_leader_required");var ranked=current.Members.SingleOrDefault(m=>m.CharacterId==target);
                    Require(ranked is not null && target!=actor && intent.Role is >=2 and <=5,"guild_target_permission");
                    current=current with{Members=current.Members.Select(m=>m.CharacterId==target?m with{Role=intent.Role}:m).ToArray()};break;
                case EconomyAction.GuildNotice:
                    Require(member!.Role<=2,"guild_officer_required");Require(!intent.Text.Any(char.IsControl),"guild_notice_invalid");current=current with{Notice=intent.Text};break;
                case EconomyAction.GuildEmblem:
                    Require(member!.Role==1,"guild_leader_required");Charge(EconomyRules.GuildEmblemFee);
                    current=current with{EmblemBackground=intent.EmblemBackground,EmblemSymbol=intent.EmblemSymbol,EmblemColor=intent.EmblemColor};break;
                case EconomyAction.GuildTitles:
                    Require(member!.Role==1,"guild_leader_required");var titles=intent.Text.Split('|');
                    Require(titles.Length==5 && titles.All(t=>t.Length is >=1 and <=12 && !t.Any(char.IsControl)),"guild_titles_invalid");current=current with{Titles=titles};break;
                case EconomyAction.GuildDisband:
                    Require(member!.Role==1,"guild_leader_required");guilds.Remove(current);invites.RemoveAll(i=>i.GuildId==current.GuildId);
                    return state with{Guilds=guilds.ToArray(),Invitations=invites.ToArray()};
                default:throw new PersistenceException("economy_action_invalid");
            }
            guilds[guilds.IndexOf(guild!)]=current with{Revision=checked(current.Revision+1)};
        }
        return state with{Guilds=guilds.ToArray(),Invitations=invites.ToArray()};
    }
}
