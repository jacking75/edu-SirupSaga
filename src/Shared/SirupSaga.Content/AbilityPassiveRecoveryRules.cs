using System.Security.Cryptography;
using System.Text;

namespace SirupSaga.Content;

public sealed partial class AbilityRules
{
    // 원본 선언은 확인되지만 regen handler/NX 수치는 missing이다. Q03 자체 정책으로
    // 10초마다 Endure HP=level/MP=max(1,level/2), MP Recovery MP=level을 회복한다.
    // Endure는 idle/climb, MP Recovery는 idle일 때만 동작한다.
    public const int PassiveRecoveryPeriodMs = 10000;
    // CL34 기본 자연 회복(2026-10-06 사용자 결정, 자체 정책): 원본 서버(channel/handlers_client.go playerPassiveRegen)는 클라이언트가 보낸
    // 회복량을 HP 400·MP 1000 이하로만 받고 주기·양은 클라이언트 값이라 missing이다. 패시브와 같은 timer(SkillId 0)·receipt로
    // 10초마다 idle/climb이면 HP max(1,maxHp/40)·MP max(1,maxMp/40)를 원본 상한 400·1000으로 잘라 회복한다.
    // 이동 중 tick은 회복 없이 시계만 넘기고 사망 중 tick은 거절한다. GameNode는 쉬는 중이고 마지막 공격·자산 작업 뒤 10초가 지났을 때만
    // 기본 tick을 예약하므로 사냥·이동 중에는 저장(StatsRevision·EffectRevision 증가)이 일어나지 않는다.
    public const int BaseRecoverySkillId = 0;
    public const int BaseRecoveryHpCap = 400, BaseRecoveryMpCap = 1000, BaseRecoveryDivisor = 40;
    public static bool IsRecoveryPassive(int skillId) => skillId is 1000002 or 1110000 or 1210000 or 2000000 or 4100002 or 4200001;
    public static bool HasBaseRecoveryTimer(AbilityCharacterState state) => (state.Abilities.RecoveryTimers??[]).Any(timer=>timer.SkillId==BaseRecoverySkillId);
    // 패시브 timer가 맞지 않을 때만 true다. 기본 timer가 없으면 GameNode가 쉬는 중에만 InitializeRecoveryTimers로 만든다.
    public bool NeedsRecoveryTimers(AbilityCharacterState state) =>
        (state.Abilities.RecoveryTimers??[]).Any(timer=>timer.SkillId!=BaseRecoverySkillId &&
        !AllowsJob(state.BaseStats.Job,Definition(timer.SkillId).JobId)) || state.Abilities.Skills.Any(learned=>
        IsRecoveryPassive(learned.SkillId) && Definition(learned.SkillId).Executable && AllowsJob(state.BaseStats.Job,Definition(learned.SkillId).JobId) &&
        !(state.Abilities.RecoveryTimers??[]).Any(timer=>timer.SkillId==learned.SkillId && timer.Level==learned.Level));

    public AbilityPlan InitializeRecoveryTimers(AbilityCharacterState before,long now,Guid operationId)
    {
        Validate(before);Require(now>=0 && now<=long.MaxValue-PassiveRecoveryPeriodMs && operationId!=Guid.Empty,"invalid_passive_recovery_time");
        var old=before.Abilities.RecoveryTimers??[];
        AbilityRecoveryTimer Keep(int skillId,int level)=>old.SingleOrDefault(timer=>timer.SkillId==skillId && timer.Level==level) ??
            new AbilityRecoveryTimer(new Guid(SHA256.HashData(Encoding.UTF8.GetBytes($"{operationId:N}:recovery:{skillId}"))[..16]),
                skillId,level,now+PassiveRecoveryPeriodMs,0,Version);
        var timers=before.Abilities.Skills.Where(learned=>IsRecoveryPassive(learned.SkillId) && Definition(learned.SkillId).Executable &&
                AllowsJob(before.BaseStats.Job,Definition(learned.SkillId).JobId)).Select(learned=>Keep(learned.SkillId,learned.Level))
            .Append(Keep(BaseRecoverySkillId,1)).OrderBy(timer=>timer.SkillId).ToArray();
        if(old.SequenceEqual(timers))return new(before,"RecoveryTimersUnchanged");
        Require(before.Abilities.EffectRevision<long.MaxValue,"effect_revision_overflow");
        // 기본 timer만 새로 생긴 경우는 사용자 요청의 전제(능력·효과)가 바뀌지 않으므로 EffectRevision을 올리지 않는다(CL34).
        bool passiveChanged=!old.Where(timer=>timer.SkillId!=BaseRecoverySkillId).SequenceEqual(timers.Where(timer=>timer.SkillId!=BaseRecoverySkillId));
        return new(before with{Abilities=before.Abilities with{RecoveryTimers=timers,
            EffectRevision=before.Abilities.EffectRevision+(passiveChanged?1:0)}},"RecoveryTimersInitialized");
    }

    public AbilityPlan PassiveRecoveryTick(AbilityCharacterState before,Guid instanceId,long capturedNextAt,
        long capturedSequence,long now,string movementAction)
    {
        Validate(before);
        var timer=(before.Abilities.RecoveryTimers??[]).SingleOrDefault(timer=>timer.InstanceId==instanceId);
        bool natural=timer?.SkillId==BaseRecoverySkillId;
        Require(timer is not null && timer.NextRecoveryAt==capturedNextAt && timer.TickSequence==capturedSequence &&
            now>=timer.NextRecoveryAt && before.Vitals.Hp>0 && (natural || AllowsJob(before.BaseStats.Job,Definition(timer.SkillId).JobId)),"stale_passive_recovery_tick");
        Require(before.Abilities.EffectRevision<long.MaxValue && timer!.TickSequence<long.MaxValue &&
            now<=long.MaxValue-PassiveRecoveryPeriodMs,"passive_recovery_overflow");
        var maximum=EffectiveStats(before);
        int hp,mp;
        if(natural)
        {
            bool resting=movementAction is "idle" or "climb";
            hp=resting?(int)Math.Min(BaseRecoveryHpCap,Math.Max(1L,maximum.MaxHp/BaseRecoveryDivisor)):0;
            mp=resting?(int)Math.Min(BaseRecoveryMpCap,Math.Max(1L,maximum.MaxMp/BaseRecoveryDivisor)):0;
        }
        else
        {
            bool endure=timer.SkillId is 1000002 or 4100002 or 4200001;
            bool eligible=movementAction=="idle" || endure && movementAction=="climb";
            hp=eligible&&endure?timer.Level:0;mp=eligible?(endure?Math.Max(1,timer.Level/2):timer.Level):0;
        }
        var next=timer with{NextRecoveryAt=now+PassiveRecoveryPeriodMs,TickSequence=timer.TickSequence+1};
        // 기본 회복 tick은 HP·MP와 timer만 바꾸므로 EffectRevision을 올리지 않는다(CL34). 중복 tick은 timer 시계·순번 비교로 막는다.
        return new(before with{Vitals=new((int)Math.Min(maximum.MaxHp,(long)before.Vitals.Hp+hp),
                (int)Math.Min(maximum.MaxMp,(long)before.Vitals.Mp+mp)),
            Abilities=before.Abilities with{EffectRevision=before.Abilities.EffectRevision+(natural?0:1),
                RecoveryTimers=(before.Abilities.RecoveryTimers??[]).Select(timer=>timer.InstanceId==instanceId?next:timer).ToArray()}},"PassiveRecoveryApplied");
    }
}
