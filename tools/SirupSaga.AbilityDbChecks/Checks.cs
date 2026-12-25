using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    internal static void Ensure(bool condition,string code)
    {if(!condition)throw new PersistenceException("check_"+code);}
    internal static string Id(string id)=>Guid.Parse(id).ToString("N");
    internal static async Task Exec(IDbSessionFactory sessions,string sql,object? values=null)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(values is not null)foreach(var p in values.GetType().GetProperties())
        {var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(values)??DBNull.Value;c.Parameters.Add(v);}
        await c.ExecuteNonQueryAsync();
    }
    internal static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException e)when(e.Code==code){return;}throw new PersistenceException("expected_"+code);}
    private static async Task Buff(IDbSessionFactory sessions,string character,AbilityBuff buff)
        =>await Exec(sessions,"UPDATE CharacterBuffs SET StartedAt=@started,ExpiresAt=@expires,AppliedJson=@json WHERE CharacterId=@character AND InstanceId=@instance",
            new{started=buff.StartedAt,expires=buff.ExpiresAt,json=JsonSerializer.Serialize(buff),character=Id(character),instance=buff.InstanceId.ToString("N")});
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,AbilityRules abilities,CombatRules combat)
    {
        var location=new CombatLocation(1,1,100000000,Guid.Empty);
        async Task<(CharacterView Character,CombatOwner Owner)> Player(string prefix)
        {
            string name=prefix+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);_=await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);var consumed=await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var active=await repo.ActivateAndLoadAsync(consumed.AdmissionId,"ability-check");
            Ensure(active.Assets!.Abilities is{SkillRevision:0,EffectRevision:0} && active.Assets.Inventory.Items.Length==4,"new_character_initial_ability_snapshot");
            return(character,new(character.CharacterId,consumed.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch));
        }
        async Task<AbilityOperationCommand> Work(CombatOwner owner,AbilityAction action,int amount=0,int skill=0,long sequence=0,
            AbilityStat stat=AbilityStat.Strength,Guid buff=default,CharacterVitals? vitals=null)
        {
            var current=await repo.LoadAbilityCharacterAsync(owner,location);var asset=current.Assets;
            return new(new(Guid.NewGuid(),action,stat,skill,amount,sequence,action==AbilityAction.Cast?1:0,[],buff,
                asset.BaseState.StatsRevision,asset.Inventory.Revision,current.Abilities.SkillRevision,current.Abilities.EffectRevision),
                owner,location,1,1,vitals??new(asset.BaseState.Hp,asset.BaseState.Mp),Guid.NewGuid(),new('a',64),abilities.Version);
        }
        async Task Learn((CharacterView Character,CombatOwner Owner) player,int job,int skill,int level)
        {
            await Exec(sessions,"UPDATE Characters SET Job=@job,Level=30,Sp=100,Ap=100 WHERE CharacterId=@id",new{job,id=Id(player.Character.CharacterId)});
            var receipt=await repo.ExecuteAbilityAsync(await Work(player.Owner,AbilityAction.AllocateSp,level,skill));
            Ensure(receipt.Accepted,"learn_provisional_fixture");
        }

        // 콘텐츠 갱신으로 규칙 버전이 바뀌어도 저장된 buff 때문에 입장이 막히지 않아야 한다.
        async Task RulesUpdate()
        {
            var old=await Player("au");await Learn(old,130,1301007,30);
            var buffed=(await repo.ExecuteAbilityAsync(await Work(old.Owner,AbilityAction.Cast,skill:1301007,sequence:1))).Character;
            Ensure(buffed.Abilities.Buffs.Length==1 && buffed.Assets.EffectiveStats.MaxHp>buffed.Assets.BaseState.MaxHp,"rules_update_fixture_buff");
            // buff로 늘어난 최대치까지 채운 상태로 종료한다. buff가 사라지면 HP도 새 최대치로 맞아야 한다.
            await Exec(sessions,"UPDATE Characters SET Hp=@hp WHERE CharacterId=@id",new{hp=buffed.Assets.EffectiveStats.MaxHp,id=Id(old.Character.CharacterId)});
            await Exec(sessions,"UPDATE CharacterBuffs SET RulesVersion=@previous,AppliedJson=REPLACE(AppliedJson,@current,@previous) WHERE CharacterId=@id",
                new{previous=new string('0',abilities.Version.Length),current=abilities.Version,id=Id(old.Character.CharacterId)});
            var loaded=await repo.LoadAssetCharacterAsync(old.Character.CharacterId);
            Ensure(loaded.Abilities!.Buffs.Length==0 && loaded.BaseState.Hp==loaded.BaseState.MaxHp && loaded.Abilities.Skills.Length==1 &&
                loaded.Abilities.EffectRevision==buffed.Abilities.EffectRevision+1,"rules_update_retires_stale_buff");
        }

        var ap=await Player("aa");var free=await repo.ExecuteAbilityAsync(await Work(ap.Owner,AbilityAction.AllocateAp,1));
        Ensure(!free.Accepted && free.Code=="insufficient_ap" && free.Character.Assets.BaseState.Strength==12,"zero_ap_cannot_increase_stat");
        await Exec(sessions,"UPDATE Characters SET Ap=2,Strength=32766 WHERE CharacterId=@id",new{id=Id(ap.Character.CharacterId)});
        var overflow=await repo.ExecuteAbilityAsync(await Work(ap.Owner,AbilityAction.AllocateAp,2));
        Ensure(!overflow.Accepted && overflow.Character.Assets.BaseState is{Ap:2,Strength:32766},"batch_ap_late_cap_no_partial_spend");
        var apWork=await Work(ap.Owner,AbilityAction.AllocateAp,1);
        var apResults=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteAbilityAsync(apWork)));
        Ensure(apResults.All(r=>r.Accepted && r.Character.Assets.BaseState is{Ap:1,Strength:32767}) &&
            (await repo.LoadAbilityCharacterAsync(ap.Owner,location)).Assets.BaseState.Ap==1,"same_operation_four_times_only_one_ap");
        await Reject(()=>repo.ExecuteAbilityAsync(apWork with{Intent=apWork.Intent with{Stat=AbilityStat.Luck}}),"ability_payload_conflict");
        var sp=await Player("as");await Exec(sessions,"UPDATE Characters SET Sp=10,Job=100 WHERE CharacterId=@id",new{id=Id(sp.Character.CharacterId)});
        var missing=abilities.Definitions.FirstOrDefault(d=>!d.Executable && d.JobId==100);
        if(missing is null)Console.WriteLine("SKIP missing_data_does_not_spend_sp: 현재 콘텐츠에 미지원 스킬이 없다.");
        else
        {
            var missingResult=await repo.ExecuteAbilityAsync(await Work(sp.Owner,AbilityAction.AllocateSp,1,missing.SkillId));
            Ensure(!missingResult.Accepted && missingResult.Code=="ability_data_missing" && missingResult.Character.Assets.BaseState.Sp==10,"missing_data_does_not_spend_sp");
        }
        var wrongJob=await repo.ExecuteAbilityAsync(await Work(sp.Owner,AbilityAction.AllocateSp,1,2001005));
        Ensure(!wrongJob.Accepted && wrongJob.Code=="ability_job_forbidden" && wrongJob.Character.Assets.BaseState.Sp==10,"job_lineage_sp_no_partial_spend");

        var hyper=await Player("ah");await Learn(hyper,130,1301007,30);
        var cast=await Work(hyper.Owner,AbilityAction.Cast,skill:1301007,sequence:1);
        var casts=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteAbilityAsync(cast)));
        var current=casts[0].Character;var hb=current.Abilities.Buffs.Single();
        await RulesUpdate();
        Ensure(casts.All(r=>r.Accepted && r.Character.Abilities.Buffs.Single().InstanceId==hb.InstanceId && r.Character.Assets.BaseState.Mp==current.Assets.BaseState.Mp) &&
            current.Assets.EffectiveStats.MaxHp==80 && current.Assets.BaseState.MaxHp==50,"same_cast_cost_and_buff_once_base_only_hyperbody");
        var oldSequence=await repo.ExecuteAbilityAsync(await Work(hyper.Owner,AbilityAction.Cast,skill:1301007,sequence:1));
        Ensure(!oldSequence.Accepted && oldSequence.Code=="stale_cast_sequence","different_operation_same_cast_sequence_no_effect");
        await repo.SaveCheckpointAsync(hyper.Character.CharacterId,hyper.Owner.OwnerEpoch,current.Assets.BaseState with{Hp=75},Guid.NewGuid().ToString("D"));
        var queried=await repo.QueryAbilityAsync(new(cast.Intent,hyper.Owner,location,1,1));
        Ensure(queried.Status=="Committed" && queried.Character.Assets.BaseState.Hp==75 && queried.Receipt!.Character.Assets.BaseState.Hp==50,"query_returns_current_vitals_without_reapplying_old_cast");
        var allocate=await repo.ExecuteAbilityAsync(await Work(hyper.Owner,AbilityAction.AllocateAp,1,vitals:new(75,current.Assets.BaseState.Mp)));
        Ensure(allocate.Accepted && allocate.Character.Assets.BaseState.Hp==75,"ap_does_not_clamp_buff_hp_to_gear_cap");
        var potion=items.CreateItem(2000000,2,Guid.NewGuid(),_=>0) with{Slot=1};
        await Exec(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@character,2000000,2,1,2,0,0,0,0,@stats)",
            new{instance=potion.InstanceId.ToString("N"),character=Id(hyper.Character.CharacterId),stats=JsonSerializer.Serialize(potion.Stats)});
        var used=await repo.ExecuteInventoryAsync(new(new(Guid.NewGuid(),allocate.Character.Assets.Inventory.Revision,InventoryAction.Use,potion.InstanceId,0,0,Guid.Empty,0),
            hyper.Owner,location,new(75,allocate.Character.Assets.BaseState.Mp),allocate.Character.Assets.BaseState.StatsRevision,Guid.NewGuid(),0,300));
        Ensure(used.Accepted && used.Character.BaseState.Hp==80 && used.Character.EffectiveStats.MaxHp==80,"inventory_potion_uses_coherent_hyperbody_cap");
        var kill=await repo.CommitKillRewardAsync(new(Guid.NewGuid(),Guid.NewGuid(),location,100100,
            [new(hyper.Owner,3,75,used.Character.BaseState.Mp,used.Character.BaseState.StatsRevision)],[]),combat);
        Ensure(kill.Characters.Single().State.Hp==75 && kill.Characters.Single().Abilities!.Buffs.Length==1,"reward_coherent_buff_vitals");
        current=await repo.LoadAbilityCharacterAsync(hyper.Owner,location);
        long expiredAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-1000; // Windows의 SQLite 시계는 .NET 시계보다 약 16ms까지 늦으므로 만료 경계에 여유를 둔다.
        await Buff(sessions,hyper.Character.CharacterId,hb with{StartedAt=expiredAt-1000,ExpiresAt=expiredAt});
        var expire=new AbilityExpireCommand(hyper.Owner,location,new(75,current.Assets.BaseState.Mp),current.Assets.BaseState.StatsRevision,current.Assets.Inventory.Revision,
            current.Abilities.SkillRevision,current.Abilities.EffectRevision,hb.InstanceId,expiredAt);
        var expired=await repo.ExpireAbilityAsync(expire);
        Ensure(expired.Abilities.Buffs.Length==0 && expired.Assets.BaseState.Hp==50 && expired.Assets.EffectiveStats.MaxHp==50 &&
            await repo.FindAbilityExpiryAsync(expire) is not null,"durable_expiry_clamp_no_heal_unknown_find");
        await Exec(sessions,"DELETE FROM CharacterSkillCooldowns WHERE CharacterId=@id",new{id=Id(hyper.Character.CharacterId)});
        await Exec(sessions,"UPDATE Characters SET Mp=50 WHERE CharacterId=@id",new{id=Id(hyper.Character.CharacterId)});
        var recastHyper=await repo.ExecuteAbilityAsync(await Work(hyper.Owner,AbilityAction.Cast,skill:1301007,sequence:2));
        Ensure(recastHyper.Accepted,"hyperbody_recast_fixture");
        var expiring=recastHyper.Character.Abilities.Buffs.Single();expiredAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-1000; // Windows의 SQLite 시계는 .NET 시계보다 약 16ms까지 늦으므로 만료 경계에 여유를 둔다.
        await Buff(sessions,hyper.Character.CharacterId,expiring with{StartedAt=expiredAt-1000,ExpiresAt=expiredAt});
        var expiryAp=await Work(hyper.Owner,AbilityAction.AllocateAp,1,vitals:new(75,recastHyper.Character.Assets.BaseState.Mp));
        var together=await repo.ExecuteAbilityAsync(expiryAp);
        Ensure(together.Accepted && together.Character.Abilities.Buffs.Length==0 && together.Character.Assets.BaseState.Hp==50 &&
            (await repo.ExecuteAbilityAsync(expiryAp)).Character.Assets.BaseState.Ap==together.Character.Assets.BaseState.Ap,
            "own_expiry_and_ap_original_revision_same_transaction_same_id");
        await Reject(()=>repo.QueryAbilityAsync(new(cast.Intent,hyper.Owner with{OwnerEpoch=hyper.Owner.OwnerEpoch+1},location,1,1)),"lease_lost");

        var cancellation=await Player("ab");await Learn(cancellation,0,1002,1);
        var activeBuff=await repo.ExecuteAbilityAsync(await Work(cancellation.Owner,AbilityAction.Cast,skill:1002,sequence:1,vitals:new(20,50)));
        Ensure(activeBuff.Accepted,"beginner_buff_fixture");
        var cancel=await Work(cancellation.Owner,AbilityAction.CancelBuff,buff:activeBuff.Character.Abilities.Buffs.Single().InstanceId);
        var canceled=await repo.ExecuteAbilityAsync(cancel);
        Ensure(canceled.Accepted && canceled.Character.Abilities.Buffs.Length==0 && canceled.Character.Assets.BaseState.Hp==20 &&
            (await repo.ExecuteAbilityAsync(cancel)).Character.Abilities.EffectRevision==canceled.Character.Abilities.EffectRevision,"cancel_same_id_once_no_heal");
        await Exec(sessions,"UPDATE CharacterSkillCooldowns SET ReadyAt=1 WHERE CharacterId=@id",new{id=Id(cancellation.Character.CharacterId)});
        var cooldownState=await repo.LoadAbilityCharacterAsync(cancellation.Owner,location);
        var expireCooldown=new AbilityExpireCommand(cancellation.Owner,location,new(20,cooldownState.Assets.BaseState.Mp),cooldownState.Assets.BaseState.StatsRevision,
            cooldownState.Assets.Inventory.Revision,cooldownState.Abilities.SkillRevision,cooldownState.Abilities.EffectRevision,
            CapturedCooldowns:cooldownState.Abilities.Cooldowns);
        var cooldownExpired=await repo.ExpireAbilityAsync(expireCooldown);
        Ensure(cooldownExpired.Abilities.Cooldowns.Length==0 && await repo.FindAbilityExpiryAsync(expireCooldown) is not null,
            "cooldown_only_unknown_expiry_resolves_current_snapshot");

        var ranged=await Player("ar");await Learn(ranged,400,4001344,1);
        var noBullet=await Work(ranged.Owner,AbilityAction.Cast,skill:4001344,sequence:1);
        var before=await repo.LoadAbilityCharacterAsync(ranged.Owner,location);
        var noBulletReceipt=await repo.ExecuteAbilityAsync(noBullet with{ProjectileItemId=2070000});
        Ensure(!noBulletReceipt.Accepted && noBulletReceipt.Code=="ability_item_or_projectile_missing" &&
            noBulletReceipt.Character.Assets.BaseState.Mp==before.Assets.BaseState.Mp && noBulletReceipt.Character.Abilities.LastCastSequence==0,
            "late_projectile_shortage_rolls_back_mp_sequence_and_cooldown");

        var recovery=await Player("at");await Learn(recovery,0,1001,1);
        var rc=await repo.ExecuteAbilityAsync(await Work(recovery.Owner,AbilityAction.Cast,skill:1001,sequence:1,vitals:new(20,50)));
        var rb=rc.Character.Abilities.Buffs.Single();long due=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-1000; // Windows의 SQLite 시계는 .NET 시계보다 약 16ms까지 늦으므로 만료 경계에 여유를 둔다.
        await Buff(sessions,recovery.Character.CharacterId,rb with{StartedAt=due-1000,NextRecoveryAt=due});
        var rw=new AbilityRecoveryCommand(Guid.NewGuid(),recovery.Owner,location,1,1,rb.InstanceId,rb.ExpiresAt,due,new(20,50),
            rc.Character.Assets.BaseState.StatsRevision,rc.Character.Assets.Inventory.Revision,rc.Character.Abilities.SkillRevision,rc.Character.Abilities.EffectRevision);
        var ticks=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.RecoveryTickAsync(rw)));
        Ensure(ticks.All(t=>t.Applied && t.Character.Assets.BaseState.Hp==25) && (await repo.FindRecoveryAsync(rw))!.Applied &&
            (await repo.LoadAbilityCharacterAsync(recovery.Owner,location)).Abilities.Buffs.Single().LastRecoveryTick==1,"same_recovery_tick_four_times_only_one_heal");
        await Reject(()=>repo.RecoveryTickAsync(rw with{CurrentVitals=new(21,50)}),"ability_payload_conflict");
        await Exec(sessions,"DELETE FROM CharacterSkillCooldowns WHERE CharacterId=@id",new{id=Id(recovery.Character.CharacterId)});
        var recast=await repo.ExecuteAbilityAsync(await Work(recovery.Owner,AbilityAction.Cast,skill:1001,sequence:2,vitals:new(25,50)));
        Ensure(recast.Accepted,"recast_provisional_recovery_fixture");
        var latest=recast.Character;var oldTick=rw with{OperationId=Guid.NewGuid(),ExpectedStatsRevision=latest.Assets.BaseState.StatsRevision,
            ExpectedInventoryRevision=latest.Assets.Inventory.Revision,ExpectedSkillRevision=latest.Abilities.SkillRevision,ExpectedEffectRevision=latest.Abilities.EffectRevision,CurrentVitals=new(25,50)};
        var stale=await repo.RecoveryTickAsync(oldTick);
        Ensure(!stale.Applied && stale.Code=="stale_recovery_tick" && stale.Character.Assets.BaseState.Hp==25 &&
            stale.Character.Abilities.Buffs.Single().InstanceId!=rb.InstanceId,"old_timer_cannot_heal_recast_buff");
        var freshBuff=stale.Character.Abilities.Buffs.Single();due=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-1000; // Windows의 SQLite 시계는 .NET 시계보다 약 16ms까지 늦으므로 만료 경계에 여유를 둔다.
        await Buff(sessions,recovery.Character.CharacterId,freshBuff with{StartedAt=due-1000,NextRecoveryAt=due});
        var dead=await repo.RecoveryTickAsync(oldTick with{OperationId=Guid.NewGuid(),BuffInstanceId=freshBuff.InstanceId,CapturedExpiresAt=freshBuff.ExpiresAt,
            CapturedNextRecoveryAt=due,CurrentVitals=new(0,40)});
        Ensure(!dead.Applied && dead.Code=="stale_recovery_tick" && dead.Character.Assets.BaseState.Hp==25,"recovery_dead_no_automatic_revive");

        var restart=new GameRepository(sessions,items,abilities);
        current=await restart.LoadAbilityCharacterAsync(hyper.Owner,location);
        await repo.SaveAndReleaseAsync(hyper.Character.CharacterId,hyper.Owner.OwnerEpoch,current.Assets.BaseState,Guid.NewGuid().ToString("D"));
        var ticket=await restart.IssueTicketAsync(hyper.Character.AccountId,1,hyper.Character.CharacterId,2);var consumed=await restart.ConsumeTicketAsync(ticket.Ticket,2);
        var entry=await restart.ActivateAndLoadAsync(consumed.AdmissionId,"ability-restart");
        var owner=new CombatOwner(hyper.Character.CharacterId,consumed.AdmissionId,entry.Lease.OwnerNodeId,entry.Lease.OwnerEpoch);
        Ensure(entry.Assets!.Abilities!.Skills.Single().Level==30 && entry.Assets.Abilities.Buffs.Length==0,"restart_admission_preserves_learned_and_expired_state");
        var original=await restart.QueryAbilityAsync(new(cast.Intent,owner,location with{ChannelId=2},2,2));
        Ensure(original.Status=="Committed" && original.Character.Abilities.Buffs.Length==0,"new_owner_original_semantic_query_no_old_buff_install");
        if(sessions.Provider.Name=="mysql")await LockChecks.Run(repo,sessions,abilities,location,await Player("al"));
    }
}
