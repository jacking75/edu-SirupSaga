using SirupSaga.Content;

namespace SirupSaga.Persistence;

public enum EconomyAction
{
    TradeInvite, TradeAccept, TradeOfferItem, TradeOfferMesos, TradeLock, TradeConfirm, TradeCancel,
    ShopList, ShopBuy, ShopCancel, ClaimReturn, GuildCreate, GuildInvite, GuildAccept, GuildReject,
    GuildLeave, GuildKick, GuildRole, GuildNotice, GuildEmblem, GuildDisband, GuildTitles
}
public sealed record EconomyIntent(Guid OperationId, EconomyAction Action, Guid GroupId, Guid TargetCharacterId,
    string TargetName, Guid ItemInstanceId, int Quantity, long Mesos, Guid InvitationId, int Role,
    string Text, int EmblemBackground, int EmblemSymbol, int EmblemColor, long ExpectedRevision);
public sealed record EconomyActor(CombatOwner Owner, CombatLocation Location, CharacterVitals CurrentVitals,
    long ExpectedStatsRevision, long ExpectedInventoryRevision);
public sealed record EconomyReceipt(Guid OperationId, bool Accepted, string Code, long Revision, Guid[] ChangedCharacterIds);
public sealed record EconomyCharacterAsset(Guid CharacterId,AssetCharacterSnapshot Assets);
public sealed record EconomyExecution(EconomyReceipt Receipt,EconomyCharacterAsset[] Characters);
public sealed record EconomyOffer(Guid CharacterId, long Mesos, InventoryItem[] Items, bool Locked, bool Confirmed);
// *ChangedAt은 그 대상이 마지막으로 바뀐 월드 revision이다(CL35). 클라이언트가 본 월드 revision보다 뒤에 바뀐 대상만 충돌로 본다.
// 이전 StateJson에는 값이 없어 0으로 읽히며, 다음 변경 때 기록된다.
public sealed record EconomyTrade(Guid TradeId, Guid A, Guid B, CombatLocation Location, string State, long Revision,
    long OfferRevision, EconomyOffer[] Offers, long OfferChangedAt = 0);
public sealed record EconomyListing(Guid ListingId, Guid SellerId, CombatLocation Location, InventoryItem Item,
    long Price, long Revision, string State, long ChangedAt = 0);
public sealed record EconomyGuildMember(Guid CharacterId,int Role);
public sealed record EconomyGuild(Guid GuildId,string Name,string NameKey,long Revision,Guid LeaderId,
    EconomyGuildMember[] Members,string Notice,string[] Titles,int EmblemBackground,int EmblemSymbol,int EmblemColor,long Points,long ChangedAt=0);
public sealed record EconomyGuildInvite(Guid InvitationId,Guid GuildId,Guid FromId,Guid ToId,long ExpiresAt,
    string Name="",bool CreationContract=false,int SignedCount=0,int RequiredSignatures=0);
public sealed record EconomyReturn(Guid ReturnId,Guid CharacterId,InventoryItem Item);
public sealed record EconomyBalanceReturn(Guid ReturnId,Guid CharacterId,long Mesos);
public sealed record EconomyState(long Revision,EconomyTrade[] Trades,EconomyListing[] Listings,EconomyGuild[] Guilds,EconomyGuildInvite[] Invitations)
{
    public static EconomyState Empty {get;}=new(0,[],[],[],[]);
    public NpcGuildContract[] GuildContracts {get;init;}=[];
}
public sealed record EconomyProjection(long Revision,EconomyTrade[] Trades,EconomyListing[] Listings,EconomyGuild? Guild,
    EconomyGuildInvite[] Invitations,SocialMember[] Players,EconomyReturn[] Returns,EconomyBalanceReturn[] BalanceReturns);

public static class EconomyRules
{
    public const long GuildCreationFee=5_000_000;
    public const long GuildEmblemFee=1_000_000;
    // room_trade.go의 수령 메소 수수료 구간을 정수 절삭으로 보존한다.
    public static long TradeNet(long amount)
    {
        if(amount<0 || amount>1_000_000_000_000)throw new PersistenceException("trade_mesos_invalid");
        var basis=amount<50_000?10_000:amount<100_000?9_950:amount<1_000_000?9_900:amount<5_000_000?9_800:amount<10_000_000?9_700:9_600;
        return checked(amount*basis/10_000);
    }
}
