using System.Text.Json;

namespace SirupSaga.Content;

public sealed record CombatStats(int Level, int Job, long Exp, int Hp, int Mp, int MaxHp, int MaxMp,
    int Ap, int Sp, int Strength, int Dexterity, int Intelligence, int Luck);
public sealed record MobCombatRule(int MobId, string Name, int Level, int MaxHp, int Exp, int PhysicalAttack, int PhysicalDefense, int Avoidability = 0,
    int WalkSpeed = 35, int ContactCooldownTicks = 20, int RespawnTicks = 100, int MagicDefense = 0,MobAilmentRule[]? AilmentSkills = null,int MaxMp=0,
    MobElementResistance[]? ElementResistances=null,bool IsBoss=false,int MagicAttack=0,AbilityElement AttackElement=AbilityElement.None);
public sealed record CombatPolicy(int MeleeRange, int RangedRange, int VerticalRange, int AttackCooldownTicks, int TrainingBowAttack, int DropOwnerMs, int DropExpiryMs);
public sealed record MobDropRule(bool IsMesos, int ItemId, int Min, int Max, int QuestId, int Chance);
public sealed record CombatDropSelection(bool IsMesos, int ItemId, int Quantity);
public enum BasicWeapon { BareHands, Sword, Bow }
public readonly record struct BasicDamageRoll(int Damage, bool Miss);

/// <summary>
/// 기본 공격·헛스윙의 무기 계열별 최소 간격이다. 원본 무기 공격 속도 데이터가 없어
/// CL03에서 자체 결정한 provisional 값이며 50ms tick의 배수로 둔다.
/// content/rules/combat.json에 넣으면 content hash와 후속 candidate pack을 모두 다시
/// 만들어야 하므로 이 규칙 코드에 고정한다. 원본 근거가 생기면 rule pack으로 옮긴다.
/// </summary>
public static class SwingIntervalRules
{
    public static int Milliseconds(AbilityWeapon weapon) => weapon switch
    {
        AbilityWeapon.None => 600,
        AbilityWeapon.Sword or AbilityWeapon.Axe or AbilityWeapon.Blunt => 600,
        AbilityWeapon.Dagger or AbilityWeapon.Claw => 500,
        AbilityWeapon.Wand or AbilityWeapon.Staff => 650,
        AbilityWeapon.TwoHandSword or AbilityWeapon.TwoHandAxe or AbilityWeapon.TwoHandBlunt => 750,
        AbilityWeapon.Spear or AbilityWeapon.Polearm => 750,
        AbilityWeapon.Bow => 600,
        AbilityWeapon.Crossbow => 650,
        _ => throw new ArgumentOutOfRangeException(nameof(weapon))
    };
    public static int Ticks(AbilityWeapon weapon) => Milliseconds(weapon) / 50;
}

/// <summary>
/// 로컬 Valhalla의 ExpTable/levelUp/basic damage/drop 규칙을 새 권위 계산에 사용한다.
/// 원본 공식 v28 데이터의 동일성을 보증하지 않는다. NX 의존 수치는 pack의 근거를 따른다.
/// </summary>
public sealed class CombatRules
{
    private readonly long[] _expToNext;
    private readonly Dictionary<int, MobCombatRule> _mobs;
    private readonly Dictionary<int, MobDropRule[]> _drops;
    public string Version { get; }
    public CombatPolicy Policy { get; }
    public int MaximumLevel => 200;

    private CombatRules(string version, long[] expToNext, Dictionary<int, MobCombatRule> mobs, Dictionary<int, MobDropRule[]> drops, CombatPolicy policy)
    { Version = version; _expToNext = expToNext; _mobs = mobs; _drops = drops; Policy = policy; }

    public static CombatRules Load(string path)
    {
        using var document = JsonDocument.Parse(File.ReadAllBytes(path));
        var root = document.RootElement;
        if (root.GetProperty("schemaVersion").GetInt32() != 1) throw new InvalidDataException("지원하지 않는 전투 rule schema다.");
        var levels = root.GetProperty("growth").GetProperty("expToNext").EnumerateArray().Select(v => v.GetInt64()).ToArray();
        if (levels.Length != 199 || levels.Any(v => v <= 0 || v > int.MaxValue)) throw new InvalidDataException("전직 경험치 범위가 잘못되었다.");
        var test = root.GetProperty("testPolicy");
        var policy = new CombatPolicy(test.GetProperty("meleeRangePixels").GetInt32(), test.GetProperty("rangedRangePixels").GetInt32(),
            test.GetProperty("verticalRangePixels").GetInt32(), test.GetProperty("attackCooldownMilliseconds").GetInt32() / 50,
            test.GetProperty("trainingBowAttack").GetInt32(), test.GetProperty("dropOwnerMilliseconds").GetInt32(), test.GetProperty("dropExpiryMilliseconds").GetInt32());
        if (policy.MeleeRange is < 1 or > 200 || policy.RangedRange is < 1 or > 200 || policy.VerticalRange is < 1 or > 200 ||
            policy.AttackCooldownTicks is < 1 or > 200 || policy.TrainingBowAttack is < 1 or > 999 || policy.DropOwnerMs < 1000 || policy.DropExpiryMs < policy.DropOwnerMs || policy.DropExpiryMs > 600_000 ||
            test.GetProperty("attackCooldownMilliseconds").GetInt32() % 50 != 0 ||
            test.GetProperty("contactDamageFormula").GetString() != "max(1,physicalAttack-floor(STR/8))")
            throw new InvalidDataException("3×3 footprint 또는 지원 범위를 벗어나는 전투 정책이다.");
        var mobs = new Dictionary<int, MobCombatRule>();
        foreach (var mob in root.GetProperty("mobs").EnumerateArray())
        {
            var provisional = mob.GetProperty("provisional");
            var value = new MobCombatRule(mob.GetProperty("mobId").GetInt32(), mob.GetProperty("name").GetString()!,
                mob.GetProperty("level").GetInt32(), mob.GetProperty("maxHp").GetInt32(), mob.GetProperty("exp").GetInt32(),
                mob.GetProperty("physicalAttack").GetInt32(), mob.GetProperty("physicalDefense").GetInt32(),
                mob.TryGetProperty("avoidability", out var avoidability) ? avoidability.GetInt32() : 0,
                provisional.GetProperty("walkPixelsPerSecond").GetInt32(), provisional.GetProperty("contactCooldownMilliseconds").GetInt32() / 50,
                provisional.GetProperty("respawnMilliseconds").GetInt32() / 50,
                // NX 값이 없는 기존 임시 몬스터는 마법 방어0으로 재구성한다.
                mob.TryGetProperty("magicDefense", out var magicDefense) ? magicDefense.GetInt32() : 0,
                mob.TryGetProperty("ailmentSkills",out var ailmentSkills)?ailmentSkills.Deserialize<MobAilmentRule[]>(ContentCatalog.JsonOptions):null,
                // 원본 NX MaxMP가 없으면 Q03 기본0이다. 검증fixture의MP를운영몹에복사하지않는다.
                mob.TryGetProperty("maxMp",out var maxMp)?maxMp.GetInt32():0,
                mob.TryGetProperty("elementResistances",out var elements)?elements.Deserialize<MobElementResistance[]>(ContentCatalog.JsonOptions):null,
                mob.TryGetProperty("isBoss",out var isBoss)&&isBoss.GetBoolean(),
                mob.TryGetProperty("magicAttack",out var magicAttack)?magicAttack.GetInt32():0,
                mob.TryGetProperty("attackElement",out var attackElement)?(AbilityElement)attackElement.GetInt32():AbilityElement.None);
            AbilityRules.ValidateMobAilments(value.AilmentSkills??[]);
            var resistances=value.ElementResistances??[];
            if(resistances.Length>5||resistances.Select(v=>v.Element).Distinct().Count()!=resistances.Length||
                resistances.Any(v=>v.Element is<AbilityElement.Fire or>AbilityElement.Holy||v.ReductionPercent is<-50 or>100))
                throw new InvalidDataException("몬스터 속성 저항이 중복되거나 범위를 벗어났다.");
            if (value.MobId <= 0 || value.Level is < 1 or > 200 || value.MaxHp <= 0 || value.Exp < 0 || value.PhysicalAttack < 0 || value.PhysicalDefense < 0 || value.Avoidability < 0 ||
                value.MaxMp<0 || value.MagicAttack<0 || value.AttackElement is<AbilityElement.None or>AbilityElement.Holy || value.MagicDefense is < 0 or > 32767 || value.WalkSpeed is < 0 or > 150 || value.ContactCooldownTicks is < 1 or > 200 || value.RespawnTicks is < 1 or > 12_000 ||
                provisional.GetProperty("contactCooldownMilliseconds").GetInt32() % 50 != 0 || provisional.GetProperty("respawnMilliseconds").GetInt32() % 50 != 0 || !mobs.TryAdd(value.MobId, value))
                throw new InvalidDataException("몹 수치 또는 ID가 잘못되었다.");
        }
        var drops = new Dictionary<int, MobDropRule[]>();
        foreach (var entries in root.GetProperty("drops").GetProperty("mobs").EnumerateArray())
        {
            int id = entries.GetProperty("mobId").GetInt32();
            var values = entries.GetProperty("entries").Deserialize<MobDropRule[]>(ContentCatalog.JsonOptions)!;
            if (values.Length > 128 || values.Any(d => d.Min < 0 || d.Max < d.Min || d.Max > 1_000_000_000 || d.QuestId < 0 || d.Chance is < 0 or > 1_000_000 ||
                d.IsMesos && d.ItemId != 0 || !d.IsMesos && d.ItemId <= 0) || !drops.TryAdd(id, values))
                throw new InvalidDataException("드롭 수치 또는 ID가 잘못되었다.");
        }
        return new(root.GetProperty("ruleVersion").GetString()!, levels, mobs, drops, policy);
    }

    public MobCombatRule Mob(int mobId) => _mobs.TryGetValue(mobId, out var mob) ? mob : throw new InvalidDataException("전투 수치가 없는 몹이다.");
    public MobDropRule[] Drops(int mobId) => _drops.TryGetValue(mobId, out var drops) ? [.. drops] : [];
    public long ExpToNext(int level) => level is >= 1 and < 200 ? _expToNext[level - 1] : 0;

    public CombatStats ApplyDeath(CombatStats state, bool hasSafetyCharm = false)
    {
        Validate(state);
        if (state.Hp != 0) throw new ArgumentException("사망하지 않은 캐릭터의 경험치를 줄일 수 없다.", nameof(state));
        if (state.Level < 10 || hasSafetyCharm || state.Exp == 0) return state;
        int percent = Math.Max(5, 10 - state.Luck / 10);
        long loss = Math.Max(1, state.Exp / 100 * percent);
        return state with { Exp = Math.Max(0, state.Exp - loss) };
    }

    // pools.go의 kill 경로다. 권위 RNG를 최초 reward 예약 때 한 번만 호출하고
    // 반환값을 immutable operation payload에 보관해 재시도 시 다시 굴리지 않는다.
    public CombatDropSelection[] RollDrops(int mobId, Func<int, int> nextInt, double dropRate = 1, Func<int, bool>? allowsQuestDrop = null)
    {
        var selected = new List<CombatDropSelection>();
        int mesos = 0;
        foreach (var drop in Drops(mobId))
        {
            if (drop.IsMesos) { mesos = Inclusive(drop.Min, drop.Max); continue; }
            if (drop.QuestId != 0 && !(allowsQuestDrop?.Invoke(drop.QuestId) ?? false)) continue;
            if (!RollDrop(drop.Chance, dropRate, Bounded(1_000_000))) continue;
            int quantity = drop.Max == 1 ? 1 : Math.Clamp(Inclusive(drop.Min, drop.Max), 1, 32767);
            selected.Add(new(false, drop.ItemId, quantity));
        }
        if (mesos > 0) selected.Add(new(true, 0, mesos));
        return selected.ToArray();
        int Inclusive(int minimum, int maximum) => minimum + Bounded(maximum - minimum + 1);
        int Bounded(int bound)
        {
            int value = nextInt(bound);
            if (value < 0 || value >= bound) throw new InvalidDataException("서버 드롭 RNG가 범위를 벗어났다.");
            return value;
        }
    }

    // RNG의 입력은 서버가 정한다. operation의 결과와 함께 저장하여 재실행 시 같은 결과를 사용한다.
    public CombatStats AddExperience(CombatStats before, long amount, Func<int> nextVariance)
    {
        Validate(before);
        if (amount < 0 || before.Exp > long.MaxValue - amount) throw new ArgumentOutOfRangeException(nameof(amount));
        var result = before with { Exp = before.Exp + amount };
        while (result.Level < MaximumLevel && result.Exp >= ExpToNext(result.Level))
        {
            int variance = nextVariance();
            if (variance is < 1 or > 3) throw new InvalidDataException("성장 RNG의 범위는1~3이다.");
            int family = result.Job / 100;
            (int hp, int mp) = family switch { 0 => (12, 10), 1 => (24, 4), 2 => (10, 22), 3 or 4 => (20, 14), _ => (16, 12) };
            // 원본 int16 overflow 대신 MaxHpValue/MaxMpValue의 정상 범위로 제한한다.
            int maxHp = Math.Min(32767, result.MaxHp + hp + variance), maxMp = Math.Min(32767, result.MaxMp + mp + variance);
            result = result with { Exp = result.Exp - ExpToNext(result.Level), Level = result.Level + 1,
                MaxHp = maxHp, MaxMp = maxMp, Hp = maxHp, Mp = maxMp,
                Ap = checked(result.Ap + 5), Sp = checked(result.Sp + (result.Level < 10 ? 1 : 3)) };
        }
        return result;
    }

    public static int Damage(CombatStats attacker, MobCombatRule target, BasicWeapon weapon, int weaponAttack,
        int mastery, int accuracyRoll, int damageRoll, int defenseRoll, int? masteryPercent = null,int accuracyPercent=100) =>
        Resolve(attacker, target, weapon, weaponAttack, mastery, accuracyRoll, damageRoll, defenseRoll, masteryPercent, accuracyPercent).Damage;

    // 명중 실패와 방어로 0이 된 피해를 구분한다. 같은 roll을 받으므로 Damage와 결과가 같다.
    public static BasicDamageRoll Resolve(CombatStats attacker, MobCombatRule target, BasicWeapon weapon, int weaponAttack,
        int mastery, int accuracyRoll, int damageRoll, int defenseRoll, int? masteryPercent = null,int accuracyPercent=100)
    {
        Validate(attacker);
        if (weaponAttack is < 0 or > 32767 || mastery is < 0 or > 20 || !Enum.IsDefined(weapon) ||
            accuracyRoll is < 0 or >= 10_000_000 || damageRoll is < 0 or >= 10_000_000 || defenseRoll is < 0 or >= 10_000_000 || masteryPercent is < 0 or > 100 || accuracyPercent is <0 or >100)
            throw new ArgumentOutOfRangeException(nameof(weaponAttack));
        double targetAccuracy = attacker.Dexterity * 100.0 / (Math.Max(0, target.Level - attacker.Level) * 10.0 + 255.0);
        targetAccuracy*=accuracyPercent/100.0;
        if (targetAccuracy * (0.7 + 0.6 * accuracyRoll / 10_000_000.0) < target.Avoidability) return new(0, true);
        double minimum, maximum, str = attacker.Strength, dex = attacker.Dexterity;
        double modifier = masteryPercent is { } percent ? percent * 0.009 : (mastery * 5.0 + 10.0) * 0.009;
        if (weapon == BasicWeapon.BareHands)
        {
            double attack = Math.Min(31, Math.Floor((2.0 * attacker.Level + 31.0) / 3.0));
            double jobModifier = attacker.Job is >= 500 and < 600 ? 4.2 : 3.0;
            minimum = (str * jobModifier * 0.1 * 0.9 + dex) * attack / 100.0;
            maximum = (str * jobModifier + dex) * attack / 100.0;
        }
        else
        {
            minimum = weapon == BasicWeapon.Sword ? (str * modifier * 4.0 + dex) * weaponAttack / 100.0 : (dex * modifier * 3.4 + str) * weaponAttack / 100.0;
            maximum = weapon == BasicWeapon.Sword ? (str * 4.0 + dex) * weaponAttack / 100.0 : (dex * 3.4 + str) * weaponAttack / 100.0;
            double penalty = Math.Max(0, 100 - Math.Max(0, target.Level - attacker.Level)) / 100.0;
            minimum *= penalty; maximum *= penalty;
        }
        double reduction = target.PhysicalDefense * (0.5 + 0.1 * defenseRoll / 10_000_000.0);
        minimum = Math.Max(0, minimum - reduction); maximum = Math.Max(minimum, maximum - reduction);
        return new(checked((int)Math.Floor(minimum + (maximum - minimum) * damageRoll / 10_000_000.0)), false);
    }

    public static bool RollDrop(int chance, double rate, int roll)
    {
        if (chance is < 0 or > 1_000_000 || !double.IsFinite(rate) || rate is < 0 or > 100 || roll is < 0 or >= 1_000_000)
            throw new ArgumentOutOfRangeException(nameof(chance));
        long scaled = (long)Math.Round(chance * rate, MidpointRounding.AwayFromZero);
        return scaled >= 1_000_000 || roll < scaled;
    }

    private static void Validate(CombatStats state)
    {
        if (state.Level is < 1 or > 200 || state.Job < 0 || state.Exp < 0 || state.MaxHp is < 1 or > 32767 || state.MaxMp is < 0 or > 32767 ||
            state.Hp < 0 || state.Hp > state.MaxHp || state.Mp < 0 || state.Mp > state.MaxMp || state.Ap < 0 || state.Sp < 0 ||
            state.Strength is < 1 or > 32767 || state.Dexterity is < 1 or > 32767 || state.Intelligence is < 1 or > 32767 || state.Luck is < 1 or > 32767)
            throw new ArgumentOutOfRangeException(nameof(state));
    }
}
