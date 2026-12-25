namespace SirupSaga.Content;

public sealed partial class AbilityRules
{
    public static bool IsComboFinisher(int id)=>id is>=1111003 and<=1111006;
    public static bool ComboWeapon(AbilityWeapon weapon)=>weapon is AbilityWeapon.Sword or AbilityWeapon.TwoHandSword or AbilityWeapon.Axe or AbilityWeapon.TwoHandAxe;
    public static AbilityBuff? LiveCombo(AbilitySnapshot snapshot,long now)=>snapshot.Buffs.SingleOrDefault(buff=>buff.SkillId==1111002&&buff.ExpiresAt>now);
    public AbilityPlan GainCombo(AbilityCharacterState original,Guid instance,int capturedCount,long now)
    {
        var before=Expire(original,now).Character;var buff=LiveCombo(before.Abilities,now);
        Require(before.Vitals.Hp>0,"ability_combo_dead");
        Require(buff is not null&&buff.InstanceId==instance&&buff.ComboCount==capturedCount,"ability_combo_stale");
        Require(before.BaseStats.Job==111&&Definition(1111002).Executable&&ComboWeapon(AbilityCombatRules.Weapon(before.Inventory)),"ability_combo_skill_invalid");
        Require(before.Abilities.EffectRevision<long.MaxValue,"effect_revision_overflow");
        return new(before with{Abilities=before.Abilities with{EffectRevision=before.Abilities.EffectRevision+1,
            Buffs=before.Abilities.Buffs.Select(value=>value.InstanceId==instance?value with{ComboCount=Math.Min(9,capturedCount+1)}:value).ToArray()}},"ComboGained");
    }
}
