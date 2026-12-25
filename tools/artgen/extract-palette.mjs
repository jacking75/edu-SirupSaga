// 승인한 스타일 기준 이미지에서 외곽선 색과 주요 색을 뽑아 assets-src/art/style/palette.json에 쓴다(계획 CL05 5단계).
// procart(계획 6.7)와 스타일 기준서가 같은 값을 쓰게 하기 위한 도구다. 네트워크를 쓰지 않는다.
// 사용법: node tools/artgen/extract-palette.mjs
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { REPO_ROOT } from './common.mjs';

const approvedDir = join(REPO_ROOT, 'assets-src/art/approved/style');
const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const median = (values) => { const v = [...values].sort((a, b) => a - b); return v[v.length >> 1]; };

async function analyze(file, sprite) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const opaque = (i) => data[i * 4 + 3] >= 250;
  const edge = [], body = new Map();
  let total = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!opaque(i)) continue;
      const rgb = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
      // 투명 픽셀에서 3px 안쪽의 어두운 픽셀을 외곽선 표본으로 쓴다(가장자리 반투명 혼합 픽셀은 제외됨).
      let nearEdge = false;
      if (sprite) for (let d = 1; d <= 3 && !nearEdge; d++) for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || data[(yy * w + xx) * 4 + 3] < 128) { nearEdge = true; break; }
      }
      if (nearEdge) { if (luminance(rgb) < 90) edge.push(rgb); continue; }
      total++;
      const key = rgb.map((v) => v >> 4).join(',');
      const bucket = body.get(key) ?? { n: 0, sum: [0, 0, 0] };
      bucket.n++; bucket.sum = bucket.sum.map((s, c) => s + rgb[c]);
      body.set(key, bucket);
    }
  }
  const dominant = [...body.values()].sort((a, b) => b.n - a.n).slice(0, 10)
    .map((b) => ({ color: hex(b.sum.map((s) => s / b.n)), share: +(b.n / total).toFixed(3) }))
    .filter((c) => c.share >= 0.02);
  const outline = edge.length ? hex([0, 1, 2].map((c) => median(edge.map((e) => e[c])))) : null;
  return { file: file.slice(REPO_ROOT.length + 1).split('\\').join('/'), outline, outlineSamples: edge.length, dominant };
}

const results = [];
for (const name of readdirSync(approvedDir).sort()) {
  const dir = join(approvedDir, name);
  const sprite = existsSync(join(dir, 'post', 'result@2x.png')) && !name.includes('keyart');
  const file = sprite ? join(dir, 'post', 'result@2x.png') : join(dir, 'original.png');
  results.push({ id: `style/${name}`, sprite, ...(await analyze(file, sprite)) });
}
const outlines = results.filter((r) => r.outline).map((r) => r.outline);
const outlineMedian = outlines.length
  ? hex([0, 1, 2].map((c) => median(outlines.map((o) => Number.parseInt(o.slice(1 + c * 2, 3 + c * 2), 16)))))
  : null;
const palette = {
  comment: '승인한 스타일 기준 이미지에서 뽑은 값이다. tools/artgen/extract-palette.mjs가 만든다. procart(6.7)와 스타일 기준서 5절이 이 값을 쓴다.',
  outline: outlineMedian,
  sources: results,
};
writeFileSync(join(REPO_ROOT, 'assets-src/art/style/palette.json'), `${JSON.stringify(palette, null, 2)}\n`);
console.log(`외곽선 중앙값 ${outlineMedian}`);
for (const r of results) console.log(`${r.id}: 외곽선 ${r.outline ?? '-'}(${r.outlineSamples}) 주요색 ${r.dominant.map((d) => `${d.color}:${Math.round(d.share * 100)}%`).join(' ')}`);
