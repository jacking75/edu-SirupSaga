// CL16: 승인된 NPC 전신 편집 결과(원본 시트, 1x의 9배)에서 상반신을 잘라 대화 창 초상화를 만든다. 네트워크를 쓰지 않는다.
//
// 배경: 초상화 생성(single, bust)은 참조로 준 전신 시트의 구도를 따라 전신이나 여러 인물을 그렸다(CL16 실측 4장 중 3장).
// 같은 승인 그림에서 자르면 비용 없이 얼굴·의상이 전신과 똑같다. 출처는 원 승인 작업으로 기록한다(status final).
// 사용: node tools/artgen/crop-portrait.mjs <npcId> [--height 112] [--waist 30]
//   waist: 발(pivot) 위 1x px. 그 위만 남긴다. height: 출력 1x 높이.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ART_ROOT, loadConfig, parseArgs, readJson, sha256 } from './common.mjs';
import { cleanKeyed, decodePng, encodePng, estimateKey, removeKeyResidue, resizeImage, trimAlpha } from './postprocess.mjs';

const opts = parseArgs(process.argv.slice(2), [], ['--height', '--waist']);
const [npcId] = opts._;
if (!npcId) { console.log('사용법: node tools/artgen/crop-portrait.mjs <npcId> [--height 112] [--waist 30]'); process.exit(1); }
const height1x = Number(opts.height ?? 112);
const waist = Number(opts.waist ?? 30);
const config = loadConfig();
const cfg = config.postprocess;
// 원 승인 작업: CL16 slice/npc-<id> 또는 CL26·Codex world/npc-<id>(같은 형식의 편집 기준 시트)
const kind = existsSync(join(ART_ROOT, 'approved', 'slice', `npc-${npcId}`)) ? 'slice' : 'world';
const srcJob = `${kind}/npc-${npcId}`;
const srcDir = join(ART_ROOT, 'approved', kind, `npc-${npcId}`);
const srcProv = readJson(join(srcDir, 'provenance.json'));
const layout = readJson(join(ART_ROOT, 'templates', `${kind}-edit`, `npc-${npcId}.layout.json`));
// 초상화는 전신과 같은 atlas에 둔다(대화 창을 열 때 전신 atlas가 이미 읽혀 있다)
const srcAtlas = readJson(join(srcDir, `npc-${npcId}.sprites.json`)).atlas;
const cell = layout.cells[0];
const T = srcProv.post.cells[0].register;

const original = readFileSync(join(srcDir, srcProv.files['original.webp'] ? 'original.webp' : 'original.png'));
const source = await decodePng(original);
const key = estimateKey(source, '#FF00FF', cfg);
const keyCfg = { ...cfg, keyTransparentDeltaE: key.t0, keyOpaqueDeltaE: key.t1 };
const { img: keyed } = cleanKeyed(source, key.hex, keyCfg);
// 발(pivot)에서 waist 위 = 결과 좌표의 자를 선(정렬 변환 q = pivot + s·(p − pivot) + t)
const cutY = Math.round(cell.pivot[1] + T.s * (-waist * layout.scale) + T.ty);
// 가로는 칸 영역(정렬 변환 적용)만 쓴다. 모델이 시트 옆에 인물을 하나 더 그린 결과가 있다(1001000 후보 2).
const rx0 = Math.max(0, Math.round(cell.pivot[0] + T.s * (cell.region.x - cell.pivot[0]) + T.tx));
const rx1 = Math.min(keyed.width, Math.round(cell.pivot[0] + T.s * (cell.region.x + cell.region.w - cell.pivot[0]) + T.tx));
const upper = { width: rx1 - rx0, height: cutY, data: new Uint8Array((rx1 - rx0) * cutY * 4) };
for (let y = 0; y < cutY; y++) upper.data.set(keyed.data.subarray((y * keyed.width + rx0) * 4, (y * keyed.width + rx1) * 4), y * upper.width * 4);
const trimmed = trimAlpha(upper, cfg.trimPaddingPx);
if (!trimmed) throw new Error('자른 영역에 그림이 없다');
const w2 = Math.round(trimmed.img.width * (height1x * 2) / trimmed.img.height);
let img2 = await resizeImage(trimmed.img, w2, height1x * 2, cfg.unsharpSigma);
let img1 = await resizeImage(img2, Math.round(w2 / 2), height1x, cfg.unsharpSigma);
img2 = removeKeyResidue(img2, key.hex, keyCfg).img;
img1 = removeKeyResidue(img1, key.hex, keyCfg).img;

const jobId = `${kind}/npc-${npcId}-portrait`;
const target = join(ART_ROOT, 'approved', ...jobId.split('/'));
if (existsSync(target)) rmSync(target, { recursive: true, force: true });
mkdirSync(join(target, 'post'), { recursive: true });
const files = {};
for (const [name, img] of [['result@2x.png', img2], ['result@1x.png', img1]]) {
  const png = await encodePng(img);
  writeFileSync(join(target, 'post', name), png);
  files[`post/${name}`] = sha256(png);
}
const origin = [Math.round(img1.width / 2), img1.height];
const relProv = `art/approved/${jobId}/provenance.json`;
writeFileSync(join(target, 'provenance.json'), `${JSON.stringify({
  jobId, title: `NPC ${npcId} 대화 초상화(승인 전신에서 자름)`, status: 'final', approvedAt: new Date().toISOString(),
  source: 'derived', derivedFrom: `art/approved/${srcJob}/provenance.json`, derivedFromSha256: sha256(original),
  method: `승인 전신 원본에서 발 위 ${waist}px(1x) 위를 잘라 1x 높이 ${height1x}px로 줄임`, cost: { usd: 0 }, section: kind === 'slice' ? 'CL16' : 'codex', files,
}, null, 2)}\n`);
writeFileSync(join(target, `npc-${npcId}-portrait.sprites.json`), `${JSON.stringify({
  schema: 'sirupsaga.sprite-source/1', atlas: srcAtlas, status: 'final', provenance: relProv,
  sprites: [{ frame: `npc/${npcId}/portrait`, image2x: 'post/result@2x.png', image1x: 'post/result@1x.png', origin }],
  bindings: [{ section: 'npcs', id: `npc:${npcId}`, set: `npc/${npcId}`, frame: `npc/${npcId}/full`, portrait: `npc/${npcId}/portrait` }],
}, null, 2)}\n`);
console.log(`초상화: ${target} (${img1.width}×${img1.height} @1x, 자른 선 시트 y=${cutY})`);
