using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private async Task<WorldAdminAssetOutcome> ApplyWorldAdminGroups(DbSession s,DbTransaction tx,long now,CombatOwner owner,CombatLocation location,WorldAdminCommand command,string target,AdminActor[] actors,ContentCatalog content,CancellationToken ct)
    {
        var actor=actors.SingleOrDefault(a=>a.Owner.CharacterId==target);Require(actor is not null,"admin_target_owner_required");var id=Guid.Parse(target);string[] args=command.Arguments.Split(' ',StringSplitOptions.RemoveEmptyEntries);
        if(command.Name=="partyCreate")
        {
            Require(args.Length==0,"admin_arguments_invalid");var state=await ReadSocialState(s,tx,location.WorldId,ct);var players=await ReadSocialPlayers(s,tx,location.WorldId,now,ct,[id]);
            var plan=WorldSocialRules.Plan(state,id,Guid.Empty,new(command.OperationId,SocialAction.PartyCreate,"",Guid.Empty,Guid.Empty,SocialChannel.World,"",state.Revision),players);Require(plan.Receipt.Accepted,plan.Receipt.Code);
            await WriteSocialState(s,tx,location.WorldId,state,plan.State,ct);await EmitSocialRefresh(s,tx,location.WorldId,command.OperationId,id,players.Single().Name,plan.State.Revision,[id],now,ct);
            return new([],[],["파티를 생성했다."]);
        }
        var economy=await ReadEconomy(s,tx,location.WorldId,ct);var guilds=economy.Guilds.ToList();var invites=economy.Invitations.ToList();var guild=guilds.SingleOrDefault(g=>g.Members.Any(m=>m.CharacterId==id));var changed=new List<WorldAdminCharacter>();
        if(command.Name=="guildCreate")
        {
            Require(guild is null,"guild_already_member");string name=command.Arguments.Trim();Require(name.Length is>=3 and<=24&&!name.Any(char.IsControl),"guild_name_invalid");string key=NameKey(name);Require(!guilds.Any(g=>g.NameKey==key),"guild_name_taken");
            var assets=await LoadAssets(s,tx,target,false,ct);Require(assets.BaseState.Mesos>=EconomyRules.GuildCreationFee,"mesos_insufficient");
            var charge=await ApplyWorldAdminAssetsAsync(s,tx,now,command with{Name="mesos",Arguments=(assets.BaseState.Mesos-EconomyRules.GuildCreationFee).ToString(System.Globalization.CultureInfo.InvariantCulture)},target,actors,content,ct);changed.AddRange(charge!.Characters);
            guilds.Add(new(command.OperationId,name,key,0,id,[new(id,1)],"",["길드장","부길드장","관리자","길드원","신입"],0,0,0,0));
        }
        else
        {
            Require(guild is not null,"guild_member_required");
            if(command.Name=="guildDisband"){Require(args.Length==0,"admin_arguments_invalid");guilds.Remove(guild!);invites.RemoveAll(i=>i.GuildId==guild!.GuildId);}
            else {Require(args.Length==1&&long.TryParse(args[0],out _),"admin_number_invalid");long amount=long.Parse(args[0],System.Globalization.CultureInfo.InvariantCulture);Require(amount is>=-int.MaxValue and<=int.MaxValue&&guild!.Points+amount is>=0 and<=int.MaxValue,"admin_guild_points_invalid");guilds[guilds.IndexOf(guild!)]=guild! with{Revision=guild.Revision+1,Points=guild.Points+amount};}
        }
        var after=economy with{Revision=economy.Revision+1,Guilds=guilds.ToArray(),Invitations=invites.ToArray()};await WriteEconomy(s,tx,location.WorldId,economy,after,ct);
        await EmitEconomyOutbox(s,tx,location.WorldId,command.OperationId,after.Revision,guild?.Members.Select(m=>m.CharacterId).ToArray()??[id],now,ct);
        return new(changed.ToArray(),[],[command.Name+" 적용"]);
    }
}
