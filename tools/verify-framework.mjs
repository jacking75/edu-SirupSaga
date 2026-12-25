import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const framework = path.join(root, 'src/Framework');
const manifest = JSON.parse(readFileSync(path.join(framework, 'source-manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
assert.equal(manifest.commit, '2d86a4d1d32a555fd52ab44abf23aaa2dbc57000');
assert.equal(manifest.license, 'MIT');
for (const file of manifest.files) {
  const local = path.resolve(framework, file.path);
  assert.ok(local.startsWith(framework + path.sep));
  assert.equal(createHash('sha256').update(readFileSync(local)).digest('hex'), file.sha256, `원본 코드가 변경됐다: ${file.path}`);
}
console.log(`Framework 고정 원본 SHA PASS: ${manifest.files.length}개 파일, ${manifest.commit}`);
