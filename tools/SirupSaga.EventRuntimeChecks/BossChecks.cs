using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class BossChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        foreach(bool zakum in new[]{false,true})
        {
            await using var p=new Player();await p.Create("bs");string cid=Guid.Parse(p.Character.CharacterId).ToString("N");int mapId=zakum?280030000:220080001,itemId=zakum?4001017:4031179,template=zakum?9000001:9000002;int[] bodies=zakum?[8800000,8800001,8800002]:[8500000,8500001,8500002];long sequence=0;
            await Checks.Sql(sessions,"UPDATE Characters SET MapId=@map,X=350,Y=300,Job=111,Level=120,Strength=2000,Dexterity=200,Hp=10000,MaxHp=10000,Mp=500,MaxMp=500,Mesos=3333 WHERE CharacterId=@cid",new{map=mapId,cid});
            await Checks.Sql(sessions,"INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@cid,1111008,20)",new{cid});
            var item=content.Items.CreateItem(itemId,1,Guid.NewGuid(),_=>0) with{Slot=1};await Checks.Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@item,@category,1,1,0,0,0,0,@stats)",new{id=item.InstanceId.ToString("N"),cid,item=itemId,category=item.Category,stats=JsonSerializer.Serialize(item.Stats)});
            await p.Join(content,2);await Place(350,300);await p.Send(PacketId.EventRequest,Request());var full=await p.Wait<EventFull>(v=>v.BaselineId==p.Map.BaselineId&&v.Reactors.Any(r=>r.TemplateId==template));var reactor=full.Reactors.Single(r=>r.TemplateId==template);
            var dropOp=Guid.NewGuid();await p.Send(PacketId.InventoryUse,new InventoryUse{MapId=mapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration,Intent=new(){OperationId=dropOp,ExpectedRevision=p.Inventory.Revision,Action=(int)InventoryAction.DropItem,InstanceId=item.InstanceId,Quantity=1}});Checks.Check((await p.Wait<InventoryResult>(v=>v.OperationId==dropOp&&v.Code!="Pending")).Accepted,"boss_drop_real");
            var original=new EventIntent{OperationId=Guid.NewGuid(),Action=4,EventId=Guid.Empty,InstanceGeneration=1,StageRevision=reactor.Revision,ActorSlot=reactor.Slot,ActorGeneration=reactor.ActorGeneration,DropId=dropOp,ItemId=itemId,Quantity=1};
            await p.Send(PacketId.EventUse,Use(original));Checks.Check((await p.Wait<EventResult>(v=>v.OperationId==original.OperationId&&v.Code!="Pending")).Accepted,"boss_reactor_summon");
            var first=(await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:"+bodies[0])).Actor;Checks.Check(first.Hp==content.Combat.Mob(bodies[0]).MaxHp&&first.MaxHp==first.Hp,"boss_native_HP");
            if(zakum)
            {
                await Place(first.X-50,first.Y);var protect=await Attack(first);Checks.Check(!protect.Result.Accepted&&protect.Result.Code=="BossProtected"&&protect.Result.Damage==0,"zakum_body_basic_protected");
                await p.RequestAssets();var state=await repo.LoadAssetCharacterAsync(cid);var skill=Guid.NewGuid();
                await p.Send(PacketId.AbilityUse,new AbilityUse{MapId=mapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration,Intent=new(){OperationId=skill,Action=2,SkillId=1111008,CastSequence=1,Direction=1,Targets=[new(){Slot=first.Slot,Generation=first.Generation}],ExpectedStatsRevision=state.BaseState.StatsRevision,ExpectedInventoryRevision=state.Inventory.Revision,ExpectedSkillRevision=state.Abilities!.SkillRevision,ExpectedEffectRevision=state.Abilities.EffectRevision}});
                var ability=await p.Wait<AbilityResult>(v=>v.OperationId==skill&&v.Code!="Pending");Checks.Check(ability.Accepted,"zakum_guard_skill_accepted_"+ability.Code);var noDamage=await p.Wait<AttackResult>(v=>v.AttackId==skill);Checks.Check(noDamage.Damage==0&&noDamage.TargetHp==first.Hp,"zakum_body_skill_zero_damage");
                for(int armId=8800003;armId<=8800010;armId++){var arm=(await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:"+armId)).Actor;Checks.Check(arm.Hp==content.Combat.Mob(armId).MaxHp,"arm_native_HP");await Kill(arm);}
            }
            var body=first;
            for(int phase=0;phase<3;phase++)
            {
                await Kill(body);if(phase<2)body=(await p.Wait<ActorSpawn>(v=>v.Actor.ContentId=="mob:"+bodies[phase+1])).Actor;
            }
            long expected=zakum?11:3;Checks.Check(await Checks.Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE MapId=@map AND ChannelId=2",new{map=mapId},true)==expected,"boss_phase_SQL_exact_kills");
            await p.Send(PacketId.EventUse,Use(original));Checks.Check((await p.Wait<EventResult>(v=>v.OperationId==original.OperationId&&v.Code!="Pending")).Accepted,"boss_old_reactor_ID_replay");await p.Wait<EventFull>(v=>v.LastOperationId==original.OperationId);
            await p.Send(PacketId.EventRequest,Request(original.OperationId));await p.Wait<EventResult>(v=>v.OperationId==original.OperationId&&v.Code!="Pending");await p.Wait<EventFull>(v=>v.LastOperationId==original.OperationId);
            await p.Send(PacketId.BaselineRequest,new BaselineRequest{BaselineId=p.Map.BaselineId});p.Map=await p.Wait<MapEnter>();var current=new List<ActorView>();for(int i=0;i<p.Map.ChunkCount;i++)current.AddRange((await p.Wait<SnapshotChunk>(v=>v.SnapshotId==p.Map.SnapshotId)).Actors);
            Checks.Check(current.All(a=>!bodies.Any(id=>a.ContentId=="mob:"+id))&&p.Seen.OfType<ActorSpawn>().Count(v=>bodies.Any(id=>v.Actor.ContentId=="mob:"+id))==3,"boss_original_mutation_no_additional_phase_spawn");
            await p.Send(PacketId.LeaveWorld,new LeaveWorld());Checks.Check((await p.Wait<LeaveResult>()).Saved,"boss_saved_leave");Console.WriteLine("Boss runtime checkpoint: "+(zakum?"Zakum arms/body guard/11 actual kills":"Pap 3 actual phase kills")+"/native HP/old attack receipt replay/old reactor replay-query/no duplicate phase spawn PASS");

            EventUse Use(EventIntent i)=>new(){Intent=i,MapId=mapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
            EventRequest Request(Guid pending=default)=>new(){PendingOperationId=pending,MapId=mapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
            async Task Place(int x,int y)
            {
                long tick=p.Seen.OfType<MoveAck>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();var route=await repo.ResolveMapRouteAsync(new(1,2,mapId,Guid.Empty));
                using var queued=await services.SignedAt<JsonDocument>(new Uri(route.Node.HttpBase).Port,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=p.Map.OwnerEpoch,mapId,x,y,instanceId=Guid.Empty});
                await p.Wait<MoveAck>(v=>v.ServerTick>tick&&v.OwnerEpoch==p.Map.OwnerEpoch&&v.MapId==mapId&&Math.Abs(v.State.X/256-x)<3&&Math.Abs(v.State.Y/256-y)<3);
            }
            async Task<(AttackUse Input,AttackResult Result)> Attack(ActorView actor)
            {
                var input=new AttackUse{AttackId=Guid.NewGuid(),AttackSequence=++sequence,TargetSlot=actor.Slot,TargetGeneration=actor.Generation,Direction=1,Kind=0,MapId=mapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch};
                await p.Send(PacketId.AttackUse,input);return(input,await p.Wait<AttackResult>(v=>v.AttackId==input.AttackId));
            }
            async Task Kill(ActorView actor)
            {
                await Place(actor.X-50,actor.Y);
                for(int tries=0;tries<20;tries++)
                {
                    var attack=await Attack(actor);
                    if(attack.Result.Killed)
                    {
                        await p.Wait<CombatFull>(v=>v.OperationId==attack.Result.KillRewardId);long count=await Checks.Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE KillRewardId=@id",new{id=attack.Result.KillRewardId.ToString("N")},true);Checks.Check(count==1,"boss_kill_durable");
                        await p.Send(PacketId.AttackUse,attack.Input);var replay=await p.Wait<AttackResult>(v=>v.AttackId==attack.Input.AttackId);Checks.Check(replay.TargetHp==0&&await Checks.Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE KillRewardId=@id",new{id=attack.Result.KillRewardId.ToString("N")},true)==1,"boss_kill_original_attack_no_extra_reward");return;
                    }
                    Checks.Check(attack.Result.Accepted||attack.Result.Code is "Cooldown" or "AssetBusy","boss_attack_"+attack.Result.Code);
                    long tick=attack.Result.ServerTick+content.Combat.Policy.AttackCooldownTicks;await p.Wait<MoveAck>(v=>v.ServerTick>=tick);
                }
                throw new PersistenceException("boss_kill_not_converged");
            }
        }
    }
}
