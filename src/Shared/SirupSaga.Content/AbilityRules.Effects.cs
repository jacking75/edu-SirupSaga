using System.Security.Cryptography;
using System.Text;

namespace SirupSaga.Content;

public sealed partial class AbilityRules
{
    public LearnedAbility? LearnedMpEater(AbilityCharacterState before)
    {
        Validate(before);
        int id=(before.BaseStats.Job/10) switch{21=>2100000,22=>2200000,23=>2300000,_=>0};
        return id>0&&Definition(id).Executable?before.Abilities.Skills.SingleOrDefault(skill=>skill.SkillId==id):null;
    }
    public static int MpEaterAmount(int maximum,int available,int level)
    {
        Require(maximum>=0&&available>=0&&available<=maximum&&level is>=1 and<=30,"invalid_mp_eater");
        return (int)Math.Min(available,(long)maximum*(10+level)/100);
    }
    public CharacterVitals MpEaterVitals(AbilityCharacterState before,int passiveId,int level,int amount)
    {
        var learned=LearnedMpEater(before);
        Require(before.Vitals.Hp>0&&amount>=0,"ability_hit_target_unavailable");
        Require(learned is not null&&learned.SkillId==passiveId&&learned.Level>=level,"ability_hit_skill_invalid");
        return before.Vitals with{Mp=(int)Math.Min(EffectiveStats(before).MaxMp,(long)before.Vitals.Mp+amount)};
    }
    public CharacterVitals DrainVitals(AbilityCharacterState before,int skillLevel,int actualDamage)
    {
        Validate(before);Require(before.Vitals.Hp>0&&actualDamage>=0,"ability_hit_target_unavailable");
        var skill=Definition(4101005);Require(skill.Executable&&skillLevel>=1&&skillLevel<=skill.MaximumLevel&&
            before.Abilities.Skills.Any(learned=>learned.SkillId==4101005&&learned.Level>=skillLevel),"ability_hit_skill_invalid");
        int maximum=EffectiveStats(before).MaxHp;
        int percent=Math.Clamp(skill.Levels[skillLevel-1].X==0?10+skillLevel:skill.Levels[skillLevel-1].X,1,100);
        long gain=Math.Min(maximum/2,(long)actualDamage*percent/100);
        return before.Vitals with{Hp=(int)Math.Min(maximum,before.Vitals.Hp+gain)};
    }
    public int PotionRecoveryPercent(AbilityCharacterState state)
    {
        Validate(state);
        var learned=state.Abilities.Skills.SingleOrDefault(skill=>skill.SkillId==4110000);
        if(learned is null||!Definition(4110000).Executable)return 100;
        // 原constant 별칭만 확인된다. 물약 handler/numeric missing은 Q03 복구량정책으로 구분한다.
        return Math.Clamp(100+2*learned.Level,100,160);
    }
    public AbilityPlan Execute(AbilityCharacterState original, AbilityIntent intent, long now,
        string characterId, int projectileItemId = 0, bool allowsSoulArrow = false)
    {
        ValidateIntent(intent);
        var state = Expire(original, now).Character;
        var plan = intent.Action switch
        {
            AbilityAction.AllocateAp => AllocateAp(state, intent.Stat, intent.Amount),
            AbilityAction.AllocateSp => AllocateSp(state, intent.SkillId, intent.Amount),
            AbilityAction.CancelBuff => CancelBuff(state, intent.BuffInstanceId),
            AbilityAction.Cast => PlanCast(state, intent, now, characterId, projectileItemId, allowsSoulArrow),
            _ => throw new AbilityException("invalid_ability_action")
        };
        return intent.Action==AbilityAction.AllocateSp && IsRecoveryPassive(intent.SkillId)
            ?plan with{Character=InitializeRecoveryTimers(plan.Character,now,intent.OperationId).Character}:plan;
    }

    public AbilityPlan PlanCast(AbilityCharacterState original, AbilityIntent intent, long now,
        string characterId, int projectileItemId = 0, bool allowsSoulArrow = false)
    {
        Require(Guid.TryParse(characterId, out var source) && source != Guid.Empty, "invalid_ability_character");
        var state = Expire(original, now).Character;
        var skill = Definition(intent.SkillId);
        Require(skill.Executable, "ability_data_missing");
        if(AbilityElementRules.IsCharge(skill.SkillId)||IsComboFinisher(skill.SkillId)||skill.SkillId is 1211002 or 3111004 or 3211003 or 1111002 or 4211003 or 4201004 or 4211006)
            AbilityCombatRules.ValidateWeapon(skill,AbilityCombatRules.Weapon(state.Inventory));
        Require(skill.SkillId==2311001 || !HasAilment(state.Abilities,PlayerAilmentKind.Seal,now),"ability_sealed");
        if (skill.Effect is AbilityEffect.Buff or AbilityEffect.Heal or AbilityEffect.Dispel or AbilityEffect.Resurrection or AbilityEffect.Door)
            Require(intent.Targets.Length == 0, "ability_self_targets_forbidden");
        if (skill.Effect == AbilityEffect.Debuff)
            Require(intent.Targets.Length > 0, "ability_target_required");
        var plan = PlanCastCosts(state, intent, now, projectileItemId, allowsSoulArrow);
        var level = plan.Level!; var after = plan.Character;
        var effectId = StableEffectId(intent.OperationId);
        if(IsComboFinisher(skill.SkillId))
        {
            var combo=LiveCombo(state.Abilities,now);
            Require(combo is not null&&combo.ComboCount>=(skill.SkillId<=1111004?3:5),"ability_combo_required");
            return plan with{Character=after with{Abilities=after.Abilities with{Buffs=after.Abilities.Buffs.Select(buff=>buff.InstanceId==combo.InstanceId?buff with{ComboCount=0}:buff).ToArray()}},Code="CastPrepared",EffectInstanceId=effectId};
        }
        if(skill.SkillId==1211002)
        {
            var charge=AbilityElementRules.Charge(state.Abilities,AbilityCombatRules.Weapon(state.Inventory),now);
            Require(charge is not null,"ability_charge_required");
            return plan with{Character=after with{Abilities=after.Abilities with{Buffs=after.Abilities.Buffs.Where(buff=>buff.InstanceId!=charge!.InstanceId).ToArray()}},Code="CastPrepared",EffectInstanceId=effectId};
        }
        if(skill.SkillId is 2311004 or 5101000 or 5101005)return plan with{Code="CastPrepared",EffectInstanceId=effectId};
        if(skill.Effect==AbilityEffect.Dispel)
            return plan with{Character=CureAilments(after),Code="CastApplied",EffectInstanceId=effectId};
        if (skill.Effect == AbilityEffect.Heal)
        {
            Require(level.HealPercent is >= 1 and <= 100, "ability_heal_data_missing");
            int maximum = EffectiveStats(after).MaxHp;
            // Chakra의 시전 조건은 원본 special handler에서 missing이다.
            // Q03 정책으로 살아 있고 절반 미만일 때만 자가 회복을 허용한다.
            if(skill.SkillId==4211001)Require((long)state.Vitals.Hp*2<EffectiveStats(state).MaxHp,"ability_chakra_hp_too_high");
            int hp = (int)Math.Min(maximum, (long)after.Vitals.Hp + (long)maximum * level.HealPercent / 100);
            return plan with { Character = after with { Vitals = after.Vitals with { Hp = hp } }, Code = "CastApplied", EffectInstanceId = effectId };
        }
        if (skill.Effect != AbilityEffect.Buff)
            return plan with { Code = "CastPrepared", EffectInstanceId = effectId };

        Require(level.DurationMs > 0 && now <= long.MaxValue - level.DurationMs, "ability_duration_missing");
        var buff = new AbilityBuff(effectId, source.ToString("N"), skill.SkillId, level.Level, skill.StackGroup,
            now, now + level.DurationMs, intent.OperationId, Version, level.Bonuses);
        if(AbilityElementRules.IsCharge(skill.SkillId))buff=buff with{StackGroup="element-charge"};
        buff = skill.SkillId switch
        {
            1001 => buff with { RecoveryHp = level.X, RecoveryPeriodMs = level.Y, NextRecoveryAt = checked(now + level.Y) },
            1002 or 1001003 or 4101004 or 4201003 or 2001003 or 1301006 or 1101006 or
                2101001 or 2201001 or 2301004 or 3001003 or 4000000 => buff,
            1301007 => buff with { MaxHpPercent = level.X, MaxMpPercent = level.Y },
            2001002 => buff with { MagicGuardPercent = level.X },
            1101007 or 1201007 => buff with { PowerGuardPercent = level.X },
            2301003 => buff with { InvinciblePercent = level.X },
            4211005 => buff with { MesoGuardPercent = level.X, MesosPerAbsorbedHp = level.Y },
            2311003 => buff with { HolySymbolPercent = level.X },
            3101004 or 3201004 => buff with { SoulArrow = true },
            1101004 or 1101005 or 1201004 or 1201005 or 1301004 or 1301005 or
                3101002 or 3201002 or 4101003 or 4201002 or 2111005 or 2211005 => buff with { Booster = level.X },
            4111002 => buff with { ShadowDamagePercent = level.X, ShadowExtraHits = level.Y },
            4111001 => buff,
            1311008 => buff with{RecoveryPeriodMs=1000,NextRecoveryAt=checked(now+1000)},
            1111002 or 4211003 or 5001000 or 5101001 or 5101003 => buff,
            5101002 => buff with{HolySymbolPercent=level.X},
            5101004 => buff with{DarkSight=true,InvinciblePercent=100},
            >=1211003 and<=1211008 => buff,
            4001003 => buff with { DarkSight = true },
            _ => throw new AbilityException("ability_buff_effect_missing")
        };
        Require(buff.MaxHpPercent is >= 0 and <= 1000 && buff.MaxMpPercent is >= 0 and <= 1000 &&
            buff.MagicGuardPercent is >= 0 and <= 100 && buff.PowerGuardPercent is >= 0 and <= 100 &&
            buff.HolySymbolPercent is >= 0 and <= 100 &&
            (buff.RecoveryHp == 0 || buff.RecoveryHp is > 0 and <= 32767 && buff.RecoveryPeriodMs is >= 50 and <= 60000),
            "invalid_ability_buff_effect");
        var buffs = after.Abilities.Buffs.Where(v => v.StackGroup != buff.StackGroup).Append(buff)
            .OrderBy(v => v.StackGroup).ThenBy(v => v.InstanceId).ToArray();
        Require(buffs.Length <= 128, "ability_buff_capacity");
        after = after with { Abilities = after.Abilities with { Buffs = buffs } };
        after = after with { Vitals = ClampVitals(after) };
        return plan with { Character = after, Code = "CastApplied", EffectInstanceId = effectId };
    }

    public AbilityPlan RecoveryTick(AbilityCharacterState before, Guid instanceId, long capturedExpiresAt,
        long expectedNextAt, long now)
    {
        Validate(before);
        var buff = before.Abilities.Buffs.SingleOrDefault(v => v.InstanceId == instanceId);
        Require(buff is not null && buff.ExpiresAt == capturedExpiresAt && buff.NextRecoveryAt == expectedNextAt &&
            (buff.RecoveryHp > 0||buff.SkillId==1311008) && buff.RecoveryPeriodMs >= 50 && now >= expectedNextAt &&
            (buff.ExpiresAt == 0 || now < buff.ExpiresAt) && before.Vitals.Hp > 0, "stale_recovery_tick");
        Require(before.Abilities.EffectRevision < long.MaxValue && buff!.LastRecoveryTick < long.MaxValue &&
            now <= long.MaxValue - buff.RecoveryPeriodMs, "recovery_revision_or_time_overflow");
        int maximum = EffectiveStats(before).MaxHp;
        var next = buff with { NextRecoveryAt = now + buff.RecoveryPeriodMs, LastRecoveryTick = buff.LastRecoveryTick + 1 };
        var state = before with
        {
            Vitals = before.Vitals with { Hp = buff.SkillId==1311008?Math.Max(1,before.Vitals.Hp-Math.Max(1,buff.Level)):(int)Math.Min(maximum, (long)before.Vitals.Hp + buff.RecoveryHp) },
            Abilities = before.Abilities with { EffectRevision = before.Abilities.EffectRevision + 1,
                Buffs = before.Abilities.Buffs.Select(v => v.InstanceId == instanceId ? next : v).ToArray() }
        };
        return new(state, "RecoveryApplied", EffectInstanceId: instanceId);
    }

    public AbilityPlan AddExperience(AbilityCharacterState before, CombatRules combat, long amount, Func<int> nextVariance)
    {
        Validate(before);
        // 권위 caller가 같은TX에서 Expire한 snapshot을 받는다. 순수 성장 계산은 clock을 읽지 않는다.
        int curse=(before.Abilities.Ailments??[]).Where(ailment=>ailment.Kind==PlayerAilmentKind.Curse).Select(ailment=>ailment.Amount).DefaultIfEmpty().Max();
        if(curse>0&&amount>0)amount=Math.Max(1,checked(amount/100*(100-curse)+amount%100*(100-curse)/100));
        var growth = combat.AddExperience(before.BaseStats.WithVitals(new(0, 0)), amount, nextVariance);
        var basis = CharacterBaseStats.FromCombat(growth);
        int gained = basis.Level - before.BaseStats.Level;
        if (gained > 0)
        {
            basis = basis with
            {
                MaxHp = Cap((long)basis.MaxHp + (long)gained * PassiveGrowth(before.Abilities, 1000001), 1),
                MaxMp = Cap((long)basis.MaxMp + (long)gained * PassiveGrowth(before.Abilities, 2000001), 0)
            };
        }
        // 사망 상태는 명시 부활까지 HP0이다. 비레벨업은 captured vitals를 유지한다.
        var vitals = gained > 0 && before.Vitals.Hp > 0 ? new CharacterVitals(basis.MaxHp, basis.MaxMp) : before.Vitals;
        var result = before with { BaseStats = basis, Vitals = vitals };
        result = result with { Vitals = ClampVitals(result) };
        return new(result, gained > 0 ? "Levelled" : "ExperienceAdded");
    }

    public static Guid StableEffectId(Guid operationId) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes($"{operationId:N}:ability-effect:0"))[..16]);

    public static bool SharesWithParty(int skillId) => skillId is 4101004 or 4201003 or
        2301004 or 1301006 or 1101006 or 2101001 or 2201001 or 2311003 or 1301007 or
        4000000 or 2301002 or 2311001 or 4111001 or 2311004;
    public static bool IsMapGmSkill(int skillId)=>skillId is 5101000 or 5101001 or 5101002 or 5101003 or 5101005;
    public static bool IsResurrection(int skillId)=>skillId is 2311004 or 5101005;

    // 시전자에게 이미 확정된 버프 payload만 복사한다. 파티원 학습 여부,
    // cast sequence, MP/아이템 비용을 다시 실행하지 않는다.
    public AbilityCharacterState ApplyPartyCast(AbilityCharacterState target, AbilityPlan source, long now)
    {
        Validate(target);
        var skill = source.Skill ?? throw new AbilityException("ability_party_effect_missing");
        var level = source.Level ?? throw new AbilityException("ability_party_effect_missing");
        Require((SharesWithParty(skill.SkillId)||IsMapGmSkill(skill.SkillId)) && (IsResurrection(skill.SkillId)?target.Vitals.Hp==0:skill.SkillId==5101000?target.Vitals.Hp>=0:target.Vitals.Hp>0), "ability_party_effect_invalid");
        var state = Expire(target, now).Character;
        if(IsResurrection(skill.SkillId))
        {
            Require(level.HealPercent is>0 and<=100,"ability_resurrection_data_missing");
            // 원본 handlers_client.go4358은 현재maxHP로복구하며질병은치료하지않는다.
            return state with{Vitals=state.Vitals with{Hp=EffectiveStats(state).MaxHp}};
        }
        if(skill.SkillId==5101000)
        {
            var cured=CureAilments(state);var stats=EffectiveStats(cured);
            return cured with{Vitals=new(stats.MaxHp,stats.MaxMp)};
        }
        if(skill.Effect==AbilityEffect.Dispel)return CureAilments(state);
        if (skill.Effect == AbilityEffect.Heal)
        {
            int maximum = EffectiveStats(state).MaxHp;
            return state with { Vitals = state.Vitals with { Hp = (int)Math.Min(maximum,
                (long)state.Vitals.Hp + (long)maximum * level.HealPercent / 100) } };
        }
        Require(skill.Effect == AbilityEffect.Buff, "ability_party_effect_invalid");
        var buff = source.Character.Abilities.Buffs.Single(v => v.InstanceId == source.EffectInstanceId);
        Require(buff.ExpiresAt > now && state.Abilities.EffectRevision < long.MaxValue, "ability_effect_expired");
        var buffs = state.Abilities.Buffs.Where(v => v.StackGroup != buff.StackGroup).Append(buff)
            .OrderBy(v => v.StackGroup).ThenBy(v => v.InstanceId).ToArray();
        Require(buffs.Length <= 128, "ability_buff_capacity");
        state = state with { Abilities = state.Abilities with { Buffs = buffs, EffectRevision = state.Abilities.EffectRevision + 1 } };
        return state with { Vitals = ClampVitals(state) };
    }

    public static long ExperienceWithHolySymbol(long experience, AbilitySnapshot abilities, int eligiblePartyMembers = 1)
    {
        Require(experience >= 0 && eligiblePartyMembers >= 1, "invalid_ability_experience");
        int percent = (int)Math.Min(int.MaxValue,abilities.Buffs.Sum(v=>(long)v.HolySymbolPercent));
        percent = Math.Min(percent, eligiblePartyMembers < 2 ? 10 : 50);
        if (percent <= 0 || experience == 0) return experience;
        long extra = Math.Max(1, checked(experience / 100 * percent + experience % 100 * percent / 100));
        return checked(experience + extra);
    }
    public static long MesosWithMesoUp(long quantity,AbilitySnapshot abilities,long now)
    {
        Require(quantity>=0,"invalid_ability_mesos");
        int level=abilities.Buffs.Where(buff=>buff.SkillId==4111001&&buff.ExpiresAt>now).Select(buff=>buff.Level).DefaultIfEmpty().Max();
        int percent=Math.Clamp(level*2,0,60);
        return checked(quantity+quantity/100*percent+quantity%100*percent/100);
    }
}
