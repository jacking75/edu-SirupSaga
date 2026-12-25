// 승인된 UI 그림(지역별 로딩 그림·창 제목 장식·버튼 질감, 2026-10-10 Codex)을 DOM UI가 쓰는 정적 파일로 내보낸다. 네트워크를 쓰지 않는다.
// 이 그림들은 WebGL atlas가 아니라 CSS 배경으로 쓰므로 client/src/game/ui/art/에 두고 Vite가 hash 이름으로 묶는다.
// 출처: assets-src/art/approved/world/<작업>/provenance.json. 내보낸 파일의 원본·SHA는 client/src/game/ui/art/provenance.json에 적는다.
// 사용: node tools/artgen/export-ui-art.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ART_ROOT, REPO_ROOT, sha256 } from './common.mjs';

const OUT = join(REPO_ROOT, 'client', 'src', 'game', 'ui', 'art');
const REGIONS = ['forest', 'woods', 'canyon', 'city', 'harbor', 'cave', 'sky', 'snow', 'toy', 'aqua', 'market'];
const EXPORTS = [
  ...REGIONS.map((region) => ({ job: `world/loading-${region}`, file: `loading-${region}.webp`, width: 1280, quality: 82 })),
  // 창 제목 장식·버튼 바탕은 작은 그림이라 2x 그대로 투명 PNG로 둔다
  { job: 'world/ui-title-ornament', file: 'title-ornament.png' },
  { job: 'world/ui-button', file: 'button.png' },
];

mkdirSync(OUT, { recursive: true });
const records = {};
for (const e of EXPORTS) {
  const dir = join(ART_ROOT, 'approved', ...e.job.split('/'));
  const source = join(dir, 'post', 'result@2x.png');
  if (!existsSync(source)) throw new Error(`${e.job} 승인 결과가 없다(${source})`);
  const input = readFileSync(source);
  const out = e.file.endsWith('.webp')
    ? await sharp(input).resize({ width: e.width }).webp({ quality: e.quality }).toBuffer()
    : await sharp(input).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(join(OUT, e.file), out);
  records[e.file] = { source: `assets-src/art/approved/${e.job}/post/result@2x.png`, sourceSha256: sha256(input), sha256: sha256(out), bytes: out.length, status: 'final', provenance: `art/approved/${e.job}/provenance.json` };
  console.log(`${e.file}: ${out.length} bytes`);
}
writeFileSync(join(OUT, 'provenance.json'), `${JSON.stringify({ comment: 'tools/artgen/export-ui-art.mjs가 승인 그림에서 만든 DOM UI 그림. 직접 고치지 않는다.', files: records }, null, 2)}\n`);
