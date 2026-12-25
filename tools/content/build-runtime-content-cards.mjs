import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const source = resolve(process.argv[2] ?? 'C:/WorkingDev/Valhalla-master');
const target = resolve(process.argv[3] ?? 'content/evidence/runtime-content-cards.json');
const sourceBytes = await readFile(resolve(source, 'drops.json'));
const entries = JSON.parse(sourceBytes);
let previous = { cards: [] };
try { previous = JSON.parse(await readFile(target, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const preserved = new Map(previous.cards.map(card => [card.contentId, card]));
const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex');
const cards = Object.keys(entries).sort((a, b) => Number(a) - Number(b)).map(id => {
  const contentId = `mob:${id}`;
  const prior = preserved.get(contentId);
  if (prior && !['not-started', 'in-progress', 'complete'].includes(prior.runtimeStatus)) throw new Error(`runtime 상태가 잘못되었다: ${contentId}`);
  const unchanged = prior?.sourceSha256 === sourceSha256;
  const migration = prior && !unchanged ? { previousMigration: {
    sourceSha256: prior.sourceSha256 ?? null, runtimeStatus: prior.runtimeStatus,
    verificationEvidence: prior.verificationEvidence ?? []
  } } : {};
  return {
    contentId, category: 'monster', sourcePaths: ['drops.json'], sourceKey: id, sourceSha256,
    runtimeStatus: 'not-started', reconstructionStatus: 'missing', numericStatus: 'missing', timingStatus: 'missing',
    verificationEvidence: [], missingOriginalProperties: ['NX 몹 수치', '맵 배치', '이미지·애니메이션', '정확한 이동·피격·재생성 시간'],
    note: '원본 드롭 ID 후보다. 드롭 행이 존재해도 해당 몹의 runtime과 콘텐츠가 구현된 것은 아니다.',
    ...(unchanged ? prior : migration), contentId, sourcePaths: ['drops.json'], sourceKey: id, sourceSha256
  };
});
const complete = cards.filter(card => card.runtimeStatus === 'complete').length;
const result = { schemaVersion: 1, sourceMobDropCount: cards.length, implementedRuntimeMobCount: complete,
  incompleteRuntimeMobCount: cards.length - complete, classification: 'runtime 구현 상태와 원본 복원 근거를 분리한다.', cards };
await mkdir(dirname(target), { recursive: true });
await writeFile(target, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ result: 'PASS', sourceMobDropCount: cards.length, implementedRuntimeMobCount: complete, incompleteRuntimeMobCount: cards.length - complete }));
