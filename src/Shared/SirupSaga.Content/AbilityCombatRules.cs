namespace SirupSaga.Content;

public enum AbilityWeapon { None, Sword, Axe, Blunt, Dagger, Wand, Staff, TwoHandSword, TwoHandAxe, TwoHandBlunt, Spear, Polearm, Bow, Crossbow, Claw }
public sealed record AbilityDamageSpec(CombatStats Stats, ItemStats Bonuses, AbilityWeapon Weapon,
    AbilityDefinition Skill, AbilityLevel Level, int ProjectileAttack = 0,
    AbilitySnapshot? Abilities = null,long Now=0,int CapturedChargeId=0,int CapturedChargeLevel=0,int CapturedComboCount=0,long CapturedMesos=0);
public sealed record AbilityGuardPlan(CharacterVitals Vitals, int HpDamage, int MpConsumed, long MesosConsumed, int ReflectedDamage);

// 클라이언트 damage는 입력으로 받지 않는다. 누락 수치는 pack에서 구분한다.
public static class AbilityCombatRules
{
    public static AbilityWeapon Weapon(InventorySnapshot inventory)
    {
        int id = inventory.Items.SingleOrDefault(v => v.Category == 1 && v.Slot == -11)?.ItemId ?? 0;
        return (id / 10_000) switch
        {
            130 => AbilityWeapon.Sword, 131 => AbilityWeapon.Axe, 132 => AbilityWeapon.Blunt,
            133 => AbilityWeapon.Dagger, 137 => AbilityWeapon.Wand, 138 => AbilityWeapon.Staff,
            140 => AbilityWeapon.TwoHandSword, 141 => AbilityWeapon.TwoHandAxe, 142 => AbilityWeapon.TwoHandBlunt,
            143 => AbilityWeapon.Spear, 144 => AbilityWeapon.Polearm, 145 => AbilityWeapon.Bow,
            146 => AbilityWeapon.Crossbow, 147 => AbilityWeapon.Claw, _ => AbilityWeapon.None
        };
    }

    public static void ValidateWeapon(AbilityDefinition skill, AbilityWeapon weapon)
    {
        bool allowed = skill.SkillId switch
        {
            4001334 or 4201005 or 4211004 or 4201002 or 4211002 or 4201004 or 4211003 or 4211006 => weapon == AbilityWeapon.Dagger,
            4001344 or 4111005 or 4101003 or 4111002 or 4111004 or 4101005 => weapon == AbilityWeapon.Claw,
            3101005 or 3101004 or 3101002 => weapon == AbilityWeapon.Bow,
            3201005 or 3201004 or 3201002 => weapon == AbilityWeapon.Crossbow,
            1101004 or 1201004 => weapon is AbilityWeapon.Sword or AbilityWeapon.TwoHandSword,
            1101005 => weapon is AbilityWeapon.Axe or AbilityWeapon.TwoHandAxe,
            1201005 => weapon is AbilityWeapon.Blunt or AbilityWeapon.TwoHandBlunt,
            1301004 => weapon == AbilityWeapon.Spear,
            1301005 => weapon == AbilityWeapon.Polearm,
            1311005 => weapon is AbilityWeapon.Spear or AbilityWeapon.Polearm,
            3101003 => weapon == AbilityWeapon.Bow,
            3201003 => weapon == AbilityWeapon.Crossbow,
            3111004 => weapon == AbilityWeapon.Bow,
            3211003 => weapon == AbilityWeapon.Crossbow,
            >=1211003 and<=1211008 => AbilityElementRules.MatchesWeapon(skill.SkillId,weapon),
            1211002 => weapon is AbilityWeapon.Sword or AbilityWeapon.TwoHandSword or AbilityWeapon.Blunt or AbilityWeapon.TwoHandBlunt,
            1111003 or 1111005 => weapon is AbilityWeapon.Sword or AbilityWeapon.TwoHandSword,
            1111004 or 1111006 => weapon is AbilityWeapon.Axe or AbilityWeapon.TwoHandAxe,
            1111002 => weapon is AbilityWeapon.Sword or AbilityWeapon.TwoHandSword or AbilityWeapon.Axe or AbilityWeapon.TwoHandAxe,
            2111005 or 2211005 => weapon is AbilityWeapon.Wand or AbilityWeapon.Staff,
            _ => skill.Effect is not AbilityEffect.Ranged || weapon is AbilityWeapon.Bow or AbilityWeapon.Crossbow or AbilityWeapon.Claw
        };
        Require(allowed, "ability_weapon_required");
    }

    public static int Damage(AbilityDamageSpec attack, MobCombatRule mob, int magicDefense,
        int targetOrdinal, Func<int, int> nextInt)
    {
        ValidateWeapon(attack.Skill, attack.Weapon);
        var state = attack.Stats; var level = attack.Level;
        Require(state.Hp > 0 && magicDefense >= 0 && targetOrdinal >= 0 && targetOrdinal < level.MaximumTargets &&
            level.AttackCount > 0 && level.Mastery is >= 0 and <= 100, "invalid_ability_damage");
        int Roll() { int value = nextInt(10_000_000); Require(value is >= 0 and < 10_000_000, "invalid_ability_rng"); return value; }
        if(attack.Skill.SkillId==4211006)
        {
            // 원본 damage_calc.go315와constant/damage.go66~70의실제메소피해식이다.
            double mesos=Math.Clamp(attack.CapturedMesos,0,int.MaxValue);
            if(mesos==0)return 0;
            double ratio=mesos<=1000?(mesos*0.82+28)/5300:mesos/(mesos+5250);
            double mesoMaximum=50.0*level.X*ratio,mesoMinimum=mesoMaximum*0.5;
            return (int)Math.Clamp(Math.Floor(mesoMinimum+(mesoMaximum-mesoMinimum)*Roll()/10_000_000.0),0,int.MaxValue);
        }
        if(attack.Skill.SkillId==4111004)
        {
            // 원본 damage_calc.go ShadowMeso는 X개의 메소당10 고정 피해다.
            // Prop에 따른 확률 추가 배율은 X와 함께 확정된 레벨 payload를 쓴다.
            long mesoDamage=checked((long)level.X*10);
            if(Roll()/100_000<level.Probability)mesoDamage=checked(mesoDamage*(100L+level.X)/100);
            return (int)Math.Clamp(mesoDamage,0,int.MaxValue);
        }
        double mastery = Math.Clamp(Math.Max(level.Mastery, LearnedMastery(attack.Stats.Job, attack.Weapon, attack.Abilities)) / 100.0, 0.1, 1);
        double minimum, maximum;
        bool magic = attack.Skill.Effect == AbilityEffect.Magic || attack.Skill.SkillId == 2311006;
        if (magic)
        {
            double total = Math.Clamp((long)state.Intelligence + attack.Bonuses.MagicAttack, 0, 32767);
            minimum = state.Intelligence * 0.5 + total * 0.058 * total * 0.058 + total * mastery * 3.3;
            maximum = state.Intelligence * 0.5 + total * 0.058 * total * 0.058 + total * 3.3;
            // 원본의 Damage 배율 이중 적용은 재현하지 않는다. 재구성 정책으로 기록한다.
        }
        else
        {
            double str = state.Strength, dex = state.Dexterity, luk = state.Luck;
            double power = Math.Clamp((long)attack.Bonuses.WeaponAttack + attack.ProjectileAttack, 0, 32767);
            if (attack.Skill.SkillId == 4001344)
            { minimum = luk * 2.5 * power / 100; maximum = luk * 5 * power / 100; }
            else if(attack.Skill.SkillId==4101005)
            {minimum=(8*(str+luk)+dex*2)*power/100;maximum=(18.5*(str+luk)+dex*2)*power/100;}
            else if (attack.Weapon == AbilityWeapon.Dagger && state.Job / 100 == 4)
            { minimum = (luk * mastery * 3.6 + str + dex) * power / 100; maximum = (luk * 3.6 + str + dex) * power / 100; }
            else if(attack.Skill.SkillId is 3101003 or 3201003)
            {
                // 원본 PowerKnockback는 bow/crossbow 모두3.4와/150 근접피해다.
                minimum=(dex*3.4*0.1*0.9+str)*power/150;
                maximum=(dex*3.4+str)*power/150;
            }
            else if (attack.Weapon is AbilityWeapon.Bow or AbilityWeapon.Crossbow)
            {
                double factor = attack.Weapon == AbilityWeapon.Bow ? 3.4 : 3.6;
                minimum = (dex * mastery * factor + str) * power / 100; maximum = (dex * factor + str) * power / 100;
            }
            else if (attack.Weapon == AbilityWeapon.None)
            {
                power = Math.Min(31, Math.Floor((2.0 * state.Level + 31) / 3));
                minimum = (str * 3 * 0.1 * 0.9 + dex) * power / 100; maximum = (str * 3 + dex) * power / 100;
            }
            else
            {
                double factor = attack.Weapon switch
                {
                    AbilityWeapon.TwoHandSword => 4.6, AbilityWeapon.TwoHandAxe or AbilityWeapon.TwoHandBlunt => 4.8,
                    AbilityWeapon.Spear or AbilityWeapon.Polearm => 5, AbilityWeapon.Claw => 3.6,
                    AbilityWeapon.Axe or AbilityWeapon.Blunt or AbilityWeapon.Wand or AbilityWeapon.Staff => 4.4, _ => 4
                };
                minimum = (str * mastery * factor + dex) * power / 100; maximum = (str * factor + dex) * power / 100;
            }
        }
        double accuracy = magic ? state.Intelligence / 10.0 + state.Luck / 10.0 : state.Dexterity * 0.8 + state.Luck * 0.5;
        accuracy += attack.Bonuses.Accuracy;
        if(attack.Abilities is{} ailments)accuracy*= (100-AbilityRules.AilmentAmount(ailments,PlayerAilmentKind.Darkness,attack.Now))/100.0;
        double accuracyRoll = (magic ? 0.5 : 0.7) + Roll() / 10_000_000.0 * (magic ? 0.7 : 0.6);
        if (accuracy * accuracyRoll < mob.Avoidability) return 0;
        if (!magic && state.Level < mob.Level)
        { double penalty = Math.Max(0, (100.0 - mob.Level + state.Level) / 100); minimum *= penalty; maximum *= penalty; }
        double defense = (attack.Skill.SkillId is 1311005 or 4211002 ? 0 : magic ? magicDefense : mob.PhysicalDefense) * (0.5 + Roll() / 10_000_000.0 * 0.1);
        minimum = Math.Max(0, minimum - defense); maximum = Math.Max(minimum, maximum - defense);
        double damage = (minimum + (maximum - minimum) * Roll() / 10_000_000.0) * level.DamagePercent / 100;
        if (magic && attack.Skill.Effect == AbilityEffect.Magic)
            damage *= (100 + LearnedAmplification(state.Job, attack.Abilities) * 2) / 100.0;
        int critical = LearnedCritical(state.Job, attack.Weapon, attack.Abilities);
        if (critical > 0 && attack.Skill.SkillId!=3211003 && Roll() / 100_000 < Math.Min(50, critical * 2)) damage *= 1.5;
        if (attack.Skill.SkillId == 3101005) damage *= targetOrdinal == 0 ? 0.5 : level.X / 100.0;
        if (level.FixedDamage > 0) damage = level.FixedDamage;
        if(AbilityRules.IsComboFinisher(attack.Skill.SkillId))damage*=1+Math.Clamp(attack.CapturedComboCount,0,9)*0.1;
        else if(attack.Skill.Effect==AbilityEffect.Melee&&AbilityRules.ComboWeapon(attack.Weapon)&&attack.Abilities is{} combo)damage*=1+(AbilityRules.LiveCombo(combo,attack.Now)?.ComboCount??0)*0.05;
        Require(double.IsFinite(damage) && damage >= 0, "ability_damage_overflow");
        int result=(int)Math.Clamp(Math.Floor(damage),0,int.MaxValue);
        var charge=!magic&&attack.Skill.Effect==AbilityEffect.Melee?AbilityElementRules.Charge(attack.Abilities,attack.Weapon,attack.Now):null;
        int chargeId=attack.CapturedChargeId>0?attack.CapturedChargeId:charge?.SkillId??0;
        int chargeLevel=attack.CapturedChargeId>0?attack.CapturedChargeLevel:charge?.Level??0;
        var element=chargeId>0?AbilityElementRules.ChargeElement(chargeId):AbilityElementRules.SkillElement(attack.Skill.SkillId);
        return AbilityElementRules.Apply(result,mob,element,chargeLevel);
    }

    public static int LearnedMastery(int job, AbilityWeapon weapon, AbilitySnapshot? abilities)
    {
        if (abilities is null) return 0;
        int family = job / 10;
        int id = weapon switch
        {
            AbilityWeapon.Sword or AbilityWeapon.TwoHandSword => family == 11 ? 1100000 : family == 12 ? 1200000 : 0,
            AbilityWeapon.Axe or AbilityWeapon.TwoHandAxe => family == 11 ? 1100001 : 0,
            AbilityWeapon.Blunt or AbilityWeapon.TwoHandBlunt => family == 12 ? 1200001 : 0,
            AbilityWeapon.Spear => family == 13 ? 1300000 : 0,
            AbilityWeapon.Polearm => family == 13 ? 1300001 : 0,
            AbilityWeapon.Bow => family == 31 ? 3100000 : 0,
            AbilityWeapon.Crossbow => family == 32 ? 3200000 : 0,
            AbilityWeapon.Claw => family == 41 ? 4100000 : 0,
            AbilityWeapon.Dagger => family == 42 ? 4200000 : 0,
            _ => 0
        };
        int level = abilities.Skills.SingleOrDefault(v => v.SkillId == id)?.Level ?? 0;
        return level > 0 ? Math.Min(60, 10 + level * 2) : 0;
    }

    public static int LearnedCritical(int job, AbilityWeapon weapon, AbilitySnapshot? abilities)
    {
        if (abilities is null) return 0;
        int id = job / 100 == 3 && weapon is AbilityWeapon.Bow or AbilityWeapon.Crossbow ? 3000001 :
            job / 10 == 41 && weapon == AbilityWeapon.Claw ? 4100001 : 0;
        return abilities.Skills.SingleOrDefault(v => v.SkillId == id)?.Level ?? 0;
    }

    public static int LearnedAmplification(int job, AbilitySnapshot? abilities)
    {
        int id = job == 211 ? 2110001 : job == 221 ? 2210001 : 0;
        return abilities?.Skills.SingleOrDefault(v => v.SkillId == id)?.Level ?? 0;
    }
    public static int MortalBlowDamage(int damage,int currentHp,MobCombatRule target,int job,
        AbilityWeapon weapon,AbilitySnapshot abilities,Func<int,int> nextInt)
    {
        Require(damage>=0&&currentHp>=0&&currentHp<=target.MaxHp,"invalid_mortal_blow");
        int id=job==311&&weapon==AbilityWeapon.Bow?3110001:job==321&&weapon==AbilityWeapon.Crossbow?3210001:0;
        int level=abilities.Skills.SingleOrDefault(skill=>skill.SkillId==id)?.Level??0;
        if(level<=0||damage<=0||target.IsBoss||(long)currentHp*5>target.MaxHp)return damage;
        int roll=nextInt(100);Require(roll is>=0 and<100,"invalid_ability_rng");
        return roll<Math.Min(100,level*5)?Math.Max(damage,currentHp):damage;
    }

    public static AbilityGuardPlan Guard(CharacterVitals vitals, int incoming, int magicGuardPercent,
        int invinciblePercent, int powerGuardPercent, long availableMesos = 0,
        int mesoGuardPercent = 0, int mesosPerAbsorbedHp = 0)
    {
        Require(vitals.Hp is >= 0 and <= 32767 && vitals.Mp is >= 0 and <= 32767 && incoming >= 0 && availableMesos >= 0 &&
            new[] {magicGuardPercent, invinciblePercent, powerGuardPercent, mesoGuardPercent}.All(v => v is >= 0 and <= 100) &&
            mesosPerAbsorbedHp >= 0, "invalid_ability_guard");
        long damage = (long)incoming * (100 - invinciblePercent) / 100;
        int mp = (int)Math.Min(vitals.Mp, damage * magicGuardPercent / 100);
        // MP 부족분은 HP로 부담한다. MP가 없는 무상 흡수를 만들지 않는다.
        damage -= mp;
        int reflected = (int)Math.Min(int.MaxValue, damage * powerGuardPercent / 100);
        long mesos = 0, absorbed = damage * mesoGuardPercent / 100;
        if (absorbed > 0 && mesosPerAbsorbedHp > 0 && absorbed <= availableMesos / mesosPerAbsorbedHp)
        { mesos = absorbed * mesosPerAbsorbedHp; damage -= absorbed; }
        int hpDamage = (int)Math.Min(vitals.Hp, damage);
        return new(new(vitals.Hp - hpDamage, vitals.Mp - mp), hpDamage, mp, mesos, reflected);
    }

    private static void Require(bool value, string code) { if (!value) throw new AbilityException(code); }
}
