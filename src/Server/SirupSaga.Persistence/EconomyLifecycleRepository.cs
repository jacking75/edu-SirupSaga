using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // 퇴장 fence는 현재 actor만 필요하다. 양쪽 live 자산 대신 escrow를 내구 반환함으로 이관한다.
    public Task CancelEconomyOnLeaveAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockEconomyWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var actor=Guid.Parse(owner.CharacterId);var state=await ReadEconomy(s,tx,location.WorldId,token);
            var after=await ReturnEconomyEscrow(s,tx,state,t=>(t.A==actor || t.B==actor) && t.State is not("Committed" or "Cancelled"),
                l=>l.SellerId==actor && l.State=="Open",await NowAsync(s,tx,token),token);
            after=CancelNpcGuildContracts(after,c=>c.Members.Contains(actor),state.Revision);
            if(after!=state)
            {
                await WriteEconomy(s,tx,location.WorldId,state,after,token);
                var players=await ReadSocialPlayers(s,tx,location.WorldId,now,token);
                await EmitEconomyOutbox(s,tx,location.WorldId,Guid.NewGuid(),after.Revision,players.Select(p=>p.CharacterId).ToArray(),now,token);
            }
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return true;
        },ct);
    }
    // P10 논리 World owner가 SQL lease로 offline을 확인한 뒤 수행한다. P11 owner HA lease는 별도다.
    public Task RecoverEconomyAsync(int world,CancellationToken ct=default)=>TransactionAsync(async(s,tx,now,token)=>
    {
        await LockEconomyWorld(s,tx,world,token);var state=await ReadEconomy(s,tx,world,token);
        var players=await ReadSocialPlayers(s,tx,world,await NowAsync(s,tx,token),token);var online=players.Where(p=>p.Online).Select(p=>p.CharacterId).ToHashSet();
        var after=await ReturnEconomyEscrow(s,tx,state,t=>t.State is not("Committed" or "Cancelled") && (!online.Contains(t.A) || !online.Contains(t.B)),l=>l.State=="Open" && !online.Contains(l.SellerId),now,token);
        var social=await ReadSocialState(s,tx,world,token);
        after=CancelNpcGuildContracts(after,c=>c.ExpiresAt<=now||!c.Members.All(id=>players.Any(p=>p.CharacterId==id&&p.Online&&
            p.ChannelId==c.Location.ChannelId&&p.MapId==c.Location.MapId&&p.InstanceId==c.Location.InstanceId))||
            !social.Parties.Any(p=>p.PartyId==c.PartyId&&c.Members.All(p.Members.Contains)),state.Revision);
        if(after!=state)
        {await WriteEconomy(s,tx,world,state,after,token);await EmitEconomyOutbox(s,tx,world,Guid.NewGuid(),after.Revision,players.Select(p=>p.CharacterId).ToArray(),now,token);}
        return true;
    },ct);
    private static async Task<EconomyState> ReturnEconomyEscrow(DbSession s,DbTransaction tx,EconomyState state,
        Func<EconomyTrade,bool> cancelTrade,Func<EconomyListing,bool> cancelListing,long now,CancellationToken ct)
    {
        var trades=state.Trades.ToArray();var listings=state.Listings.ToArray();bool changed=false;
        async Task Item(Guid owner,SirupSaga.Content.InventoryItem item)
            =>await ExecuteAsync(s,"INSERT INTO EconomyReturns(ReturnId,CharacterId,ItemJson,CreatedAt) VALUES(@id,@owner,@item,@now)",new{id=NewId(),owner=owner.ToString("N"),item=JsonSerializer.Serialize(item),now},tx,ct);
        for(int i=0;i<trades.Length;i++)
        {
            var trade=trades[i];if(!cancelTrade(trade))continue;
            foreach(var offer in trade.Offers)
            {
                foreach(var item in offer.Items)await Item(offer.CharacterId,item);
                if(offer.Mesos>0)await ExecuteAsync(s,"INSERT INTO EconomyBalanceReturns(ReturnId,CharacterId,Mesos,CreatedAt) VALUES(@id,@owner,@mesos,@now)",new{id=NewId(),owner=offer.CharacterId.ToString("N"),mesos=offer.Mesos,now},tx,ct);
            }
            trades[i]=trade with{State="Cancelled",Revision=checked(trade.Revision+1),Offers=trade.Offers.Select(o=>o with{Mesos=0,Items=[]}).ToArray()};changed=true;
        }
        for(int i=0;i<listings.Length;i++)
        {
            var listing=listings[i];if(!cancelListing(listing))continue;
            await Item(listing.SellerId,listing.Item);listings[i]=listing with{State="Cancelled",Revision=checked(listing.Revision+1),Item=listing.Item with{Quantity=0}};changed=true;
        }
        return changed?state with{Revision=checked(state.Revision+1),Trades=trades,Listings=listings}:state;
    }
    private async Task CleanupDeletedEconomy(DbSession s,DbTransaction tx,int world,string characterId,long now,CancellationToken ct)
    {
        var actor=Guid.Parse(characterId);var state=await ReadEconomy(s,tx,world,ct);
        Require(!state.Trades.Any(t=>t.State is not("Committed" or "Cancelled") && (t.A==actor || t.B==actor)) && !state.Listings.Any(l=>l.State=="Open" && l.SellerId==actor),"economy_escrow_prevents_delete");
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM EconomyReturns WHERE CharacterId=@id",new{id=characterId},tx,ct)==0 &&
            await ScalarAsync(s,"SELECT COUNT(*) FROM EconomyBalanceReturns WHERE CharacterId=@id",new{id=characterId},tx,ct)==0,"economy_returns_prevent_delete");
        Require(!state.Guilds.Any(g=>g.LeaderId==actor),"guild_leader_delete_requires_disband");
        var after=state with{Revision=checked(state.Revision+1),Guilds=state.Guilds.Select(g=>g with{Members=g.Members.Where(m=>m.CharacterId!=actor).ToArray(),Revision=g.Members.Any(m=>m.CharacterId==actor)?checked(g.Revision+1):g.Revision}).ToArray(),
            Invitations=state.Invitations.Where(i=>i.FromId!=actor && i.ToId!=actor).ToArray()};
        after=CancelNpcGuildContracts(after,c=>c.Members.Contains(actor),state.Revision);
        await WriteEconomy(s,tx,world,state,after,ct);
        var players=await ReadSocialPlayers(s,tx,world,now,ct);await EmitEconomyOutbox(s,tx,world,Guid.NewGuid(),after.Revision,players.Where(p=>p.CharacterId!=actor).Select(p=>p.CharacterId).ToArray(),now,ct);
        await ExecuteAsync(s,"DELETE FROM EconomyOutbox WHERE RecipientId=@id",new{id=characterId},tx,ct);
    }
}
