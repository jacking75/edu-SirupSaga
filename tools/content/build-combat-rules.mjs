import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {createHash} from 'node:crypto';

// 원본 파일은 읽기만 한다. 결과는 콘텐츠 manifest와 함께 버전으로 고정한다.
const sourceRoot = resolve(process.argv[2] ?? 'C:/WorkingDev/Valhalla-master');
const output = resolve(process.argv[3] ?? 'content/rules/combat.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const paths = ['constant/constants.go','constant/damage.go','channel/damage_calc.go','channel/player.go','channel/pools.go','channel/monster.go','channel/handlers_client.go','drops.json'];
const files = new Map(await Promise.all(paths.map(async path => [path, await readFile(resolve(sourceRoot,path))])));
const text = path => files.get(path).toString('utf8');
const tableBody = text('constant/constants.go').match(/var ExpTable = \[\.\.\.\]int32\{([\s\S]*?)\n\}/)?.[1];
if (!tableBody) throw new Error('원본 ExpTable을 찾지 못했다.');
const sourceExpTable = tableBody.replace(/\/\/[^\r\n]*/g,'').match(/\d+/g).map(Number);
if (sourceExpTable.length !== 200 || sourceExpTable.some(value => !Number.isSafeInteger(value) || value <= 0))
  throw new Error('원본 ExpTable200개의 범위가 변경되었다. 원본을 다시 분석해야 한다.');
// setEXP는 level>=200에서 먼저 반환한다. 마지막 양수 값은 원본 주석과 다르며 사용하지 않는다.
const expToNext = sourceExpTable.slice(0,199);
const dropTable = JSON.parse(text('drops.json'));
const drops = dropTable['100100'];
if (!Array.isArray(drops) || !drops.length) throw new Error('달팽이 드롭 원본이 없다.');
for (const drop of drops) {
  if (![drop.itemId,drop.min,drop.max,drop.questId,drop.chance].every(Number.isSafeInteger) ||
      drop.min < 0 || drop.max < drop.min || drop.chance < 0 || drop.chance > 1_000_000)
    throw new Error('드롭 범위가 잘못되었다.');
}
const result = {
  schemaVersion:1, ruleVersion:'sirupsaga-combat-1', reconstructionStatus:'mixed',
  sources: paths.map(path => ({path, sha256:hash(files.get(path)), status:'verified', version:'사용자가 제공한 Valhalla snapshot이다. 원본 공식 v28 데이터 동일성을 뜻하지 않는다.'})),
  growth: {maximumLevel:200, expToNext, ignoredLevel200Entry:sourceExpTable[199], status:'verified', source:'constant/constants.go:ExpTable/channel/player.go:setEXP',
    levelUp:{ap:5, beginnerSp:1, advancedSp:3, spThresholdOldLevel:10, hpBase:[12,24,10,20,20],mpBase:[10,4,22,14,14],varianceMinimum:1,varianceMaximum:3,
      status:'verified',source:'channel/player.go:levelUp/levelUpGains', note:'원본 코드의 RNG 변동과 직업 family 규칙이다. NX passive skill 수치는 별도 미복원 범위다.'},
    death:{status:'verified',source:'channel/player.go:damagePlayer',minimumLevel:10,
      percentageFormula:'max(5,10-floor(LUK/10))',lossFormula:'max(1,floor(EXP/100)*percentage)',
      note:'EXP가 양수일 때만 최소1을 잃고0미만으로 내려가지 않는다. 계산 순서는 원본의 정수 나눗셈을 보존한다. 안전 부적은 P13의 미구현 범위다.'}},
  basicDamage: {source:'channel/damage_calc.go:CalculateBaseDamageRange',status:'verified',
    bareHands:{attackFormula:'min(31,floor((2*level+31)/3))',minimumFormula:'(STR*3*0.1*0.9+DEX)*attack/100',maximumFormula:'(STR*3+DEX)*attack/100'},
    sword:{minimumFormula:'(STR*mastery*4+DEX)*WATK/100',maximumFormula:'(STR*4+DEX)*WATK/100'},
    bow:{minimumFormula:'(DEX*mastery*3.4+STR)*WATK/100',maximumFormula:'(DEX*3.4+STR)*WATK/100'},
    note:'피해·명중·방어·스킬 보정의 전체 구현 완료가 아니다. 클라이언트 피해 숫자는 권위로 사용하지 않는다.'},
  drops:{chanceDenominator:1_000_000,status:'verified',source:'drops.json:100100/channel/pools.go:rollDrop',
    mesosPolicy:'원본 kill path는 isMesos의 chance를 검사하지 않고 min/max를 균등 선택한다. min=max=0인 아이템 수량은1로 보정한다.',
    mobs:[{mobId:100100, entries:drops}]},
  mobs:[{mobId:100100,name:'달팽이',level:1,maxHp:8,exp:3,physicalAttack:12,physicalDefense:0,magicDefense:0,avoidability:0,
    magicDefenseStatus:'provisional',magicDefensePolicy:'Q03 자체 제작 마법 방어0이다. 원본 NX 값은 missing이다.',
    status:'inferred', evidenceIds:['wikibooks-snail','beginner-guide-2005-snail'],
    provisional:{walkPixelsPerSecond:35,contactCooldownMilliseconds:1000,respawnMilliseconds:5000},
    missing:['GMS v28 NX 원본 수치와 정확한 이동·피격·respawn 시간'],
    note:'웹의 HP8/EXP3와2005년 자료가 일치한다. physicalAttack은12/22의 버전별 차이가 있어 원본 검증값으로 보고하지 않는다.'}],
  testPolicy:{status:'provisional',meleeRangePixels:96,rangedRangePixels:180,attackCooldownMilliseconds:500,
    verticalRangePixels:64,trainingBowAttack:20,contactDamageFormula:'max(1,physicalAttack-floor(STR/8))',
    dropOwnerMilliseconds:30000,dropExpiryMilliseconds:120000,note:'조작·안전 검증용 정책이며 원본 v28 상수 복원이 아니다. 원본 mobDamagePlayer는 클라이언트의 damage를 받으므로 접촉 피해를 서버에서 계산하는 별도 임시 정책을 사용한다. 원거리 공격은 P06 장비 연결 전 서버 지급 테스트 활을 사용한다.'},
  contributionExperience:{status:'verified',source:'channel/pools.go:mobDamaged',fullExperienceWhenDamagePercentageAbove:60,otherExperiencePercentage:25,minimumOtherExperience:1,
    note:'피해 기여도가 maxHP와 같거나60퍼센트보다 크면 전체 경험치이고 그 외에는25퍼센트·최소1이다. 파티·HolySymbol 추가분은 이후 단계다.'},
  evidence:[
    {id:'wikibooks-snail',url:'https://en.wikibooks.org/wiki/MapleStory/Monsters',version:'2006년 TMS/KMS와 여러 지역 항목이 혼합된 자료다. 정확한 GMS v28 근거는 아니다.',status:'inferred',access:'본문 열람 성공',supports:['level1','HP8','EXP3']},
    {id:'mapledb-snail',url:'https://mapledatabase.com/mobs/100100',version:'페이지의 정확한 게임 버전은 미확정이다.',status:'inferred',access:'검색 snapshot만 확인했다. Jina 본문402다.',supports:['ID100100','level1','HP8','EXP3','physicalAttack12']},
    {id:'beginner-guide-2005-snail',url:'https://www.neoseeker.com/maplestory-live/faqs/255964-maple-story-beginners-a.html',version:'2005년 beginner guide1.26이다. GMS v28 직접 근거는 아니다.',status:'inferred',access:'검색 snapshot만 확인했다. Jina 본문 CAPTCHA다.',supports:['green snail HP8','EXP3']},
    {id:'maplelegends-snail',url:'https://maplelegends.com/lib/monster?id=0100100',version:'개조 private server 자료다.',status:'inferred',access:'검색 snapshot만 확인했다. 직접 본문 열람 실패다.',supports:['HP8','EXP3','physicalAttack22'],conflicts:['mapledb physicalAttack12']}],
  remaining:{sourceMobDropCount:Object.keys(dropTable).length,
    runtimeCards:'evidence/runtime-content-cards.json',
    note:'드롭 테이블이 있다고 해당 몹·맵·아이템 기능이 구현된 것은 아니다. 구현 상태와 검증 근거는 원본 규칙과 분리한 runtime 이전 카드에 기록한다.'}
};
await mkdir(dirname(output),{recursive:true});
await writeFile(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',expLevels:expToNext.length,representativeMobCount:result.mobs.length,dropEntries:drops.length,sourceMobDropCount:result.remaining.sourceMobDropCount,sha256:hash(await readFile(output))}));
