using System.Text.Json;
using System.Diagnostics.CodeAnalysis;

namespace SirupSaga.Content;

public sealed partial class AbilityRules
{
    private readonly Dictionary<int, AbilityDefinition> definitions;
    private readonly IReadOnlyDictionary<int, int[]> lineage;
    private readonly ItemRules items;
    public string Version { get; }
    public IReadOnlyCollection<AbilityDefinition> Definitions => definitions.Values;

    public AbilityRules(string version, ItemRules itemRules, AbilityDefinition[] skills,
        IReadOnlyDictionary<int, int[]> jobLineage)
    {
        Version = version; items = itemRules; lineage = jobLineage;
        Require(skills.Length is > 0 and <= 20_000 && skills.Select(v => v.SkillId).Distinct().Count() == skills.Length, "duplicate_ability");
        foreach (var skill in skills)
        {
            Require(skill.SkillId > 0 && skill.Name.Length is > 0 and <= 128 && lineage.ContainsKey(skill.JobId) &&
                Enum.IsDefined(skill.Effect) && Enum.IsDefined(skill.Scope) && skill.MaximumLevel is >= 0 and <= 255 &&
                skill.Levels.Length == skill.MaximumLevel && skill.Prerequisites.Length <= 16 &&
                skill.Prerequisites.Select(v => v.SkillId).Distinct().Count() == skill.Prerequisites.Length &&
                skill.Prerequisites.All(v => v.SkillId != skill.SkillId && v.SkillId > 0 && v.Level is >= 1 and <= 255) &&
                skill.EvidenceStatus is "verified" or "inferred" or "provisional" or "missing" &&
                skill.SourceSha.Length == 64 && skill.SourceSha.All(char.IsAsciiHexDigit) &&
                skill.StackGroup.Length is > 0 and <= 128, "invalid_ability_definition");
            for (int index = 0; index < skill.Levels.Length; index++)
            {
                var level = skill.Levels[index];
                Require(level.Level == index + 1 && level.HpCost is >= 0 and <= 32767 && level.MpCost is >= 0 and <= 32767 &&
                    level.MesosCost is >= 0 and <= int.MaxValue && level.CooldownMs is >= 0 and <= 86_400_000 &&
                    level.DurationMs is >= 0 and <= 86_400_000 && level.RangeX is >= 0 and <= 10_000 && level.RangeY is >= 0 and <= 10_000 &&
                    (skill.Scope != AbilityScope.Nearby || level.RangeX <= 200 && level.RangeY <= 200) &&
                    level.MaximumTargets is >= 0 and <= 32 && level.AttackCount is >= 0 and <= 16 &&
                    level.DamagePercent is >= 0 and <= 10_000 && level.FixedDamage is >= 0 and <= int.MaxValue &&
                    level.Probability is >= 0 and <= 100 && level.Mastery is >= 0 and <= 100 && level.HealPercent is >= 0 and <= 100 &&
                    level.BulletCount is >= 0 and <= 128 && level.BulletConsume is >= 0 and <= 128 && level.ItemCosts.Length <= 32 &&
                    level.ItemCosts.All(v => v.ItemId > 0 && v.Quantity is >= 1 and <= 32767) &&
                    level.Bonuses.Values().All(v => v is >= -32767 and <= 32767), "invalid_ability_level");
                foreach (var cost in level.ItemCosts) _ = items.Definition(cost.ItemId);
            }
        }
        definitions = skills.ToDictionary(v => v.SkillId);
        foreach (var skill in skills)
            Require(skill.Prerequisites.All(v => definitions.TryGetValue(v.SkillId, out var prerequisite) &&
                v.Level <= prerequisite.MaximumLevel && AllowsJob(skill.JobId, prerequisite.JobId)), "invalid_ability_prerequisite");
        // 순환된 선행 조건은 어느 스킬도 배울 수 없는 콘텐츠 결함이다.
        var visited = new HashSet<int>();
        var visiting = new HashSet<int>();
        void Visit(int id)
        {
            if (visited.Contains(id)) return;
            Require(visiting.Add(id), "ability_prerequisite_cycle");
            foreach (var prerequisite in definitions[id].Prerequisites) Visit(prerequisite.SkillId);
            visiting.Remove(id); visited.Add(id);
        }
        foreach (var skill in skills) Visit(skill.SkillId);
    }

    public static AbilityRules Load(string path, ItemRules items)
    {
        using var doc = JsonDocument.Parse(File.ReadAllBytes(path));
        var pack = doc.RootElement;
        Require(pack.GetProperty("schemaVersion").GetInt32() == 1, "invalid_ability_schema");
        var jobs = pack.GetProperty("jobLineage").EnumerateObject().ToDictionary(v => int.Parse(v.Name),
            v => v.Value.EnumerateArray().Select(p => p.GetInt32()).ToArray());
        Require(jobs.Count is > 0 and <= 256 && jobs.All(v => v.Key >= 0 && v.Value.Length is > 0 and <= 8 &&
            v.Value.Contains(v.Key) && v.Value.Distinct().Count() == v.Value.Length && v.Value.All(jobs.ContainsKey)), "invalid_ability_lineage");
        return new(pack.GetProperty("ruleVersion").GetString()!, items,
            pack.GetProperty("skills").Deserialize<AbilityDefinition[]>(ContentCatalog.JsonOptions)!, jobs);
    }

    public AbilityDefinition Definition(int id) => definitions.TryGetValue(id, out var result)
        ? result : throw new AbilityException("ability_definition_missing");

    public bool AllowsJob(int job, int skillJob) => lineage.TryGetValue(job, out var parents) && parents.Contains(skillJob);

    public static void ValidateIntent(AbilityIntent intent)
    {
        Require(intent.OperationId != Guid.Empty && intent.ExpectedStatsRevision >= 0 && intent.ExpectedInventoryRevision >= 0 &&
            intent.ExpectedSkillRevision >= 0 && intent.ExpectedEffectRevision >= 0 && intent.Targets is not null &&
            intent.Targets.Length <= 32 && intent.Targets.All(v => v is not null && v.Slot >= 0 && v.Generation > 0) &&
            intent.Targets.Distinct().Count() == intent.Targets.Length, "invalid_ability_intent");
        bool unusedCast = intent.CastSequence == 0 && intent.Direction == 0 && intent.Targets!.Length == 0;
        bool valid = intent.Action switch
        {
            AbilityAction.AllocateAp => Enum.IsDefined(intent.Stat) && intent.Amount is >= 1 and <= 100 &&
                intent.SkillId == 0 && intent.BuffInstanceId == Guid.Empty && unusedCast,
            AbilityAction.AllocateSp => intent.Stat == 0 && intent.Amount is >= 1 and <= 100 &&
                intent.SkillId > 0 && intent.BuffInstanceId == Guid.Empty && unusedCast,
            AbilityAction.Cast => intent.Stat == 0 && intent.Amount == 0 && intent.SkillId > 0 &&
                intent.BuffInstanceId == Guid.Empty && intent.CastSequence is >= 1 and <= 9_000_000_000_000L && intent.Direction is -1 or 1,
            AbilityAction.CancelBuff => intent.Stat == 0 && intent.Amount == 0 && intent.SkillId == 0 &&
                intent.BuffInstanceId != Guid.Empty && unusedCast,
            _ => false
        };
        Require(valid, "invalid_ability_intent");
    }

    public AbilityPlan AllocateAp(AbilityCharacterState before, AbilityStat stat, int amount)
    {
        Validate(before); Require(Enum.IsDefined(stat) && amount is >= 1 and <= 100, "invalid_ap_intent");
        Require(before.BaseStats.Ap >= amount, "insufficient_ap");
        var basis = before.BaseStats;
        int family = basis.Job / 100;
        for (int index = 0; index < amount; index++)
        {
            basis = stat switch
            {
                AbilityStat.Strength => basis with { Strength = Increase(basis.Strength, 1) },
                AbilityStat.Dexterity => basis with { Dexterity = Increase(basis.Dexterity, 1) },
                AbilityStat.Intelligence => basis with { Intelligence = Increase(basis.Intelligence, 1) },
                AbilityStat.Luck => basis with { Luck = Increase(basis.Luck, 1) },
                AbilityStat.MaxHp => basis with { MaxHp = Increase(basis.MaxHp,
                    (family switch { 0 => 8, 1 => 20, 2 => 8, 3 or 4 => 16, _ => 10 }) + PassiveGrowth(before.Abilities, 1000001)) },
                AbilityStat.MaxMp => basis with { MaxMp = Increase(basis.MaxMp,
                    (family switch { 0 => 6, 1 => 4, 2 => 18, 3 or 4 => 10, _ => 10 }) +
                    (int)((long)basis.Intelligence * (family == 2 ? 2 : 1) / 200) + PassiveGrowth(before.Abilities, 2000001)) },
                _ => throw new AbilityException("invalid_ap_stat")
            };
        }
        // 최대치가 늘어도 HP/MP를 회복하지 않는다.
        return new(before with { BaseStats = basis with { Ap = basis.Ap - amount } }, "ApAllocated");
    }

    public AbilityPlan AllocateSp(AbilityCharacterState before, int skillId, int amount)
    {
        Validate(before); Require(amount is >= 1 and <= 100, "invalid_sp_intent");
        Require(before.BaseStats.Sp >= amount, "insufficient_sp");
        var skill = Definition(skillId);
        Require(skill.Executable, "ability_data_missing");
        Require(AllowsJob(before.BaseStats.Job, skill.JobId), "ability_job_forbidden");
        int oldLevel = before.Abilities.Skills.SingleOrDefault(v => v.SkillId == skillId)?.Level ?? 0;
        Require((long)oldLevel + amount <= skill.MaximumLevel && (long)oldLevel + amount <= skill.Levels.Length, "ability_max_level");
        foreach (var prerequisite in skill.Prerequisites)
            Require((before.Abilities.Skills.SingleOrDefault(v => v.SkillId == prerequisite.SkillId)?.Level ?? 0) >= prerequisite.Level,
                "ability_prerequisite");
        var learned = before.Abilities.Skills.Where(v => v.SkillId != skillId)
            .Append(new LearnedAbility(skillId, oldLevel + amount)).OrderBy(v => v.SkillId).ToArray();
        Require(before.Abilities.SkillRevision < long.MaxValue, "skill_revision_overflow");
        return new(before with { BaseStats = before.BaseStats with { Sp = before.BaseStats.Sp - amount },
            Abilities = before.Abilities with { SkillRevision = before.Abilities.SkillRevision + 1, Skills = learned } }, "SpAllocated");
    }

    // 효과별 권한·무기·actor/map 검증을 마친 호출자만 이 비용 계획을 사용한다.
    // 이 초안 메서드는 피해·치유·소환 효과를 설치하거나 그 완료를 주장하지 않는다.
    public AbilityPlan PlanCastCosts(AbilityCharacterState before, AbilityIntent intent, long now, int projectileItemId = 0, bool allowsSoulArrow = false)
    {
        ValidateIntent(intent); Validate(before);
        Require(intent.Action == AbilityAction.Cast && now >= 0 && before.Vitals.Hp > 0, "ability_cast_unavailable");
        var skill = Definition(intent.SkillId);
        Require(skill.Effect is not (AbilityEffect.Melee or AbilityEffect.Ranged or AbilityEffect.Magic) ||
            !before.Abilities.Buffs.Any(v => v.DarkSight), "ability_dark_sight_attack_forbidden");
        Require(skill.Effect != AbilityEffect.Passive && AllowsJob(before.BaseStats.Job, skill.JobId), "ability_job_or_action_forbidden");
        int level = before.Abilities.Skills.SingleOrDefault(v => v.SkillId == skill.SkillId)?.Level ?? 0;
        Require(level > 0 && level <= skill.Levels.Length && level <= skill.MaximumLevel, "ability_not_learned_or_missing");
        var data = skill.Levels[level - 1];
        if (skill.Effect == AbilityEffect.Magic)
        {
            int amplification = AbilityCombatRules.LearnedAmplification(before.BaseStats.Job, before.Abilities);
            data = data with { MpCost = (int)Math.Min(32767, ((long)data.MpCost * (100 + amplification) + 99) / 100) };
        }
        // Booster는 새 공격의 발동 간격에만 적용한다. 이미 확정된 ReadyAt은 앞당기지 않는다.
        int booster = skill.Effect is AbilityEffect.Melee or AbilityEffect.Ranged or AbilityEffect.Magic
            ? before.Abilities.Buffs.Where(v => v.ExpiresAt > now).Select(v => v.Booster).DefaultIfEmpty().Max() : 0;
        if (booster > 0) data = data with { CooldownMs = Math.Max(50, data.CooldownMs * (100 - Math.Min(50, booster * 10)) / 100) };
        Require(intent.CastSequence > before.Abilities.LastCastSequence && intent.CastSequence - before.Abilities.LastCastSequence <= 128,
            "stale_cast_sequence");
        Require(!before.Abilities.Cooldowns.Any(v => v.SkillId == skill.SkillId && v.ReadyAt > now), "ability_cooldown");
        Require(data.HpCost >= 0 && data.MpCost >= 0 && data.MesosCost >= 0 && data.CooldownMs >= 0 &&
            data.ItemCosts.Length <= 32 && data.ItemCosts.All(v => v.ItemId > 0 && v.Quantity > 0), "invalid_ability_cost");
        // HP 비용 자체로 사망시키는 동작은 허용하지 않는 명시적 안전 정책이다.
        Require(before.Vitals.Hp > data.HpCost && before.Vitals.Mp >= data.MpCost && before.Mesos >= data.MesosCost,
            "insufficient_ability_resources");
        Require(intent.Targets.Length <= data.MaximumTargets, "ability_target_limit");
        var costs = data.ItemCosts.GroupBy(v => v.ItemId).ToDictionary(g => g.Key, g => g.Sum(v => (long)v.Quantity));
        int bullets = data.BulletConsume > 0 ? data.BulletConsume : data.BulletCount;
        bool freeArrow = allowsSoulArrow && skill.JobId / 100 == 3 &&
            before.Abilities.Buffs.Any(v => v.SoulArrow && (v.ExpiresAt == 0 || v.ExpiresAt > now));
        if (bullets > 0 && !freeArrow && skill.Effect == AbilityEffect.Ranged)
        {
            Require(projectileItemId > 0, "ability_projectile_required");
            Require(skill.JobId / 100 == 4 ? projectileItemId / 10_000 == 207 :
                skill.JobId is 320 or 321 ? projectileItemId / 1000 == 2061 :
                projectileItemId / 1000 == 2060, "ability_projectile_incompatible");
            costs[projectileItemId] = checked(costs.GetValueOrDefault(projectileItemId) + bullets);
        }
        // 모든 비용을 가상 배치에서 계산한다. 뒤의 부족이 앞선 stack/HP를 바꾸지 않는다.
        var placed = before.Inventory.Items.ToList();
        foreach (var (itemId, amount) in costs.OrderBy(v => v.Key))
        {
            long remaining = amount;
            foreach (var item in placed.Where(v => v.ItemId == itemId && v.Slot > 0 && (v.ExpiresAt == 0 || v.ExpiresAt > now))
                .OrderBy(v => v.Slot).ToArray())
            {
                int take = (int)Math.Min(remaining, item.Quantity);
                if (take == item.Quantity) placed.Remove(item);
                else placed[placed.IndexOf(item)] = item with { Quantity = item.Quantity - take };
                remaining -= take; if (remaining == 0) break;
            }
            Require(remaining == 0, "ability_item_or_projectile_missing");
        }
        bool inventoryChanged = costs.Count > 0 || data.MesosCost > 0;
        Require(!inventoryChanged || before.Inventory.Revision < long.MaxValue, "inventory_revision_overflow");
        Require(before.Abilities.EffectRevision < long.MaxValue && now <= long.MaxValue - data.CooldownMs, "effect_revision_or_time_overflow");
        var cooldowns = before.Abilities.Cooldowns.Where(v => v.SkillId != skill.SkillId).ToList();
        if (data.CooldownMs > 0) cooldowns.Add(new(skill.SkillId, now + data.CooldownMs, intent.OperationId));
        var after = before with
        {
            Vitals = new(before.Vitals.Hp - data.HpCost, before.Vitals.Mp - data.MpCost), Mesos = before.Mesos - data.MesosCost,
            Inventory = inventoryChanged ? before.Inventory with { Revision = before.Inventory.Revision + 1, Items = placed.ToArray() } : before.Inventory,
            Abilities = before.Abilities with { LastCastSequence = intent.CastSequence, EffectRevision = before.Abilities.EffectRevision + 1,
                Cooldowns = cooldowns.OrderBy(v => v.SkillId).ToArray() }
        };
        Validate(after); return new(after, "CastPrepared", skill, data);
    }

    public CombatStats EffectiveStats(AbilityCharacterState state)
    {
        // 기본치/배치 검증에는0vitals를 사용한다. 유효한 buff HP를 gear cap으로 거절하지 않는다.
        _ = items.EffectiveStats(state.BaseStats, new(0, 0), state.Inventory);
        var bonus = EffectiveBonuses(state);
        int hpPercent = 0, mpPercent = 0;
        foreach (var buff in state.Abilities.Buffs)
        {
            hpPercent = Math.Max(hpPercent, buff.MaxHpPercent); mpPercent = Math.Max(mpPercent, buff.MaxMpPercent);
        }
        // 원본 HyperBody는 기본 최대치에만 X/Y 백분율을 적용한다.
        // 장비 HP/MP까지 곱해 보상을 확대하지 않는다.
        int hp = Cap((long)state.BaseStats.MaxHp + bonus.MaxHp + (long)state.BaseStats.MaxHp * hpPercent / 100, 1);
        int mp = Cap((long)state.BaseStats.MaxMp + bonus.MaxMp + (long)state.BaseStats.MaxMp * mpPercent / 100, 0);
        Require(state.Vitals.Hp >= 0 && state.Vitals.Hp <= hp && state.Vitals.Mp >= 0 && state.Vitals.Mp <= mp, "invalid_ability_vitals");
        var basis = state.BaseStats;
        return new(basis.Level, basis.Job, basis.Exp, state.Vitals.Hp, state.Vitals.Mp, hp, mp, basis.Ap, basis.Sp,
            Cap((long)basis.Strength + bonus.Strength, 1), Cap((long)basis.Dexterity + bonus.Dexterity, 1),
            Cap((long)basis.Intelligence + bonus.Intelligence, 1), Cap((long)basis.Luck + bonus.Luck, 1));
    }

    public ItemStats EffectiveBonuses(AbilityCharacterState state)
    {
        var total = items.Bonuses(state.Inventory).Values().Select(v => (long)v).ToArray();
        void Add(ItemStats bonus)
        {
            var values = bonus.Values();
            Require(values.All(v => v is >= -32767 and <= 32767), "invalid_ability_bonus");
            for (int index = 0; index < values.Length; index++) total[index] += values[index];
        }
        foreach (var buff in state.Abilities.Buffs) Add(buff.Bonuses);
        foreach (var learned in state.Abilities.Skills)
        {
            var skill = Definition(learned.SkillId);
            Require(skill.Executable && learned.Level > 0 && learned.Level <= skill.Levels.Length, "ability_data_missing");
            if (skill.Effect == AbilityEffect.Passive && AllowsJob(state.BaseStats.Job, skill.JobId)) Add(skill.Levels[learned.Level - 1].Bonuses);
        }
        return ItemStats.FromValues(total.Select(v => (int)Math.Clamp(v, -32767, 32767)).ToArray());
    }

    public CharacterVitals ClampVitals(AbilityCharacterState state)
    {
        var limits = EffectiveStats(state with { Vitals = new(0, 0) });
        return new(Math.Clamp(state.Vitals.Hp, 0, limits.MaxHp), Math.Clamp(state.Vitals.Mp, 0, limits.MaxMp));
    }

    public AbilityPlan Expire(AbilityCharacterState before, long now, Guid? instanceId = null, long? capturedExpiresAt = null)
    {
        Validate(before); Require(now >= 0 && (instanceId is null) == (capturedExpiresAt is null), "invalid_effect_expiry");
        bool Removes(AbilityBuff buff) => buff.ExpiresAt > 0 && buff.ExpiresAt <= now &&
            (instanceId is null || buff.InstanceId == instanceId && buff.ExpiresAt == capturedExpiresAt);
        var live = before.Abilities.Buffs.Where(v => !Removes(v)).ToArray();
        var cooldowns = instanceId is null ? before.Abilities.Cooldowns.Where(v => v.ReadyAt > now).ToArray() : before.Abilities.Cooldowns;
        var ailments=instanceId is null?(before.Abilities.Ailments??[]).Where(ailment=>ailment.ExpiresAt>now).ToArray():before.Abilities.Ailments??[];
        if (live.Length == before.Abilities.Buffs.Length && cooldowns.Length == before.Abilities.Cooldowns.Length && ailments.Length==(before.Abilities.Ailments??[]).Length) return new(before, "Unchanged");
        Require(before.Abilities.EffectRevision < long.MaxValue, "effect_revision_overflow");
        var result = before with { Abilities = before.Abilities with { EffectRevision = before.Abilities.EffectRevision + 1, Buffs = live, Cooldowns = cooldowns,Ailments=ailments } };
        return new(result with { Vitals = ClampVitals(result) }, "EffectsExpired");
    }

    public AbilityPlan CancelBuff(AbilityCharacterState before, Guid instanceId)
    {
        Validate(before); Require(instanceId != Guid.Empty, "invalid_buff_instance");
        Require(before.Abilities.Buffs.Any(v => v.InstanceId == instanceId), "buff_instance_missing");
        Require(before.Abilities.EffectRevision < long.MaxValue, "effect_revision_overflow");
        var result = before with { Abilities = before.Abilities with { EffectRevision = before.Abilities.EffectRevision + 1,
            Buffs = before.Abilities.Buffs.Where(v => v.InstanceId != instanceId).ToArray() } };
        return new(result with { Vitals = ClampVitals(result) }, "BuffCancelled");
    }

    private int PassiveGrowth(AbilitySnapshot abilities, int skillId)
    {
        int level = abilities.Skills.SingleOrDefault(v => v.SkillId == skillId)?.Level ?? 0;
        if (level == 0) return 0;
        var skill = Definition(skillId);
        Require(level <= skill.Levels.Length, "ability_data_missing");
        return skill.Levels[level - 1].X;
    }

    public void ValidateCharacterState(AbilityCharacterState state) => Validate(state);

    private void Validate(AbilityCharacterState state)
    {
        Require(state.Mesos >= 0 && state.Abilities.SkillRevision >= 0 && state.Abilities.EffectRevision >= 0 &&
            state.Abilities.LastCastSequence is >= 0 and <= 9_000_000_000_000L && state.Abilities.Skills.Length <= 1024 &&
            state.Abilities.Buffs.Length <= 128 && state.Abilities.Cooldowns.Length <= 1024, "invalid_ability_state");
        var timers=state.Abilities.RecoveryTimers??[];
        var ailments=state.Abilities.Ailments??[];
        Require(ailments.Length<=5&&ailments.Select(ailment=>ailment.InstanceId).Distinct().Count()==ailments.Length&&
            ailments.Select(ailment=>ailment.Kind).Distinct().Count()==ailments.Length&&ailments.All(ailment=>ailment.InstanceId!=Guid.Empty&&
                ailment.OperationId!=Guid.Empty&&ailment.MobSkillId is 120 or 121 or 122 or 124 or 125&&ailment.Kind==AilmentKind(ailment.MobSkillId)&&
                ailment.Level is >=1 and <=255&&ailment.Amount is >=0 and <=100&&ailment.RulesVersion==Version&&ailment.StartedAt>=0&&
                ailment.ExpiresAt>ailment.StartedAt&&ailment.TickSequence>=0&&
                (ailment.Kind==PlayerAilmentKind.Poison?ailment.NextTickAt>ailment.StartedAt:ailment.NextTickAt==0)),"invalid_player_ailment");
        Require(timers.Length<=7 && timers.Select(timer=>timer.InstanceId).Distinct().Count()==timers.Length &&
            timers.Select(timer=>timer.SkillId).Distinct().Count()==timers.Length && timers.All(timer=>timer.InstanceId!=Guid.Empty &&
                timer.NextRecoveryAt>=0 && timer.TickSequence>=0 && timer.RulesVersion==Version &&
                (timer.SkillId==BaseRecoverySkillId ? timer.Level==1 :
                IsRecoveryPassive(timer.SkillId) && timer.Level>0 &&
                definitions.TryGetValue(timer.SkillId,out var definition) && definition.Executable &&
                state.Abilities.Skills.Any(learned=>learned.SkillId==timer.SkillId && learned.Level>=timer.Level))),"invalid_passive_recovery_timer");
        Require(state.Abilities.Skills.Select(v => v.SkillId).Distinct().Count() == state.Abilities.Skills.Length &&
            state.Abilities.Buffs.Select(v => v.InstanceId).Distinct().Count() == state.Abilities.Buffs.Length &&
            state.Abilities.Cooldowns.Select(v => v.SkillId).Distinct().Count() == state.Abilities.Cooldowns.Length &&
            state.Abilities.Skills.All(v => v.SkillId > 0 && v.Level is >= 1 and <= 255) &&
            state.Abilities.Buffs.Select(v => v.StackGroup).Distinct().Count() == state.Abilities.Buffs.Length &&
            state.Abilities.Buffs.All(v => v.InstanceId != Guid.Empty && v.OperationId != Guid.Empty &&
                Guid.TryParse(v.SourceCharacterId, out var source) && source != Guid.Empty &&
                definitions.TryGetValue(v.SkillId, out var skill) && skill.Executable &&
                v.Level >= 1 && v.Level <= skill.MaximumLevel && v.StackGroup == skill.StackGroup &&
                v.RulesVersion == Version && v.StartedAt >= 0 && v.ExpiresAt > v.StartedAt &&
                v.MaxHpPercent is >= 0 and <= 1000 && v.MaxMpPercent is >= 0 and <= 1000 &&
                v.MagicGuardPercent is >= 0 and <= 100 && v.InvinciblePercent is >= 0 and <= 100 &&
                v.PowerGuardPercent is >= 0 and <= 100 && v.MesoGuardPercent is >= 0 and <= 100 &&
                v.HolySymbolPercent is >= 0 and <= 100 && v.MesosPerAbsorbedHp >= 0 &&
                v.Booster is >= 0 and <= 10 && v.ShadowDamagePercent is >= 0 and <= 1000 &&
                v.ShadowExtraHits is >= 0 and <= 16 && v.LastRecoveryTick >= 0 &&
                (v.SkillId==1111002?v.ComboCount is>=0 and<=9:v.ComboCount==0) &&
                v.Bonuses.Values().All(p => p is >= -32767 and <= 32767) &&
                (v.SkillId==1311008 ? v.RecoveryHp==0&&v.RecoveryPeriodMs==1000&&v.NextRecoveryAt>v.StartedAt : v.RecoveryHp == 0 ? v.RecoveryPeriodMs == 0 && v.NextRecoveryAt == 0 && v.LastRecoveryTick == 0 :
                    v.RecoveryHp is >= 1 and <= 32767 && v.RecoveryPeriodMs is >= 50 and <= 60000 && v.NextRecoveryAt > v.StartedAt)) &&
            state.Abilities.Cooldowns.All(v => v.SkillId > 0 && v.ReadyAt >= 0 && v.OperationId != Guid.Empty &&
                definitions.TryGetValue(v.SkillId, out var skill) && skill.Executable), "invalid_ability_identity");
        _ = EffectiveStats(state);
    }

    private static int Increase(int current, int amount)
    { Require(amount > 0 && (long)current + amount <= 32767, "ability_stat_limit"); return current + amount; }
    private static int Cap(long value, int minimum) => (int)Math.Clamp(value, minimum, 32767);
    private static void Require([DoesNotReturnIf(false)] bool value, string code) { if (!value) throw new AbilityException(code); }
}
