import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const originalSource = resolve(process.argv[2] ?? 'C:/WorkingDev/Valhalla-master');
const originalCards = resolve(process.argv[3] ?? 'content/evidence/runtime-content-cards.json');
const sourceBytes = await readFile(resolve(originalSource, 'drops.json'));
const cardBytes = await readFile(originalCards);
const verified = JSON.parse(cardBytes).cards.filter(card => card.runtimeStatus === 'complete');
assert(verified.length > 0, '무효화를 확인할 실제 완료 카드가 없다.');
const owned = await mkdtemp(resolve(tmpdir(), 'SirupSagaCards-'));
const source = resolve(owned, 'source');
const target = resolve(owned, 'cards.json');
const generator = fileURLToPath(new URL('./build-runtime-content-cards.mjs', import.meta.url));
const run = () => {
  const result = spawnSync(process.execPath, [generator, source, target], { encoding: 'utf8' });
  assert.equal(result.status, 0, '격리 runtime 카드 생성에 실패했다.');
};
try {
  await mkdir(source);
  await writeFile(resolve(source, 'drops.json'), sourceBytes);
  await writeFile(target, cardBytes);
  run();
  assert.deepEqual(await readFile(target), cardBytes, '동일 원본 SHA 재생성이 상태나 근거를 바꿨다.');
  // JSON 의미가 같아도 다른 원본 snapshot의 검증으로 승격하지 않는다.
  await writeFile(resolve(source, 'drops.json'), Buffer.concat([sourceBytes, Buffer.from('\n')]));
  run();
  const changedBytes = await readFile(target);
  const changed = JSON.parse(changedBytes);
  assert.equal(changed.implementedRuntimeMobCount, 0, '변경된 원본에 이전 완료 검증을 유지했다.');
  for (const previous of verified) {
    const card = changed.cards.find(card => card.contentId === previous.contentId);
    assert.equal(card.runtimeStatus, 'not-started'); assert.equal(card.reconstructionStatus, 'missing');
    assert.deepEqual(card.verificationEvidence, []);
    assert.notEqual(card.sourceSha256, previous.sourceSha256);
    assert.equal(card.previousMigration.sourceSha256, previous.sourceSha256);
    assert.equal(card.previousMigration.runtimeStatus, 'complete');
    assert.deepEqual(card.previousMigration.verificationEvidence, previous.verificationEvidence);
  }
  run();
  assert.deepEqual(await readFile(target), changedBytes, '변경 snapshot의 재생성이 이전 근거 이력을 바꿨다.');
  console.log(JSON.stringify({ result: 'PASS', sameSourcePreserved: true, changedSourceInvalidated: true, invalidatedCompleteCards: verified.length }));
} finally {
  // 생성한 파일과 디렉터리만 정확한 경로로 정리하며 재귀 삭제하지 않는다.
  await unlink(resolve(source, 'drops.json')).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await unlink(target).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await rmdir(source).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await rmdir(owned);
}
