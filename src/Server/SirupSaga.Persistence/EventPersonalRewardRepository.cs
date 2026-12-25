using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // 원본 scripts/npc/9020001.js의 추첨 후보를 순서 그대로 보관한다. NX 수치는 ItemRules가 별도로 제공한다.
    private static readonly (int Item,int Quantity)[] KerningPrizes=[
        (2040505,1),(2040514,1),(2040502,1),(2040002,1),(2040602,1),(2040402,1),(2040802,1),
        (1032009,1),(1032004,1),(1032005,1),(1032006,1),(1032007,1),(1032010,1),(1032002,1),
        (1002026,1),(1002090,1),(1002089,1),(2000003,100),(2000001,100),(2000002,100),(2000006,20),(2000004,20),
        (2022003,15),(2022000,15),(4003000,30),(4010003,8),(4010000,5),(4010006,5),(4010002,8),(4010005,5),
        (4010004,8),(4010001,8),(4020001,8),(4020002,5),(4020008,3),(4020007,3),(4020003,5),(4020000,5),
        (4020004,8),(4020005,8),(4020006,8),(2070000,5),(2070001,2),(2070002,1)];
    public Task<EventExecution> ClaimEventPersonalRewardAsync(EventPersonalRewardCommand command,CancellationToken ct=default)=>EventOperation(command.OperationId,command.Fence.EventId,command.Fence.Generation,command.Coordinator,"PersonalReward",
        new{command.InstanceOwner,command.Fence,command.PartyRevision,command.Kind,command.Actor,command.Participants},async(s,tx,now,token)=>
    {
        var before=await ReadEvent(s,tx,command.Fence.EventId,command.Fence.Generation,token);var actor=command.Actor;var cid=Id(actor.Owner.CharacterId);var character=Guid.Parse(cid);var kind=command.Kind.ToString();Require(Enum.IsDefined(command.Kind)&&command.Kind!=EventPersonalRewardKind.ToyCastlePrize,"event_reward_kind_invalid");
        var prior=await ReadAsync(s,"SELECT * FROM PartyEventPersonalRewards WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid AND Kind=@kind",new{id=command.Fence.EventId.ToString("N"),generation=command.Fence.Generation,cid,kind},tx,token);
        bool repeatDocuments=command.Kind==EventPersonalRewardKind.MineDocuments;
        await EventFence(s,tx,now,before,command.InstanceOwner,command.Fence,token,prior.Count==0||repeatDocuments);await EventParty(s,tx,before,command.PartyRevision,token);
        Require(before.State.Members.Contains(character)&&actor.Location.WorldId==before.State.WorldId&&actor.Location.ChannelId==before.State.ChannelId&&actor.Location.InstanceId==before.State.EventId,"event_actor_location");
        PartyEventTransition? ending=null;EventActor[] captures=[actor];
        if(command.Kind==EventPersonalRewardKind.MineKeys&&prior.Count==0)
        {
            ending=EventRulesOf(()=>EventRules.Leave(before.State,command.Fence,character));
            if(ending.Exits.Length>1)
            {Require(command.Participants is not null,"event_exit_actor_captures_required");captures=command.Participants!;Require(captures.Any(c=>c==actor),"event_actor_set_changed");await EventActors(s,tx,now,before,captures,token,true);}
            else await LockCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);
        }
        else await LockCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);
        var asset=await LoadAssets(s,tx,cid,false,token);
        if(prior.Count>0&&!repeatDocuments)return(before,"PersonalRewardAlreadyClaimed",Array.Empty<Guid>());
        Require(asset.BaseState.StatsRevision==actor.ExpectedStatsRevision&&asset.Inventory.Revision==actor.ExpectedInventoryRevision,"event_asset_revision_changed");_=Effective(AbilityState(asset,actor.CurrentVitals));
        int consumeItem=0,consume=0,item=0,quantity=0,destination=0;var after=before;
        switch(command.Kind)
        {
            case EventPersonalRewardKind.CouponPass:
                Require(before.State.Kind==PartyEventKind.Alley&&actor.Location.MapId==103000800&&character!=before.State.LeaderId,"event_question_unavailable");
                var question=before.Questions.Single(q=>q.CharacterId==character);consumeItem=4001007;consume=question.Question.Answer;item=4001008;quantity=1;
                after=before with{State=before.State with{Revision=checked(before.State.Revision+1)},Questions=before.Questions.Select(q=>q.CharacterId==character?q with{Completed=true}:q).ToArray()};break;
            case EventPersonalRewardKind.AlleyPrize:
                Require(before.State.Kind==PartyEventKind.Alley&&actor.Location.MapId==103000804&&before.State.ClearedMaps.Contains(103000804),"event_final_stage_required");
                var random=new StableInventoryRandom(command.OperationId,"alley-prize");(item,quantity)=KerningPrizes[random.Next(KerningPrizes.Length)];destination=103000805;break;
            case EventPersonalRewardKind.MineKeys:
                Require(before.State.Kind==PartyEventKind.AbandonedMine&&actor.Location.MapId==280010000,"event_reward_location");consumeItem=4001016;consume=7;item=4031061;quantity=1;destination=211042300;break;
            case EventPersonalRewardKind.MineDocuments:
                Require(before.State.Kind==PartyEventKind.AbandonedMine&&actor.Location.MapId==280010000,"event_reward_location");consumeItem=4001015;consume=32;item=2030007;quantity=5;break;
        }
        var inventory=asset.Inventory;if(consume>0)inventory=RemoveEventItems(inventory,consumeItem,consume,now);
        var grantRandom=new StableInventoryRandom(command.OperationId,"event-personal-grant");inventory=Items.PlanGrant(inventory,item,quantity,grantRandom.NewId,grantRandom.Next,now).Snapshot;
        // 한 원자 자산 효과의 revision 증가는 한 번이다.
        inventory=inventory with{Revision=checked(asset.Inventory.Revision+1)};await WriteInventory(s,tx,cid,inventory,token);await WriteVitals(s,tx,cid,actor.CurrentVitals,token);
        if(command.Kind==EventPersonalRewardKind.MineKeys)
        {
            await ExecuteAsync(s,sessions.Provider.Name=="mysql"?"INSERT IGNORE INTO NpcCharacterMetadata(CharacterId) VALUES(@cid)":"INSERT OR IGNORE INTO NpcCharacterMetadata(CharacterId) VALUES(@cid)",new{cid},tx,token);
            await ExecuteAsync(s,"UPDATE NpcCharacterMetadata SET QuestRevision=QuestRevision+1 WHERE CharacterId=@cid",new{cid},tx,token);
            var quests=await ReadAsync(s,"SELECT Generation FROM CharacterQuests WHERE CharacterId=@cid AND QuestId=7000",new{cid},tx,token);
            if(quests.Count==0)await ExecuteAsync(s,"INSERT INTO CharacterQuests(CharacterId,QuestId,Status,Record,Generation,CompletedAt) VALUES(@cid,7000,2,'end',1,@now)",new{cid,now},tx,token);
            else await ExecuteAsync(s,"UPDATE CharacterQuests SET Status=2,Record='end',CompletedAt=@now WHERE CharacterId=@cid AND QuestId=7000",new{cid,now},tx,token);
        }
        var rewardRow=new{id=before.State.EventId.ToString("N"),generation=before.State.Generation,cid,kind,operation=command.OperationId.ToString("N"),item,quantity,destination,now};
        // 문서 교환은 원본처럼 새 재료로 반복할 수 있다. 모든 과거 ID의 영수증은 별도 operation 표에 남는다.
        if(prior.Count>0&&repeatDocuments)
            await ExecuteAsync(s,"UPDATE PartyEventPersonalRewards SET OperationId=@operation,ItemId=@item,Quantity=@quantity,DestinationMapId=@destination,CreatedAt=@now WHERE EventId=@id AND Generation=@generation AND CharacterId=@cid AND Kind=@kind",rewardRow,tx,token);
        else await ExecuteAsync(s,"INSERT INTO PartyEventPersonalRewards(EventId,Generation,CharacterId,Kind,OperationId,ItemId,Quantity,DestinationMapId,CreatedAt) VALUES(@id,@generation,@cid,@kind,@operation,@item,@quantity,@destination,@now)",rewardRow,tx,token);
        if(ending is not null)after=await CloseEvent(s,tx,before,ending,"Closed",now,captures,token);
        else if(after!=before)await WriteEvent(s,tx,before,after,now,token);
        now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);await ValidateMapLease(s,tx,now,command.InstanceOwner,false,token);
        return(after,"PersonalRewardClaimed",new[]{character});
    },ct);
}
