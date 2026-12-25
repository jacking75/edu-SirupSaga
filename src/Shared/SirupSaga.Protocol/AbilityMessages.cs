using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript]
public partial class AbilityTargetView
{
    [WireRange(0,int.MaxValue)] public int Slot {get;set;}
    [WireRange(1,int.MaxValue)] public int Generation {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class AbilityInputIntent
{
    public Guid OperationId {get;set;}
    [WireRange(0,3)] public int Action {get;set;}
    [WireRange(0,5)] public int Stat {get;set;}
    [WireRange(0,int.MaxValue)] public int SkillId {get;set;}
    [WireRange(0,100)] public int Amount {get;set;}
    [WireRange(0,9_000_000_000_000)] public long CastSequence {get;set;}
    [WireRange(-1,1)] public int Direction {get;set;}
    public AbilityTargetView[] Targets {get;set;}=[];
    public Guid BuffInstanceId {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpectedStatsRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpectedInventoryRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpectedSkillRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpectedEffectRevision {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class LearnedAbilityView
{
    [WireRange(1,int.MaxValue)] public int SkillId {get;set;}
    [WireRange(1,255)] public int Level {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class AbilityCooldownView
{
    [WireRange(1,int.MaxValue)] public int SkillId {get;set;}
    [WireRange(0,long.MaxValue)] public long ReadyAt {get;set;}
    public Guid OperationId {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class AbilityAilmentView
{
    public Guid InstanceId {get;set;}
    [WireRange(120,125)] public int MobSkillId {get;set;}
    [WireRange(1,255)] public int Level {get;set;}
    [WireRange(1,5)] public int Kind {get;set;}
    [WireRange(0,100)] public int Amount {get;set;}
    [WireRange(0,long.MaxValue)] public long StartedAt {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpiresAt {get;set;}
    public Guid OperationId {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class AbilityBuffView
{
    public Guid InstanceId {get;set;}
    public Guid SourceCharacterId {get;set;}
    [WireRange(1,int.MaxValue)] public int SkillId {get;set;}
    [WireRange(1,255)] public int Level {get;set;}
    public string StackGroup {get;set;}="";
    [WireRange(0,long.MaxValue)] public long StartedAt {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpiresAt {get;set;}
    public Guid OperationId {get;set;}
    public string RulesVersion {get;set;}="";
    public AbilityBonusView Bonuses {get;set;}=new();
    [WireRange(0,1000)] public int MaxHpPercent {get;set;}
    [WireRange(0,1000)] public int MaxMpPercent {get;set;}
    [WireRange(0,100)] public int MagicGuardPercent {get;set;}
    [WireRange(0,100)] public int InvinciblePercent {get;set;}
    [WireRange(0,100)] public int PowerGuardPercent {get;set;}
    public bool DarkSight {get;set;}
    public bool SoulArrow {get;set;}
    [WireRange(0,32767)] public int Booster {get;set;}
    [WireRange(0,100)] public int MesoGuardPercent {get;set;}
    [WireRange(0,int.MaxValue)] public int MesosPerAbsorbedHp {get;set;}
    [WireRange(0,100)] public int HolySymbolPercent {get;set;}
    [WireRange(0,32767)] public int RecoveryHp {get;set;}
    [WireRange(0,60000)] public int RecoveryPeriodMs {get;set;}
    [WireRange(0,long.MaxValue)] public long NextRecoveryAt {get;set;}
    [WireRange(0,long.MaxValue)] public long LastRecoveryTick {get;set;}
    [WireRange(0,1000)] public int ShadowDamagePercent {get;set;}
    [WireRange(0,16)] public int ShadowExtraHits {get;set;}
    [WireRange(0,9)] public int ComboCount {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class AbilityBonusView
{
    [WireRange(-32767,32767)] public int Strength {get;set;}
    [WireRange(-32767,32767)] public int Dexterity {get;set;}
    [WireRange(-32767,32767)] public int Intelligence {get;set;}
    [WireRange(-32767,32767)] public int Luck {get;set;}
    [WireRange(-32767,32767)] public int MaxHp {get;set;}
    [WireRange(-32767,32767)] public int MaxMp {get;set;}
    [WireRange(-32767,32767)] public int WeaponAttack {get;set;}
    [WireRange(-32767,32767)] public int MagicAttack {get;set;}
    [WireRange(-32767,32767)] public int PhysicalDefense {get;set;}
    [WireRange(-32767,32767)] public int MagicDefense {get;set;}
    [WireRange(-32767,32767)] public int Accuracy {get;set;}
    [WireRange(-32767,32767)] public int Avoidability {get;set;}
    [WireRange(-32767,32767)] public int Hands {get;set;}
    [WireRange(-32767,32767)] public int Speed {get;set;}
    [WireRange(-32767,32767)] public int Jump {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class AbilityBaseStatsView
{
    [WireRange(1,200)] public int Level {get;set;}
    [WireRange(0,int.MaxValue)] public int Job {get;set;}
    [WireRange(0,long.MaxValue)] public long Exp {get;set;}
    [WireRange(1,32767)] public int MaxHp {get;set;}
    [WireRange(0,32767)] public int MaxMp {get;set;}
    [WireRange(0,int.MaxValue)] public int Ap {get;set;}
    [WireRange(0,int.MaxValue)] public int Sp {get;set;}
    [WireRange(1,32767)] public int Strength {get;set;}
    [WireRange(1,32767)] public int Dexterity {get;set;}
    [WireRange(1,32767)] public int Intelligence {get;set;}
    [WireRange(1,32767)] public int Luck {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(42,true)]
public partial class AbilityUse
{
    public AbilityInputIntent Intent {get;set;}=new();
    [WireRange(1,int.MaxValue)] public int MapId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(43,true)]
public partial class AbilityQuery
{
    public AbilityInputIntent Intent {get;set;}=new();
    [WireRange(1,int.MaxValue)] public int MapId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(44,true)]
public partial class AbilityRequest
{
    [WireRange(1,int.MaxValue)] public int MapId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(45,false)]
public partial class AbilityFull
{
    // 터미널 결과와 최신 full의 원래 operation을 함께 확인한다. 자발 full은 Guid.Empty다.
    public Guid OperationId {get;set;}
    public int WorldId {get;set;}
    public int ChannelId {get;set;}
    public int MapId {get;set;}
    public Guid InstanceId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(0,long.MaxValue)] public long ServerTick {get;set;}
    [WireRange(0,long.MaxValue)] public long ServerNow {get;set;}
    public Guid CharacterId {get;set;}
    public string ContentHash {get;set;}="";
    public string RulesVersion {get;set;}="";
    public Guid SnapshotId {get;set;}
    [WireRange(0,63)] public int ChunkIndex {get;set;}
    [WireRange(1,64)] public int ChunkCount {get;set;}
    [WireRange(0,1024)] public int TotalSkills {get;set;}
    [WireRange(0,1024)] public int TotalCooldowns {get;set;}
    [WireRange(0,128)] public int TotalBuffs {get;set;}
    [WireRange(0,long.MaxValue)] public long StatsRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long InventoryRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long SkillRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long EffectRevision {get;set;}
    [WireRange(0,9_000_000_000_000)] public long LastCastSequence {get;set;}
    public AbilityBaseStatsView BaseStats {get;set;}=new();
    public GrowthState EffectiveStats {get;set;}=new();
    public LearnedAbilityView[] Skills {get;set;}=[];
    public AbilityCooldownView[] Cooldowns {get;set;}=[];
    public AbilityBuffView[] Buffs {get;set;}=[];
    public AbilityAilmentView[] Ailments {get;set;}=[];
}
[MemoryPackable,GenerateTypeScript,WirePacket(46,false)]
public partial class AbilityResult
{
    public int WorldId {get;set;}
    public int ChannelId {get;set;}
    public int MapId {get;set;}
    public Guid InstanceId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(0,long.MaxValue)] public long ServerTick {get;set;}
    public Guid CharacterId {get;set;}
    public string ContentHash {get;set;}="";
    public Guid OperationId {get;set;}
    [WireRange(0,3)] public int Action {get;set;}
    public bool Accepted {get;set;}
    public string Code {get;set;}="";
    public string Status {get;set;}="";
    [WireRange(0,long.MaxValue)] public long StatsRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long InventoryRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long SkillRevision {get;set;}
    [WireRange(0,long.MaxValue)] public long EffectRevision {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(47,false)]
public partial class AbilityEvent
{
    public int WorldId {get;set;}
    public int ChannelId {get;set;}
    public int MapId {get;set;}
    public Guid InstanceId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(0,long.MaxValue)] public long ServerTick {get;set;}
    public string ContentHash {get;set;}="";
    public Guid OperationId {get;set;}
    [WireRange(1,9_000_000_000_000)] public long CastSequence {get;set;}
    [WireRange(1,int.MaxValue)] public int SkillId {get;set;}
    [WireRange(1,255)] public int SkillLevel {get;set;}
    [WireRange(0,12)] public int Effect {get;set;}
    [WireRange(-1,1)] public int Direction {get;set;}
    public Guid EffectInstanceId {get;set;}
    [WireRange(0,int.MaxValue)] public int SourceSlot {get;set;}
    [WireRange(1,int.MaxValue)] public int SourceGeneration {get;set;}
    public AbilityTargetView[] Targets {get;set;}=[];
}
