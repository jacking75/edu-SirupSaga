import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';

// 기존 직업 검증용 전투 pack을 보존하면서 PQ 전투 정의만 추가한다.
// 원본 drops.json의 PQ 진행 아이템은 그대로 사용한다. NX 몹 수치와 맵 배치는 Q03 자체 제작이다.
const sourceRoot = resolve(process.argv[2] ?? 'C:/WorkingDev/Valhalla-master');
const input = resolve(process.argv[3] ?? 'content/rules/combat.json');
const output = resolve(process.argv[4] ?? '.runtime/root-event-content/combat.json');
const bytes = await readFile(resolve(sourceRoot, 'drops.json'));
const drops = JSON.parse(bytes), pack = JSON.parse(await readFile(input, 'utf8'));
const items = JSON.parse(await readFile(resolve(dirname(input), 'items.json'), 'utf8'));
const knownItems = new Set(items.items.map(item => item.itemId));
const progressIds = new Set([4001007, 4001008, 4001022, 4001023]);
const mobIds = [9300000, 9300001, 9300002, 9300003, 9300005, 9300006, 9300007, 9300008, 9300010, 9300012, 9300013, 9300014];
for (const mobId of mobIds) {
  const entries = (drops[String(mobId)] ?? []).filter(drop => !drop.isMesos && progressIds.has(drop.itemId));
  if (entries.length !== 1 || entries[0].chance !== 1_000_000 || entries[0].questId !== 0)
    throw new Error(`원본 PQ 드롭 계약이 달라졌다: ${mobId}`);
  const boss = mobId === 9300000 || mobId === 9300012, ludi = mobId >= 9300005;
  const rule = { mobId, name: `PQ ${boss ? '보스' : '몬스터'} ${mobId}`, level: ludi ? 35 : 21,
    maxHp: boss ? (ludi ? 1200 : 400) : (ludi ? 80 : 40), maxMp: 100, exp: boss ? 100 : 5,
    physicalAttack: boss ? 25 : 8, physicalDefense: 0, magicDefense: 0, avoidability: 0, isBoss: boss,
    status: 'provisional', evidenceIds: [`local-drop:${mobId}`, 'Q03-self-authored-mob-numerics'],
    provisional: { walkPixelsPerSecond: boss ? 15 : 35, contactCooldownMilliseconds: 1000, respawnMilliseconds: boss ? 600_000 : 3000 },
    missing: ['원본 NX 몹 수치', '원본 맵의 spawn 위치와 수량', '원본 이미지/소리'],
    note: '몹 ID와 진행 아이템 드롭은 제공된 원본에 있다. 이름·수치·배치는 자체 제작이며 공식 v28 복원으로 표시하지 않는다.' };
  pack.mobs = pack.mobs.filter(value => value.mobId !== mobId);
  pack.mobs.push(rule);
  pack.drops.mobs = pack.drops.mobs.filter(value => value.mobId !== mobId);
  pack.drops.mobs.push({ mobId, entries, status: 'verified', source: `drops.json:${mobId}`, selectionStatus: 'PQ 진행 아이템만 지원한다. 원본 전체 보상 목록을 복원했다는 뜻이 아니다.' });
}
const bosses = [8150000, 8500000, 8500001, 8500002, ...Array.from({ length: 11 }, (_, index) => 8800000 + index)];
const constants = await readFile(resolve(sourceRoot, 'constant/constants.go'), 'utf8');
for (const mobId of bosses) {
  if (!new RegExp(`\\bMob\\w+\\s+int32\\s*=\\s*${mobId}\\b`).test(constants)) throw new Error(`원본 boss 상수가 없다: ${mobId}`);
  pack.mobs = pack.mobs.filter(value => value.mobId !== mobId);
  pack.mobs.push({ mobId, name: `보스 ${mobId}`, level: mobId === 8150000 ? 50 : 60, maxHp: mobId >= 8800003 ? 300 : 1800,
    maxMp: 100, exp: mobId >= 8800003 ? 20 : 200, physicalAttack: 30, physicalDefense: 5, magicDefense: 5, avoidability: 0, isBoss: true,
    status: 'provisional', evidenceIds: [`local-boss:${mobId}`, 'Q03-self-authored-mob-numerics'],
    provisional: { walkPixelsPerSecond: mobId >= 8800000 ? 0 : 20, contactCooldownMilliseconds: 1000, respawnMilliseconds: 600_000 },
    missing: ['원본 NX 수치/Revive 배열/이미지/소리'], note: 'ID는 원본 상수다. 수치·사망 뒤 phase 순서는 자체 제작이며 공식 v28 복원으로 표시하지 않는다.' });
  pack.drops.mobs = pack.drops.mobs.filter(value => value.mobId !== mobId);
  pack.drops.mobs.push({ mobId, entries: (drops[String(mobId)] ?? []).filter(drop => drop.isMesos || knownItems.has(drop.itemId)),
    status: 'verified', source: `drops.json:${mobId}`, selectionStatus: '현재 아이템 정의에 있는 원본 보상만 사용한다. 전체 NX 콘텐츠 복원을 뜻하지 않는다.' });
}
pack.eventCombat = { schemaVersion: 1, mobIds, bossIds: bosses, status: 'mixed', source: 'drops.json',
  sha256: createHash('sha256').update(bytes).digest('hex'), numericalStatus: 'Q03-self-authored-provisional' };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(pack, null, 2) + '\n');
console.log(JSON.stringify({ status: 'PASS', addedMobs: mobIds.length, addedBosses: bosses.length, mobs: pack.mobs.length, output }));
