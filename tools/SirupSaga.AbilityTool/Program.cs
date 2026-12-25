using System.Text.Json;
using SirupSaga.Content;

static void Check(bool valid, string code) { if (!valid) throw new InvalidDataException(code); }
static void Fails(Action work, string code)
{
    try { work(); }
    catch (AbilityException error) when (error.Code == code) { return; }
    catch (InventoryException error) when (error.Code == code) { return; }
    throw new InvalidDataException("거절하지 않은 경계다: " + code);
}
var items = ItemRules.Load("content/rules/items.json");
var combat = CombatRules.Load("content/rules/combat.json");
var rules = AbilityRules.Load("content/rules/abilities.json", items);
var recoveryDefinition = rules.Definition(1001);
var speedDefinition = rules.Definition(1002);
Fails(() => new AbilityRules("cycle-check", items,
    [recoveryDefinition with { Prerequisites = [new(1002, 1)] },
     speedDefinition with { Prerequisites = [new(1001, 1)] }],
    new Dictionary<int, int[]> { [0] = [0] }), "ability_prerequisite_cycle");
var basis = new CharacterBaseStats(10, 100, 0, 100, 50, 5, 5, 12, 5, 4, 4);
var empty = new InventorySnapshot(1, new(), []);
var state = new AbilityCharacterState(basis, new(70, 40), empty, 1000, AbilitySnapshot.Empty);
var actorId = Guid.NewGuid().ToString("N");
AbilityIntent Intent(AbilityAction action, int skill = 0, int amount = 0, AbilityStat stat = 0,
    long sequence = 0, Guid buff = default) => new(Guid.NewGuid(), action, stat, skill, amount,
        sequence, action == AbilityAction.Cast ? 1 : 0, [], buff, 0, 1, 0, 0);

Fails(() => rules.AllocateAp(state with { BaseStats = basis with { Ap = 0 } }, AbilityStat.Strength, 1), "insufficient_ap");
Fails(() => rules.AllocateAp(state with { BaseStats = basis with { Strength = 32766 } }, AbilityStat.Strength, 2), "ability_stat_limit");
Check(state.BaseStats.Ap == 5 && state.BaseStats.Strength == 12, "AP 실패가 원래 상태를 변경했다.");
var hpAp = rules.AllocateAp(state, AbilityStat.MaxHp, 1).Character;
Check(hpAp.Vitals == state.Vitals && hpAp.BaseStats.Ap == 4 && hpAp.BaseStats.MaxHp > 100, "최대 HP 분배가 무료 회복하거나 AP를 보존했다.");
Fails(() => rules.AllocateSp(state, 2001005, 1), "ability_job_forbidden");
var learned = rules.AllocateSp(state, 1000001, 1).Character;
Check(learned.BaseStats.Sp == 4 && learned.Abilities.SkillRevision == 1 && learned.Abilities.Skills.Single().Level == 1, "SP 증가와 차감이 분리됐다.");
Fails(() => rules.AllocateSp(state with { BaseStats = basis with { Job = 110 } }, 1101004, 1), "ability_prerequisite");
foreach(var unsupported in rules.Definitions.Where(skill=>!skill.Executable))
    Fails(() => rules.AllocateSp(state with { BaseStats = basis with { Job = unsupported.JobId } }, unsupported.SkillId, 1), "ability_data_missing");

var shield = state with { BaseStats = basis with { Job = 130 },
    Abilities = new(1, 0, 0, [new(1301007, 30)], [], []) };
var sword = items.CreateItem(1302000, 1, Guid.NewGuid(), _ => 0) with
    { Slot = -11, Stats = new(MaxHp: 20, WeaponAttack: 10) };
shield = shield with { Inventory = empty with { Items = [sword] } };
var shielded = rules.PlanCast(shield, Intent(AbilityAction.Cast, 1301007, sequence: 1), 1000, actorId).Character;
Check(rules.EffectiveStats(shielded).MaxHp == 180 && shielded.Vitals.Hp == 70,
    "HyperBody가 장비 HP까지 곱하거나 시전으로 HP를 회복했다.");
shielded = shielded with { Vitals = shielded.Vitals with { Hp = 170 } };
Check(rules.EffectiveStats(shielded).Hp == 170, "유효한 buff HP를 장비 상한으로 거절했다.");
var expired = rules.Expire(shielded, 11000).Character;
Check(expired.Vitals.Hp == 120 && expired.Inventory.Items.Single().Stats.MaxHp == 20 && expired.BaseStats.MaxHp == 100,
    "buff 만료가 기본치·장비를 변경하거나 최종 상한 밖 HP를 보존했다.");
var dead = shielded with { Vitals = new(0, 20) };
var grownDead = rules.AddExperience(dead, combat, combat.ExpToNext(10), () => 1).Character;
Check(grownDead.BaseStats.Level == 11 && grownDead.Vitals == dead.Vitals, "사망 기여자의 레벨업이 명시 부활을 우회했다.");

var rogue = state with { BaseStats = basis with { Job = 400 },
    Abilities = new(1, 0, 0, [new(4001344, 1)], [], []),
    Inventory = empty with { Items = [items.CreateItem(2070000, 1, Guid.NewGuid(), _ => 0)] } };
string beforeCost = JsonSerializer.Serialize(rogue);
Fails(() => rules.PlanCast(rogue, Intent(AbilityAction.Cast, 4001344, sequence: 1), 1000, actorId, 2070000), "ability_item_or_projectile_missing");
Check(JsonSerializer.Serialize(rogue) == beforeCost, "뒤의 탄환 부족이 앞선 MP·아이템·cooldown을 일부 변경했다.");
var oldArrow = new AbilityBuff(Guid.NewGuid(), actorId, 3101004, 1, rules.Definition(3101004).StackGroup, 1, 1000,
    Guid.NewGuid(), rules.Version, new(), SoulArrow: true);
var archer = state with { BaseStats = basis with { Job = 310 }, Abilities = new(1, 1, 0, [new(3101005, 1)], [], [oldArrow]) };
Fails(() => rules.PlanCastCosts(archer, Intent(AbilityAction.Cast, 3101005, sequence: 1), 1000, 0, true), "ability_projectile_required");
Fails(() => rules.PlanCastCosts(archer with { Abilities = archer.Abilities with { Buffs = [] } },
    Intent(AbilityAction.Cast, 3101005, sequence: 1), 1000, 2070000), "ability_projectile_incompatible");
Fails(() => rules.PlanCastCosts(rogue with { Abilities = rogue.Abilities with { Buffs = [oldArrow with { ExpiresAt = 2000 }] } },
    Intent(AbilityAction.Cast, 4001344, sequence: 1), 1000, 2070000, true), "ability_item_or_projectile_missing");
var guard = AbilityCombatRules.Guard(new(50, 10), 100, 80, 0, 0);
Check(guard.Vitals == new CharacterVitals(0, 0) && guard.MpConsumed == 10 && guard.HpDamage == 50,
    "부족 MP MagicGuard가 소비하지 않은 MP만큼 피해를 무상 흡수했다.");
var partyRogue = rogue with { Abilities = new(1,0,0,[new(4101004,1)],[],[]), BaseStats = basis with { Job = 410 } };
var partyHaste = rules.PlanCast(partyRogue,Intent(AbilityAction.Cast,4101004,sequence:1),1000,actorId);
var sharedHaste = rules.ApplyPartyCast(state,partyHaste,1000);
Check(sharedHaste.Abilities.Buffs.Single().SourceCharacterId==actorId && sharedHaste.Abilities.LastCastSequence==0 &&
    sharedHaste.Abilities.Cooldowns.Length==0 && sharedHaste.Vitals.Mp==state.Vitals.Mp &&
    rules.EffectiveBonuses(sharedHaste).Speed>rules.EffectiveBonuses(state).Speed,
    "파티 버프가 시전자 출처를 잃거나 대상 비용·sequence를 소비하거나 실제 속도를 바꾸지 않았다.");
Fails(()=>rules.ApplyPartyCast(state,partyHaste,partyHaste.Character.Abilities.Buffs.Single().ExpiresAt),"ability_effect_expired");
var dispeller=state with {BaseStats=basis with {Job=231},Abilities=new(1,0,0,[new(2311001,1)],[],[])};
if (!rules.Definition(2311001).Executable)
    Fails(()=>rules.PlanCast(dispeller,Intent(AbilityAction.Cast,2311001,sequence:1),1000,actorId),"ability_data_missing");
Fails(() => rules.ValidateCharacterState(archer with { Abilities = archer.Abilities with
    { Buffs = [oldArrow with { MagicGuardPercent = 101 }] } }), "invalid_ability_identity");
var dragon = rules.Definition(2311006);
var mageStats = (basis with { Job = 231, Intelligence = 100 }).WithVitals(new(70, 40));
int dragonDamage = AbilityCombatRules.Damage(new(mageStats, new(), AbilityWeapon.Staff,
    dragon, dragon.Levels[0]), new(100100, "검증 몬스터", 1, 1000, 1, 1, 0), 0, 0, _ => 5_000_000);
Check(dragonDamage > 0, "마법 소환이 물리 공격력 0 경로를 사용했다.");

var beginner = state with { BaseStats = basis with { Job = 0 }, Vitals = new(20, 40),
    Abilities = new(1, 0, 0, [new(1001, 1)], [], []) };
var recovery1 = rules.PlanCast(beginner, Intent(AbilityAction.Cast, 1001, sequence: 1), 1000, actorId).Character;
var recovery2 = rules.PlanCast(recovery1, Intent(AbilityAction.Cast, 1001, sequence: 2), 2000, actorId).Character;
var old = recovery1.Abilities.Buffs.Single(); var current = recovery2.Abilities.Buffs.Single();
Fails(() => rules.RecoveryTick(recovery2, old.InstanceId, old.ExpiresAt, old.NextRecoveryAt, 3000), "stale_recovery_tick");
var ticked = rules.RecoveryTick(recovery2, current.InstanceId, current.ExpiresAt, current.NextRecoveryAt, 3000).Character;
Check(ticked.Vitals.Hp == 25 && ticked.Abilities.Buffs.Single().NextRecoveryAt == 4000, "회복 tick이 누락되거나 오프라인 시간을 몰아서 회복했다.");
Fails(() => rules.RecoveryTick(ticked, current.InstanceId, current.ExpiresAt, current.NextRecoveryAt, 3000), "stale_recovery_tick");

var npcs = NpcRules.Load("content/rules/npcs.json", items, combat, "ability-tool", rules);
var novice = new NpcCharacterState(basis with { Job = 0 }, state.Vitals, empty, 0,
    new(0, 20000, 30000, 0, 1), new(0, []), AbilitySnapshot.Empty);
NpcIntent NpcInput(NpcConversation c, NpcCharacterState s, NpcAction action) => new(Guid.NewGuid(), c.ConversationId,
    c.StepId, action, 0, 0, "", Guid.Empty, 0, 0, s.Inventory.Revision, 0);
var dialogue = npcs.Open(1022000, Guid.NewGuid(), novice, null, 1000).Conversation;
dialogue = npcs.Advance(dialogue, NpcInput(dialogue, novice, NpcAction.Next), novice, null, _ => 0, 1000).NextConversation;
var occupied = items.CreateItem(1302000, 1, Guid.NewGuid(), _ => 0);
var noRoom = novice with { Inventory = empty with { Capacity = new(1), Items = [occupied] } };
Fails(() => npcs.Advance(dialogue, NpcInput(dialogue, noRoom, NpcAction.Yes), noRoom, null, _ => 0, 1000), "inventory_full");
Check(noRoom.BaseStats.Job == 0 && noRoom.Inventory.Items.Single().InstanceId == occupied.InstanceId,
    "시작 무기 지급 실패가 전직만 확정했다.");
var promoted = npcs.Advance(dialogue, NpcInput(dialogue, novice, NpcAction.Yes), novice, null, _ => 0, 1000).Character;
Check(promoted.BaseStats.Job == 100 && promoted.Inventory.Items.Single().ItemId == 1302000 &&
    promoted.BaseStats.Sp == novice.BaseStats.Sp && promoted.BaseStats.MaxHp == novice.BaseStats.MaxHp &&
    promoted.Inventory.Capacity == novice.Inventory.Capacity, "전직이 실제 setter에 없는 SP·가방·최대 HP를 지급했다.");

// booster prerequisite를 무시하거나 sword skill을 axe에 적용하면 실제 발동 제한이 깨진다.
var fighter = state with { BaseStats = basis with { Job = 110, Sp = 10 },
    Abilities = new(1, 0, 0, [new(1100000,5),new(1101004,1),new(4001334,1)], [], []) };
var boosted = rules.PlanCast(fighter, Intent(AbilityAction.Cast,1101004,sequence:1),1000,actorId).Character;
Check(boosted.Abilities.Buffs.Single().Booster == 2, "booster 필드가 설치되지 않았다.");
var rogueWithBooster = rogue with { Inventory = empty with { Items = [items.CreateItem(2070000,10,Guid.NewGuid(),_=>0)] },
    Abilities = rogue.Abilities with { Buffs = boosted.Abilities.Buffs } };
var accelerated = rules.PlanCastCosts(rogueWithBooster, Intent(AbilityAction.Cast,4001344,sequence:1),1000,2070000);
Check(accelerated.Character.Abilities.Cooldowns.Single().ReadyAt == 1560, "booster가 새 공격 간격에 적용되지 않았다.");
Fails(()=>rules.PlanCastCosts(accelerated.Character,Intent(AbilityAction.Cast,4001344,sequence:2),1559,2070000),"ability_cooldown");
Fails(()=>AbilityCombatRules.ValidateWeapon(rules.Definition(1101004),AbilityWeapon.Axe),"ability_weapon_required");
Check(AbilityCombatRules.LearnedMastery(111,AbilityWeapon.Sword,fighter.Abilities)==20 &&
    AbilityCombatRules.LearnedMastery(111,AbilityWeapon.Axe,fighter.Abilities)==0,
    "mastery가 다른 무기 계보에 적용되었다.");
var monster = new MobCombatRule(100100,"검증 몬스터",1,10000,1,1,0);
var strike = rules.Definition(4201005);
var swordSpec = new AbilityDamageSpec((basis with {Job=111,Strength=120,Dexterity=20}).WithVitals(new(70,40)),
    new(WeaponAttack:100),AbilityWeapon.Sword,strike,strike.Levels[0]);
Check(AbilityCombatRules.Damage(swordSpec with {Skill=strike with {SkillId=1111008}},monster,0,0,_=>0) <
    AbilityCombatRules.Damage(swordSpec with {Skill=strike with {SkillId=1111008},Abilities=fighter.Abilities},monster,0,0,_=>0),
    "mastery 값이 실제 최소 공격력에 적용되지 않았다.");
// 증폭과 몬스터 debuff의 순수 계약을 운영 허가 여부와 분리해서 검증한다.
using var abilityPack=JsonDocument.Parse(File.ReadAllBytes("content/rules/abilities.json"));
var lineage=abilityPack.RootElement.GetProperty("jobLineage").EnumerateObject().ToDictionary(v=>int.Parse(v.Name),
    v=>v.Value.EnumerateArray().Select(p=>p.GetInt32()).ToArray());
var amplifiedRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(v=>
    v.SkillId == 1201006 ? v with {RuntimeSupported=true,Effect=AbilityEffect.Debuff} :
    v.SkillId is 2110001 or 2210001 ? v with {RuntimeSupported=true} : v).ToArray(),lineage);
var threatening=state with {BaseStats=basis with {Job=120},Abilities=new(1,0,0,[new(1201006,1)],[],[])};
Fails(()=>amplifiedRules.PlanCast(threatening,Intent(AbilityAction.Cast,1201006,sequence:1),1000,actorId),
    "ability_target_required");
var targetIntent=Intent(AbilityAction.Cast,1201006,sequence:1) with {Targets=[new(1,1)]};
var threatened=amplifiedRules.PlanCast(threatening,targetIntent,1000,actorId);
Check(threatened.Skill?.Effect==AbilityEffect.Debuff && threatened.Character.Abilities.Buffs.Length==0,
    "몬스터 debuff를 플레이어 자기 버프로 잘못 설치했다.");
var amplifiedMage=state with {BaseStats=basis with {Job=211,Intelligence=100},Vitals=new(70,6),
    Abilities=new(1,0,0,[new(2110001,1),new(2001005,1)],[],[])};
Fails(()=>amplifiedRules.PlanCastCosts(amplifiedMage,Intent(AbilityAction.Cast,2001005,sequence:1),1000),
    "insufficient_ability_resources");
Check(amplifiedMage.Vitals.Mp==6 && amplifiedMage.Abilities.Cooldowns.Length==0,
    "증폭된 MP 부족이 MP·cooldown을 부분 변경했다.");
var magicSpec=new AbilityDamageSpec(amplifiedMage.BaseStats.WithVitals(new(70,40)),new(),AbilityWeapon.Staff,
    rules.Definition(2001005),rules.Definition(2001005).Levels[0]);
Check(AbilityCombatRules.Damage(magicSpec with {Abilities=amplifiedMage.Abilities},monster,0,0,_=>0) >
    AbilityCombatRules.Damage(magicSpec,monster,0,0,_=>0),"마법 증폭이 비용만 늘리고 피해에는 적용되지 않았다.");
var mesosGuard = rules.Definition(4211005).Levels[19];
Check(AbilityCombatRules.Guard(new(100,40),50,0,0,0,100,mesosGuard.X,mesosGuard.Y)
    is {HpDamage:30,MesosConsumed:20}, "메소 가드 흡수가 비용과 분리되었다.");
var recoveryRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>AbilityRules.IsRecoveryPassive(skill.SkillId)?skill with{RuntimeSupported=true}:skill).ToArray(),lineage);
var endureState=state with{BaseStats=basis with{Job=100,Sp=5},Abilities=new(1,0,0,[new(1000002,5)],[],[])};
var scheduled=recoveryRules.InitializeRecoveryTimers(endureState,1000,Guid.NewGuid()).Character;
var naturalTimer=scheduled.Abilities.RecoveryTimers!.Single(timer=>timer.SkillId==1000002);
var resumed=recoveryRules.PassiveRecoveryTick(scheduled,naturalTimer.InstanceId,naturalTimer.NextRecoveryAt,0,999999,"idle").Character;
Check(resumed.Vitals.Hp==scheduled.Vitals.Hp+5&&resumed.Abilities.RecoveryTimers!.Single(timer=>timer.SkillId==1000002).NextRecoveryAt==1009999&&
    resumed.Abilities.RecoveryTimers!.Single(timer=>timer.SkillId==1000002).TickSequence==1,"오프라인 recovery가 경과시간만큼 자원을 몰아서 회복했다.");
Fails(()=>recoveryRules.PassiveRecoveryTick(resumed,naturalTimer.InstanceId,naturalTimer.NextRecoveryAt,0,999999,"idle"),"stale_passive_recovery_tick");
var walking=recoveryRules.PassiveRecoveryTick(scheduled,naturalTimer.InstanceId,naturalTimer.NextRecoveryAt,0,naturalTimer.NextRecoveryAt,"walk").Character;
Check(walking.Vitals==scheduled.Vitals&&walking.Abilities.RecoveryTimers!.Single(timer=>timer.SkillId==1000002).TickSequence==1,"이동 중 자연회복을 적용하거나 시계를 누적했다.");
Fails(()=>recoveryRules.PassiveRecoveryTick(scheduled with{Vitals=new(0,40)},naturalTimer.InstanceId,naturalTimer.NextRecoveryAt,0,naturalTimer.NextRecoveryAt,"idle"),"stale_passive_recovery_tick");
var upgraded=recoveryRules.Execute(scheduled,Intent(AbilityAction.AllocateSp,1000002) with{Amount=1},2000,actorId).Character;
Check(upgraded.Abilities.RecoveryTimers!.Single(timer=>timer.SkillId==1000002).Level==6&&upgraded.Abilities.RecoveryTimers!.Single(timer=>timer.SkillId==1000002).InstanceId!=naturalTimer.InstanceId,
    "SP 상승이 이전 레벨의 recovery clock을 보존했다.");
Fails(()=>recoveryRules.PassiveRecoveryTick(upgraded,naturalTimer.InstanceId,naturalTimer.NextRecoveryAt,0,naturalTimer.NextRecoveryAt,"idle"),"stale_passive_recovery_tick");
// CL34 기본 자연 회복: 패시브가 없어도 timer(SkillId 0)가 생기고, 쉴 때만 최대치 1/40(최소 1, 상한 HP400·MP1000)을 한 번씩 회복한다.
var restingBeginner=state with{BaseStats=basis with{Job=0},Vitals=new(10,5),Abilities=AbilitySnapshot.Empty};
Check(!AbilityRules.HasBaseRecoveryTimer(restingBeginner),"기본 회복 timer 시험 준비");
var rested=recoveryRules.InitializeRecoveryTimers(restingBeginner,1000,Guid.NewGuid()).Character;
var baseTimer=rested.Abilities.RecoveryTimers!.Single();
Check(baseTimer.SkillId==AbilityRules.BaseRecoverySkillId&&recoveryRules.InitializeRecoveryTimers(rested,5000,Guid.NewGuid()).Code=="RecoveryTimersUnchanged","기본 회복 timer 예약이 반복되거나 시계를 바꾼다.");
var maxima=recoveryRules.EffectiveStats(rested);
var idleTick=recoveryRules.PassiveRecoveryTick(rested,baseTimer.InstanceId,baseTimer.NextRecoveryAt,0,999999,"idle").Character;
Check(idleTick.Vitals.Hp==10+Math.Max(1,maxima.MaxHp/40)&&idleTick.Vitals.Mp==5+Math.Max(1,maxima.MaxMp/40)&&
    idleTick.Abilities.RecoveryTimers!.Single().NextRecoveryAt==1009999,"기본 회복량·오프라인 누적 금지가 맞지 않다.");
Fails(()=>recoveryRules.PassiveRecoveryTick(idleTick,baseTimer.InstanceId,baseTimer.NextRecoveryAt,0,999999,"idle"),"stale_passive_recovery_tick");
Check(rested.Abilities.EffectRevision==restingBeginner.Abilities.EffectRevision&&idleTick.Abilities.EffectRevision==rested.Abilities.EffectRevision,
    "기본 회복 timer 생성·tick이 EffectRevision을 올려 쉬는 중 사용자 요청과 충돌한다.");
foreach(var busy in new[]{"walk","attack","jump"})
    Check(recoveryRules.PassiveRecoveryTick(rested,baseTimer.InstanceId,baseTimer.NextRecoveryAt,0,baseTimer.NextRecoveryAt,busy).Character.Vitals==rested.Vitals,"이동·공격 중 기본 회복: "+busy);
Fails(()=>recoveryRules.PassiveRecoveryTick(rested with{Vitals=new(0,5)},baseTimer.InstanceId,baseTimer.NextRecoveryAt,0,baseTimer.NextRecoveryAt,"idle"),"stale_passive_recovery_tick");
var giant=rested with{BaseStats=rested.BaseStats with{MaxHp=30000,MaxMp=30000}};
var capped=recoveryRules.PassiveRecoveryTick(giant,baseTimer.InstanceId,baseTimer.NextRecoveryAt,0,baseTimer.NextRecoveryAt,"climb").Character;
Check(capped.Vitals.Hp==10+AbilityRules.BaseRecoveryHpCap&&capped.Vitals.Mp==5+30000/40,"최대 HP 1/40이 원본 서버 상한 HP400을 넘거나 MP 회복이 맞지 않다.");

var ailmentRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>skill.SkillId==2311001?skill with{RuntimeSupported=true}:skill).ToArray(),lineage);
var ailmentSpecs=new MobAilmentRule[]{new(120,1,10000,100),new(121,1,10000,100,50),new(122,1,10000,100),new(124,1,10000,100,50),new(125,1,10000,100,100)};
var diseased=ailmentRules.InflictAilments(dispeller with{Abilities=dispeller.Abilities with{Buffs=sharedHaste.Abilities.Buffs}},ailmentSpecs,Guid.NewGuid(),1000);
var poison=diseased.Abilities.Ailments!.Single(ailment=>ailment.Kind==PlayerAilmentKind.Poison);
var poisoned=ailmentRules.PoisonTick(diseased,poison.InstanceId,poison.ExpiresAt,poison.NextTickAt,0,9000).Character;
Check(poisoned.Vitals.Hp==1&&poisoned.Abilities.Ailments!.Single(ailment=>ailment.Kind==PlayerAilmentKind.Poison).NextTickAt==10000,
    "독이 사망시키거나 오프라인 tick을 누적했다.");
Fails(()=>ailmentRules.PoisonTick(poisoned,poison.InstanceId,poison.ExpiresAt,poison.NextTickAt,0,9000),"stale_poison_tick");
var refreshed=ailmentRules.InflictAilments(diseased,[ailmentSpecs[4]],Guid.NewGuid(),2000);
Fails(()=>ailmentRules.PoisonTick(refreshed,poison.InstanceId,poison.ExpiresAt,poison.NextTickAt,0,3000),"stale_poison_tick");
var cured=ailmentRules.PlanCast(diseased,Intent(AbilityAction.Cast,2311001,sequence:1),2000,actorId).Character;
Check(cured.Abilities.Ailments!.Length==0&&cured.Abilities.Buffs.SequenceEqual(diseased.Abilities.Buffs)&&cured.Vitals.Mp<diseased.Vitals.Mp,
    "Dispel이 Seal 아래 시전되지 않거나 유익한 buff를 지우거나 비용 없이 cure했다.");
Check(ailmentRules.Expire(diseased,11000).Character.Abilities.Ailments!.Length==0&&
    !AbilityRules.HasAilment(diseased.Abilities,PlayerAilmentKind.Seal,11000),"만료 질병이 행동을 제한했다.");
Check(ailmentRules.AddExperience(diseased,combat,100,()=>1).Character.BaseStats.Exp==diseased.BaseStats.Exp+50,
    "Curse가 실제 경험치에 적용되지 않았다.");
var accurateSpec=swordSpec with{Skill=strike with{SkillId=1111008},Stats=swordSpec.Stats with{Dexterity=100},Now=2000};
var evasive=monster with{Avoidability=50};
Check(AbilityCombatRules.Damage(accurateSpec,evasive,0,0,_=>0)>0&&
    AbilityCombatRules.Damage(accurateSpec with{Abilities=diseased.Abilities},evasive,0,0,_=>0)==0&&
    AbilityCombatRules.Damage(accurateSpec with{Abilities=diseased.Abilities,Now=11000},evasive,0,0,_=>0)>0,
    "Darkness가 실제 명중에 적용되지 않거나 만료 뒤에도 명중을 낮췄다.");
var consumptionRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>skill.SkillId is 4110000 or 1311005?skill with{RuntimeSupported=true}:skill).ToArray(),lineage);
var alchemist=state with{BaseStats=basis with{Job=411},Abilities=new(1,0,0,[new(4110000,30)],[],[])};
var potionItem=items.CreateItem(2000000,2,Guid.NewGuid(),_=>0) with{Slot=1};
var potionInventory=empty with{Items=[potionItem]};
var augmentedPotion=items.PlanUse(potionInventory,potionItem.InstanceId,basis,new(20,40),1000,basis.WithVitals(new(20,40)),consumptionRules.PotionRecoveryPercent(alchemist));
Check(augmentedPotion.Vitals!.Hp==100&&augmentedPotion.Snapshot.Items.Single().Quantity==1,"알케미스트 물약 증폭이 상한을 넘거나 물약을 여러 개 소비했다.");
Fails(()=>items.PlanUse(potionInventory,potionItem.InstanceId,basis,new(20,40),1000,basis.WithVitals(new(20,40)),int.MaxValue),"invalid_recovery_percent");
var sacrificeState=state with{BaseStats=basis with{Job=131},Vitals=new(6,40),Abilities=new(1,0,0,[new(1311005,1)],[],[])};
var sacrificeIntent=Intent(AbilityAction.Cast,1311005,sequence:1) with{Targets=[new(1,1)]};
Fails(()=>consumptionRules.PlanCast(sacrificeState,sacrificeIntent,1000,actorId),"insufficient_ability_resources");
Check(sacrificeState.Vitals==new CharacterVitals(6,40)&&sacrificeState.Abilities.LastCastSequence==0,"부족HP 사크리파이스가 자원·sequence를 일부 소비했다.");
Fails(()=>AbilityCombatRules.ValidateWeapon(consumptionRules.Definition(1311005),AbilityWeapon.Sword),"ability_weapon_required");
var bowKnock=new AbilityDamageSpec(accurateSpec.Stats with{Job=310},new(WeaponAttack:10),AbilityWeapon.Bow,rules.Definition(3101003),rules.Definition(3101003).Levels[0]);
Check(AbilityCombatRules.Damage(bowKnock,monster,0,0,_=>0)==AbilityCombatRules.Damage(bowKnock with{Weapon=AbilityWeapon.Crossbow,Skill=rules.Definition(3201003)},monster,0,0,_=>0)&&
    AbilityCombatRules.Damage(bowKnock,monster,0,0,_=>0)<AbilityCombatRules.Damage(bowKnock with{Skill=bowKnock.Skill with{SkillId=1111008}},monster,0,0,_=>0),"PowerKnockback가 일반 원거리 피해 또는 다른 crossbow배율을 사용했다.");
Fails(()=>AbilityCombatRules.ValidateWeapon(rules.Definition(3101003),AbilityWeapon.Crossbow),"ability_weapon_required");
var drainRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>skill.SkillId==4101005?skill with{RuntimeSupported=true}:skill).ToArray(),lineage);
var draining=state with{BaseStats=basis with{Job=410},Vitals=new(20,40),Abilities=new(1,0,0,[new(4101005,1)],[],[])};
Check(drainRules.DrainVitals(draining,1,int.MaxValue).Hp==70,"Drain이유효최대HP절반회복상한을넘었다.");
Fails(()=>drainRules.DrainVitals(draining with{Vitals=new(0,40)},1,100),"ability_hit_target_unavailable");
var mesosBuff=partyHaste.Character.Abilities.Buffs.Single() with{SkillId=4111001,Level=20,ExpiresAt=2000};
var mesosSnapshot=AbilitySnapshot.Empty with{Buffs=[mesosBuff,mesosBuff with{InstanceId=Guid.NewGuid(),Level=10}]};
Check(AbilityRules.MesosWithMesoUp(100,mesosSnapshot,1000)==140&&AbilityRules.MesosWithMesoUp(100,mesosSnapshot,2000)==100,
    "MesoUp가중첩합산되거나만료뒤메소를증폭했다.");
var eaterRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>skill.SkillId is 2100000 or 2200000 or 2300000?skill with{RuntimeSupported=true}:skill).ToArray(),lineage);
foreach(var(job,skillId)in new[]{(210,2100000),(211,2100000),(220,2200000),(221,2200000),(230,2300000),(231,2300000)})
{
    var eater=state with{BaseStats=basis with{Job=job},Abilities=new(1,0,0,[new(skillId,20)],[],[])};
    Check(eaterRules.LearnedMpEater(eater)?.SkillId==skillId&&eaterRules.MpEaterVitals(eater,skillId,20,int.MaxValue).Mp==50,
        "MP eater전직계보가틀리거나int범위회복이현재MP상한을넘었다.");
    Fails(()=>eaterRules.MpEaterVitals(eater with{Vitals=new(0,40)},skillId,20,3),"ability_hit_target_unavailable");
}
Check(AbilityRules.MpEaterAmount(10,1,20)==1&&AbilityRules.MpEaterAmount(10,0,20)==0,"MP eater가현재mobMP보다많이탈취했다.");
var chargeRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>skill.SkillId is>=1211002 and<=1211008?skill with{RuntimeSupported=true,StackGroup=AbilityElementRules.IsCharge(skill.SkillId)?"element-charge":skill.StackGroup}:skill).ToArray(),lineage);
var chargedState=state with{BaseStats=basis with{Job=121},Inventory=empty with{Items=[items.CreateItem(1302000,1,Guid.NewGuid(),_=>0) with{Slot=-11}]},
    Abilities=new(1,0,0,[new(1211003,1),new(1211005,1),new(1211002,1)],[],[])};
var fireCharge=chargeRules.PlanCast(chargedState,Intent(AbilityAction.Cast,1211003,sequence:1),1000,actorId).Character;
var iceCharge=chargeRules.PlanCast(fireCharge,Intent(AbilityAction.Cast,1211005,sequence:2),2000,actorId).Character;
Check(iceCharge.Abilities.Buffs.Length==1&&iceCharge.Abilities.Buffs[0].SkillId==1211005,"동일원소charge그룹이교체되지않았다.");
var blowIntent=Intent(AbilityAction.Cast,1211002,sequence:3) with{Targets=[new(1,1)]};
var chargedBlow=chargeRules.PlanCast(iceCharge,blowIntent,3000,actorId).Character;
Check(chargedBlow.Abilities.Buffs.Length==0,"ChargeBlow가차지를소비하지않았다.");
Fails(()=>chargeRules.PlanCast(chargedState,blowIntent with{CastSequence=1},1000,actorId),"ability_charge_required");
Check(chargedState.Abilities.LastCastSequence==0&&chargedState.Vitals==state.Vitals,"무charge거절이자원을일부소비했다.");
Fails(()=>AbilityCombatRules.ValidateWeapon(chargeRules.Definition(1211004),AbilityWeapon.Sword),"ability_weapon_required");
var chargeBuff=iceCharge.Abilities.Buffs.Single();
Check(AbilityElementRules.Charge(iceCharge.Abilities,AbilityWeapon.Sword,chargeBuff.ExpiresAt) is null&&
    AbilityElementRules.Charge(iceCharge.Abilities,AbilityWeapon.Blunt,2000) is null,"만료/다른무기차지가피해에적용됐다.");
Check(AbilityElementRules.Apply(100,monster with{ElementResistances=[new(AbilityElement.Fire,100)]},AbilityElement.Fire,30)==0&&
    AbilityElementRules.Apply(100,monster with{ElementResistances=[new(AbilityElement.Fire,-50)]},AbilityElement.Fire,30)==225,
    "속성면역/약점/차지배율이같은계약으로적용되지않았다.");
var blizzardSpec=bowKnock with{Weapon=AbilityWeapon.Crossbow,Skill=rules.Definition(3211003),Level=rules.Definition(3211003).Levels[0]};
Check(AbilityCombatRules.Damage(blizzardSpec with{Abilities=AbilitySnapshot.Empty with{Skills=[new(3000001,20)]}},monster,0,0,_=>0)==
    AbilityCombatRules.Damage(blizzardSpec,monster,0,0,_=>0),"Blizzard의원본critical제외가누락됐다.");
var mortalTarget=monster with{MaxHp=1000};var mortalState=AbilitySnapshot.Empty with{Skills=[new(3110001,20)]};
Check(AbilityCombatRules.MortalBlowDamage(1,190,mortalTarget,311,AbilityWeapon.Bow,mortalState,_=>99)==190&&
    AbilityCombatRules.MortalBlowDamage(0,190,mortalTarget,311,AbilityWeapon.Bow,mortalState,_=>0)==0&&
    AbilityCombatRules.MortalBlowDamage(1,201,mortalTarget,311,AbilityWeapon.Bow,mortalState,_=>0)==1&&
    AbilityCombatRules.MortalBlowDamage(1,190,mortalTarget with{IsBoss=true},311,AbilityWeapon.Bow,mortalState,_=>0)==1&&
    AbilityCombatRules.MortalBlowDamage(1,190,mortalTarget,321,AbilityWeapon.Crossbow,mortalState,_=>0)==1,
    "MortalBlow가미스/고HP/boss/타계보를마무리했다.");
foreach(var (job,id) in new[]{(131,1310000),(211,2110000),(221,2210000),(231,2310000)})
{
    var resistance=AbilitySnapshot.Empty with{Skills=[new(id,20)]};
    Check(AbilityElementRules.ResistMagicContact(40,true,AbilityElement.Fire,job,resistance)==24&&
        AbilityElementRules.ResistMagicContact(40,false,AbilityElement.Fire,job,resistance)==40&&
        AbilityElementRules.ResistMagicContact(40,true,AbilityElement.None,job,resistance)==40&&
        AbilityElementRules.ResistMagicContact(40,true,AbilityElement.Fire,100,resistance)==40,"원소저항이physical/무원소/타계보에적용됐다.");
}
var dragonRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>skill.SkillId==1311008?skill with{RuntimeSupported=true,
    Levels=skill.Levels.Select(level=>level with{Bonuses=new(WeaponAttack:2*level.Level)}).ToArray()}:skill).ToArray(),lineage);
var bloodState=state with{BaseStats=basis with{Job=131},Vitals=new(80,40),Abilities=AbilitySnapshot.Empty with{Skills=[new(1311008,20)]}};
var blood=dragonRules.PlanCast(bloodState,Intent(AbilityAction.Cast,1311008,sequence:1),1000,actorId).Character;var bloodBuff=blood.Abilities.Buffs.Single();
var paid=dragonRules.RecoveryTick(blood,bloodBuff.InstanceId,bloodBuff.ExpiresAt,bloodBuff.NextRecoveryAt,4000).Character;
Check(paid.Vitals.Hp==60&&paid.Abilities.Buffs.Single().NextRecoveryAt==5000&&paid.Abilities.Buffs.Single().LastRecoveryTick==1,"DragonBlood가오프라인시간을누적소비했다.");
Check(dragonRules.RecoveryTick(blood with{Vitals=new(1,20)},bloodBuff.InstanceId,bloodBuff.ExpiresAt,bloodBuff.NextRecoveryAt,2000).Character.Vitals.Hp==1,"DragonBlood가HP1을살해했다.");
Fails(()=>dragonRules.RecoveryTick(blood with{Vitals=new(0,20)},bloodBuff.InstanceId,bloodBuff.ExpiresAt,bloodBuff.NextRecoveryAt,2000),"stale_recovery_tick");
Fails(()=>dragonRules.RecoveryTick(blood,bloodBuff.InstanceId,bloodBuff.ExpiresAt,bloodBuff.NextRecoveryAt,bloodBuff.ExpiresAt),"stale_recovery_tick");
var comboRules=new AbilityRules(rules.Version,items,rules.Definitions.Select(skill=>skill.SkillId is>=1111002 and<=1111006?skill with{RuntimeSupported=true}:skill).ToArray(),lineage);
var fighterCombo=state with{BaseStats=basis with{Job=111},Inventory=chargedState.Inventory,
    Abilities=AbilitySnapshot.Empty with{Skills=[new(1111002,1),new(1111003,1),new(1111005,1)]}};
var orbit=comboRules.PlanCast(fighterCombo,Intent(AbilityAction.Cast,1111002,sequence:1),1000,actorId).Character;var orbitBuff=orbit.Abilities.Buffs.Single();
Fails(()=>comboRules.GainCombo(orbit,Guid.NewGuid(),0,1000),"ability_combo_stale");
Fails(()=>comboRules.GainCombo(orbit with{Vitals=new(0,20)},orbitBuff.InstanceId,0,1000),"ability_combo_dead");
Fails(()=>comboRules.PlanCast(orbit,Intent(AbilityAction.Cast,1111003,sequence:2) with{Targets=[new(1,1)]},2000,actorId),"ability_combo_required");
for(int count=0;count<10;count++)orbit=comboRules.GainCombo(orbit,orbitBuff.InstanceId,Math.Min(9,count),2000).Character;
Check(orbit.Abilities.Buffs.Single().ComboCount==9,"combo가9상한을넘었다.");
var orbPaid=comboRules.PlanCast(orbit,Intent(AbilityAction.Cast,1111005,sequence:2) with{Targets=[new(1,1)]},3000,actorId).Character;
Check(orbPaid.Abilities.Buffs.Single().ComboCount==0,"Coma가같은계획에서orb을소비하지않았다.");
Fails(()=>comboRules.GainCombo(orbit,orbitBuff.InstanceId,9,orbitBuff.ExpiresAt),"ability_combo_stale");
Fails(()=>AbilityCombatRules.ValidateWeapon(comboRules.Definition(1111003),AbilityWeapon.Axe),"ability_weapon_required");
Fails(()=>AbilityCombatRules.ValidateWeapon(comboRules.Definition(1111006),AbilityWeapon.Sword),"ability_weapon_required");

foreach (var (npcId,secondJob) in new[] {(1022000,110),(1022000,120),(1022000,130),(1032001,210),(1032001,220),
    (1032001,230),(1012100,310),(1012100,320),(1052001,410),(1052001,420)})
{
    var candidate = novice with { BaseStats=novice.BaseStats with {Job=secondJob,Level=70} };
    var open = npcs.Open(npcId,Guid.NewGuid(),candidate,null,1000).Conversation;
    var confirm = npcs.Advance(open,NpcInput(open,candidate,NpcAction.Next),candidate,null,_=>0,1000).NextConversation;
    var advanced = npcs.Advance(confirm,NpcInput(confirm,candidate,NpcAction.Yes),candidate,null,_=>0,1000).Character;
    Check(advanced.BaseStats.Job==secondJob+1 && advanced.BaseStats.Sp==candidate.BaseStats.Sp &&
        advanced.Inventory==candidate.Inventory,"세 번째 전직이 다른 분기로 바뀌거나 보상을 중복 지급했다.");
    var low = candidate with {BaseStats=candidate.BaseStats with {Level=69}};
    var lowOpen=npcs.Open(npcId,Guid.NewGuid(),low,null,1000).Conversation;
    var rejected=npcs.Advance(lowOpen,NpcInput(lowOpen,low,NpcAction.Next),low,null,_=>0,1000);
    Check(rejected.Character.BaseStats.Job==secondJob && rejected.NextConversation.State==NpcConversationStatus.Closed,
        "70레벨 전에 세 번째 전직이 허용되었다.");
}
var regularSymbol=new AbilityBuff(Guid.NewGuid(),actorId,2311003,20,"skill:2311003",1,10000,Guid.NewGuid(),rules.Version,new(),HolySymbolPercent:20);
var gmSymbol=new AbilityBuff(Guid.NewGuid(),actorId,5101002,5,"skill:5101002",1,10000,Guid.NewGuid(),rules.Version,new(),HolySymbolPercent:10);
var combinedSymbols=AbilitySnapshot.Empty with{Buffs=[regularSymbol,gmSymbol]};
Check(AbilityRules.ExperienceWithHolySymbol(1000,combinedSymbols,2)==1300&&AbilityRules.ExperienceWithHolySymbol(1000,combinedSymbols,1)==1100&&
    AbilityRules.ExperienceWithHolySymbol(1000,combinedSymbols with{Buffs=[regularSymbol with{HolySymbolPercent=50},gmSymbol]},2)==1500,
    "일반/GM HolySymbol을 합산하지 않거나 합산 뒤 single10/party50 원본 상한을 적용하지 않았다.");
Console.WriteLine("Ability 순수 계약 PASS: AP/SP·비용 rollback·버프 HP·사망 성장·부족 MP·회복 token·전직 원자성·일반GMHS합산상한");
