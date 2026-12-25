namespace SirupSaga.Content;

public enum WorldNpcAction { JumpEnter,EyeExchange,JumpReward,PapRequest,LudiBonusExit,LudiPrize,NellaTown }
public sealed record WorldNpcPlan(NpcCharacterState Character,NpcWarp? Warp,string Code);

/// <summary>원본 이벤트 외부 NPC의 자산 분기다. 위치는 NX 누락으로 자체 제작한 맵 계약이다.</summary>
public static class WorldNpcRules
{
    public static WorldNpcPlan Apply(int npcId,int mapId,WorldNpcAction action,NpcCharacterState before,ItemRules items,
        CombatRules combat,AbilityRules abilities,long now,Func<Guid> newId,Func<int,int> random)
    {
        if(before.Vitals.Hp<=0)throw new NpcException("world_npc_dead");
        int count(int id)=>before.Inventory.Items.Where(item=>item.ItemId==id && item.Slot>0 &&
            (item.ExpiresAt==0 || item.ExpiresAt>now)).Sum(item=>item.Quantity);
        NpcCharacterState complete(NpcCharacterState value,int quest,int status,string record,bool restart=false)
        {
            var previous=value.Quests.Quests.SingleOrDefault(entry=>entry.QuestId==quest);
            var next=new NpcQuestState(quest,status,record,previous is null?1:restart?checked(previous.Generation+1):previous.Generation,
                status==2?now:0,[]);
            return value with{Quests=new(checked(value.Quests.Revision+1),
                value.Quests.Quests.Where(entry=>entry.QuestId!=quest).Append(next).OrderBy(entry=>entry.QuestId).ToArray())};
        }
        switch(action)
        {
            case WorldNpcAction.NellaTown when npcId==9020002 && mapId==103000890:
                return new(before,new(103000000,0,300),"NellaReturnedToTown");
            case WorldNpcAction.LudiBonusExit when npcId==2040045 && mapId==922011100:
                var cleaned=before.Inventory.Items.Where(item=>item.ItemId is not(4001022 or 4001023)).ToArray();
                var exited=cleaned.Length==before.Inventory.Items.Length?before:before with{Inventory=before.Inventory with{
                    Revision=checked(before.Inventory.Revision+1),Items=cleaned}};
                return new(exited,new(221024500,0,300),"LudiBonusExited");
            case WorldNpcAction.JumpEnter when npcId==2030008 && mapId==211042300:
                if(before.BaseStats.Level<50)throw new NpcException("world_npc_level_required");
                return new(before,new(280020000,0,300),"JumpEntered");
            case WorldNpcAction.EyeExchange when npcId==2030008 && mapId==211042300:
                if(before.BaseStats.Level<50)throw new NpcException("world_npc_level_required");
                if(count(4031061)<1 || count(4031062)<1 || count(4000082)<30)throw new NpcException("world_npc_items_missing");
                var inventory=before.Inventory;
                foreach(var requirement in new[]{(Id:4031061,Quantity:1),(Id:4031062,Quantity:1),(Id:4000082,Quantity:30)})
                {
                    var remaining=inventory.Items.ToList();int left=requirement.Quantity;
                    foreach(var item in remaining.Where(item=>item.ItemId==requirement.Id && item.Slot>0 &&
                        (item.ExpiresAt==0 || item.ExpiresAt>now)).OrderBy(item=>item.Slot).ToArray())
                    {int take=Math.Min(left,item.Quantity);if(take==item.Quantity)remaining.Remove(item);else remaining[remaining.IndexOf(item)]=item with{Quantity=item.Quantity-take};left-=take;if(left==0)break;}
                    inventory=inventory with{Items=remaining.ToArray()};
                }
                inventory=items.PlanGrant(inventory,4001017,5,newId,random,now).Snapshot with{Revision=checked(before.Inventory.Revision+1)};
                return new(complete(before with{Inventory=inventory},7002,2,"end"),null,"EyeExchanged");
            case WorldNpcAction.JumpReward when npcId==2032003 && mapId==280020000:
                if(count(4031062)>0)return new(before,new(211042300,0,300),"JumpAlreadyRewarded");
                var granted=items.PlanGrant(before.Inventory,4031062,1,newId,random,now).Snapshot;
                var grown=abilities.AddExperience(new(before.BaseStats,before.Vitals,granted,before.Mesos,before.Abilities??AbilitySnapshot.Empty),
                    combat,15000,()=>random(3)+1).Character;
                var rewarded=before with{BaseStats=grown.BaseStats,Vitals=grown.Vitals,Inventory=grown.Inventory,Abilities=grown.Abilities};
                return new(complete(rewarded,7001,2,"end"),new(211042300,0,300),"JumpRewarded");
            case WorldNpcAction.PapRequest when npcId==2041024 && mapId==220080000:
                if(before.BaseStats.Level<60)throw new NpcException("world_npc_level_required");
                int questStatus(int id)=>before.Quests.Quests.SingleOrDefault(entry=>entry.QuestId==id)?.Status??0;
                if(questStatus(7100)==0)return new(complete(before,7100,1,""),new(220050300,0,300),"PapQuestStarted");
                if(questStatus(7106)!=2)throw new NpcException("world_npc_quest_prerequisite");
                int status=questStatus(7107);
                return new(status==1?before:complete(before,7107,1,"",restart:status==2),new(220050300,0,300),"PapPieceRequested");
            default:throw new NpcException("world_npc_branch_invalid");
        }
    }
}
