using System.Security.Cryptography;
using System.Text;

namespace SirupSaga.Content;

public sealed partial class AbilityRules
{
    public static PlayerAilmentKind AilmentKind(int mobSkillId) => mobSkillId switch
    {120=>PlayerAilmentKind.Seal,121=>PlayerAilmentKind.Darkness,122=>PlayerAilmentKind.Weakness,
        124=>PlayerAilmentKind.Curse,125=>PlayerAilmentKind.Poison,_=>throw new AbilityException("unsupported_mob_ailment")};
    public static void ValidateMobAilments(MobAilmentRule[] rules)
    {
        Require(rules.Length<=5 && rules.Select(rule=>rule.SkillId).Distinct().Count()==rules.Length &&
            rules.All(rule=>rule.SkillId is 120 or 121 or 122 or 124 or 125 && rule.Level is >=1 and <=255 &&
                rule.DurationMs is >=1000 and <=600000 && rule.Probability is >=0 and <=100 && rule.Amount is >=0 and <=100),"invalid_mob_ailment_rule");
    }
    public static bool HasAilment(AbilitySnapshot snapshot,PlayerAilmentKind kind,long now) =>
        (snapshot.Ailments??[]).Any(ailment=>ailment.Kind==kind&&ailment.ExpiresAt>now);
    public static int AilmentAmount(AbilitySnapshot snapshot,PlayerAilmentKind kind,long now) =>
        (snapshot.Ailments??[]).Where(ailment=>ailment.Kind==kind&&ailment.ExpiresAt>now).Select(ailment=>ailment.Amount).DefaultIfEmpty().Max();

    public AbilityCharacterState InflictAilments(AbilityCharacterState before,MobAilmentRule[] rules,Guid operationId,long now)
    {
        Validate(before);ValidateMobAilments(rules);Require(operationId!=Guid.Empty&&before.Vitals.Hp>0,"ailment_target_unavailable");
        if(rules.Length==0)return before;
        Require(before.Abilities.EffectRevision<long.MaxValue&&now<=long.MaxValue-600000,"ailment_time_overflow");
        var active=(before.Abilities.Ailments??[]).Where(ailment=>ailment.ExpiresAt>now).ToList();
        foreach(var rule in rules)
        {
            var kind=AilmentKind(rule.SkillId);active.RemoveAll(ailment=>ailment.Kind==kind);
            var instance=new Guid(SHA256.HashData(Encoding.UTF8.GetBytes($"{operationId:N}:mob-ailment:{rule.SkillId}"))[..16]);
            active.Add(new(instance,rule.SkillId,rule.Level,kind,rule.Amount,now,now+rule.DurationMs,operationId,Version,
                kind==PlayerAilmentKind.Poison?now+1000:0));
        }
        return before with{Abilities=before.Abilities with{Ailments=active.OrderBy(ailment=>ailment.Kind).ToArray(),EffectRevision=before.Abilities.EffectRevision+1}};
    }
    public AbilityCharacterState CureAilments(AbilityCharacterState before)
    {
        Validate(before);if((before.Abilities.Ailments??[]).Length==0)return before;
        Require(before.Abilities.EffectRevision<long.MaxValue,"effect_revision_overflow");
        // 원본 cureAllDebuffs는 이5종 mob 질병만 제거한다. 유익한 Buffs/회복timer는 보존한다.
        return before with{Abilities=before.Abilities with{Ailments=[],EffectRevision=before.Abilities.EffectRevision+1}};
    }
    public AbilityPlan PoisonTick(AbilityCharacterState before,Guid instanceId,long capturedExpiresAt,long capturedNextAt,long capturedSequence,long now)
    {
        Validate(before);var ailment=(before.Abilities.Ailments??[]).SingleOrDefault(ailment=>ailment.InstanceId==instanceId);
        Require(ailment is{Kind:PlayerAilmentKind.Poison}&&ailment.ExpiresAt==capturedExpiresAt&&ailment.NextTickAt==capturedNextAt&&
            ailment.TickSequence==capturedSequence&&now>=ailment.NextTickAt&&now<ailment.ExpiresAt&&before.Vitals.Hp>0,"stale_poison_tick");
        Require(now<=long.MaxValue-1000&&ailment!.TickSequence<long.MaxValue&&before.Abilities.EffectRevision<long.MaxValue,"ailment_time_overflow");
        var next=ailment with{NextTickAt=now+1000,TickSequence=ailment.TickSequence+1};
        return new(before with{Vitals=before.Vitals with{Hp=Math.Max(1,before.Vitals.Hp-Math.Max(1,ailment.Amount))},
            Abilities=before.Abilities with{EffectRevision=before.Abilities.EffectRevision+1,
                Ailments=(before.Abilities.Ailments??[]).Select(ailment=>ailment.InstanceId==instanceId?next:ailment).ToArray()}},"PoisonTickApplied");
    }
}
