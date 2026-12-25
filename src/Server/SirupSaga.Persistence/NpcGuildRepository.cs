using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed record NpcGuildContract(Guid ContractId, Guid LeaderId, Guid PartyId, CombatLocation Location,
    string Name, Guid[] Members, Guid[] Signed, long ExpiresAt);

public sealed partial class GameRepository
{
    private async Task<NpcGuildContext> ReadNpcGuild(DbSession s, DbTransaction tx, string characterId, CancellationToken ct)
    {
        var character=(await ReadAsync(s,"SELECT WorldId FROM Characters WHERE CharacterId=@id",new{id=characterId},tx,ct)).Single();
        int world=character.Int("WorldId");var actor=Guid.Parse(characterId);
        var economy=await ReadEconomy(s,tx,world,ct);var social=await ReadSocialState(s,tx,world,ct);
        var guild=economy.Guilds.SingleOrDefault(g=>g.Members.Any(m=>m.CharacterId==actor));
        var party=social.Parties.SingleOrDefault(p=>p.Members.Contains(actor));
        var players=await ReadSocialPlayers(s,tx,world,await NowAsync(s,tx,ct),ct,(party?.Members??[]).Append(actor).Distinct().ToArray());
        var self=players.Single(p=>p.CharacterId==actor);
        int count=party is null?0:players.Count(p=>party.Members.Contains(p.CharacterId)&&p.Online&&p.ChannelId==self.ChannelId&&p.MapId==self.MapId&&p.InstanceId==self.InstanceId);
        return new(guild?.GuildId??Guid.Empty,guild?.Members.Single(m=>m.CharacterId==actor).Role??0,economy.Revision,
            party?.PartyId??Guid.Empty,party?.LeaderCharacterId==actor,count);
    }

    // The NPC caller owns the World lock before its character lock. The parent
    // NPC receipt, conversation step, contract/fee and outbox commit together.
    private async Task<NpcCharacterState> ApplyNpcGuild(DbSession s, DbTransaction tx, string characterId,
        CombatLocation location, Guid operationId, NpcGuildMutation mutation, NpcCharacterState state, CancellationToken ct)
    {
        var actor=Guid.Parse(characterId);long now=await NowAsync(s,tx,ct);
        var before=await ReadEconomy(s,tx,location.WorldId,ct);
        Require(state.Guild is not null&&state.Guild.EconomyRevision==before.Revision,"guild_revision_conflict");
        var players=await ReadSocialPlayers(s,tx,location.WorldId,now,ct);
        EconomyState after;long fee=0;
        if(mutation.Action=="create")
        {
            var social=await ReadSocialState(s,tx,location.WorldId,ct);
            var party=social.Parties.SingleOrDefault(p=>p.PartyId==state.Guild!.PartyId&&p.Members.Contains(actor));
            Require(party is not null,"guild_party_required");
            var members=party!.Members.Where(id=>players.Any(p=>p.CharacterId==id&&p.Online&&p.ChannelId==location.ChannelId&&p.MapId==location.MapId&&p.InstanceId==location.InstanceId)).ToArray();
            Require(members.Contains(actor)&&members.Length>=mutation.MinimumPartyMembers,"guild_party_members_required");
            Require(!before.Guilds.Any(g=>g.Members.Any(m=>members.Contains(m.CharacterId))),"guild_already_member");
            var contracts=before.GuildContracts.Where(c=>c.ExpiresAt>now).ToArray();
            Require(!contracts.Any(c=>c.Members.Any(members.Contains)),"guild_contract_pending");
            var key=NameKey(mutation.Text);
            Require(!before.Guilds.Any(g=>g.NameKey==key)&&!contracts.Any(c=>NameKey(c.Name)==key),"guild_name_taken");
            Require(state.Mesos>=EconomyRules.GuildCreationFee,"insufficient_mesos");
            var contract=new NpcGuildContract(operationId,actor,party.PartyId,location,mutation.Text,members,[actor],checked(now+600_000));
            var invitations=members.Where(id=>id!=actor).Select(id=>new EconomyGuildInvite(
                new Guid(SHA256.HashData(Encoding.UTF8.GetBytes($"npc-guild:{operationId:N}:{id:N}"))[..16]),operationId,actor,id,contract.ExpiresAt)).ToArray();
            // The original bare creation NPC allows a party with one member.
            // Its creator has already signed, so there is no remaining prompt.
            if(members.Length==1)
            {
                var assets=new Dictionary<Guid,EconomyAsset>{{actor,new(await LoadAssets(s,tx,characterId,false,ct),state.Inventory,state.Mesos,state.Vitals)}};
                var intent=GuildIntent(operationId,"create",mutation.Text,before.Revision);
                after=PlanEconomyGuild(before,actor,Guid.Empty,intent,players,assets,[],now,value=>fee=value);
                after=after with{Guilds=after.Guilds.Select(g=>g.GuildId==operationId?g with{Titles=["Master","Jr. Master","Member","Member","Member"]}:g).ToArray()};
                state=state with{Mesos=assets[actor].Mesos};
            }
            else after=before with{GuildContracts=[..contracts,contract],Invitations=[..before.Invitations.Where(i=>i.ExpiresAt>now),..invitations]};
        }
        else
        {
            var assets=new Dictionary<Guid,EconomyAsset>{{actor,new(await LoadAssets(s,tx,characterId,false,ct),state.Inventory,state.Mesos,state.Vitals)}};
            var intent=GuildIntent(operationId,mutation.Action,mutation.Text,before.Revision,mutation.EmblemBackground,mutation.EmblemSymbol,mutation.EmblemColor);
            after=PlanEconomyGuild(before,actor,Guid.Empty,intent,players,assets,[],now,value=>fee=value);
            state=state with{Mesos=assets[actor].Mesos};
        }
        after=after with{Revision=checked(before.Revision+1)};
        if(fee>0)await ExecuteAsync(s,"INSERT INTO EconomyFeeSink(OperationId,WorldId,Kind,Amount,CreatedAt) VALUES(@id,@world,@kind,@fee,@now)",
            new{id=operationId.ToString("N"),world=location.WorldId,kind="NpcGuild:"+mutation.Action,fee,now},tx,ct);
        await WriteEconomy(s,tx,location.WorldId,before,after,ct);
        await EmitEconomyOutbox(s,tx,location.WorldId,operationId,after.Revision,players.Select(p=>p.CharacterId).ToArray(),now,ct);
        return state with{Guild=await ReadNpcGuild(s,tx,characterId,ct)};
    }

    private static EconomyIntent GuildIntent(Guid operation,string action,string text,long revision,int background=0,int symbol=0,int color=0)
        =>new(operation,action switch{"create"=>EconomyAction.GuildCreate,"disband"=>EconomyAction.GuildDisband,
            "emblem"=>EconomyAction.GuildEmblem,"titles"=>EconomyAction.GuildTitles,_=>throw new PersistenceException("npc_guild_action_invalid")},
            Guid.Empty,Guid.Empty,"",Guid.Empty,0,0,Guid.Empty,0,text,background,symbol,color,revision);

    private static EconomyState PlanNpcGuildSignature(EconomyState state,NpcGuildContract contract,Guid actor,
        EconomyIntent intent,SocialMember[] players,SocialState social,Dictionary<Guid,EconomyAsset> assets,
        HashSet<Guid> changed,long now,Action<long> setFee)
    {
        Require(contract.ExpiresAt>now&&contract.Members.Contains(actor)&&actor!=contract.LeaderId,"guild_contract_invalid");
        var invitation=state.Invitations.SingleOrDefault(i=>i.InvitationId==intent.InvitationId&&i.GuildId==contract.ContractId&&i.ToId==actor);
        Require(invitation is not null,"guild_invitation_invalid");
        EconomyState RemoveContract()=>state with{GuildContracts=state.GuildContracts.Where(c=>c.ContractId!=contract.ContractId).ToArray(),
            Invitations=state.Invitations.Where(i=>i.GuildId!=contract.ContractId).ToArray()};
        if(intent.Action==EconomyAction.GuildReject)return RemoveContract();
        var party=social.Parties.SingleOrDefault(p=>p.PartyId==contract.PartyId);
        Require(party is not null&&contract.Members.All(party.Members.Contains),"guild_contract_party_changed");
        Require(contract.Members.All(id=>players.Any(p=>p.CharacterId==id&&p.Online&&p.ChannelId==contract.Location.ChannelId&&
            p.MapId==contract.Location.MapId&&p.InstanceId==contract.Location.InstanceId)),"guild_contract_members_unavailable");
        Require(!state.Guilds.Any(g=>g.Members.Any(m=>contract.Members.Contains(m.CharacterId))),"guild_already_member");
        var signed=contract.Signed.Append(actor).Distinct().ToArray();
        if(!contract.Members.All(signed.Contains))return state with{GuildContracts=state.GuildContracts.Select(c=>c.ContractId==contract.ContractId?c with{Signed=signed}:c).ToArray(),
            Invitations=state.Invitations.Where(i=>i.InvitationId!=intent.InvitationId).ToArray()};
        Require(assets.ContainsKey(contract.LeaderId),"guild_contract_leader_snapshot_required");
        var result=PlanEconomyGuild(RemoveContract(),contract.LeaderId,Guid.Empty,
            GuildIntent(contract.ContractId,"create",contract.Name,state.Revision),players,assets,changed,now,setFee);
        return result with{Guilds=result.Guilds.Select(g=>g.GuildId==contract.ContractId?g with{
            Members=contract.Members.Select(id=>new EconomyGuildMember(id,id==contract.LeaderId?1:5)).ToArray(),
            Titles=["Master","Jr. Master","Member","Member","Member"]}:g).ToArray()};
    }

    private static EconomyState CancelNpcGuildContracts(EconomyState state,Func<NpcGuildContract,bool> remove,long previousRevision)
    {
        var ids=state.GuildContracts.Where(remove).Select(c=>c.ContractId).ToHashSet();
        return ids.Count==0?state:state with{Revision=checked(previousRevision+1),
            GuildContracts=state.GuildContracts.Where(c=>!ids.Contains(c.ContractId)).ToArray(),
            Invitations=state.Invitations.Where(i=>!ids.Contains(i.GuildId)).ToArray()};
    }
}
