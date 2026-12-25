using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record AbilityCharacterSnapshot(AssetCharacterSnapshot Assets, AbilitySnapshot Abilities);
public sealed record AbilityOperationCommand(AbilityIntent Intent, CombatOwner Owner, CombatLocation Location,
    long BaselineId, long SessionGeneration, CharacterVitals CurrentVitals, Guid RandomSeed,
    string ContentHash, string RulesVersion, Guid WeaponInstanceId = default, int ProjectileItemId = 0, bool AllowsSoulArrow = false,
    AbilityPartyTarget[]? PartyTargets = null, PartyRewardFence? Party = null,Guid[]? MesoDrops=null,int CurrentX=0,int CurrentY=0,MysticDoorPlacement? Door=null);
public sealed record AbilityPartyTarget(CombatOwner Owner, CharacterVitals CurrentVitals,
    long StatsRevision, long InventoryRevision, long SkillRevision, long EffectRevision);
public sealed record AbilityPartyCharacter(Guid CharacterId, AbilityCharacterSnapshot Character);
public sealed record AbilityOperationQuery(AbilityIntent Intent, CombatOwner Owner, CombatLocation Location,
    long BaselineId, long SessionGeneration);
public sealed record AbilityExpireCommand(CombatOwner Owner, CombatLocation Location, CharacterVitals CurrentVitals,
    long ExpectedStatsRevision, long ExpectedInventoryRevision, long ExpectedSkillRevision, long ExpectedEffectRevision,
    Guid? BuffInstanceId = null, long? CapturedExpiresAt = null, AbilityCooldown[]? CapturedCooldowns = null,PlayerAilment[]? CapturedAilments=null);
public sealed record AbilityRuntimeEffect(Guid OperationId, long CastSequence, int SkillId, int SkillLevel,
    CombatLocation Location, long BaselineId, long SessionGeneration, long OwnerEpoch,
    Guid InstanceId, AbilityEffect Effect, AbilityTarget[] Targets, Guid RandomSeed,
    long StartedAt = 0, long ExpiresAt = 0,int CapturedChargeId=0,int CapturedChargeLevel=0,int CapturedComboCount=0,long CapturedMesos=0,Guid[]? ConsumedDropIds=null,MysticDoorPair? Door=null);
public sealed record AbilityComboHitCommand(Guid OperationId,Guid SourceOperationId,int SkillId,CombatOwner Owner,CombatLocation Location,
    AbilityTarget[] Targets,int ActualDamage,Guid ComboInstanceId,int CapturedCount,CharacterVitals CurrentVitals,
    long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision);
public sealed record AbilityComboHitReceipt(Guid OperationId,AbilityCharacterSnapshot Character);
public sealed record AbilityDropHitTarget(AbilityTarget Target,int ActualDamage,int X,int Y);
public sealed record AbilityDropHitCommand(Guid OperationId,Guid SourceOperationId,int SkillId,CombatOwner Owner,CombatLocation Location,
    Guid SpawnGeneration,AbilityDropHitTarget[] Targets,Guid PickpocketInstanceId,CharacterVitals CurrentVitals,
    long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision);
public sealed record AbilityDropHitReceipt(Guid OperationId,AbilityCharacterSnapshot Character,CombatDrop[] Drops);
public sealed record AbilityOperationReceipt(Guid OperationId, AbilityAction Action, bool Accepted, string Code,
    string RequestHash, AbilityCharacterSnapshot Character, AbilityRuntimeEffect? RuntimeEffect = null,
    AbilityPartyCharacter[]? PartyCharacters = null);
public sealed record AbilityQueryResult(string Status, AbilityOperationReceipt? Receipt, AbilityCharacterSnapshot Character);

public sealed record AbilityRecoveryCommand(Guid OperationId, CombatOwner Owner, CombatLocation Location,
    long BaselineId, long SessionGeneration, Guid BuffInstanceId, long CapturedExpiresAt, long CapturedNextRecoveryAt,
    CharacterVitals CurrentVitals, long ExpectedStatsRevision, long ExpectedInventoryRevision,
    long ExpectedSkillRevision, long ExpectedEffectRevision);
public sealed record AbilityRecoveryReceipt(Guid OperationId, Guid BuffInstanceId, bool Applied,
    string Code, AbilityCharacterSnapshot Character);
public sealed record AbilityContactCommand(Guid OperationId,CombatOwner Owner,CombatLocation Location,
    int Incoming,CharacterVitals CurrentVitals,long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision,MobAilmentRule[]? Ailments=null,bool Magic=false);
public sealed record AbilityContactReceipt(Guid OperationId,AbilityGuardPlan Guard,AbilityCharacterSnapshot Character);
public sealed record AbilityPassiveRecoveryCommand(Guid OperationId,CombatOwner Owner,CombatLocation Location,CharacterVitals CurrentVitals,
    long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision,string MovementAction,
    Guid TimerInstanceId=default,long CapturedNextRecoveryAt=0,long CapturedTickSequence=0);
public sealed record AbilityPassiveRecoveryReceipt(Guid OperationId,string Code,AbilityCharacterSnapshot Character);
public sealed record AbilityPoisonTickCommand(Guid OperationId,CombatOwner Owner,CombatLocation Location,CharacterVitals CurrentVitals,
    long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision,Guid AilmentInstanceId,long CapturedExpiresAt,long CapturedNextAt,long CapturedSequence);
public sealed record AbilityPoisonTickReceipt(Guid OperationId,AbilityCharacterSnapshot Character);
public sealed record AbilityHitRecoveryCommand(Guid OperationId,Guid CastOperationId,CombatOwner Owner,CombatLocation Location,
    int SkillId,int SkillLevel,AbilityTarget[] Targets,int ActualDamage,CharacterVitals CurrentVitals,
    long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision,int MpDrained=0,int MpEaterSkillId=0,int MpEaterLevel=0);
public sealed record AbilityHitRecoveryReceipt(Guid OperationId,int HpRecovered,AbilityCharacterSnapshot Character,int MpRecovered=0);

internal sealed record AbilityMutation(AbilityCharacterSnapshot Before, AbilityCharacterState After,
    bool Accepted, string Code, AbilityRuntimeEffect? RuntimeEffect,
    InventoryItem[] CapturedAffectedItems, AbilityPartyCharacter[]? PartyCharacters = null);
internal sealed record AbilityPrepared(AbilityCharacterSnapshot Original, AbilityCharacterState WorkState);
