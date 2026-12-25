// 승인 그림의 키 색 잔여 정리(CL26). 후처리 뒤에도 가장자리에 남은 키 색(#FF00FF·#00FF00) 근처 픽셀을 투명하게 만든다.
// verify-assets.mjs와 같은 기준(가장자리 띠 2px, 채널별 차이 48 이하, alpha 16 이상)이다. 안쪽 픽셀은 건드리지 않는다. 네트워크를 쓰지 않는다.
// 사용: node tools/artgen/clean-residue.mjs [--tolerance <n>] <승인 jobId>... (예: world/bg-city-treeline)
// --tolerance: 분홍·보라 빛(이펙트)처럼 atlas 압축 뒤 반투명 가장자리 색이 키 색 쪽으로 밀리는 그림은 더 넓게(예: 80) 지운다.
// 결과는 approved/<jobId>/post/*.png를 덮어쓰고 provenance.json의 cleanResidue에 지운 픽셀 수를 남긴다.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ART_ROOT } from './common.mjs';

const KEYS = [[255, 0, 255], [0, 255, 0]];
const EDGE_BAND = 2;
const args = process.argv.slice(2);
const tolIndex = args.indexOf('--tolerance');
const TOLERANCE = tolIndex >= 0 ? Number(args.splice(tolIndex, 2)[1]) : 48;
const MIN_ALPHA = 16;

for (const jobId of args) {
  const dir = join(ART_ROOT, 'approved', ...jobId.split('/'));
  const counts = {};
  for (const name of readdirSync(join(dir, 'post')).filter((n) => n.endsWith('.png'))) {
    const path = join(dir, 'post', name);
    const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let cleared = 0;
    const { width, height } = info;
    const alphaAt = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * 4 + 3]);
    const edgeAt = (x, y) => {
      if (alphaAt(x, y) < 250) return true;
      for (let dy = -EDGE_BAND; dy <= EDGE_BAND; dy += 1) for (let dx = -EDGE_BAND; dx <= EDGE_BAND; dx += 1) if (alphaAt(x + dx, y + dy) <= 8) return true;
      return false;
    };
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < MIN_ALPHA) continue;
      const near = KEYS.some((key) => Math.abs(data[i] - key[0]) <= TOLERANCE && Math.abs(data[i + 1] - key[1]) <= TOLERANCE && Math.abs(data[i + 2] - key[2]) <= TOLERANCE);
      if (near && edgeAt((i / 4) % width, Math.floor(i / 4 / width))) {
        data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 0;
        cleared += 1;
      }
    }
    if (cleared > 0) writeFileSync(path, await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer());
    counts[name] = cleared;
  }
  const provPath = join(dir, 'provenance.json');
  const prov = JSON.parse(readFileSync(provPath, 'utf8'));
  prov.cleanResidue = { tool: 'tools/artgen/clean-residue.mjs', tolerance: TOLERANCE, minAlpha: MIN_ALPHA, cleared: counts };
  writeFileSync(provPath, `${JSON.stringify(prov, null, 2)}\n`);
  console.log(`${jobId}: ${JSON.stringify(counts)}`);
}
