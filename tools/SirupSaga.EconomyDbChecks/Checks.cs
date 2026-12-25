using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    private sealed record Player(CharacterView Character,CombatOwner Owner,CombatLocation Location)
    {public Guid Id=>Guid.Parse(Character.CharacterId);}
    static void Ensure(bool condition,string code){if(!condition)throw new PersistenceException("check_"+code);}
    static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException error)when(error.Code==code){return;}throw new PersistenceException("expected_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? values=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var command=s.Connection.CreateCommand();command.CommandText=sql;
        if(values is not null)foreach(var p in values.GetType().GetProperties()){var parameter=command.CreateParameter();parameter.ParameterName="@"+p.Name;parameter.Value=p.GetValue(values)??DBNull.Value;command.Parameters.Add(parameter);}
        return scalar?Convert.ToInt64(await command.ExecuteScalarAsync()):await command.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content)
    {
        var location=new CombatLocation(1,1,100000000,Guid.Empty);
        async Task<Player> Activate(CharacterView character)
        {
            var ticket=await repo.IssueTicketAsync(character.AccountId,1,character.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var activation=await repo.ActivateAndLoadAsync(admission.AdmissionId,"economy-check");var owner=new CombatOwner(character.CharacterId,admission.AdmissionId,activation.Lease.OwnerNodeId,activation.Lease.OwnerEpoch);
            var until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000;await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=@until WHERE CharacterId=@id",new{id=Guid.Parse(character.CharacterId).ToString("N"),until});
            await Sql(sessions,"UPDATE ChannelAdmissions SET ExpiresAt=@until WHERE AdmissionId=@id",new{id=Guid.Parse(admission.AdmissionId).ToString("N"),until});
            await repo.UpdateSocialPresenceAsync(owner,location,50,50,1,0);return new(character,owner,location);
        }
        async Task<Player> New(string prefix)
        {
            string name=prefix+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());await Sql(sessions,"UPDATE Characters SET Mesos=10000000 WHERE CharacterId=@id",new{id=Guid.Parse(character.CharacterId).ToString("N")});return await Activate(character);
        }
        async Task Insert(Player owner,InventoryItem item)
        {
            await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@character,@item,@category,@slot,@quantity,@flags,@expires,@upgrades,@scroll,@stats)",
                new{instance=item.InstanceId.ToString("N"),character=owner.Id.ToString("N"),item=item.ItemId,category=item.Category,slot=item.Slot,quantity=item.Quantity,flags=item.Flags,expires=item.ExpiresAt,upgrades=item.UpgradeSlots,scroll=item.ScrollLevel,stats=JsonSerializer.Serialize(item.Stats)});
        }
        async Task<EconomyActor> Capture(Player player)
        {
            var asset=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
            return new(player.Owner,player.Location,new(asset.BaseState.Hp,asset.BaseState.Mp),asset.BaseState.StatsRevision,asset.Inventory.Revision);
        }
        async Task<(EconomyIntent Intent,EconomyActor[] Captures)> Work(Player player,EconomyAction action,Player? peer=null,Guid group=default,Guid target=default,
            Guid item=default,int quantity=0,long mesos=0,Guid invite=default,int role=0,string text="",int background=0,int symbol=0,int color=0)
        {
            var intent=new EconomyIntent(Guid.NewGuid(),action,group,target,"",item,quantity,mesos,invite,role,text,background,symbol,color,(await repo.LoadEconomyAsync(player.Owner,location)).Revision);
            return(intent,peer is null?[await Capture(player)]:[await Capture(player),await Capture(peer)]);
        }
        async Task<EconomyReceipt> Do(Player player,EconomyAction action,Player? peer=null,Guid group=default,Guid target=default,
            Guid item=default,int quantity=0,long mesos=0,Guid invite=default,int role=0,string text="",int background=0,int symbol=0,int color=0)
        {
            var work=await Work(player,action,peer,group,target,item,quantity,mesos,invite,role,text,background,symbol,color);
            return await repo.ExecuteEconomyAsync(player.Owner,location,work.Intent,work.Captures);
        }
        async Task<Guid> Trade(Player a,Player b)
        {
            var create=await Do(a,EconomyAction.TradeInvite,b,target:b.Id);Ensure(create.Accepted,"trade_invite");
            Ensure((await Do(b,EconomyAction.TradeAccept,a,create.OperationId)).Accepted,"trade_accept");return create.OperationId;
        }
        var a=await New("ea");var b=await New("eb");var c=await New("ec");
        var gearDefinition=content.Items.Definitions.First(d=>d.Category==1 && d.CanDrop && !new[]{1040002,1060002,1072001,1302000}.Contains(d.ItemId));
        var gear=content.Items.CreateItem(gearDefinition.ItemId,1,Guid.NewGuid(),_=>0) with{Slot=1,ScrollLevel=2,UpgradeSlots=2,Stats=new ItemStats(Strength:13,MaxHp:7)};
        await Insert(a,gear);var potion=content.Items.CreateItem(2000000,10,Guid.NewGuid(),_=>0);await Insert(b,potion);
        var tradeId=await Trade(a,b);
        var negative=await Work(a,EconomyAction.TradeOfferMesos,b,tradeId,mesos:-1);await Reject(()=>repo.ExecuteEconomyAsync(a.Owner,location,negative.Intent,negative.Captures),"economy_amount_invalid");
        Ensure((await Do(a,EconomyAction.TradeOfferItem,b,tradeId,item:gear.InstanceId,quantity:1)).Accepted,"offer_gear");
        Ensure((await Do(b,EconomyAction.TradeOfferItem,a,tradeId,item:potion.InstanceId,quantity:2)).Accepted,"offer_partial_stack");
        Ensure((await Do(a,EconomyAction.TradeOfferMesos,b,tradeId,mesos:50000)).Accepted && (await Do(b,EconomyAction.TradeOfferMesos,a,tradeId,mesos:500)).Accepted,"offer_mesos");
        Ensure((await Do(a,EconomyAction.TradeLock,b,tradeId)).Accepted,"lock_a");
        Ensure((await Do(b,EconomyAction.TradeOfferMesos,a,tradeId,mesos:1)).Code=="trade_offer_locked","locked_offer_cannot_change");
        Ensure((await Do(b,EconomyAction.TradeLock,a,tradeId)).Accepted && (await Do(a,EconomyAction.TradeConfirm,b,tradeId)).Accepted,"both_lock_first_confirm");
        var final=await Work(b,EconomyAction.TradeConfirm,a,tradeId);
        var finals=await Task.WhenAll(Enumerable.Range(0,3).Select(_=>repo.ExecuteEconomyAndLoadAsync(b.Owner,location,final.Intent,final.Captures)));
        Ensure(finals.All(r=>r.Receipt.Accepted),"final_confirm_receipt_retry");
        var stateA=await repo.LoadAssetCharacterAsync(a.Character.CharacterId);var stateB=await repo.LoadAssetCharacterAsync(b.Character.CharacterId);
        Ensure(stateA.BaseState.Mesos==9_950_500 && stateB.BaseState.Mesos==10_049_250 && stateB.Inventory.Items.Single(i=>i.InstanceId==gear.InstanceId).Stats==gear.Stats && stateB.Inventory.Items.Single(i=>i.InstanceId==gear.InstanceId).ScrollLevel==2,"trade_net_and_full_gear_identity");
        Ensure(await Sql(sessions,"SELECT SUM(Amount) FROM EconomyFeeSink",scalar:true)==250 && stateA.BaseState.Mesos+stateB.BaseState.Mesos+250==20_000_000,"fee_sink_conserves_total_mesos");
        await Reject(()=>repo.ExecuteEconomyAsync(b.Owner,location,final.Intent with{Mesos=1},final.Captures),"economy_payload_conflict");
        Ensure((await repo.QueryEconomyAndLoadAsync(b.Owner,location,final.Intent,final.Captures))!.Receipt.Accepted,"query_original_receipt");
        var unknown=await Work(a,EconomyAction.ShopList,item:stateA.Inventory.Items.First(i=>i.Slot>0).InstanceId,quantity:1,mesos:1);
        Ensure(await repo.QueryEconomyAndLoadAsync(a.Owner,location,unknown.Intent,unknown.Captures) is null,"query_notfound_does_not_execute");

        // 이미 반대한 사람이 지급받은 뒤 다른 사람의 bag이 full이어도 SQL에는 부분 변경이 남지 않는다.
        var gear2=gear with{InstanceId=Guid.NewGuid(),Slot=1};await Insert(a,gear2);var failedTrade=await Trade(a,b);
        Ensure((await Do(a,EconomyAction.TradeOfferItem,b,failedTrade,item:gear2.InstanceId,quantity:1)).Accepted,"rollback_offer_a");
        Ensure((await Do(b,EconomyAction.TradeOfferItem,a,failedTrade,item:gear.InstanceId,quantity:1)).Accepted,"rollback_offer_b");
        var blocker=gear with{InstanceId=Guid.NewGuid(),Slot=1};await Insert(b,blocker);await Sql(sessions,"UPDATE InventoryState SET Equipment=1 WHERE CharacterId=@id",new{id=b.Id.ToString("N")});
        Ensure((await Do(a,EconomyAction.TradeLock,b,failedTrade)).Accepted && (await Do(b,EconomyAction.TradeLock,a,failedTrade)).Accepted && (await Do(a,EconomyAction.TradeConfirm,b,failedTrade)).Accepted,"rollback_locked");
        var beforeA=await repo.LoadAssetCharacterAsync(a.Character.CharacterId);var beforeB=await repo.LoadAssetCharacterAsync(b.Character.CharacterId);
        var failed=await Do(b,EconomyAction.TradeConfirm,a,failedTrade);Ensure(!failed.Accepted && failed.Code=="inventory_full","fullbag_prevents_atomic_commit");
        Ensure((await repo.LoadAssetCharacterAsync(a.Character.CharacterId)).Inventory.Items.SequenceEqual(beforeA.Inventory.Items) && (await repo.LoadAssetCharacterAsync(b.Character.CharacterId)).BaseState==beforeB.BaseState,"second_grant_failure_no_partial_asset_change");
        Ensure((await Do(a,EconomyAction.TradeCancel,b,failedTrade)).Accepted,"cancel_full_bag");
        var pending=(await repo.LoadEconomyAsync(b.Owner,location)).Returns.Single();Ensure(pending.Item.InstanceId==gear.InstanceId,"cancel_preserves_fullbag_original_item");
        await Sql(sessions,"UPDATE InventoryState SET Equipment=24 WHERE CharacterId=@id",new{id=b.Id.ToString("N")});Ensure((await Do(b,EconomyAction.ClaimReturn,group:pending.ReturnId)).Accepted,"claim_fullbag_return");
        Ensure((await repo.LoadAssetCharacterAsync(b.Character.CharacterId)).Inventory.Items.Single(i=>i.InstanceId==gear.InstanceId).Stats==gear.Stats,"claimed_gear_stats_unchanged");

        var listing=await Do(a,EconomyAction.ShopList,item:gear2.InstanceId,quantity:1,mesos:100);Ensure(listing.Accepted,"shop_escrow_list");
        var buyB=await Work(b,EconomyAction.ShopBuy,a,listing.OperationId,quantity:1);var buyC=await Work(c,EconomyAction.ShopBuy,a,listing.OperationId,quantity:1);
        var buys=await Task.WhenAll(repo.ExecuteEconomyAsync(b.Owner,location,buyB.Intent,buyB.Captures),repo.ExecuteEconomyAsync(c.Owner,location,buyC.Intent,buyC.Captures));
        Ensure(buys.Count(r=>r.Accepted)==1,"two_buyers_one_listing_only_one_wins");
        var winner=buys[0].Accepted?b:c;var winWork=buys[0].Accepted?buyB:buyC;
        Ensure((await repo.ExecuteEconomyAsync(winner.Owner,location,winWork.Intent,winWork.Captures)).Accepted,"same_buy_id_receipt");
        Ensure((await repo.LoadAssetCharacterAsync(a.Character.CharacterId)).BaseState.Mesos==beforeA.BaseState.Mesos+100,"seller_gets_price_once");
        var restart=new GameRepository(sessions,content.Items,content.Abilities);Ensure((await restart.LoadEconomyAsync(a.Owner,location)).Listings.Length==0,"restart_sold_listing_not_open");

        // CL35: 충돌은 작업 대상 기준이다. 같은 월드 revision을 보고 낸 관계없는 교환끼리·같은 거래의 동시 잠금은 통과하고,
        // 본 뒤 상대 제안이 바뀐 거래의 잠금만 economy_revision_conflict다(월드 단일 revision이면 두 번째 교환부터 거절된다).
        var d=await New("ed");var first=await Trade(a,b);var second=await Trade(c,d);
        var offerFirst=await Work(a,EconomyAction.TradeOfferMesos,b,first,mesos:10);var offerSecond=await Work(c,EconomyAction.TradeOfferMesos,d,second,mesos:20);
        Ensure(offerFirst.Intent.ExpectedRevision==offerSecond.Intent.ExpectedRevision,"cl35_same_world_revision_seen");
        Ensure((await repo.ExecuteEconomyAsync(a.Owner,location,offerFirst.Intent,offerFirst.Captures)).Accepted &&
            (await repo.ExecuteEconomyAsync(c.Owner,location,offerSecond.Intent,offerSecond.Captures)).Accepted,"cl35_unrelated_trades_do_not_conflict");
        var lockA=await Work(a,EconomyAction.TradeLock,b,first);var lockB=await Work(b,EconomyAction.TradeLock,a,first);var staleLock=await Work(c,EconomyAction.TradeLock,d,second);
        Ensure((await Do(d,EconomyAction.TradeOfferMesos,c,second,mesos:5)).Accepted,"cl35_partner_changes_offer_after_view");
        Ensure((await repo.ExecuteEconomyAsync(a.Owner,location,lockA.Intent,lockA.Captures)).Accepted &&
            (await repo.ExecuteEconomyAsync(b.Owner,location,lockB.Intent,lockB.Captures)).Accepted,"cl35_simultaneous_locks_same_trade");
        Ensure((await repo.ExecuteEconomyAsync(c.Owner,location,staleLock.Intent,[await Capture(c),await Capture(d)])).Code=="economy_revision_conflict","cl35_lock_after_unseen_offer_change_conflicts");
        Ensure((await Do(a,EconomyAction.TradeCancel,b,first)).Accepted && (await Do(c,EconomyAction.TradeCancel,d,second)).Accepted,"cl35_cleanup");

        var leaveTrade=await Trade(a,b);Ensure((await Do(a,EconomyAction.TradeOfferMesos,b,leaveTrade,mesos:123)).Accepted,"leave_mesos_escrow");
        var balanceBefore=(await repo.LoadAssetCharacterAsync(b.Character.CharacterId)).BaseState;
        await repo.CancelEconomyOnLeaveAsync(a.Owner,location);await repo.CancelEconomyOnLeaveAsync(a.Owner,location);
        Ensure((await repo.LoadAssetCharacterAsync(b.Character.CharacterId)).BaseState==balanceBefore,"unilateral_cancel_does_not_overwrite_peer_vitals");
        var mesosReturn=(await repo.LoadEconomyAsync(a.Owner,location)).BalanceReturns.Single();Ensure(mesosReturn.Mesos==123,"leave_escrow_mesos_return_once");
        Ensure((await Do(a,EconomyAction.ClaimReturn,group:mesosReturn.ReturnId)).Accepted,"claim_mesos_return");
        var orphan=await Trade(a,b);Ensure((await Do(a,EconomyAction.TradeOfferMesos,b,orphan,mesos:345)).Accepted,"orphan_escrow");
        await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@id",new{id=b.Id.ToString("N")});
        await repo.RecoverEconomyAsync(1);await repo.RecoverEconomyAsync(1);
        var recovered=(await repo.LoadEconomyAsync(a.Owner,location)).BalanceReturns.Single();Ensure(recovered.Mesos==345,"restart_recovery_offline_trade_returns_once");
        Ensure((await Do(a,EconomyAction.ClaimReturn,group:recovered.ReturnId)).Accepted,"claim_recovered_balance");
        await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=@until WHERE CharacterId=@id",new{id=b.Id.ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000});
        var negativePrice=await Work(a,EconomyAction.ShopList,item:stateA.Inventory.Items.First(i=>i.Slot>0).InstanceId,quantity:1,mesos:-1);
        await Reject(()=>repo.ExecuteEconomyAsync(a.Owner,location,negativePrice.Intent,negativePrice.Captures),"economy_amount_invalid");
        var quantityOverflow=negativePrice.Intent with{OperationId=Guid.NewGuid(),Quantity=90000,Mesos=1};
        await Reject(()=>repo.ExecuteEconomyAsync(a.Owner,location,quantityOverflow,negativePrice.Captures),"economy_amount_invalid");
        var staleCapture=await Work(a,EconomyAction.ShopList,item:stateA.Inventory.Items.First(i=>i.Slot>0).InstanceId,quantity:1,mesos:1);
        await Reject(()=>repo.ExecuteEconomyAsync(a.Owner with{OwnerEpoch=a.Owner.OwnerEpoch+1},location,staleCapture.Intent,staleCapture.Captures),"economy_participants_invalid");

        var guild=await Do(a,EconomyAction.GuildCreate,text:"길드"+Guid.NewGuid().ToString("N")[..6]);Ensure(guild.Accepted,"guild_create_fee");
        var name=(await repo.LoadEconomyAsync(a.Owner,location)).Guild!.Name;
        Ensure((await Do(b,EconomyAction.GuildCreate,text:name)).Code=="guild_name_taken","guild_world_name_uniqueness");
        var otherGuild=await Do(b,EconomyAction.GuildCreate,text:"다른"+Guid.NewGuid().ToString("N")[..6]);Ensure(otherGuild.Accepted,"other_guild");
        Ensure((await Do(a,EconomyAction.GuildRole,group:otherGuild.OperationId,target:b.Id,role:2)).Code=="guild_member_required","cross_guild_role_forgery_rejected");
        var forgedAccept=await Do(c,EconomyAction.GuildAccept,invite:Guid.NewGuid());Ensure(!forgedAccept.Accepted && forgedAccept.Code=="guild_invitation_invalid","guild_accept_requires_invite");
        var gi=await Do(a,EconomyAction.GuildInvite,group:guild.OperationId,target:c.Id);Ensure(gi.Accepted && (await Do(c,EconomyAction.GuildAccept,invite:gi.OperationId)).Accepted,"guild_member_accept");
        Ensure((await Do(c,EconomyAction.GuildNotice,text:"위조 공지")).Code=="guild_officer_required" && (await Do(c,EconomyAction.GuildKick,target:a.Id)).Code=="guild_officer_required","guild_member_cannot_edit_or_kick");
        Ensure((await Do(a,EconomyAction.GuildRole,target:c.Id,role:2)).Accepted && (await Do(c,EconomyAction.GuildNotice,text:"확정 공지다.")).Accepted,"leader_role_then_junior_notice");
        Ensure((await Do(c,EconomyAction.GuildKick,target:a.Id)).Code=="guild_target_permission","junior_cannot_kick_master");
        var emblem=await Work(a,EconomyAction.GuildEmblem,background:3,symbol:7,color:5);var emblemBefore=(await repo.LoadAssetCharacterAsync(a.Character.CharacterId)).BaseState.Mesos;
        Ensure((await repo.ExecuteEconomyAsync(a.Owner,location,emblem.Intent,emblem.Captures)).Accepted && (await repo.ExecuteEconomyAsync(a.Owner,location,emblem.Intent,emblem.Captures)).Accepted && (await repo.LoadAssetCharacterAsync(a.Character.CharacterId)).BaseState.Mesos==emblemBefore-1_000_000,"emblem_fee_exactly_once");
        Ensure((await Do(a,EconomyAction.GuildTitles,text:"대장|부대장|관리|회원|신입")).Accepted,"guild_titles");
        var pointsState=await repo.LoadAssetCharacterAsync(a.Character.CharacterId);var kill=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),location,100100,[new(a.Owner,1,pointsState.BaseState.Hp,pointsState.BaseState.Mp,pointsState.BaseState.StatsRevision)],[]);
        await repo.CommitKillRewardAsync(kill,content.Combat);await repo.CreditGuildPointsForKillAsync(kill.KillRewardId,1);await repo.CreditGuildPointsForKillAsync(kill.KillRewardId,1);
        Ensure((await repo.LoadEconomyAsync(c.Owner,location)).Guild is{Points:1,Notice:"확정 공지다.",EmblemSymbol:7},"guild_points_unique_committed_kill");
        long pendingBefore=await Sql(sessions,"SELECT COUNT(*) FROM EconomyOutbox WHERE RecipientId=@id AND AcknowledgedAt IS NULL",new{id=c.Id.ToString("N")},true);
        Ensure(pendingBefore>0,"economy_projection_ack_fixture_has_outbox");
        var acknowledged=await repo.LoadEconomyAsync(c.Owner,location,acknowledgeOutbox:true);
        long pendingAfter=await Sql(sessions,"SELECT COUNT(*) FROM EconomyOutbox WHERE RecipientId=@id AND AcknowledgedAt IS NULL",new{id=c.Id.ToString("N")},true);
        Ensure(acknowledged.Guild is{Points:1,Notice:"확정 공지다.",EmblemSymbol:7} && pendingBefore-pendingAfter==Math.Min(32,pendingBefore),"current_projection_and_bounded_outbox_ack_same_transaction");
        await Reject(()=>repo.CreditGuildPointsForKillAsync(Guid.NewGuid(),1),"guild_point_kill_not_committed");
        var deletionState=(await repo.LoadAssetCharacterAsync(a.Character.CharacterId)).BaseState;
        await repo.SaveAndReleaseAsync(a.Character.CharacterId,a.Owner.OwnerEpoch,deletionState,Guid.NewGuid().ToString("D"));
        await Reject(()=>repo.DeleteCharacterAsync(a.Character.AccountId,a.Character.CharacterId),"guild_leader_delete_requires_disband");
        a=await Activate(a.Character);Ensure((await Do(a,EconomyAction.GuildDisband)).Accepted,"master_disband");
        var deletionAfter=(await repo.LoadAssetCharacterAsync(a.Character.CharacterId)).BaseState;await repo.SaveAndReleaseAsync(a.Character.CharacterId,a.Owner.OwnerEpoch,deletionAfter,Guid.NewGuid().ToString("D"));
        await repo.DeleteCharacterAsync(a.Character.AccountId,a.Character.CharacterId);Ensure((await repo.LoadEconomyAsync(c.Owner,location)).Guild is null,"delete_after_disband_preserves_other_player");
        Ensure(EconomyRules.TradeNet(49_999)==49_999 && EconomyRules.TradeNet(50_000)==49_750 && EconomyRules.TradeNet(100_000)==99_000 && EconomyRules.TradeNet(1_000_000)==980_000 && EconomyRules.TradeNet(5_000_000)==4_850_000 && EconomyRules.TradeNet(10_000_000)==9_600_000,"source_fee_thresholds_integer_floor");
        Console.WriteLine("Economy scenarios PASS: actual DB 3중교환confirm·2구매경합·fullbag전체무효/반환·unilateral퇴장·길드권한/fee/point·leader삭제거절");
    }
}
