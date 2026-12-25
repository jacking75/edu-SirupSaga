using System.Text.Json;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public async Task<AbilityOperationReceipt> ExecuteAbilityAsync(AbilityOperationCommand command,CancellationToken ct=default)
    {
        AbilityRules.ValidateIntent(command.Intent); ValidateLocation(command.Location);
        Require(command.RandomSeed!=Guid.Empty && command.BaselineId>0 && command.SessionGeneration>0 &&
            command.ContentHash.Length==64 && command.ContentHash.All(char.IsAsciiHexDigit) && command.ProjectileItemId>=0,"invalid_ability_work");
        command=command with{Owner=Normalize(command.Owner),PartyTargets=command.PartyTargets?.Select(p=>p with{Owner=Normalize(p.Owner)}).OrderBy(p=>p.Owner.CharacterId,StringComparer.Ordinal).ToArray()}; var rules=Abilities;
        Require(command.RulesVersion==rules.Version,"ability_rules_mismatch");
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                var receipt=await ReadAbilityReceipt(s,tx,command.Owner.CharacterId,command.Intent,token);
                if(receipt is not null)return receipt;
                await LockAbilityParty(s,tx,command,now,token);
                receipt=await ReadAbilityReceipt(s,tx,command.Owner.CharacterId,command.Intent,token);
                if(receipt is not null)return receipt;
                var prepared=await PrepareAbilityExpiry(s,tx,command,rules,token);
                var work=prepared.WorkState;
                long gmAuthorityUntil=command.Intent.SkillId>=5001000?
                    await LockSkillAuthority(s,tx,command.Owner.CharacterId,now,token):long.MaxValue;
                var weapon=command.WeaponInstanceId==Guid.Empty?null:work.Inventory.Items.SingleOrDefault(i=>i.InstanceId==command.WeaponInstanceId && i.Slot<0);
                Require(command.WeaponInstanceId==Guid.Empty || weapon is not null,"ability_weapon_changed");
                bool accepted; string code; AbilityPlan? plan=null;
                now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,command.Owner,command.Location,token);
                try
                {
                    if(command.Intent.Action==AbilityAction.Cast&&AbilityRules.IsResurrection(command.Intent.SkillId)&&command.PartyTargets is not{Length:>0})
                        throw new AbilityException("ability_resurrection_target_required");
                    if(command.Intent.Action==AbilityAction.Cast&&command.Intent.SkillId==4211006)
                        Require(command.MesoDrops is{Length:>0},"ability_meso_required");
                    plan=rules.Execute(work,command.Intent,now,command.Owner.CharacterId,command.ProjectileItemId,command.AllowsSoulArrow);
                    accepted=true;code=plan.Code;
                }
                catch(AbilityException error){accepted=false;code=error.Code;}
                catch(OverflowException){accepted=false;code="ability_overflow";}
                var after=plan?.Character??work;
                if(gmAuthorityUntil!=long.MaxValue&&accepted)
                    after=after with{Abilities=after.Abilities with{Buffs=after.Abilities.Buffs.Select(buff=>buff.OperationId==command.Intent.OperationId?buff with{ExpiresAt=Math.Min(buff.ExpiresAt,gmAuthorityUntil)}:buff).ToArray()}};
                if(plan is not null)plan=plan with{Character=after};
                AbilityRuntimeEffect? effect=null;
                long capturedMesos=accepted&&command.Intent.Action==AbilityAction.Cast&&command.Intent.SkillId==4211006?
                    await ConsumeAbilityMesos(s,tx,command,plan!.Level!,now,token):0;
                if(accepted && command.Intent.Action==AbilityAction.Cast)
                {
                    var charge=command.Intent.SkillId==1211002?AbilityElementRules.Charge(work.Abilities,AbilityCombatRules.Weapon(work.Inventory),now):null;
                    var combo=AbilityRules.IsComboFinisher(command.Intent.SkillId)?AbilityRules.LiveCombo(work.Abilities,now):null;
                    effect=new(command.Intent.OperationId,command.Intent.CastSequence,command.Intent.SkillId,plan!.Level!.Level,
                        command.Location,command.BaselineId,command.SessionGeneration,command.Owner.OwnerEpoch,
                        plan.EffectInstanceId??AbilityRules.StableEffectId(command.Intent.OperationId),plan.Skill!.Effect,
                        command.Intent.Targets.ToArray(),command.RandomSeed,now,
                        gmAuthorityUntil!=long.MaxValue?Math.Min(gmAuthorityUntil,plan.Level.DurationMs>0?checked(now+plan.Level.DurationMs):long.MaxValue):plan.Level.DurationMs>0?checked(now+plan.Level.DurationMs):0,charge?.SkillId??0,charge?.Level??0,combo?.ComboCount??0,capturedMesos,
                        capturedMesos>0?command.MesoDrops!.ToArray():null);
                    if(command.Intent.SkillId==2311002)effect=effect with{Door=await WriteMysticDoor(s,tx,command,effect,token)};
                }
                var affected=prepared.WorkState.Inventory.Items.Where(i=>
                    i.InstanceId==command.WeaponInstanceId || after.Inventory.Items.All(a=>a.InstanceId!=i.InstanceId) ||
                    after.Inventory.Items.Any(a=>a.InstanceId==i.InstanceId && a.Quantity<i.Quantity)).ToArray();
                var partyCharacters=accepted&&plan is not null?await ApplyAbilityParty(s,tx,command,plan,now,token):[];
                var result=await CommitAbilityMutation(s,tx,command,new(prepared.Original,after,accepted,code,effect,accepted?affected:[],partyCharacters),rules,token);
                var finishedAt=await NowAsync(s,tx,token);
                Require(finishedAt<gmAuthorityUntil,"ability_gm_permission_required");
                if(capturedMesos>0)await ValidateConsumedMesos(s,tx,command,finishedAt,token);
                if(effect is not null)Require(effect.ExpiresAt==0 || effect.ExpiresAt>finishedAt,"ability_effect_expired");
                foreach(var buff in after.Abilities.Buffs.Where(b=>b.OperationId==command.Intent.OperationId))
                    Require(buff.ExpiresAt==0 || buff.ExpiresAt>finishedAt,"ability_effect_expired");
                await ValidateCombatOwner(s,tx,finishedAt,command.Owner,command.Location,token);
                foreach(var target in command.PartyTargets??[])await ValidateCombatOwner(s,tx,finishedAt,target.Owner,command.Location,token);
                return result;
            },ct);
        }
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {return await FindAbilityAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }

    public async Task<AbilityOperationReceipt?> FindAbilityAsync(AbilityOperationCommand command,CancellationToken ct=default)
    {
        await using var session=await sessions.OpenAsync(ct);
        return await ReadAbilityReceipt(session,null,Id(command.Owner.CharacterId),command.Intent,ct);
    }

    public Task<AbilityCharacterSnapshot> ExpireAbilityAsync(AbilityExpireCommand command,CancellationToken ct=default)
    {
        var owner=Normalize(command.Owner);ValidateLocation(command.Location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,command.Location,token);
            var before=await LoadAssets(s,tx,owner.CharacterId,false,token);
            var snapshot=before.Abilities??AbilitySnapshot.Empty;
            Require(before.BaseState.StatsRevision==command.ExpectedStatsRevision && before.Inventory.Revision==command.ExpectedInventoryRevision &&
                snapshot.SkillRevision==command.ExpectedSkillRevision && snapshot.EffectRevision==command.ExpectedEffectRevision,"ability_revision_conflict");
            if(command.BuffInstanceId is{} instance)
            {
                var buff=snapshot.Buffs.SingleOrDefault(b=>b.InstanceId==instance);
                if(buff is null || buff.ExpiresAt!=command.CapturedExpiresAt)return new AbilityCharacterSnapshot(before,snapshot);
            }
            now=await NowAsync(s,tx,token);
            var (after,_)=await ExpireAssets(s,tx,owner.CharacterId,before,command.CurrentVitals,now,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,command.Location,token);
            return new AbilityCharacterSnapshot(after,after.Abilities??AbilitySnapshot.Empty);
        },ct);
    }

    public Task<AbilityCharacterSnapshot> LoadAbilityCharacterAsync(CombatOwner rawOwner,CombatLocation location,CancellationToken ct=default)
    {
        var owner=Normalize(rawOwner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,location,token);
            var current=await LoadAssets(s,tx,owner.CharacterId,false,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);
            return new AbilityCharacterSnapshot(current,current.Abilities??AbilitySnapshot.Empty);
        },ct);
    }
    public Task<AbilityCharacterSnapshot?> FindAbilityExpiryAsync(AbilityExpireCommand command,CancellationToken ct=default)
    {
        var owner=Normalize(command.Owner);ValidateLocation(command.Location);
        return TransactionAsync<AbilityCharacterSnapshot?>(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,command.Location,token);
            var current=await LoadAssets(s,tx,owner.CharacterId,false,token);var ability=current.Abilities??AbilitySnapshot.Empty;
            bool removed=command.BuffInstanceId is{} instance ? ability.Buffs.All(b=>b.InstanceId!=instance) :
                command.CapturedCooldowns is {Length:>0} captured && captured.All(old=>ability.Cooldowns.All(current=>current!=old)) ||
                command.CapturedAilments is{Length:>0} ailments && ailments.All(old=>(ability.Ailments??[]).All(current=>current.InstanceId!=old.InstanceId));
            bool confirmed=removed && ability.EffectRevision>command.ExpectedEffectRevision;
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,command.Location,token);
            return confirmed?new AbilityCharacterSnapshot(current,ability):null;
        },ct);
    }

    private static string RecoveryHash(AbilityRecoveryCommand command)=>CombatHash(command);
    private static async Task<AbilityRecoveryReceipt?> ReadRecoveryReceipt(Mmo.Data.DbSession s,System.Data.Common.DbTransaction? tx,
        AbilityRecoveryCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT Kind,CharacterId,RequestHash,ResultJson FROM AbilityOperations WHERE OperationId=@id",
            new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("Kind")=="recovery" && rows[0].Text("CharacterId")==command.Owner.CharacterId && rows[0].Text("RequestHash")==RecoveryHash(command),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityRecoveryReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }
    public async Task<AbilityRecoveryReceipt?> FindRecoveryAsync(AbilityRecoveryCommand command,CancellationToken ct=default)
    {command=command with{Owner=Normalize(command.Owner)};await using var s=await sessions.OpenAsync(ct);return await ReadRecoveryReceipt(s,null,command,ct);}

    public async Task<AbilityRecoveryReceipt> RecoveryTickAsync(AbilityRecoveryCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty && command.BuffInstanceId!=Guid.Empty && command.BaselineId>0 && command.SessionGeneration>0 &&
            command.CapturedNextRecoveryAt>=0 && command.CapturedExpiresAt>=0,"invalid_recovery_work");
        ValidateLocation(command.Location);command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                var known=await ReadRecoveryReceipt(s,tx,command,token);if(known is not null)return known;
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                known=await ReadRecoveryReceipt(s,tx,command,token);if(known is not null)return known;
                var asset=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);var ability=asset.Abilities??AbilitySnapshot.Empty;
                Require(asset.BaseState.StatsRevision==command.ExpectedStatsRevision && asset.Inventory.Revision==command.ExpectedInventoryRevision &&
                    ability.SkillRevision==command.ExpectedSkillRevision && ability.EffectRevision==command.ExpectedEffectRevision,"ability_revision_conflict");
                now=await NowAsync(s,tx,token);
                var (current,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,asset,command.CurrentVitals,now,token);
                bool applied;string code;AbilityPlan? plan=null;
                try{plan=Abilities.RecoveryTick(AbilityState(current,vitals),command.BuffInstanceId,command.CapturedExpiresAt,command.CapturedNextRecoveryAt,now);applied=true;code=plan.Code;}
                catch(AbilityException error){applied=false;code=error.Code;}
                if(plan is not null)
                {
                    await WriteAbilityState(s,tx,command.Owner.CharacterId,current.Abilities??AbilitySnapshot.Empty,plan.Character.Abilities,token);
                    await WriteVitals(s,tx,command.Owner.CharacterId,plan.Character.Vitals,token);
                    current=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);
                }
                var result=new AbilityRecoveryReceipt(command.OperationId,command.BuffInstanceId,applied,code,new(current,current.Abilities??AbilitySnapshot.Empty));
                await ExecuteAsync(s,"INSERT INTO AbilityOperations(OperationId,CharacterId,Kind,Action,RequestHash,WorkHash,Accepted,ResultJson,WorkJson,CreatedAt) VALUES(@id,@characterId,'recovery',4,@hash,@hash,@accepted,@result,@work,@now)",
                    new{id=command.OperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=RecoveryHash(command),accepted=applied?1:0,
                        result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,token);
                now=await NowAsync(s,tx,token);
                if(applied)Require(command.CapturedExpiresAt==0 || command.CapturedExpiresAt>now,"ability_effect_expired");
                await ValidateCombatOwner(s,tx,now,command.Owner,command.Location,token);
                return result;
            },ct);
        }
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {return await FindRecoveryAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }
}
