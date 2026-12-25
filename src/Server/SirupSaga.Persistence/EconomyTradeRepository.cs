using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private async Task<EconomyState> PlanEconomyAssets(DbSession s,DbTransaction tx,EconomyState state,Guid actor,Guid target,CombatLocation location,
        EconomyIntent intent,EconomyActor[] captures,SocialMember[] players,Dictionary<Guid,EconomyAsset> assets,HashSet<Guid> changed,
        List<EconomyReturn> returns,List<Guid> deleteReturns,long now,CancellationToken ct,Action<long> setFee)
    {
        var trades=state.Trades.ToList();var listings=state.Listings.ToList();
        var trade=trades.SingleOrDefault(t=>t.TradeId==intent.GroupId);
        var listing=listings.SingleOrDefault(l=>l.ListingId==intent.GroupId);
        var random=new StableInventoryRandom(intent.OperationId,"economy:"+Items.Version);
        bool OnlineHere(Guid id)=>players.Any(p=>p.CharacterId==id && p.Online && p.ChannelId==location.ChannelId && p.MapId==location.MapId && p.InstanceId==location.InstanceId)
            && captures.Any(p=>Guid.Parse(p.Owner.CharacterId)==id && p.Location==location);
        EconomyAsset AssetOf(Guid id)=>assets.TryGetValue(id,out var asset)?asset:throw new PersistenceException("economy_partner_snapshot_required");
        void Set(Guid id,EconomyAsset asset){assets[id]=asset;changed.Add(id);}
        void Refund(Guid id,EconomyOffer offer)
        {
            var asset=AssetOf(id);var inventory=asset.Inventory;
            foreach(var item in offer.Items)
            {
                try{inventory=Items.PlanGrant(inventory,item,random.NewId,now).Snapshot;}
                catch(InventoryException error)when(error.Code is "inventory_full" or "item_expired")
                {returns.Add(new(random.NewId(),id,item));}
            }
            Set(id,asset with{Inventory=inventory,Mesos=checked(asset.Mesos+offer.Mesos)});
        }
        switch(intent.Action)
        {
            case EconomyAction.TradeInvite:
                Require(target!=Guid.Empty && target!=actor && OnlineHere(target),"trade_target_unavailable");
                Require(!trades.Any(t=>t.State is not("Committed" or "Cancelled") && (t.A==actor || t.B==actor || t.A==target || t.B==target)),"trade_already_active");
                trades.Add(new(intent.OperationId,actor,target,location,"Invited",0,0,[new(actor,0,[],false,false),new(target,0,[],false,false)]));break;
            case EconomyAction.TradeAccept:
                Require(trade is not null && trade.B==actor && trade.State=="Invited" && trade.Location==location && OnlineHere(trade.A),"trade_invitation_invalid");
                trades[trades.IndexOf(trade!)]=trade! with{State="Open",Revision=trade!.Revision+1};break;
            case EconomyAction.TradeOfferItem:
            case EconomyAction.TradeOfferMesos:
            case EconomyAction.TradeLock:
            case EconomyAction.TradeConfirm:
            case EconomyAction.TradeCancel:
                Require(trade is not null && (trade.A==actor || trade.B==actor),"trade_member_required");
                Require(trade!.State is not("Committed" or "Cancelled"),"trade_terminal");
                var offer=trade.Offers.Single(o=>o.CharacterId==actor);var offers=trade.Offers.ToArray();
                if(intent.Action is EconomyAction.TradeOfferItem or EconomyAction.TradeOfferMesos)
                {
                    Require(trade.State=="Open" && trade.Offers.All(o=>!o.Locked),"trade_offer_locked");
                    var asset=AssetOf(actor);
                    if(intent.Action==EconomyAction.TradeOfferItem)
                    {
                        Require(intent.ItemInstanceId!=Guid.Empty && intent.Quantity>0 && offer.Items.Length<9,"trade_item_invalid");
                        var dropped=Items.PlanDrop(asset.Inventory,intent.ItemInstanceId,intent.Quantity,random.NewId,now);
                        Set(actor,asset with{Inventory=dropped.Snapshot});offer=offer with{Items=[..offer.Items,dropped.DroppedItem!]};
                    }
                    else
                    {
                        Require(intent.Mesos>0 && asset.Mesos>=intent.Mesos && offer.Mesos<=1_000_000_000_000-intent.Mesos,"trade_mesos_invalid");
                        Set(actor,asset with{Mesos=asset.Mesos-intent.Mesos});offer=offer with{Mesos=offer.Mesos+intent.Mesos};
                    }
                    offers[Array.FindIndex(offers,o=>o.CharacterId==actor)]=offer;
                    trades[trades.IndexOf(trade)]=trade with{Revision=checked(trade.Revision+1),OfferRevision=checked(trade.OfferRevision+1),Offers=offers};
                }
                else if(intent.Action==EconomyAction.TradeLock)
                {
                    Require(trade.State is "Open" or "Locked","trade_not_open");
                    offers[Array.FindIndex(offers,o=>o.CharacterId==actor)]=offer with{Locked=true};
                    trades[trades.IndexOf(trade)]=trade with{State="Locked",Revision=checked(trade.Revision+1),Offers=offers};
                }
                else if(intent.Action==EconomyAction.TradeConfirm)
                {
                    Require(trade.State=="Locked" && trade.Offers.All(o=>o.Locked) && OnlineHere(trade.A) && OnlineHere(trade.B),"trade_both_locks_required");
                    Require(!offer.Confirmed,"trade_already_confirmed");
                    offers[Array.FindIndex(offers,o=>o.CharacterId==actor)]=offer with{Confirmed=true};
                    if(offers.All(o=>o.Confirmed))
                    {
                        long fee=0;
                        foreach(var incoming in offers)
                        {
                            var recipient=incoming.CharacterId==trade.A?trade.B:trade.A;var asset=AssetOf(recipient);var inventory=asset.Inventory;
                            foreach(var item in incoming.Items)inventory=Items.PlanGrant(inventory,item,random.NewId,now).Snapshot;
                            var net=EconomyRules.TradeNet(incoming.Mesos);fee=checked(fee+incoming.Mesos-net);
                            Set(recipient,asset with{Inventory=inventory,Mesos=checked(asset.Mesos+net)});
                        }
                        setFee(fee);trades[trades.IndexOf(trade)]=trade with{State="Committed",Revision=checked(trade.Revision+1),Offers=offers.Select(o=>o with{Mesos=0,Items=[]}).ToArray()};
                    }
                    else trades[trades.IndexOf(trade)]=trade with{Revision=checked(trade.Revision+1),Offers=offers};
                }
                else
                {
                    foreach(var returning in trade.Offers)Refund(returning.CharacterId,returning);
                    trades[trades.IndexOf(trade)]=trade with{State="Cancelled",Revision=checked(trade.Revision+1),Offers=trade.Offers.Select(o=>o with{Mesos=0,Items=[]}).ToArray()};
                }
                break;
            case EconomyAction.ShopList:
                Require(intent.ItemInstanceId!=Guid.Empty && intent.Quantity>0 && intent.Mesos>0 && listings.Count(l=>l.SellerId==actor && l.State=="Open")<16,"shop_listing_invalid");
                var source=AssetOf(actor);var escrow=Items.PlanDrop(source.Inventory,intent.ItemInstanceId,intent.Quantity,random.NewId,now);
                Set(actor,source with{Inventory=escrow.Snapshot});listings.Add(new(intent.OperationId,actor,location,escrow.DroppedItem!,intent.Mesos,0,"Open"));break;
            case EconomyAction.ShopBuy:
                Require(listing is not null && listing.State=="Open" && listing.SellerId!=actor && listing.Location==location && OnlineHere(listing.SellerId),"shop_listing_unavailable");
                Require(intent.Quantity>0 && intent.Quantity<=listing!.Item.Quantity,"shop_quantity_invalid");
                var cost=checked(listing!.Price*intent.Quantity);Require(cost is >0 and <=1_000_000_000_000,"shop_cost_overflow");
                var buyer=AssetOf(actor);var seller=AssetOf(listing.SellerId);Require(buyer.Mesos>=cost,"mesos_insufficient");
                var purchased=listing.Item with{InstanceId=intent.Quantity==listing.Item.Quantity?listing.Item.InstanceId:random.NewId(),Quantity=intent.Quantity};
                var granted=Items.PlanGrant(buyer.Inventory,purchased,random.NewId,now);
                Set(actor,buyer with{Inventory=granted.Snapshot,Mesos=buyer.Mesos-cost});Set(listing.SellerId,seller with{Mesos=checked(seller.Mesos+cost)});
                listings[listings.IndexOf(listing)]=listing with{State=intent.Quantity==listing.Item.Quantity?"Sold":"Open",Item=listing.Item with{Quantity=listing.Item.Quantity-intent.Quantity},Revision=checked(listing.Revision+1)};
                break;
            case EconomyAction.ShopCancel:
                Require(listing is not null && listing.SellerId==actor && listing.State=="Open","shop_owner_required");
                Refund(actor,new(actor,0,[listing!.Item],false,false));
                listings[listings.IndexOf(listing!)]=listing! with{State="Cancelled",Item=listing!.Item with{Quantity=0},Revision=checked(listing!.Revision+1)};break;
            case EconomyAction.ClaimReturn:
                var rows=await ReadAsync(s,"SELECT ItemJson FROM EconomyReturns WHERE ReturnId=@id AND CharacterId=@actor",new{id=intent.GroupId.ToString("N"),actor=actor.ToString("N")},tx,ct);
                var claimant=AssetOf(actor);
                if(rows.Count==1)
                {
                    var pending=JsonSerializer.Deserialize<InventoryItem>(rows[0].Text("ItemJson"))??throw new PersistenceException("economy_return_invalid");
                    if(pending.ExpiresAt==0 || pending.ExpiresAt>now)
                    {var returned=Items.PlanGrant(claimant.Inventory,pending,random.NewId,now);Set(actor,claimant with{Inventory=returned.Snapshot});}
                }
                else
                {
                    var balances=await ReadAsync(s,"SELECT Mesos FROM EconomyBalanceReturns WHERE ReturnId=@id AND CharacterId=@actor",new{id=intent.GroupId.ToString("N"),actor=actor.ToString("N")},tx,ct);
                    Require(balances.Count==1,"economy_return_missing");Set(actor,claimant with{Mesos=checked(claimant.Mesos+balances[0].Long("Mesos"))});
                }
                deleteReturns.Add(intent.GroupId);break;
            default:throw new PersistenceException("economy_action_invalid");
        }
        return state with{Trades=trades.ToArray(),Listings=listings.ToArray()};
    }
}
