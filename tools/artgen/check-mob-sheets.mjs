// 몹 부위 시트 후보의 기계 검사(2026-10-10 M02~M08 검토에서 만든 것). 네트워크를 쓰지 않는다.
// 1) 정합 이동: 칸 정합(post.cells[].register)의 이동이 15px를 넘으면 시트 배율·위치가 틀어진 것이다(예: 5100004 이동 60px).
//    눈·입 같은 작은 부위의 배율 ±20%는 정상 범위라 보지 않는다.
// 2) 얼굴 덧그림: 머리·몸 부위 안쪽(가장자리 제외)의 어두운 픽셀 비율이 procart 기준보다 늘면 눈·입을 덧그렸을 수 있다.
//    눈은 별도 부위가 위에 겹치므로 덧그리면 깜빡일 때 눈이 두 겹이 된다. 색이 어두워진 것도 걸리므로 걸린 것은 그림으로 확인한다.
// 사용: node tools/artgen/check-mob-sheets.mjs [<몹 ID>...]   (없으면 Codex 후보 전부)
// 고치기: 얼굴 덧그림은 node tools/artgen/codex-run.mjs --revise "<머리 부위의 눈·입을 지워라>" --only world/mob-<id> <작업 파일>
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ART_ROOT, DEFAULT_RUNTIME_DIR, REPO_ROOT, readJson } from './common.mjs';
import { listCandidates } from './candidates.mjs';

const MAX_SHIFT = 15;
const catalog = readJson(join(ART_ROOT, 'procart', 'catalog.json'));

async function darkInside(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, E = Math.max(3, Math.round(Math.min(W, H) * 0.12));
  const a = (x, y) => data[(y * W + x) * 4 + 3];
  let dark = 0, area = 0;
  for (let y = E; y < H - E; y++) for (let x = E; x < W - E; x++) {
    if (a(x, y) < 250 || a(x - E, y) < 128 || a(x + E, y) < 128 || a(x, y - E) < 128 || a(x, y + E) < 128) continue;
    area++;
    const i = (y * W + x) * 4;
    if (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2] < 70) dark++;
  }
  return { dark, ratio: area ? dark / area : 0 };
}

const ids = new Set(process.argv.slice(2));
const jobs = listCandidates(DEFAULT_RUNTIME_DIR)
  .filter((j) => /^world\/mob-\d+$/.test(j.jobId) && j.current[0].source === 'Codex CLI' && (ids.size === 0 || ids.has(j.jobId.split('-').pop())));
const shifted = [], faces = [];
for (const job of jobs) {
  const id = job.jobId.split('-').pop();
  const meta = job.current[0];
  const bad = (meta.post.cells ?? []).filter((c) => Math.abs(c.register.tx) > MAX_SHIFT || Math.abs(c.register.ty) > MAX_SHIFT);
  if (bad.length) shifted.push(`${id} ${bad.map((c) => `${c.name}(s${c.register.s} t${c.register.tx},${c.register.ty})`).join(' ')}`);
  for (const part of ['head', 'body']) {
    const set = catalog.sets[`mob/${id}/${part}`];
    const post = join(meta.dir, 'post', `${part}@2x.png`);
    const base = set && join(REPO_ROOT, '.runtime', 'procart', set.atlas, 'mob', id, `${part}@2x.png`);
    if (!base || !existsSync(post) || !existsSync(base)) continue;
    const [p, b] = [await darkInside(post), await darkInside(base)];
    if (p.ratio - b.ratio > 0.01 && p.dark - b.dark > 12) faces.push(`${id} ${part} 어두운 픽셀 ${b.dark} → ${p.dark}`);
  }
}
console.log(`검사 ${jobs.length}종`);
console.log(`정합 이동 > ${MAX_SHIFT}px: ${shifted.length}종${shifted.length ? `\n  ${shifted.join('\n  ')}` : ''}`);
console.log(`얼굴 덧그림 후보(그림으로 확인): ${faces.length}건${faces.length ? `\n  ${faces.join('\n  ')}` : ''}`);
