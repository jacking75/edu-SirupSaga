using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private sealed record EconomyAsset(AssetCharacterSnapshot Before,InventorySnapshot Inventory,long Mesos,CharacterVitals Vitals);
    private static Task LockEconomyWorld(DbSession s,DbTransaction tx,int world,CancellationToken ct)=>LockSocialWorld(s,tx,world,ct);
    private static async Task<EconomyState> ReadEconomy(DbSession s,DbTransaction? tx,int world,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT Revision,StateJson FROM EconomyWorldState WHERE WorldId=@world",new{world},tx,ct);
        Require(rows.Count==1,"economy_world_missing");
        var state=JsonSerializer.Deserialize<EconomyState>(rows[0].Text("StateJson"))??throw new PersistenceException("economy_state_invalid");
        Require(state.Revision==rows[0].Long("Revision"),"economy_state_revision_invalid");return state;
    }
    private static async Task WriteEconomy(DbSession s,DbTransaction tx,int world,EconomyState before,EconomyState after,CancellationToken ct)
    {
        after=StampEconomyChanges(before,after);
        Require(await ExecuteAsync(s,"UPDATE EconomyWorldState SET Revision=@revision,StateJson=@json WHERE WorldId=@world AND Revision=@previous",
            new{world,revision=after.Revision,json=JsonSerializer.Serialize(after),previous=before.Revision},tx,ct)==1,"economy_revision_conflict");
    }
    // CL35: 모든 경제 저장(작업·퇴장·복구·길드 포인트)이 여기를 지나므로, 바뀐 대상에 이번 월드 revision을 기록한다.
    // 교환은 제안 내용(OfferRevision)이 바뀐 때만 기록한다. 잠금·확정 표시는 상대가 본 제안을 바꾸지 않는다.
    private static EconomyState StampEconomyChanges(EconomyState before,EconomyState after)
    {
        long at=after.Revision;
        return after with{
            Trades=after.Trades.Select(t=>before.Trades.FirstOrDefault(o=>o.TradeId==t.TradeId) is {} o&&o.OfferRevision==t.OfferRevision?t:t with{OfferChangedAt=at}).ToArray(),
            Listings=after.Listings.Select(l=>before.Listings.FirstOrDefault(o=>o.ListingId==l.ListingId) is {} o&&o.Revision==l.Revision?l:l with{ChangedAt=at}).ToArray(),
            Guilds=after.Guilds.Select(g=>before.Guilds.FirstOrDefault(o=>o.GuildId==g.GuildId) is {} o&&o.Revision==g.Revision?g:g with{ChangedAt=at}).ToArray()};
    }
    // CL35: 클라이언트가 본 월드 revision(ExpectedRevision) 뒤에 작업 대상이 바뀌었을 때만 충돌이다. 관계없는 대상의 변경은 무시한다.
    // 대상이 없는 작업(교환·길드 초대, 등록, 반환 수령, 길드 생성, 초대 응답, 탈퇴)과 자기 제안 변경·거래 취소·판매 취소는 서버 규칙 검사만 한다.
    private static long EconomyTargetChangedAt(EconomyState state,Guid actor,EconomyIntent intent,EconomyTrade? trade,EconomyListing? listing)=>intent.Action switch
    {
        EconomyAction.TradeLock or EconomyAction.TradeConfirm=>trade?.OfferChangedAt??0,
        EconomyAction.ShopBuy=>listing?.ChangedAt??0,
        EconomyAction.GuildKick or EconomyAction.GuildRole or EconomyAction.GuildNotice or
            EconomyAction.GuildEmblem or EconomyAction.GuildDisband or EconomyAction.GuildTitles
            =>state.Guilds.SingleOrDefault(g=>g.Members.Any(m=>m.CharacterId==actor))?.ChangedAt??0,
        _=>0
    };
    private static async Task<EconomyReceipt?> EconomyReceiptOf(DbSession s,DbTransaction? tx,string operation,string actor,string hash,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM EconomyOperations WHERE OperationId=@operation",new{operation},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==actor && rows[0].Text("RequestHash")==hash,"economy_payload_conflict");
        return JsonSerializer.Deserialize<EconomyReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("economy_receipt_invalid");
    }
    private static void ValidateEconomyIntent(EconomyIntent intent)
    {
        Require(intent.OperationId!=Guid.Empty && Enum.IsDefined(intent.Action) && intent.ExpectedRevision>=0 && intent.TargetName.Length<=24 && intent.Text.Length<=256,
            "economy_intent_invalid");
        Require(intent.Quantity is >=0 and <=32767 && intent.Mesos is >=0 and <=1_000_000_000_000 && intent.Role is >=0 and <=5 &&
            intent.EmblemBackground is >=0 and <=255 && intent.EmblemSymbol is >=0 and <=255 && intent.EmblemColor is >=0 and <=15,"economy_amount_invalid");
    }
    public Task<EconomyProjection> LoadEconomyAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default,bool acknowledgeOutbox=false)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialProjectionWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var state=await ReadEconomy(s,tx,location.WorldId,token);var actor=Guid.Parse(owner.CharacterId);
            var returns=await ReadAsync(s,"SELECT ReturnId,ItemJson FROM EconomyReturns WHERE CharacterId=@id ORDER BY CreatedAt,ReturnId LIMIT 64",new{id=owner.CharacterId},tx,token);
            var balances=await ReadAsync(s,"SELECT ReturnId,Mesos FROM EconomyBalanceReturns WHERE CharacterId=@id ORDER BY CreatedAt,ReturnId LIMIT 64",new{id=owner.CharacterId},tx,token);
            var guild=state.Guilds.SingleOrDefault(g=>g.Members.Any(m=>m.CharacterId==actor));
            var invites=state.Invitations.Where(i=>i.ToId==actor && i.ExpiresAt>now).Select(invite=>
            {
                var contract=state.GuildContracts.SingleOrDefault(c=>c.ContractId==invite.GuildId&&c.ExpiresAt>now);
                return contract is not null?invite with{Name=contract.Name,CreationContract=true,SignedCount=contract.Signed.Length,RequiredSignatures=contract.Members.Length}
                    :invite with{Name=state.Guilds.SingleOrDefault(g=>g.GuildId==invite.GuildId)?.Name??"",CreationContract=false,SignedCount=0,RequiredSignatures=0};
            }).ToArray();
            var trades=state.Trades.Where(t=>t.A==actor || t.B==actor).TakeLast(16).ToArray();
            var candidates=state.Listings.Where(l=>l.State=="Open"&&(l.SellerId==actor||l.Location==location)).ToArray();
            var projectionIds=trades.SelectMany(t=>new[]{t.A,t.B}).Concat(candidates.Select(l=>l.SellerId))
                .Concat(invites.SelectMany(i=>new[]{i.FromId,i.ToId})).Concat(guild?.Members.Select(m=>m.CharacterId)??[]).Distinct().ToArray();
            var players=await ReadSocialPlayers(s,tx,location.WorldId,await NowAsync(s,tx,token),token,projectionIds);
            var listings=candidates.Where(l=>l.SellerId==actor||players.Any(p=>p.CharacterId==l.SellerId&&p.Online)).TakeLast(64).ToArray();
            var involved=trades.SelectMany(t=>new[]{t.A,t.B}).Concat(listings.Select(l=>l.SellerId)).Concat(invites.SelectMany(i=>new[]{i.FromId,i.ToId}))
                .Concat(guild?.Members.Select(m=>m.CharacterId)??[]).ToHashSet();
            if(acknowledgeOutbox)
            {
                var pending=await ReadAsync(s,"SELECT EventId FROM EconomyOutbox WHERE RecipientId=@id AND AcknowledgedAt IS NULL ORDER BY CreatedAt,EventId LIMIT 32",new{id=owner.CharacterId},tx,token);
                foreach(var message in pending)
                    await ExecuteAsync(s,"UPDATE EconomyOutbox SET AcknowledgedAt=@now WHERE EventId=@eventId AND RecipientId=@id AND AcknowledgedAt IS NULL",new{now,eventId=message.Text("EventId"),id=owner.CharacterId},tx,token);
            }
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return new EconomyProjection(state.Revision,trades,listings,guild,invites,players.Where(p=>involved.Contains(p.CharacterId)).ToArray(),
                returns.Select(r=>new EconomyReturn(Guid.Parse(r.Text("ReturnId")),actor,JsonSerializer.Deserialize<InventoryItem>(r.Text("ItemJson"))!)).ToArray(),
                balances.Select(r=>new EconomyBalanceReturn(Guid.Parse(r.Text("ReturnId")),actor,r.Long("Mesos"))).ToArray());
        },ct);
    }

    public async Task<EconomyReceipt> ExecuteEconomyAsync(CombatOwner actorOwner,CombatLocation location,EconomyIntent intent,EconomyActor[] participants,CancellationToken ct=default)
    {
        actorOwner=Normalize(actorOwner);ValidateLocation(location);ValidateEconomyIntent(intent);
        var actor=Guid.Parse(actorOwner.CharacterId);var operation=intent.OperationId.ToString("N");var hash=CombatHash(new{actor,intent});
        Require(participants.Length is >=1 and <=2,"economy_participants_invalid");
        participants=participants.Select(p=>p with{Owner=Normalize(p.Owner)}).OrderBy(p=>p.Owner.CharacterId,StringComparer.Ordinal).ToArray();
        Require(participants.Select(p=>p.Owner.CharacterId).Distinct().Count()==participants.Length && participants.Any(p=>p.Owner==actorOwner && p.Location==location),"economy_participants_invalid");
        await using(var lookup=await sessions.OpenAsync(ct))
        {var known=await EconomyReceiptOf(lookup,null,operation,actorOwner.CharacterId,hash,ct);if(known is not null)return known;}
        return await TransactionAsync(async(s,tx,now,token)=>
        {
            await LockEconomyWorld(s,tx,location.WorldId,token);
            var known=await EconomyReceiptOf(s,tx,operation,actorOwner.CharacterId,hash,token);if(known is not null)return known;
            var state=await ReadEconomy(s,tx,location.WorldId,token);
            var target=intent.TargetCharacterId;
            var players=await ReadSocialPlayers(s,tx,location.WorldId,await NowAsync(s,tx,token),token);
            if(target==Guid.Empty && intent.TargetName.Length>0)target=players.SingleOrDefault(p=>NameKey(p.Name)==NameKey(intent.TargetName))?.CharacterId??Guid.Empty;
            var trade=state.Trades.SingleOrDefault(t=>t.TradeId==intent.GroupId);
            var listing=state.Listings.SingleOrDefault(l=>l.ListingId==intent.GroupId);
            var guildContract=intent.Action is EconomyAction.GuildAccept or EconomyAction.GuildReject
                ?state.GuildContracts.SingleOrDefault(c=>c.ContractId==intent.GroupId):null;
            var required=new HashSet<Guid>{actor};
            foreach(var participant in participants)required.Add(Guid.Parse(participant.Owner.CharacterId));
            if(intent.Action==EconomyAction.TradeInvite && target!=Guid.Empty)required.Add(target);
            if(intent.Action is >=EconomyAction.TradeAccept and <=EconomyAction.TradeCancel && trade is not null){required.Add(trade.A);required.Add(trade.B);}
            if(intent.Action==EconomyAction.ShopBuy && listing is not null)required.Add(listing.SellerId);
            if(guildContract is not null&&intent.Action==EconomyAction.GuildAccept)required.Add(guildContract.LeaderId);
            var assets=new Dictionary<Guid,EconomyAsset>();
            bool assetRevisionConflict=false;
            foreach(var id in required.OrderBy(id=>id.ToString("N"),StringComparer.Ordinal))
            {
                var capture=participants.SingleOrDefault(p=>Guid.Parse(p.Owner.CharacterId)==id);
                if(capture is not null)await LockCombatOwner(s,tx,now,capture.Owner,capture.Location,token);
                else
                {
                    Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@id AND WorldId=@world",new{id=id.ToString("N"),world=location.WorldId},tx,token)==1,"economy_target_invalid");
                    Require(!players.Any(p=>p.CharacterId==id && p.Online),"economy_partner_snapshot_required");
                }
                var asset=await LoadAssets(s,tx,id.ToString("N"),false,token);
                if(capture is not null)
                {
                    bool matches=asset.BaseState.StatsRevision==capture.ExpectedStatsRevision && asset.Inventory.Revision==capture.ExpectedInventoryRevision;
                    assetRevisionConflict|=!matches;
                    if(matches)_=Effective(AbilityState(asset,capture.CurrentVitals));
                }
                assets.Add(id,new(asset,asset.Inventory,asset.BaseState.Mesos,capture?.CurrentVitals??Vitals(asset.BaseState)));
            }
            var changed=new HashSet<Guid>();var pendingReturns=new List<EconomyReturn>();var deleteReturns=new List<Guid>();long fee=0;
            EconomyState after=state;bool accepted=false;string code="ok";
            try
            {
                Require(!assetRevisionConflict,"economy_asset_revision_conflict");
                Require(intent.ExpectedRevision<=state.Revision && EconomyTargetChangedAt(state,actor,intent,trade,listing)<=intent.ExpectedRevision,"economy_revision_conflict");
                if(intent.Action<=EconomyAction.ClaimReturn)
                    after=await PlanEconomyAssets(s,tx,state,actor,target,location,intent,participants,players,assets,changed,pendingReturns,deleteReturns,await NowAsync(s,tx,token),token,value=>fee=value);
                else if(guildContract is not null)
                {
                    long signatureNow=await NowAsync(s,tx,token);
                    players=await ReadSocialPlayers(s,tx,location.WorldId,signatureNow,token);
                    after=PlanNpcGuildSignature(state,guildContract,actor,intent,players,
                        await ReadSocialState(s,tx,location.WorldId,token),assets,changed,await NowAsync(s,tx,token),value=>fee=value);
                }
                else
                    after=PlanEconomyGuild(state,actor,target,intent,players,assets,changed,await NowAsync(s,tx,token),value=>fee=value);
                accepted=true;
            }
            catch(PersistenceException error){code=error.Code;}
            catch(InventoryException error){code=error.Code;}
            catch(OverflowException){code="economy_overflow";}
            if(accepted)
            {
                after=after with{Revision=checked(state.Revision+1)};
                foreach(var id in changed.OrderBy(id=>id.ToString("N"),StringComparer.Ordinal))
                {
                    var change=assets[id];
                    Require(change.Mesos>=0,"economy_mesos_negative");
                    if(change.Inventory!=change.Before.Inventory)await WriteInventory(s,tx,id.ToString("N"),change.Inventory,token);
                    await WriteVitals(s,tx,id.ToString("N"),change.Vitals,token);
                    await ExecuteAsync(s,"UPDATE Characters SET Mesos=@mesos WHERE CharacterId=@id",new{id=id.ToString("N"),mesos=change.Mesos},tx,token);
                }
                now=await NowAsync(s,tx,token);
                foreach(var returned in pendingReturns)
                    await ExecuteAsync(s,"INSERT INTO EconomyReturns(ReturnId,CharacterId,ItemJson,CreatedAt) VALUES(@id,@character,@item,@now)",new{id=returned.ReturnId.ToString("N"),character=returned.CharacterId.ToString("N"),item=JsonSerializer.Serialize(returned.Item),now},tx,token);
                foreach(var returned in deleteReturns)
                {
                    await ExecuteAsync(s,"DELETE FROM EconomyReturns WHERE ReturnId=@id AND CharacterId=@character",new{id=returned.ToString("N"),character=actorOwner.CharacterId},tx,token);
                    await ExecuteAsync(s,"DELETE FROM EconomyBalanceReturns WHERE ReturnId=@id AND CharacterId=@character",new{id=returned.ToString("N"),character=actorOwner.CharacterId},tx,token);
                }
                if(fee>0)await ExecuteAsync(s,"INSERT INTO EconomyFeeSink(OperationId,WorldId,Kind,Amount,CreatedAt) VALUES(@operation,@world,@kind,@fee,@now)",new{operation,world=location.WorldId,kind=intent.Action.ToString(),fee,now},tx,token);
                await WriteEconomy(s,tx,location.WorldId,state,after,token);
                await EmitEconomyOutbox(s,tx,location.WorldId,intent.OperationId,after.Revision,players.Select(p=>p.CharacterId).ToArray(),now,token);
            }
            var result=new EconomyReceipt(intent.OperationId,accepted,code,accepted?after.Revision:state.Revision,accepted?changed.ToArray():[]);
            await ExecuteAsync(s,"INSERT INTO EconomyOperations(OperationId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@operation,@actor,@hash,@json,@now)",
                new{operation,actor=actorOwner.CharacterId,hash,json=JsonSerializer.Serialize(result),now=await NowAsync(s,tx,token)},tx,token);
            now=await NowAsync(s,tx,token);
            foreach(var capture in participants)await ValidateCombatOwner(s,tx,now,capture.Owner,capture.Location,token);
            if(accepted&&guildContract is not null&&intent.Action==EconomyAction.GuildAccept)
                Require(guildContract.ExpiresAt>now,"guild_contract_invalid");
            if(accepted)
                foreach(var escrow in after.Listings.Where(l=>l.State=="Open" && l.ListingId==intent.OperationId).Select(l=>l.Item)
                    .Concat(after.Trades.Where(t=>t.TradeId==intent.GroupId && intent.Action==EconomyAction.TradeOfferItem).SelectMany(t=>t.Offers).SelectMany(o=>o.Items)))
                    Require(escrow.ExpiresAt==0 || escrow.ExpiresAt>now,"item_expired");
            return result;
        },ct);
    }
    // 영수증에 과거 자산 snapshot을 저장하지 않는다. 원래 ID 재조회도 현재 자산만 돌려준다.
    // 호출자는 해당 live footprint를 reserve하고 matching owner callback에서만 설치한다.
    public async Task<EconomyExecution> ExecuteEconomyAndLoadAsync(CombatOwner actorOwner,CombatLocation location,EconomyIntent intent,EconomyActor[] participants,CancellationToken ct=default)
    {
        var receipt=await ExecuteEconomyAsync(actorOwner,location,intent,participants,ct);
        var assets=new List<EconomyCharacterAsset>();
        foreach(var participant in participants)
            assets.Add(new(Guid.Parse(participant.Owner.CharacterId),await LoadAssetCharacterAsync(participant.Owner.CharacterId,ct)));
        return new(receipt,assets.ToArray());
    }
    public Task<EconomyExecution?> QueryEconomyAndLoadAsync(CombatOwner owner,CombatLocation location,EconomyIntent intent,EconomyActor[] participants,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);ValidateEconomyIntent(intent);
        var actor=Guid.Parse(owner.CharacterId);var hash=CombatHash(new{actor,intent});
        participants=participants.Select(p=>p with{Owner=Normalize(p.Owner)}).OrderBy(p=>p.Owner.CharacterId,StringComparer.Ordinal).ToArray();
        Require(participants.Length is >=1 and <=2 && participants.Any(p=>p.Owner==owner && p.Location==location) && participants.Select(p=>p.Owner.CharacterId).Distinct().Count()==participants.Length,"economy_participants_invalid");
        return TransactionAsync<EconomyExecution?>(async(s,tx,now,token)=>
        {
            await LockEconomyWorld(s,tx,location.WorldId,token);
            foreach(var participant in participants)await LockCombatOwner(s,tx,now,participant.Owner,participant.Location,token);
            var receipt=await EconomyReceiptOf(s,tx,intent.OperationId.ToString("N"),owner.CharacterId,hash,token);
            if(receipt is null)return null;
            var assets=new List<EconomyCharacterAsset>();
            foreach(var participant in participants)assets.Add(new(Guid.Parse(participant.Owner.CharacterId),await LoadAssets(s,tx,participant.Owner.CharacterId,false,token)));
            foreach(var participant in participants)await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),participant.Owner,participant.Location,token);
            return new(receipt,assets.ToArray());
        },ct);
    }
    private static async Task EmitEconomyOutbox(DbSession s,DbTransaction tx,int world,Guid eventId,long revision,Guid[] recipients,long now,CancellationToken ct)
    {
        foreach(var recipient in recipients.Distinct())await ExecuteAsync(s,"INSERT INTO EconomyOutbox(EventId,RecipientId,WorldId,Revision,CreatedAt) VALUES(@eventId,@recipient,@world,@revision,@now)",new{eventId=eventId.ToString("N"),recipient=recipient.ToString("N"),world,revision,now},tx,ct);
    }
    public Task<Guid[]> ReadEconomyOutboxAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,location,token);
            var rows=await ReadAsync(s,"SELECT EventId FROM EconomyOutbox WHERE RecipientId=@id AND AcknowledgedAt IS NULL ORDER BY CreatedAt,EventId LIMIT 32",new{id=owner.CharacterId},tx,token);
            return rows.Select(r=>Guid.Parse(r.Text("EventId"))).ToArray();
        },ct);
    }
    public Task AcknowledgeEconomyAsync(CombatOwner owner,CombatLocation location,Guid eventId,CancellationToken ct=default)
    {
        owner=Normalize(owner);return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,location,token);
            await ExecuteAsync(s,"UPDATE EconomyOutbox SET AcknowledgedAt=@now WHERE EventId=@eventId AND RecipientId=@id AND AcknowledgedAt IS NULL",new{now,eventId=eventId.ToString("N"),id=owner.CharacterId},tx,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return true;
        },ct);
    }
}
