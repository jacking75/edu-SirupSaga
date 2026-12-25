import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Q03 자체제작 정책이다. ID/handler 근거와 레벨 수치·선행 조건을 분리한다.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'content/evidence/skill-cards.json'), 'utf8'));
const contracts = new Map();
function group(ids, contract, effect, supported = false, scope = 0) {
  for (const id of ids) {
    if (contracts.has(id)) throw new Error(`중복 스킬 계약 ${id}`);
    contracts.set(id, { contract, effect, supported, scope });
  }
}
group([1001], 'recovery', 4, true);
group([1002,4101004,4201003], 'haste', 4, true, 1);
group([1000001,2000001], 'maximum-growth', 0, true);
group([1000002,1110000,1210000,2000000,4100002,4200001], 'passive-recovery', 0, true);
group([1100000,1100001,1200000,1200001,1300000,1300001,3100000,3200000,4100000,4200000], 'weapon-mastery', 0, true);
group([1310000,2110000,2210000,2310000], 'element-resistance', 0, true);
group([2110001,2210001], 'magic-amplification', 0, true);
group([2100000,2200000,2300000], 'mp-eater', 0, true);
group([3000000], 'accuracy-passive', 0, true);
group([3000001,4100001], 'critical', 0, true);
group([3110001,3210001], 'mortal-blow', 0, true);
group([4110000], 'alchemist', 0, true);
group([1001003,2001003,1301006,1101006,2101001,2201001,2301004,3001003], 'stat-buff', 4, true, 1);
group([1101007,1201007], 'power-guard', 4, true);
group([2001002], 'magic-guard', 4, true);
group([1301007], 'hyper-body', 4, true, 1);
group([2301003], 'invincible', 4, true);
group([3101004,3201004], 'soul-arrow', 4, true);
group([4001003], 'dark-sight', 4, true);
group([4000000], 'nimble-body-source-buff', 4, true, 1);
group([1101004,1101005,1201004,1201005,1301004,1301005,3101002,3201002,4101003,4201002,2111005,2211005], 'booster', 4, true);
group([1111002], 'combo-orbs', 4, true);
group([1211003,1211004,1211005,1211006,1211007,1211008], 'element-charge', 4, true);
group([1311008], 'dragon-blood', 4, true);
group([4111001], 'meso-up', 4, true, 1);
group([4111002], 'shadow-partner', 4, true);
group([4211003], 'pickpocket', 4, true);
group([4211005], 'meso-guard', 4, true);
group([2311003], 'holy-symbol', 4, true, 1);
group([2301002], 'heal', 5, true, 1);
group([4211001], 'chakra', 5, true);
group([2311001], 'dispel', 6, true, 1);
group([2311004], 'party-resurrection', 11, true, 1);
group([2311002], 'mystic-door', 12, true, 1);
group([2311006], 'dragon-summon', 7, true, 1);
group([3111005,3211005], 'bird-summon-stun', 7, true, 1);
group([3111002,3211002], 'puppet-aggro', 7, true, 1);
group([2111003], 'poison-mist', 8, true, 1);
group([1111007,1311007], 'mob-crash', 10, true, 1);
group([1211009], 'magic-crash', 10, true, 1);
group([1201006,2101003,2201003,2111004,2211004,4001002,4111003], 'mob-debuff', 10, true, 1);
group([2311005], 'doom-transformation', 10, true, 1);
group([2001004,2001005,2101004,2301005,2111002,2211003,2201005,2111006,2211006], 'magic-attack', 3, true, 1);
group([2101005], 'poison-breath', 3, true, 1);
group([2201004,2211002], 'magic-freeze', 3, true, 1);
group([4001334,4201005,4211004], 'melee-attack', 1, true);
group([1111003,1111004,1111005,1111006], 'combo-finisher', 1, true);
group([1111008,1311006], 'stun-attack', 1, true, 1);
group([1211002], 'charge-blow', 1, true);
group([1311005], 'sacrifice', 1, true);
group([3101003,3201003], 'knockback', 1, true);
group([4201004], 'steal', 1, true);
group([4211002], 'assaulter-movement', 1, true);
group([4001344,3101005,3201005,4111005], 'ranged-attack', 2, true);
group([3111004,3211003], 'elemental-arrow', 2, true, 1);
group([4101005], 'drain', 2, true);
group([4111004], 'shadow-meso', 2, true);
group([4211006], 'meso-explosion', 1, true, 1);
group([5001000], 'gm-self-haste', 4, true);
group([5001001], 'gm-roar', 1, true, 1);
group([5001002], 'gm-teleport', 9, true);
group([5101000], 'gm-heal-dispel', 6, true, 1);
group([5101001], 'gm-map-haste', 4, true, 1);
group([5101002], 'gm-map-holy-symbol', 4, true, 1);
group([5101003], 'gm-map-bless', 4, true, 1);
group([5101004], 'gm-hide', 4, true);
group([5101005], 'gm-map-resurrection', 11, true, 1);

const bonus = () => Object.fromEntries(['strength','dexterity','intelligence','luck','maxHp','maxMp',
  'weaponAttack','magicAttack','physicalDefense','magicDefense','accuracy','avoidability','hands','speed','jump'].map(name => [name, 0]));
const prerequisites = new Map([
  [1101004,[1100000,5]],[1101005,[1100001,5]],[1201004,[1200000,5]],[1201005,[1200001,5]],
  [1301004,[1300000,5]],[1301005,[1300001,5]],[3101002,[3100000,5]],[3201002,[3200000,5]],
  [4101003,[4100000,5]],[4201002,[4200000,5]],[1111003,[1111002,1]],[1111004,[1111002,1]],
  [1111005,[1111002,1]],[1111006,[1111002,1]],
]);
const skills = catalog.cards.map(card => {
  const id = card.skillId, selected = contracts.get(id);
  if (!selected) throw new Error(`효과 분류가 없는 스킬 ${id}`);
  const {effect, supported, contract} = selected;
  const scope = id === 1002 ? 0 : selected.scope;
  const max = id < 10000 ? 3 : [1000001,2000001].includes(id) ? 10 : card.declaredBaseJob % 10 === 1 || card.declaredBaseJob >= 500 ? 30 : 20;
  // 기존 pack 상한을 보존해 저장된 skill level을 깨뜨리지 않는다.
  const maximumLevel = id === 2311001 ? 20 : [1301007,2301002,2311003,2311006,2111003,3101005,1101007].includes(id) ? 30 : max;
  const levels = Array.from({length: maximumLevel}, (_, index) => {
    const level = index + 1, bonuses = bonus(); let x = 0, y = 0;
    if ([1000001,2000001].includes(id)) x = level;
    if ([1001003,2001003].includes(id)) bonuses.physicalDefense = 2 * level;
    if (id === 1301006) { bonuses.physicalDefense = 2 * level; bonuses.magicDefense = 2 * level; }
    if (id === 1101006) { bonuses.weaponAttack = level; bonuses.physicalDefense = -Math.floor(level/2); }
    if ([2101001,2201001].includes(id)) bonuses.magicAttack = level;
    if (id === 2301004) for (const key of ['weaponAttack','magicAttack','physicalDefense','magicDefense','accuracy','avoidability']) bonuses[key] = level;
    if (id === 3001003) { bonuses.accuracy = level; bonuses.avoidability = level; }
    if (id === 3000000) bonuses.accuracy = level;
    if (id === 4000000) bonuses.speed = level;
    if (id === 1002) bonuses.speed = 5 * level;
    if ([4101004,4201003].includes(id)) { bonuses.speed = 2 * level; bonuses.jump = level; }
    if (id === 1301007) { x = 2 * level; y = 2 * level; }
    if (id === 2001002) x = 4 * level;
    if ([1101007,1201007,2311003,2301003].includes(id)) x = level;
    if (id === 4211005) { x = Math.min(50, level * 2); y = 1; }
    if (id === 4111004) x = 10 * level;
    if (contract === 'knockback') x = 50 + level;
    if (contract === 'drain') x = 10 + level;
    if (contract === 'meso-up') x = 2 * level;
    if (contract === 'mp-eater') x = 10 + level;
    if (contract === 'element-charge') x = 20 + level;
    if (contract === 'mortal-blow') { x=20; y=Math.min(100,level*5); }
    if (contract === 'element-resistance') x=Math.min(60,2*level);
    if (contract === 'dragon-blood') { bonuses.weaponAttack=2*level; x=level; y=1000; }
    if (contract === 'pickpocket') { x=Math.min(100,level*5); y=Math.min(30,level); }
    if (contract === 'steal') { x=Math.min(100,level*5); y=level*2; }
    if (contract === 'meso-explosion') x=10+level;
    if (contract === 'puppet-aggro') x=100+20*level;
    if(id===5001000||id===5101001){bonuses.speed=2*level;bonuses.jump=level;}
    if(id===5101002)x=2*level;
    if(id===5101003)for(const key of ['weaponAttack','magicAttack','physicalDefense','magicDefense','accuracy','avoidability'])bonuses[key]=level;
    if (id === 3101005) x = 100;
    if (id === 1001) { x = 5 * level; y = 1000; }
    if (contract === 'booster') x = 2;
    if (contract === 'shadow-partner') { x = Math.min(50, 20 + level); y = 1; }
    if (['mob-crash','mob-debuff','magic-crash'].includes(contract)) x = Math.min(90,20+level);
    return {level, hpCost: contract === 'sacrifice' ? 5 + level : 0,
      mpCost: effect === 0 || id === 1001 ? 0 : id === 1002 ? 2 : 6 + Math.floor(level / 3),
      mesosCost: contract === 'shadow-meso' ? 10 * level : 0, itemCosts: [],
      bulletCount: effect === 2 && id !== 4111004 ? (id === 4001344 ? 2 : 1) : 0,
      cooldownMs: effect === 0 ? 0 : effect === 4 ? 500 : 700,
      durationMs: id===5001002 ? 0 : contract==='poison-breath' ? 10000 : contract==='charge-blow'||contract==='combo-finisher'||id===3211003||id===4211002 ? 1000 : [4,6,7,8,9,10,11,12].includes(effect) || ['magic-freeze','stun-attack'].includes(contract) || id===3101005 ? 10000 : 0,
      rangeX: id===5001002 ? 200 : scope === 1 ? 300 : 160, rangeY: scope === 1 ? 160 : 80,
      maximumTargets: id===5001002 ? 0 : id===2101005||id===4211002 ? 1 : scope === 1 ? 6 : id === 4201005 ? 1 : 3,
      attackCount: id===5001002 ? 0 : id === 4201005 ? 6 : [2001005,4001334,4001344].includes(id) ? 2 : 1,
      damagePercent: 100 + 5 * level, fixedDamage: id===5001001 ? 1000+100*level : 0, probability: id === 4111004 ? Math.min(50,level) : 100, bonuses, x, y, z: 0,
      bulletConsume: 0, mastery: 10 + level, magicAttack: 10 + level,
      healPercent: [2311004,5101000,5101005].includes(id) ? 100 : effect === 5 ? Math.min(100, 10 + 3 * level) : 0};
  });
  const prereq = prerequisites.get(id);
  const runtimePolicy = contract === 'mp-eater' ? '원본constant의세mage계열MPeater별칭을유지한다. Q03: 유효Magic타격마다(10+level)%maxmobMP를현재mobMP안에서탈취한다. B예약후전용014hit sameTX로현재playerMP상한까지만한번복구하고known실패는같은mobgeneration만환원한다. MP0/Query재탈취/오프라인복구는0이다. 원본handler/prob/numeric/몬스터MP배치는missing이며현재운영mobMP기본0, fixture만10이다.' :
    contract === 'meso-up' ? '원본 buffs.go의MesoUP와handlers_client.go파티전달을유지한다. Q03: kill같은TX의live dropownerbuff에서최대2*level%(상한60%)만메소드롭에한번곱하고소수버림한다. 동일KillReward/DropId 재배율과만료후배율을금지한다. 원본메소배율handler/numeric는missing이다.' :
    contract === 'drain' ? '원본 damage_calc.go:420의별도claw피해식 STR/LUK/Dex를유지한다. Q03: 실타격HP피해의(10+level)%를현재유효최대HP절반/현재HP상한으로clamp하고같은cast당전용durablehit영수증으로한번회복한다. HP0/owner변경/Query재회복을금지한다. 원본회복handler/numeric는missing이다.' :
    contract === 'knockback' ? '원본 damage_calc.go:466의bow/crossbow동일3.4/150 근접피해를유지한다. Q03: 전용무기만허용하고탄환미소비,유효타격에서50+level px를방향대로밀며서버actor bounds안으로clamp한다. 사망/구세대대상과Query재밀림은금지한다. 원본KB거리/확률수치는missing이다.' :
    contract === 'alchemist' ? '원본constant별칭을 확인했다. Q03: 현재지원하는HP/MP물약은같은Use TX에서복구량을(100+2*level)%로증폭하고최대160%/현재유효HPMP상한을적용한다. 동일receipt재회복·재소비를금지한다. 원본물약buffduration/handler는missing이고현재회복물약만적용한다.' :
    contract === 'sacrifice' ? '원본 damage_calc.go:627의물리방어무시를유지한다. Q03: spear/polearm만사용,HP비용5+level/MP기본표/100+5*level피해이며HP가비용이하이면전체거절한다.' :
    contract === 'passive-recovery' ? 'Q03: 전용RecoveryTimers로10초마다Endure HP=level/MP=max(1,level/2),MPRecovery MP=level을 회복한다. Endure idle/climb,MPRecovery idle만허용하고HP0/오프라인누적/동일tick재적용을 금지한다. 원본regen handler와수치는 missing이다.' :
    id === 4211001 ? 'Q03: HP가 최대HP 절반 미만인 살아 있는 자신만 최대HP 비율로 회복한다. 원본 Chakra handler 조건/수치가 missing이다.' :
    id === 4211005 ? 'Q03: X% 접촉 피해를 HP당 Y mesos로 흡수하고 피해/비용/영수증을 같은TX에 확정한다. 잔액부족이면 흡수하지 않는다. X/Y 수치는 자체제작이다.' :
    id === 4111004 ? '원본 damage_calc.go ShadowMeso의10*X 고정피해와 Prop 추가배율을 사용한다. Q03: X=10*level,Prop=min(50,level),표창비용0,메소비용X이다.' :
    id === 2311001 ? '원본 buffs.go cureAllDebuffs의Seal120/Darkness121/Weakness122/Curse124/Poison125만 자기와동일맵파티에서같은TX로제거하고유익한buff를보존한다. 무상태도정상MP/cooldown을소비한다. 질병수치/몬스터배치는missing이며fixture배치만자체제작했다.' :
    '레벨별 수치와 선행조건은 Q03 자체제작이다. 원본 effect handler/분류와 수치 검증을 분리한다.';
  const elementPolicy = contract === 'element-charge' ? '원본 buffs.go121~126의sword/blunt fire/ice/lightning차지와ID를유지한다. Q03: 전용무기/livecharge1개로같은그룹교체, 기본/근접피해를(120+level)%증폭한뒤명시된mob원소저항을적용한다. ice유효타격은1초동결한다. 원본배율/원소handler/NX배치는missing, 운영미지정mob저항은neutral0이며fixture만weak-50이다.' :
    contract === 'charge-blow' ? '원본ChargeBlow ID를유지한다. Q03: sword/blunt와livecharge필수, 같은castTX에서charge소비/chargeID·level을영수증확정해타격배율/원소에사용하고1초stun을설치한다. 무charge는전체비용불변거절,Query재타격/재소비금지다. 원본소비/수치handler는missing이다.' :
    contract === 'elemental-arrow' ? '원본Inferno/Blizzard ID와damage_calc.go649의Blizzard critical제외를유지한다. Q03: bowFire/crossbowIce 전용타격과기존탄환1을소비하고typed mob속성저항을적용하며Blizzard는1초freeze다. 원본원소/수치handler/NX배치는missing이며운영mob미지정저항은neutral0이다.' :
    contract === 'poison-breath' ? '원본PoisonBreath ID와monster.go311의1초비치사poison계약을유지한다. Q03: 단일대상magic1회후유효타격의동일generation에최대10초maxHP/(70-level) DOT를적용하고HP1에서중단한다. 재시전은이전동일대상poison을교체하며Query재설치·새세대피해금지다. 원본Breath연결handler/수치는missing이다.' :
    contract === 'assaulter-movement' ? '원본 damage_calc.go628의방어무시를유지한다. Q03: dagger단일유효타격후서버방향대로목표너머40px/범위상한까지충돌검증이동하고1초stun이다. 사망/미스/구세대/Query재돌진을금지하며원본돌진거리/확률handler는missing이다.' :
    contract === 'mortal-blow' ? '원본MortalBlow/Bow·Crossbow별칭과전직계보를유지한다. Q03: 유효원거리타격에서명시된비boss현재HP20%이하만level*5%(상한100%)로마무리한다. 미스/고HP/boss/무기불일치/Query재마무리는금지한다. 원본handler/확률/HPthreshold/NXboss배치는missing이며운영기존일반몹기본false다.' :
    contract === 'element-resistance' ? '원본네3차직업ElementResistance별칭/계보를유지한다. Q03: 명시된MagicAttack>0/AttackElement접촉만2*level%(상한60%)감소하며physical/무원소/타계보는그대로이다. 확정감소피해는기존contact sameTX/receipt를사용한다. 원본passive수치와원소마법mob배치는missing이며운영미지정mob은기존physical이다.' :
    contract === 'dragon-blood' ? '원본DragonBlood ID/WeaponAttack buff분류를유지한다. Q03: weaponAttack=2*level/1초HP비용level,HP1하한/HP0거절이다. 전용buff NextRecoveryAt과durable recovery영수증으로sameTX확정하며오프라인누적/同tick재소비/cancel후소비/cooldown오염을금지한다. 원본HP비용/handler/numeric는missing이다.' :
    contract === 'combo-orbs' ? '원본ComboAttack ID/buff분류를유지한다. Q03: sword/axe 전용 livebuff에서 유효 기본·근접 타격당 1 orb를 전용017 sameTX/receipt로 확정하고 최대9이다. orb당 근접피해5%이며 동일sourceoperation/Query/죽은캐릭터/oldowner/stalebuff는 추가누적0이다. buff만료·취소는 orb를 함께 제거한다. 원본카운터상한/handler/numeric는missing이다.' :
    contract === 'combo-finisher' ? '원본Panic/Coma sword·axe ID를유지한다. Q03: Panic은3/Coma는5 orb이상인 전용무기만 허용하고 같은castTX에서 현재orb전체를0으로 소비해 영수증에 고정한다. 소비orb당10% 피해추가, Panic1초 blind100%/Coma1초stun이다. 임계미달 비용불변거절/Query재소비·재타격금지이며 원본임계/handler/numeric는missing이다.' :
    contract === 'pickpocket' ? '원본 pools.go332의유효타격→확률→실제피해Y%의1..5000메소드롭계약을유지한다. 원본range루프index합산결함은복사하지않고실제damage를합산한다. Q03: dagger/도적42계보,livebuff,확률min(100,5*level),피해min(30,level)%이다. B결과를전용018 sameTX/source영수증으로한번확정하고기존pickup/가방영수증에연결한다. MesoExplosion은픽포켓재발동하지않는다. 원본X/Y/numeric는missing이다.' :
    contract === 'steal' ? '원본Steal ID를유지한다. Q03: dagger42계보의유효명중당각mobspawn generation에서한번만확률min(100,5*level)로2*level메소를훔친다. runtime별spawn token과mapinstance/handle key를018에unique보존하며실패한확률시도도같은generation재시도하지않는다. 원본Steal handler/훔칠아이템표/numeric는missing이며자체메소정책이다.' :
    contract === 'meso-explosion' ? '원본 handlers_client.go2639의실제메소드롭제거와 damage_calc.go315/constant.damage66~70의실제총액피해식을유지한다. Q03: server가현맵/범위의자기live메소드롭최대20을선택해같은castTX에서소비하고확정총액/DropId를영수증에보존한다. X=10+level,빈드롭/만료/이미pickup/다른owner는비용불변거절이며동시pickup과소비는승자1이다. Query재소비/재타격과가짜kill생성은금지한다. 원본X/NXnumeric는missing이다.' :
    contract === 'puppet-aggro' ? '원본 player.go2817의공격소환과별개puppet1개교체와 handlers_client.go4471의방향200px정지배치/HP피격분리를유지한다. Q03: HP=100+20*level,actorbounds clamp,범위내nonboss유인과player접촉대신puppet접촉이다. A의immutable lure/B의mob별피격event/C의HP합산으로race를피한다. HP0/만료/교체/퇴장·전송시삭제하며Query재생성금지다. 원본HPX/aggroAI/numeric는missing이다.' : runtimePolicy;
  const specialPolicy = contract === 'doom-transformation' ? '원본 monster.go499 MobStat.Doom과 handlers_client.go4450 분류를 유지한다. Q03: nonboss만 현재MobId/HP/MP/보상표를 보존한 임시변형으로 물리공격1/마법공격0/양방어0/회피0/이동5를 적용하고 질병생산을 멈춘다. 만료·respawn은 원래규칙을 복원한다. 임시개구리 표시는 Q03이며 충돌·피격 bounds는 유지한다. 원본변형수치/NX형상은missing이다.' :
    contract === 'party-resurrection' ? '원본 handlers_client.go4358: 같은맵 dead파티원을 최대HP로 부활하고 MP/EXP/질병을 보존한다. sorted party locks/currentmembership fence와 같은cast TX로 확정하며 무대상·living·oldowner·stale현재HP는 부분비용없이 거절한다. Query재부활0이다. 레벨별MP비용/거리/cooldown은 Q03이다.' :
    contract === 'mystic-door' ? '원본 door.go: source현재위치와 returnMap town portal의 문쌍, 문도형은같은맵전원표시/사용은owner/currentparty양방향, 재시전교체/만료/로그아웃삭제이다. Q03: 명시ReturnMapId 기본100000000/10초, 귀환맵의첫portal를town위치로선택하고source·town좌표는서버발판/bounds검증을통과해야한다. 동일귀환맵·이벤트instance는거절한다. 021 cast sameTX/Use원래receipt·현재파티/거리/ownerleaseepoch검사 후 기존local·distributed이동을사용한다. 정상samechannel transfer만문epoch를인계하고channelchange/logout/crash새owner는과거문을복원하지않는다. Full은가까운문부터128개표시/CanUse는현재파티projection이며SQL에서다시확인한다. 원본NX귀환맵/townportal할당표/duration은missing이다.' :
    contract.startsWith('gm-') ? '운영 관리자계정을 만들지 않는다. Q03: 020 AccountSkillAuthorities의 명시CanUseGmSkills/ExpiresAt을 잠근 같은TX에서만Cast/SP를 허용하고 일반계정의job/학습위장은 비용불변거절한다. 권한취소는 새명령을 거절하고 기존buff는 grantExpiresAt까지를 상한으로 한다. 원본 handlers_client.go4229의GMHaste/Bless/HS는 nonself동일맵전원,4242 GMResurrection은 dead전원fullHP·질병보존,4256 GMHealDispell은 nonself전원fullHPMP·5질병cure이다. 최대127대상초과는 전체거절한다. buffs.go149 GMHide invinciblebit는 원본이며 타사용자AOI숨김·자기반투명·cancel/만료Enter복귀는 Q03 표현정책이다. Q03: haste Speed2*level/Jump level,HS2*level%,Bless6stats level,Roar고정1000+100*level,Teleport충돌검증200px이다. 일반/GMHS 합산 뒤 single10%/party50%상한은 원본식이다. 원본관리자권한저장/레벨수치는missing이다.' : elementPolicy;
  return {skillId: id, name: card.symbol, jobId: card.declaredBaseJob, maximumLevel, effect, scope,
    stackGroup: ['haste','soul-arrow','power-guard','booster','shadow-partner','element-charge'].includes(contract) ? contract : `skill:${id}`,
    prerequisites: prereq ? [{skillId:prereq[0],level:prereq[1]}] : [], levels,runtimePolicy:specialPolicy,
    evidenceStatus:'provisional', runtimeSupported:supported, effectContract:contract,
    numericalStatus:'provisional', prerequisiteStatus:'provisional',
    effectEvidenceStatus:card.verifiedEffectKinds.length ? 'verified' : 'inferred',
    effectEvidence:card.sourceReferences, originalNumericStatus:'missing', originalPrerequisiteStatus:'missing',
    missing:['원본 v28 NX 레벨별 수치와 prerequisite 표가 없다.', ...(supported ? [] : [`운영 효과 계약 미구현: ${contract}`])],
    sourcePath:card.numericIdEvidence.path, sourceSha:card.numericIdEvidence.sha256};
});
if (contracts.size !== skills.length) throw new Error('원본 카드와 효과 계약 개수가 다르다.');
// 상수 목록에는 없지만 magician 계보의 이동을 위해 Q03 자체제작으로 따로 추가한다.
const supplementalSkills = [2101002,2201002,2301001].map(skillId => ({
  skillId,name:'텔레포트',jobId:Math.floor(skillId/10000),maximumLevel:20,effect:9,scope:1,
  stackGroup:`skill:${skillId}`,prerequisites:[],
  levels:Array.from({length:20},(_,index)=>({level:index+1,hpCost:0,mpCost:10,mesosCost:0,itemCosts:[],bulletCount:0,
    cooldownMs:700,durationMs:0,rangeX:150+5*(index+1),rangeY:80,maximumTargets:0,attackCount:0,
    damagePercent:0,fixedDamage:0,probability:100,bonuses:bonus(),x:0,y:0,z:0,bulletConsume:0,mastery:0,magicAttack:0,healPercent:0})),
  evidenceStatus:'provisional',runtimeSupported:true,effectContract:'teleport',numericalStatus:'provisional',prerequisiteStatus:'provisional',
  originalNumericStatus:'missing',originalPrerequisiteStatus:'missing',
  missing:['원본 상수 카드146개 밖의 자체 제작 이동 스킬이다. NX ID·수치를 확인하지 않았다.'],
  sourcePath:'constant/skill/class.go',sourceSha:catalog.sourceFiles.find(v=>v.path==='constant/skill/class.go').sha256,
  origin:'Q03-self-authored-supplemental'
}));
skills.push(...supplementalSkills);
const body = {schemaVersion:1, jobLineage:catalog.jobLineage, skills,
  numericalPolicy:{status:'provisional',sourceTablesAcquired:0,
    note:'Q03 자체제작 레벨표와 선행 조건이다. 원본 missing과 운영 효과 지원 여부를 별도로 추적한다.'}, sourceFiles:catalog.sourceFiles};
const hash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
// 레벨표는 한 레벨씩 표시한다. 효과/근거 계약을 수천 줄의 반복 숫자와 함께 탐색하지 않게 한다.
let output = JSON.stringify({ruleVersion:hash,...body,skills:skills.map(skill=>({...skill,levels:`__LEVELS_${skill.skillId}__`}))},null,2);
for (const skill of skills) output = output.replace(`"__LEVELS_${skill.skillId}__"`,
  '[\n        '+skill.levels.map(level=>JSON.stringify(level)).join(',\n        ')+'\n      ]');
fs.writeFileSync(path.join(root,'content/rules/abilities.json'),output+'\n');
console.log(JSON.stringify({status:'provisional-runtime-pack',cards:skills.length,
  executable:skills.filter(v=>v.runtimeSupported).length,unsupported:skills.filter(v=>!v.runtimeSupported).length,hash}));
