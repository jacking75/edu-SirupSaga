namespace SirupSaga.Content;

public enum AbilityAction { AllocateAp, AllocateSp, Cast, CancelBuff }
public enum AbilityStat { Strength, Dexterity, Intelligence, Luck, MaxHp, MaxMp }
public enum AbilityScope { Nearby, Map }
public enum AbilityEffect { Passive, Melee, Ranged, Magic, Buff, Heal, Dispel, Summon, Mist, Teleport, Debuff, Resurrection, Door }
public sealed record AbilityTarget(int Slot, int Generation);
public sealed record AbilityIntent(Guid OperationId, AbilityAction Action, AbilityStat Stat,
    int SkillId, int Amount, long CastSequence, int Direction, AbilityTarget[] Targets,
    Guid BuffInstanceId, long ExpectedStatsRevision, long ExpectedInventoryRevision,
    long ExpectedSkillRevision, long ExpectedEffectRevision);
public sealed record LearnedAbility(int SkillId, int Level);
public sealed record AbilityCooldown(int SkillId, long ReadyAt, Guid OperationId);
public sealed record AbilityRecoveryTimer(Guid InstanceId,int SkillId,int Level,long NextRecoveryAt,long TickSequence,string RulesVersion);
public enum PlayerAilmentKind { Poison=1,Weakness=2,Curse=3,Darkness=4,Seal=5 }
public sealed record MobAilmentRule(int SkillId,int Level,int DurationMs,int Probability,int Amount=0);
public sealed record PlayerAilment(Guid InstanceId,int MobSkillId,int Level,PlayerAilmentKind Kind,int Amount,
    long StartedAt,long ExpiresAt,Guid OperationId,string RulesVersion,long NextTickAt=0,long TickSequence=0);
public sealed record AbilityBuff(Guid InstanceId, string SourceCharacterId, int SkillId, int Level,
    string StackGroup, long StartedAt, long ExpiresAt, Guid OperationId, string RulesVersion,
    ItemStats Bonuses, int MaxHpPercent = 0, int MaxMpPercent = 0, int MagicGuardPercent = 0,
    int InvinciblePercent = 0, int PowerGuardPercent = 0, bool DarkSight = false,
    bool SoulArrow = false, int Booster = 0, int MesoGuardPercent = 0, int MesosPerAbsorbedHp = 0,
    int HolySymbolPercent = 0, int RecoveryHp = 0, int RecoveryPeriodMs = 0,
    long NextRecoveryAt = 0, long LastRecoveryTick = 0, int ShadowDamagePercent = 0, int ShadowExtraHits = 0,int ComboCount=0);
public sealed record AbilitySnapshot(long SkillRevision, long EffectRevision, long LastCastSequence,
    LearnedAbility[] Skills, AbilityCooldown[] Cooldowns, AbilityBuff[] Buffs, AbilityRecoveryTimer[]? RecoveryTimers = null,
    PlayerAilment[]? Ailments = null)
{
    public static AbilitySnapshot Empty => new(0, 0, 0, [], [], []);
}
public sealed record AbilityItemCost(int ItemId, int Quantity);
public sealed record AbilityPrerequisite(int SkillId, int Level);
public sealed record AbilityLevel(int Level, int HpCost, int MpCost, long MesosCost,
    AbilityItemCost[] ItemCosts, int BulletCount, int CooldownMs, int DurationMs,
    int RangeX, int RangeY, int MaximumTargets, int AttackCount, int DamagePercent,
    int FixedDamage, int Probability, ItemStats Bonuses, int X = 0, int Y = 0, int Z = 0,
    int BulletConsume = 0, int Mastery = 0, int MagicAttack = 0, int HealPercent = 0);
public sealed record AbilityDefinition(int SkillId, string Name, int JobId, int MaximumLevel,
    AbilityEffect Effect, AbilityScope Scope, string StackGroup, AbilityPrerequisite[] Prerequisites,
    AbilityLevel[] Levels, string EvidenceStatus, string[] Missing, string SourcePath, string SourceSha,
    bool RuntimeSupported = true, string EffectContract = "", string NumericalStatus = "provisional",
    string PrerequisiteStatus = "provisional")
{
    public bool Executable => RuntimeSupported && EvidenceStatus != "missing" && MaximumLevel > 0 && Levels.Length == MaximumLevel;
}
public sealed record AbilityCharacterState(CharacterBaseStats BaseStats, CharacterVitals Vitals,
    InventorySnapshot Inventory, long Mesos, AbilitySnapshot Abilities);
public sealed record AbilityPlan(AbilityCharacterState Character, string Code,
    AbilityDefinition? Skill = null, AbilityLevel? Level = null, Guid? EffectInstanceId = null);
public sealed class AbilityException(string code) : Exception(code)
{
    public string Code { get; } = code;
}
