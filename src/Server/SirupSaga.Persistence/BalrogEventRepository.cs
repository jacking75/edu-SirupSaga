using System.Text.Json;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public Task<EventExecution> CompleteBalrogEventAsync(BalrogCompleteCommand command,CombatRules rules,CancellationToken ct=default)=>
        EventOperation(command.OperationId,command.Fence.EventId,command.Fence.Generation,command.Coordinator,"BalrogComplete",
            new{command.InstanceOwner,command.Fence,command.PartyRevision,command.LeaderId,command.KillRewardId,command.Actors},async(s,tx,now,token)=>
        {
            var before=await ReadEvent(s,tx,command.Fence.EventId,command.Fence.Generation,token);
            Require(before.State.Kind==PartyEventKind.ShadowLordEasy,"event_kind_changed");
            await EventFence(s,tx,now,before,command.InstanceOwner,command.Fence,token);
            await EventParty(s,tx,before,command.PartyRevision,token);
            Require(command.LeaderId==before.State.LeaderId,"event_leader_required");
            var assets=await EventActors(s,tx,now,before,command.Actors,token,true);
            Require(command.Actors.All(actor=>actor.Location.MapId==BalrogEventRules.BattleMap),"event_boss_location");
            Require(command.KillRewardId!=Guid.Empty && await ScalarAsync(s,
                "SELECT COUNT(*) FROM CombatKills WHERE KillRewardId=@kill AND MobId=@mob AND WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance",
                new{kill=command.KillRewardId.ToString("N"),mob=BalrogEventRules.MobId,world=before.State.WorldId,channel=before.State.ChannelId,
                    map=BalrogEventRules.BattleMap,instance=before.State.EventId.ToString("N")},tx,token)==1,"event_boss_not_defeated");
            var rewarded=new List<Guid>();
            foreach(var actor in command.Actors.OrderBy(actor=>Id(actor.Owner.CharacterId),StringComparer.Ordinal))
            {
                var id=Guid.Parse(actor.Owner.CharacterId);var cid=id.ToString("N");var asset=assets[id];
                Require(await ScalarAsync(s,"SELECT COUNT(*) FROM PartyEventRewards WHERE EventId=@eventId AND Generation=@generation AND MapId=@map AND CharacterId=@id",
                    new{eventId=before.State.EventId.ToString("N"),generation=before.State.Generation,map=BalrogEventRules.BattleMap,id=cid},tx,token)==0,"event_reward_already_committed");
                var random=new StableInventoryRandom(command.OperationId,"shadow-lord-exp:"+cid);
                var growth=AddExperience(asset,actor.CurrentVitals,rules,BalrogEventRules.ExperiencePerMember,()=>1+random.Next(3));
                await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp,MaxHp=@maxHp,MaxMp=@maxMp,Level=@level,Exp=@exp,Ap=@ap,Sp=@sp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@id",
                    new{id=cid,hp=growth.Vitals.Hp,mp=growth.Vitals.Mp,maxHp=growth.BaseStats.MaxHp,maxMp=growth.BaseStats.MaxMp,level=growth.BaseStats.Level,exp=growth.BaseStats.Exp,ap=growth.BaseStats.Ap,sp=growth.BaseStats.Sp},tx,token);
                await ExecuteAsync(s,"INSERT INTO PartyEventRewards(EventId,Generation,MapId,CharacterId,OperationId,Experience,CreatedAt) VALUES(@eventId,@generation,@map,@id,@operation,@experience,@now)",
                    new{eventId=before.State.EventId.ToString("N"),generation=before.State.Generation,map=BalrogEventRules.BattleMap,id=cid,operation=command.OperationId.ToString("N"),experience=BalrogEventRules.ExperiencePerMember,now},tx,token);
                rewarded.Add(id);
            }
            now=await NowAsync(s,tx,token);Require(now<before.State.Deadline,"event_expired");
            var cleared=EventRulesOf(()=>EventRules.ClearStage(before.State,command.Fence,command.LeaderId,BalrogEventRules.BattleMap,now));
            var transition=EventRulesOf(()=>EventRules.Leave(cleared,new(cleared.EventId,cleared.Generation,cleared.Revision),command.LeaderId));
            // CloseEvent가 최신 성장 HP/MP를 이전 capture로 덮지 않게 반영한 vitals를 전달한다.
            var captures=new List<EventActor>();
            foreach(var actor in command.Actors)
            {var current=await LoadAssets(s,tx,Id(actor.Owner.CharacterId),false,token);captures.Add(actor with{CurrentVitals=Vitals(current.BaseState)});}
            var after=await CloseEvent(s,tx,before,transition,"Finished",now,captures.ToArray(),token);
            now=await NowAsync(s,tx,token);Require(now<before.State.Deadline,"event_expired");
            await ValidateMapLease(s,tx,now,command.InstanceOwner,false,token);
            foreach(var actor in command.Actors)await ValidateCombatOwner(s,tx,now,Normalize(actor.Owner),actor.Location,token);
            return(after,"BalrogDefeated",rewarded.ToArray());
        },ct);
}
