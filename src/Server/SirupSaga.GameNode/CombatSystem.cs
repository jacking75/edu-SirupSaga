using SirupSaga.Content;
using System.Security.Cryptography;
using System.Text;
using SirupSaga.Physics;

namespace SirupSaga.GameNode;

internal sealed record BasicAttackIntent(Guid AttackId, long Sequence, ActorHandle Target, int Direction, int Kind);
internal sealed record BasicAttackOutcome(Guid AttackId, ActorHandle Target, bool Accepted, string Code, int Damage, int RemainingHp, long Tick, int Kind, int Direction,
    bool Critical = false, bool Miss = false);
// A/B/0에서 actor 소유 작업이 기록하는 불변 표현 intent다. C에서 맵별로 묶고 D에서 수신자별로 거른다.
internal sealed record ActorEffectHit(ActorHandle Target, int[] Damages, int CriticalMask, bool Miss);
internal sealed record ActorEffectIntent(Guid AttackId, ActorHandle Source, int Kind, int Stance, int Direction, int SkillId, int Value, ActorEffectHit[] Targets, long Tick);
internal static class ActorEffectKinds
{
    public const int BasicAttack = 1, Skill = 2, LevelUp = 3, JobChange = 4, Emotion = 5, ItemUse = 6, DamageSummary = 7;
}
internal sealed record ContactDamageOutcome(ActorHandle Source, int Damage, int RemainingHp, long Tick);
internal sealed record PendingAbilityContact(Guid OperationId, ActorHandle Source, int Incoming, long Tick,MobAilmentRule[]? Ailments=null,bool Magic=false);
internal sealed record PendingAbilityComboHit(Guid OperationId,Guid SourceOperationId,int SkillId,AbilityTarget[] Targets,int ActualDamage,Guid ComboInstanceId,int CapturedCount);
internal sealed record AbilityDropHitTarget(AbilityTarget Target,int ActualDamage,int X,int Y);
internal sealed record PendingAbilityDropHit(Guid OperationId,Guid SourceOperationId,int SkillId,AbilityDropHitTarget[] Targets,Guid PickpocketInstanceId);
internal sealed record PendingAbilityReflection(Guid OperationId, ActorHandle Source, int Damage);
internal sealed record MobMpReservation(CombatMob Mob,ActorHandle Handle,int Amount);
internal sealed record PendingAbilityHitRecovery(Guid OperationId,Guid CastOperationId,int SkillId,int SkillLevel,AbilityTarget[] Targets,int ActualDamage,
    int MpDrained=0,int MpEaterSkillId=0,int MpEaterLevel=0,MobMpReservation[]? MobReservations=null);
internal sealed record CombatKill(Guid RewardId, Guid AttackId, CombatMob Mob, CombatFighter Killer, CombatContribution[] Contributors);
internal sealed record CombatContribution(CombatFighter Fighter, int Damage, long Experience);
internal sealed record PuppetLure(Guid InstanceId,int X,int Y,long ExpiresAt);
internal sealed record PuppetContact(Guid InstanceId,int Damage);
internal enum RewardReservation { Reserved, Busy, Empty, AlreadyReserved }

// 0/C own membership and positions. Each B job accesses only actors in its
// declared 3×3 section footprint; the original wavefront DAG fences those writes.
internal sealed class CombatFighter(ActorHandle handle, CombatStats stats, ulong randomSeed)
{
    public ActorHandle Handle = handle;
    public MapInstanceKey MapKey = default;
    public CombatStats Stats = stats;
    public CharacterBaseStats BaseStats = CharacterBaseStats.FromCombat(stats);
    public InventorySnapshot? Inventory;
    public ItemStats EquipmentBonuses = new();
    public AbilitySnapshot Abilities = AbilitySnapshot.Empty;
    public BasicWeapon EquippedWeapon;
    public int X, Y;
    public long StatsRevision, Mesos;
    public bool Active = true, AssetPending;
    public Guid? AssetOperationId;
    public Guid? DeathId;
    public BasicAttackIntent? Attack;
    public long NextAttackTick, NextContactTick, LastAttackSequence;
    // 기본 공격과 헛스윙이 마지막으로 수락된 tick이다. 무기별 간격 검사의 기준이다.
    public long LastSwingTick = long.MinValue / 2;
    // 기본 공격 수락·자산 작업 예약(능력·아이템·NPC·경제·피격 등)의 마지막 서버 시각(ms)이다.
    // 기본 자연 회복(CL34)은 이 뒤 10초 동안 예약하지 않는다(사냥 중 정지, 사용자 요청의 revision과 겹침 줄이기).
    // 입장 시각으로 시작해 입장 직후 10초 동안은 회복 저장이 입장 요청과 겹치지 않는다.
    public long LastActiveAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public readonly List<BasicAttackOutcome> Attacks = [];
    public readonly List<ActorEffectIntent> Effects = [];
    public readonly List<ContactDamageOutcome> Contacts = [];
    public PendingAbilityContact? AbilityContact;
    public PendingAbilityComboHit? AbilityComboHit;
    public PendingAbilityDropHit? AbilityDropHit;
    public PendingAbilityHitRecovery? AbilityHitRecovery;
    public PendingAbilityReflection? AbilityReflection;
    public readonly CombatRandom Random = new(randomSeed);
    private readonly Dictionary<Guid, (BasicAttackIntent Intent, BasicAttackOutcome Outcome, MapInstanceKey Map, ActorHandle Source)> _receipts = [];
    private readonly Queue<Guid> _receiptOrder = [];
    public bool Dead => Stats.Hp == 0;
    public string QueueAttack(BasicAttackIntent intent)
    {
        if (intent.AttackId == Guid.Empty || intent.Sequence is < 1 or > 9_000_000_000_000L || intent.Direction is not (-1 or 1) || intent.Kind is < 0 or > 1 ||
            intent.Target.Slot < 0 || intent.Target.Generation < 0 || (intent.Target.Slot == 0) != (intent.Target.Generation == 0)) return "InvalidAttack";
        if (_receipts.TryGetValue(intent.AttackId, out var previous))
        {
            if (previous.Map != MapKey || previous.Source != Handle) return "StaleMap";
            if (previous.Intent != intent) return "AttackConflict";
            Attacks.Add(previous.Outcome); return "Replay";
        }
        if (Attack is { } queued) return queued == intent ? "Queued" : queued.AttackId == intent.AttackId ? "AttackConflict" : "AttackBusy";
        if (intent.Sequence <= LastAttackSequence || intent.Sequence - LastAttackSequence > 128) return "StaleAttack";
        if (AssetPending) return "AssetBusy";
        LastAttackSequence = intent.Sequence;
        Attack = intent; return "Queued";
    }
    public void CompleteAttack(BasicAttackIntent intent, BasicAttackOutcome result)
    {
        Attacks.Add(result); _receipts.Add(intent.AttackId, (intent, result, MapKey, Handle)); _receiptOrder.Enqueue(intent.AttackId);
        if (_receiptOrder.Count > 64) _receipts.Remove(_receiptOrder.Dequeue());
    }
    public void ResetMap(ActorHandle handle, int x, int y)
    {
        Handle = handle; X = x; Y = y; Attack = null; AbilityContact=null; AbilityHitRecovery=null; AbilityComboHit=null; AbilityDropHit=null; AbilityReflection=null; Attacks.Clear(); Contacts.Clear(); Effects.Clear();
    }
}

internal sealed class CombatMob(ActorHandle handle, MobCombatRule rule, PhysicsWorld world, int x, int y, ulong randomSeed)
{
    public sealed record Debuff(Guid InstanceId, long ExpiresAt, int AttackReduction = 0, int DefenseReduction = 0,
        int SlowPercent = 0, bool Immobilized = false, bool Sealed = false, int MagicDefenseReduction = 0,int BlindPercent=0,bool Doom=false);
    public readonly Dictionary<int, Debuff> Debuffs = [];
    public void ExpireDebuffs(long now) { foreach (var id in Debuffs.Where(v => v.Value.ExpiresAt <= now).Select(v => v.Key).ToArray()) Debuffs.Remove(id); }
    public int AttackReduction => Debuffs.Values.Select(v => v.AttackReduction).DefaultIfEmpty().Max();
    public int DefenseReduction => Debuffs.Values.Select(v => v.DefenseReduction).DefaultIfEmpty().Max();
    public int MagicDefenseReduction => Debuffs.Values.Select(v => v.MagicDefenseReduction).DefaultIfEmpty().Max();
    public int SlowPercent => Debuffs.Values.Select(v => v.SlowPercent).DefaultIfEmpty().Max();
    public bool Immobilized => Debuffs.Values.Any(v => v.Immobilized);
    public bool Sealed => Debuffs.Values.Any(v => v.Sealed);
    public int BlindPercent=>Debuffs.Values.Select(v=>v.BlindPercent).DefaultIfEmpty().Max();
    public bool Doomed=>!Rule.IsBoss&&Debuffs.Values.Any(v=>v.Doom);
    public MobCombatRule EffectiveRule=>Doomed?Rule with{PhysicalAttack=1,MagicAttack=0,PhysicalDefense=0,MagicDefense=0,Avoidability=0,WalkSpeed=5}:Rule;
    public ActorHandle Handle = handle;
    public MapInstanceKey MapKey = default;
    public readonly MobCombatRule Rule = rule;
    public readonly PhysicsWorld World = world;
    public readonly int SpawnX = x, SpawnY = y;
    public PhysicsState Position = PhysicsEngine.CreateState(world, x, y);
    public int Hp = rule.MaxHp, Mp=rule.MaxMp, Direction = -1;
    public long DeathTick, RespawnAtTick = long.MaxValue;
    public bool Retired, RewardCommitted, KillResolved;
    public bool DamageBlocked;
    public CombatKill? Kill;
    public Guid? ReservedRewardId;
    public readonly Dictionary<CombatFighter, int> Contributions = [];
    public readonly CombatRandom Random = new(randomSeed);
    public int X => Position.X / PhysicsEngine.UnitsPerPixel;
    public int Y => Position.Y / PhysicsEngine.UnitsPerPixel;
    public string Action => Hp == 0 ? "dead" : DamageBlocked?"protected":Doomed?"doom":Position.Vx == 0 ? "idle" : "walk";
    public PuppetLure? Puppet;
    public long NextPuppetContact;
    public readonly List<PuppetContact> PuppetContacts=[];
}

// A seed is selected by the node, never supplied by a client. Keeping RNG on
// each owned actor makes Single/Graph comparison independent of worker order.
internal sealed class CombatRandom(ulong seed)
{
    private ulong _state = seed == 0 ? 0x9e3779b97f4a7c15UL : seed;
    public int Next(int bound)
    {
        if (bound <= 0) throw new ArgumentOutOfRangeException(nameof(bound));
        ulong x = _state; x ^= x >> 12; x ^= x << 25; x ^= x >> 27; _state = x;
        return (int)(unchecked(x * 2685821657736338717UL) % (uint)bound);
    }
}

internal static class CombatSystem
{
    public static bool SupportsBasicAttackKind(int kind, InventorySnapshot? inventory) =>
        kind != 1 || inventory is null || AbilityCombatRules.Weapon(inventory) is AbilityWeapon.Bow or AbilityWeapon.Crossbow;

    public static void QueueCombo(CombatFighter fighter,Guid source,int skillId,AbilityTarget[] targets,int damage,long now)
    {
        if(fighter.AbilityComboHit is not null||damage<=0||fighter.Dead||fighter.Stats.Job!=111||fighter.Inventory is null||
            !AbilityRules.ComboWeapon(AbilityCombatRules.Weapon(fighter.Inventory))||AbilityRules.IsComboFinisher(skillId))return;
        var buff=AbilityRules.LiveCombo(fighter.Abilities,now);if(buff is null)return;
        Guid id=new(SHA256.HashData(Encoding.UTF8.GetBytes(source.ToString("N")+":combo-hit"))[..16]);
        fighter.AbilityComboHit=new(id,source,skillId,targets,damage,buff.InstanceId,buff.ComboCount);fighter.AssetPending=true;
    }
    public static void QueueAbilityDrop(CombatFighter fighter,Guid source,int skillId,AbilityDropHitTarget[] targets,long now)
    {
        if(skillId==4211006||fighter.AbilityDropHit is not null||fighter.Dead||fighter.Inventory is null||fighter.Stats.Job/10!=42||
            AbilityCombatRules.Weapon(fighter.Inventory)!=AbilityWeapon.Dagger||targets.Length==0)return;
        var buff=fighter.Abilities.Buffs.FirstOrDefault(b=>b.SkillId==4211003&&b.ExpiresAt>now);
        if(skillId!=4201004&&buff is null)return;
        Guid id=new(SHA256.HashData(Encoding.UTF8.GetBytes(source.ToString("N")+":ability-drop-hit"))[..16]);
        fighter.AbilityDropHit=new(id,source,skillId,targets,buff?.InstanceId??Guid.Empty);fighter.AssetPending=true;
    }
    public static void RefundReservedMp(MobMpReservation[] reservations)
    {
        foreach(var reserved in reservations)
            if(reserved.Mob.Handle==reserved.Handle&&!reserved.Mob.Retired)
                reserved.Mob.Mp=(int)Math.Min(reserved.Mob.Rule.MaxMp,(long)reserved.Mob.Mp+reserved.Amount);
    }
    public static void ApplyChargeFreeze(CombatMob mob,AbilityBuff? charge,long now)
    {
        if(mob.Hp>0&&!mob.Retired&&charge is not null&&charge.ExpiresAt>now&&AbilityElementRules.ChargeElement(charge.SkillId)==AbilityElement.Ice)
            mob.Debuffs[charge.SkillId]=new(charge.InstanceId,Math.Min(charge.ExpiresAt,checked(now+1000)),Immobilized:true);
    }
    public static void Knockback(CombatMob mob,int direction,int distance)
    {
        if(direction is not(-1 or 1)||distance is <1 or >1000)throw new AbilityException("invalid_knockback");
        if(mob.Retired||mob.Hp<=0)return;
        var world=mob.World;
        int x=(int)Math.Clamp((long)mob.Position.X+(long)direction*PhysicsEngine.ToFixed(distance),
            PhysicsEngine.ToFixed(world.Bounds.X+world.HalfWidth),PhysicsEngine.ToFixed(world.Bounds.X+world.Bounds.Width-world.HalfWidth));
        mob.Position=PhysicsEngine.CreateState(world,x/PhysicsEngine.UnitsPerPixel,mob.Y) with{X=x,Action="hit"};
        mob.Direction=direction;
    }
    public static int ApplyAbilityDamage(CombatFighter fighter, CombatMob target, int requestedDamage, Guid operationId, long tick, bool reflected = false)
    {
        if (!fighter.Active || fighter.Dead && !reflected || target.Retired || target.Hp <= 0 || target.DamageBlocked || fighter.MapKey != target.MapKey ||
            operationId == Guid.Empty || requestedDamage < 0 || target.Contributions.Count >= 32 && !target.Contributions.ContainsKey(fighter)) return 0;
        int damage = Math.Min(requestedDamage, target.Hp);
        target.Hp -= damage;
        if (damage > 0) target.Contributions[fighter] = target.Contributions.GetValueOrDefault(fighter) + damage;
        if (target.Hp > 0) return damage;
        target.DeathTick = tick;
        var contributors = target.Contributions.Select(p => new CombatContribution(p.Key, p.Value,
            AbilityRules.ExperienceWithHolySymbol(p.Value == target.Rule.MaxHp || (long)p.Value * 100 > (long)target.Rule.MaxHp * 60
                ? target.Rule.Exp : Math.Max(1, target.Rule.Exp / 4), p.Key.Abilities))).ToArray();
        target.Kill = new(Guid.NewGuid(), operationId, target, fighter, contributors);
        return damage;
    }
    // NX timing/weapon data is absent. These are explicit test policies in the
    // combat pack; the weapon placeholder is replaced by P06 equipment state.
    public static void Attack(CombatFighter fighter, IReadOnlyList<CombatMob> neighboringMobs, long tick, CombatPolicy policy)
    {
        if(fighter.AbilityReflection is{} reflection)
        {
            var reflectedMob=neighboringMobs.FirstOrDefault(m=>m.Handle==reflection.Source && m.MapKey==fighter.MapKey);
            if(reflectedMob is not null)ApplyAbilityDamage(fighter,reflectedMob,reflection.Damage,reflection.OperationId,tick,true);
            fighter.AbilityReflection=null;
        }
        if (fighter.Attack is not { } intent) return;
        fighter.Attack = null;
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (intent.Target.Slot == 0) { Swing(fighter, intent, tick, now, policy); return; }
        var target = neighboringMobs.FirstOrDefault(m => m.MapKey == fighter.MapKey && m.Handle == intent.Target);
        string? error = !fighter.Active ? "Inactive" : fighter.Dead ? "Dead" : fighter.AssetPending ? "AssetBusy" :
            fighter.Abilities.Buffs.Any(b => b.DarkSight && b.ExpiresAt > now) ? "DarkSight" :
            tick < fighter.NextAttackTick ? "Cooldown" :
            !SupportsBasicAttackKind(intent.Kind, fighter.Inventory) ? "WeaponRequired" :
            target is null ? "StaleTarget" :
            target.Hp == 0 || target.Retired ? "TargetDead" :
            target.DamageBlocked ? "BossProtected" :
            target.Contributions.Count >= 32 && !target.Contributions.ContainsKey(fighter) ? "ContributorCapacity" :
            Math.Abs((long)target.X - fighter.X) > (intent.Kind == 0 ? policy.MeleeRange : policy.RangedRange) ||
            Math.Abs((long)target.Y - fighter.Y) > policy.VerticalRange || (target.X - fighter.X) * intent.Direction < -12 ? "OutOfRange" : null;
        if (error is not null)
        {
            fighter.CompleteAttack(intent, new(intent.AttackId, intent.Target, false, error, 0, target?.Hp ?? 0, tick, intent.Kind, intent.Direction)); return;
        }
        StartCooldown(fighter, tick, now, policy);
        var weapon = intent.Kind == 1 ? BasicWeapon.Bow : fighter.EquippedWeapon == BasicWeapon.Sword ? BasicWeapon.Sword : BasicWeapon.BareHands;
        var abilityWeapon = fighter.Inventory is null ? AbilityWeapon.None : AbilityCombatRules.Weapon(fighter.Inventory);
        var charge=AbilityElementRules.Charge(fighter.Abilities,abilityWeapon,now);
        var combo=AbilityRules.ComboWeapon(abilityWeapon)?AbilityRules.LiveCombo(fighter.Abilities,now):null;
        // 기존 P05 basicWeapon에는 둔기/양손검 구분이 없다. 유효 차지 무기는 장비 공격력을 사용한다.
        if(intent.Kind==0&&(charge is not null||combo is not null))weapon=BasicWeapon.Sword;
        // Inventory가 없는 값은 P05 계산 corpus의 이전 fixture다. 운영 입장은 P06 asset snapshot을 반드시 설치한다.
        int weaponAttack = weapon == BasicWeapon.BareHands ? 0 : fighter.Inventory is null ? policy.TrainingBowAttack : Math.Min(32767, fighter.EquipmentBonuses.WeaponAttack);
        target!.ExpireDebuffs(now);
        var targetRule = target.EffectiveRule with { PhysicalDefense = target.EffectiveRule.PhysicalDefense * (100 - target.DefenseReduction) / 100 };
        int mastery = AbilityCombatRules.LearnedMastery(fighter.Stats.Job, abilityWeapon, fighter.Abilities);
        var roll = CombatRules.Resolve(fighter.Stats, targetRule, weapon,
            weaponAttack, 0, fighter.Random.Next(10_000_000), fighter.Random.Next(10_000_000), fighter.Random.Next(10_000_000), mastery > 0 ? mastery : null,
            100-AbilityRules.AilmentAmount(fighter.Abilities,PlayerAilmentKind.Darkness,now));
        int damage = roll.Damage;
        int critical = AbilityCombatRules.LearnedCritical(fighter.Stats.Job, abilityWeapon, fighter.Abilities);
        // 치명타 roll은 기존 RNG 순서를 유지한다. 빗나간 공격은 치명타로 표시하지 않는다.
        bool criticalHit = critical > 0 && fighter.Random.Next(100) < Math.Min(50, critical * 2);
        if (criticalHit) damage = (int)Math.Min(int.MaxValue, (long)damage * 150 / 100);
        criticalHit &= !roll.Miss;
        if(charge is not null)damage=AbilityElementRules.Apply(damage,targetRule,AbilityElementRules.ChargeElement(charge.SkillId),charge.Level);
        if(intent.Kind==1)damage=AbilityCombatRules.MortalBlowDamage(damage,target.Hp,targetRule,fighter.Stats.Job,abilityWeapon,fighter.Abilities,fighter.Random.Next);
        if(intent.Kind==0&&combo is not null)damage=(int)Math.Min(int.MaxValue,(long)damage*(100+combo.ComboCount*5)/100);
        damage = Math.Min(damage, target.Hp); target.Hp -= damage;
        if(intent.Kind==0)QueueCombo(fighter,intent.AttackId,0,[new(target.Handle.Slot,target.Handle.Generation)],damage,now);
        if(damage>0)QueueAbilityDrop(fighter,intent.AttackId,0,[new(new(target.Handle.Slot,target.Handle.Generation),damage,target.X,target.Y)],now);
        if(damage>0)ApplyChargeFreeze(target,charge,now);
        if (damage > 0)
        {
            if (target.Contributions.TryGetValue(fighter, out int previous)) target.Contributions[fighter] = previous + damage;
            else if (target.Contributions.Count < 32) target.Contributions.Add(fighter, damage);
        }
        fighter.CompleteAttack(intent, new(intent.AttackId, intent.Target, true, "Accepted", damage, target.Hp, tick, intent.Kind, intent.Direction, criticalHit, roll.Miss));
        fighter.Effects.Add(new(intent.AttackId, fighter.Handle, ActorEffectKinds.BasicAttack, intent.Kind, intent.Direction, 0, 0,
            [new(target.Handle, roll.Miss ? [] : [damage], criticalHit ? 1 : 0, roll.Miss)], tick));
        if (target.Hp != 0) return;
        target.DeathTick = tick;
        // Valhalla pools.go grants full Exp above 60% damage, otherwise 25%
        // (at least one). Party/buff bonuses belong to their later stages.
        var contributors = target.Contributions
            .Select(p => new CombatContribution(p.Key, p.Value, p.Value == target.Rule.MaxHp || (long)p.Value * 100 > (long)target.Rule.MaxHp * 60
                ? AbilityRules.ExperienceWithHolySymbol(target.Rule.Exp, p.Key.Abilities)
                : AbilityRules.ExperienceWithHolySymbol(Math.Max(1, target.Rule.Exp / 4), p.Key.Abilities))).ToArray();
        target.Kill = new(Guid.NewGuid(), intent.AttackId, target, fighter, contributors);
    }

    // 대상 없는 헛스윙이다. 피해·기여도·combo를 만들지 않고 간격 검사 후 표현 효과만 남긴다.
    // 기본 공격 쿨다운(NextAttackTick)과 무기별 간격(LastSwingTick)을 모두 통과해야 한다.
    private static void Swing(CombatFighter fighter, BasicAttackIntent intent, long tick, long now, CombatPolicy policy)
    {
        var weapon = fighter.Inventory is null ? AbilityWeapon.None : AbilityCombatRules.Weapon(fighter.Inventory);
        string? error = !fighter.Active ? "Inactive" : fighter.Dead ? "Dead" : fighter.AssetPending ? "AssetBusy" :
            fighter.Abilities.Buffs.Any(b => b.DarkSight && b.ExpiresAt > now) ? "DarkSight" :
            !SupportsBasicAttackKind(intent.Kind, fighter.Inventory) ? "WeaponRequired" :
            tick < fighter.NextAttackTick || tick - fighter.LastSwingTick < SwingIntervalRules.Ticks(weapon) ? "TooFast" : null;
        if (error is not null)
        {
            fighter.CompleteAttack(intent, new(intent.AttackId, intent.Target, false, error, 0, 0, tick, intent.Kind, intent.Direction)); return;
        }
        StartCooldown(fighter, tick, now, policy);
        fighter.CompleteAttack(intent, new(intent.AttackId, intent.Target, true, "Swing", 0, 0, tick, intent.Kind, intent.Direction));
        fighter.Effects.Add(new(intent.AttackId, fighter.Handle, ActorEffectKinds.BasicAttack, intent.Kind, intent.Direction, 0, 0, [], tick));
    }
    private static void StartCooldown(CombatFighter fighter, long tick, long now, CombatPolicy policy)
    {
        int booster = fighter.Abilities.Buffs.Where(b => b.ExpiresAt > now).Select(b => b.Booster).DefaultIfEmpty().Max();
        fighter.NextAttackTick = tick + Math.Max(1, policy.AttackCooldownTicks - Math.Clamp(booster, 0, policy.AttackCooldownTicks - 1));
        fighter.LastSwingTick = tick; fighter.LastActiveAt = now;
    }

    public static void StepMob(CombatMob mob, IReadOnlyList<CombatFighter> neighboringFighters, long tick)
    {
        if (mob.Hp == 0 || mob.Retired) return;
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        mob.ExpireDebuffs(now);
        var target = neighboringFighters.Where(p => p.Active && p.MapKey == mob.MapKey && !p.Dead && !p.AssetPending &&
            !p.Abilities.Buffs.Any(b => b.DarkSight && b.ExpiresAt > now) && Math.Abs((long)p.Y - mob.Y) <= 64)
            .OrderBy(p => Math.Abs((long)p.X - mob.X)).ThenBy(p => p.Handle.Slot).FirstOrDefault();
        var puppet=mob.Puppet is{} lure&&lure.ExpiresAt>now&&!mob.Rule.IsBoss?lure:null;
        int? targetX=puppet?.X??target?.X;
        if (targetX is{} x && Math.Abs((long)x - mob.X) > 24) mob.Direction = Math.Sign(x - mob.X);
        if (!mob.Immobilized) StepWalk(mob);
        else mob.Position = mob.Position with { Vx = 0, Action = "hit" };
        if(puppet is not null)
        {
            if(!mob.Sealed&&!mob.Immobilized&&tick>=mob.NextPuppetContact&&Math.Abs((long)puppet.X-mob.X)<=30&&Math.Abs((long)puppet.Y-mob.Y)<=48)
            {
                mob.NextPuppetContact=tick+mob.Rule.ContactCooldownTicks;
                if(mob.BlindPercent==0||mob.Random.Next(100)>=mob.BlindPercent)
                    mob.PuppetContacts.Add(new(puppet.InstanceId,(int)Math.Clamp((long)Math.Max(mob.EffectiveRule.MagicAttack,mob.EffectiveRule.PhysicalAttack)*(100-mob.AttackReduction)/100,1,int.MaxValue)));
            }
            return;
        }
        foreach (var fighter in neighboringFighters)
        {
            if (!fighter.Active || fighter.MapKey != mob.MapKey || fighter.Dead || fighter.AssetPending ||
                fighter.Abilities.Buffs.Any(b => b.DarkSight && b.ExpiresAt > now) || mob.Sealed || mob.Immobilized || tick < fighter.NextContactTick ||
                Math.Abs((long)fighter.X - mob.X) > 30 || Math.Abs((long)fighter.Y - mob.Y) > 48) continue;
            if(mob.BlindPercent>0&&mob.Random.Next(100)<mob.BlindPercent)
            {fighter.NextContactTick=tick+mob.Rule.ContactCooldownTicks;continue;}
            bool magic=mob.EffectiveRule.MagicAttack>0;
            int damage = (int)Math.Clamp((long)(magic?mob.EffectiveRule.MagicAttack:mob.EffectiveRule.PhysicalAttack) * (100 - mob.AttackReduction) / 100 -
                (magic?fighter.EquipmentBonuses.MagicDefense/2:fighter.Stats.Strength/8+fighter.EquipmentBonuses.PhysicalDefense/2), 1, int.MaxValue);
            damage=AbilityElementRules.ResistMagicContact(damage,magic,mob.Rule.AttackElement,fighter.Stats.Job,fighter.Abilities);
            var buffs = fighter.Abilities.Buffs.Where(b => b.ExpiresAt > now).ToArray();
            var ailments=(mob.Doomed?[]:mob.Rule.AilmentSkills??[]).Where(rule=>mob.Random.Next(100)<rule.Probability).ToArray();
            if(buffs.Any(b=>b.MesoGuardPercent>0 && b.MesosPerAbsorbedHp>0)||ailments.Length>0)
            {
                // 피해와 mesos를 서로 다른 저장으로 확정하면 퇴장/재시도에서
                // 무료 흡수 또는 중복 비용이 생긴다. SQL 확정까지 자산을 잠근다.
                fighter.AbilityContact=new(Guid.NewGuid(),mob.Handle,damage,tick,ailments,magic);
                fighter.AssetPending=true;
                fighter.NextContactTick=tick+mob.Rule.ContactCooldownTicks;
                continue;
            }
            var guarded = AbilityCombatRules.Guard(new(fighter.Stats.Hp, fighter.Stats.Mp), damage,
                buffs.Select(v => v.MagicGuardPercent).DefaultIfEmpty().Max(),
                buffs.Select(v => v.InvinciblePercent).DefaultIfEmpty().Max(),
                magic?0:buffs.Select(v => v.PowerGuardPercent).DefaultIfEmpty().Max());
            if (guarded.ReflectedDamage > 0) ApplyAbilityDamage(fighter, mob, guarded.ReflectedDamage, Guid.NewGuid(), tick);
            fighter.Stats = fighter.Stats with { Hp = guarded.Vitals.Hp, Mp = guarded.Vitals.Mp };
            damage = guarded.HpDamage;
            if (fighter.Stats.Hp == 0) fighter.DeathId ??= Guid.NewGuid();
            fighter.NextContactTick = tick + mob.Rule.ContactCooldownTicks;
            fighter.Contacts.Add(new(mob.Handle, damage, fighter.Stats.Hp, tick));
            if (mob.Hp == 0) break;
        }
    }

    private static void StepWalk(CombatMob mob)
    {
        var state = PhysicsEngine.StepTick(mob.World, mob.Position, new());
        var ground = mob.World.Footholds.FirstOrDefault(f => f.Id == state.FootholdId);
        if (ground is null) { mob.Position = state; return; }
        int speed = mob.EffectiveRule.WalkSpeed * (100 - mob.SlowPercent) / 100;
        int nextX = state.X + mob.Direction * speed * PhysicsEngine.UnitsPerPixel / 20;
        if (nextX < PhysicsEngine.ToFixed(ground.X1) || nextX > PhysicsEngine.ToFixed(ground.X2))
        {
            var adjacent = mob.World.Footholds.FirstOrDefault(f => (f.Id == ground.Previous || f.Id == ground.Next) &&
                nextX >= PhysicsEngine.ToFixed(f.X1) && nextX <= PhysicsEngine.ToFixed(f.X2));
            if (adjacent is null) { mob.Direction = -mob.Direction; mob.Position = state; return; }
            ground = adjacent;
        }
        int nextY = checked(PhysicsEngine.ToFixed(ground.Y1) + (int)((long)(nextX - PhysicsEngine.ToFixed(ground.X1)) * (ground.Y2 - ground.Y1) / (ground.X2 - ground.X1)));
        var bounds = mob.World.Bounds;
        if (nextX < PhysicsEngine.ToFixed(bounds.X + mob.World.HalfWidth) || nextX > PhysicsEngine.ToFixed(bounds.X + bounds.Width - mob.World.HalfWidth))
        { mob.Direction = -mob.Direction; mob.Position = state; return; }
        mob.Position = state with { X = nextX, Y = nextY, Vx = mob.Direction * speed * PhysicsEngine.UnitsPerPixel, FootholdId = ground.Id, Action = "walk" };
    }

    public static bool CommitReward(CombatMob mob, long tick, Guid expectedRewardId)
    {
        if (mob.Kill?.RewardId != expectedRewardId) return false;
        if (mob.KillResolved) return mob.RewardCommitted;
        if (mob.Hp != 0 || mob.Kill is null) throw new InvalidOperationException("살아 있는 몹의 보상을 확정할 수 없다.");
        mob.RewardCommitted = true; mob.KillResolved = true;
        mob.RespawnAtTick = Math.Max(tick, mob.DeathTick) + mob.Rule.RespawnTicks;
        UnlockParticipants(mob.Kill); return true;
    }

    // Invoke at 0, after the complete B/C barrier. Earlier damagers may already
    // be far outside this mob's current 3×3 footprint; B must neither inspect
    // their live state nor freeze it. Reserve all participants together here.
    public static RewardReservation ReserveReward(CombatMob mob, Func<CombatFighter, bool> eligible)
    {
        if (mob.Kill is not { } kill || mob.KillResolved) return RewardReservation.Empty;
        if (mob.ReservedRewardId == kill.RewardId) return RewardReservation.AlreadyReserved;
        var selected = kill.Contributors.Where(c => eligible(c.Fighter)).ToArray();
        if (selected.Length == 0) return RewardReservation.Empty;
        if (selected.All(c => c.Fighter.AssetPending && c.Fighter.AssetOperationId == kill.RewardId)) return RewardReservation.AlreadyReserved;
        if (selected.Any(c => c.Fighter.AssetPending)) return RewardReservation.Busy;
        foreach (var contribution in selected) { contribution.Fighter.AssetPending = true; contribution.Fighter.AssetOperationId = kill.RewardId; }
        mob.Kill = kill with { Contributors = selected };
        mob.ReservedRewardId = kill.RewardId;
        return RewardReservation.Reserved;
    }

    public static bool DiscardReward(CombatMob mob, long tick, Guid expectedRewardId)
    {
        if (mob.Kill?.RewardId != expectedRewardId) return false;
        if (mob.KillResolved) return true;
        mob.KillResolved = true; mob.RewardCommitted = false;
        mob.RespawnAtTick = Math.Max(tick, mob.DeathTick) + mob.Rule.RespawnTicks;
        UnlockParticipants(mob.Kill); return true;
    }

    private static void UnlockParticipants(CombatKill kill)
    {
        foreach (var contributor in kill.Contributors)
            if (contributor.Fighter.AssetOperationId == kill.RewardId)
            { contributor.Fighter.AssetOperationId = null; contributor.Fighter.AssetPending = false; }
    }

    public static void Respawn(CombatMob mob, ActorHandle newHandle)
    {
        if (!mob.KillResolved || !mob.Retired || newHandle == mob.Handle) throw new InvalidOperationException("재생성에는 해결된 처치와 새 handle이 필요하다.");
        mob.Handle = newHandle; mob.Hp = mob.Rule.MaxHp; mob.Mp=mob.Rule.MaxMp; mob.Position = PhysicsEngine.CreateState(mob.World, mob.SpawnX, mob.SpawnY);
        mob.Debuffs.Clear();
        mob.Puppet=null;mob.PuppetContacts.Clear();mob.NextPuppetContact=0;
        mob.Kill = null; mob.Contributions.Clear(); mob.Retired = false; mob.RewardCommitted = false; mob.KillResolved = false; mob.ReservedRewardId = null; mob.RespawnAtTick = long.MaxValue;
    }
}
