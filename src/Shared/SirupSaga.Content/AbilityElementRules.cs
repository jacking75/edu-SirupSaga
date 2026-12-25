namespace SirupSaga.Content;

public enum AbilityElement { None, Fire, Ice, Lightning, Poison, Holy }
public sealed record MobElementResistance(AbilityElement Element,int ReductionPercent);

public static class AbilityElementRules
{
    public static int ResistMagicContact(int damage,bool magic,AbilityElement element,int job,AbilitySnapshot abilities)
    {
        if(damage<0)throw new AbilityException("invalid_ability_element");
        if(!magic||element==AbilityElement.None)return damage;
        int id=job switch{131=>1310000,211=>2110000,221=>2210000,231=>2310000,_=>0};
        int level=abilities.Skills.SingleOrDefault(skill=>skill.SkillId==id)?.Level??0;
        return (int)((long)damage*(100-Math.Clamp(level*2,0,60))/100);
    }
    public static bool IsCharge(int id)=>id is>=1211003 and<=1211008;
    public static AbilityBuff? Charge(AbilitySnapshot? abilities,AbilityWeapon weapon,long now)=>
        abilities?.Buffs.Where(buff=>IsCharge(buff.SkillId)&&buff.ExpiresAt>now&&MatchesWeapon(buff.SkillId,weapon))
            .OrderByDescending(buff=>buff.StartedAt).ThenBy(buff=>buff.InstanceId).FirstOrDefault();
    public static bool MatchesWeapon(int id,AbilityWeapon weapon)=>id%2==1
        ?weapon is AbilityWeapon.Sword or AbilityWeapon.TwoHandSword
        :weapon is AbilityWeapon.Blunt or AbilityWeapon.TwoHandBlunt;
    public static AbilityElement ChargeElement(int id)=>id switch
    {
        1211003 or 1211004=>AbilityElement.Fire,1211005 or 1211006=>AbilityElement.Ice,
        1211007 or 1211008=>AbilityElement.Lightning,_=>AbilityElement.None
    };
    public static AbilityElement SkillElement(int id)=>id switch
    {
        2101004 or 2111002 or 2111006 or 3111004=>AbilityElement.Fire,
        2201004 or 2211002 or 2211006 or 3211003=>AbilityElement.Ice,
        2201005 or 2211003=>AbilityElement.Lightning,2101005 or 2111003=>AbilityElement.Poison,
        2301005=>AbilityElement.Holy,_=>AbilityElement.None
    };
    public static int Apply(int damage,MobCombatRule target,AbilityElement element,int chargeLevel=0)
    {
        if(damage<0||chargeLevel is<0 or>30)throw new AbilityException("invalid_ability_element");
        if(element==AbilityElement.None)return damage;
        int reduction=(target.ElementResistances??[]).SingleOrDefault(value=>value.Element==element)?.ReductionPercent??0;
        // Q03: neutral100%, resistant50%, immune0%, weak150%의 자체제작 정책이다.
        long amplified=(long)damage*(chargeLevel>0?120+chargeLevel:100)/100;
        return (int)Math.Clamp(amplified*(100-reduction)/100,0,int.MaxValue);
    }
}
