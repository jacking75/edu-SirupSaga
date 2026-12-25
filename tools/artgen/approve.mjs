// 후보 승인(계획 6.4.5 3단계): 선택 후보를 assets-src/art/approved/<jobId>/로 복사하고 출처 JSON을 남긴다.
// 작업 정의에 styleOutput이 있으면 원본을 assets-src/art/style/<styleOutput>.png로도 복사한다(이후 작업의 참조 이미지).
// 사용법: node tools/artgen/approve.mjs <jobId> <n> [--replace] [--runtime-dir <디렉토리>] [--art-root <assets-src/art>]
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ART_ROOT, DEFAULT_RUNTIME_DIR, REPO_ROOT, parseArgs, sha256 } from './common.mjs';
import { listCandidates } from './candidates.mjs';
import sharp from 'sharp';

const opts = parseArgs(process.argv.slice(2), ['--replace'], ['--runtime-dir', '--art-root']);
const [jobId, nArg] = opts._;
if (!jobId || !nArg) {
  console.log('사용법: node tools/artgen/approve.mjs <jobId> <n> [--replace]');
  process.exit(1);
}
const runtimeDir = opts['runtime-dir'] ?? DEFAULT_RUNTIME_DIR;
const artRoot = opts['art-root'] ?? ART_ROOT;
const n = Number(nArg);
const job = listCandidates(runtimeDir).find((j) => j.jobId === jobId);
const meta = job?.current.find((m) => m.candidate === n);
if (!meta) {
  console.log(`후보가 없다: ${jobId} #${n} (현재 프롬프트의 후보: ${job ? job.current.map((m) => m.candidate).join(', ') : '없음'})`);
  process.exit(1);
}
if (meta.post?.error) {
  console.log(`후처리 오류가 있는 후보는 승인하지 않는다: ${meta.post.error}`);
  process.exit(1);
}

const target = join(artRoot, 'approved', ...jobId.split('/'));
if (existsSync(target)) {
  if (!opts.replace) {
    console.log(`이미 승인된 결과가 있다: ${target}. 바꾸려면 --replace를 붙인다.`);
    process.exit(1);
  }
  rmSync(target, { recursive: true, force: true });
}
mkdirSync(join(target, 'post'), { recursive: true });
const files = {};
const copy = (from, rel) => {
  copyFileSync(from, join(target, rel));
  files[rel] = sha256(readFileSync(from));
};
const original = join(meta.dir, 'original.png');
const world = jobId.startsWith('world/');
const npcBody = /^world\/npc-\d+$/.test(jobId);
const uiExport = /^world\/(loading-[^/]+|ui-button|ui-title-ornament)$/.test(jobId);
if (world) {
  // 전신은 초상화의 키 색 제거에 쓰므로 무손실로 보존한다.
  const image = sharp(original);
  const lossless = npcBody || (await image.metadata()).hasAlpha;
  const name = lossless ? 'original.webp' : 'original.jpg';
  const bytes = await (lossless ? image.webp({ lossless: true }) :
    image.jpeg({ quality: 88, chromaSubsampling: '4:4:4' })).toBuffer();
  writeFileSync(join(target, name), bytes);
  files[name] = sha256(bytes);
} else {
  copy(original, 'original.png');
}
const postDir = join(meta.dir, 'post');
if (existsSync(postDir)) for (const f of readdirSync(postDir).sort()) {
  if (uiExport && f === 'result@1x.png') continue;
  if (f.endsWith('.png')) copy(join(postDir, f), `post/${f}`);
}

let styleCopy = null;
let spriteSource = null;
const jobFile = meta.sourceFile ? resolve(REPO_ROOT, meta.sourceFile) : null;
if (jobFile && existsSync(jobFile)) {
  const data = JSON.parse(readFileSync(jobFile, 'utf8'));
  const def = (Array.isArray(data.jobs) ? data.jobs : [data]).find((j) => j.id === jobId);
  if (def?.sprites) spriteSource = { def: def.sprites, layout: def.layout };
  if (def?.styleOutput) {
    mkdirSync(join(artRoot, 'style'), { recursive: true });
    styleCopy = `style/${def.styleOutput}.png`;
    copyFileSync(join(meta.dir, 'original.png'), join(artRoot, styleCopy));
  }
}

const provenance = {
  jobId, title: meta.title, candidate: n, status: 'final', approvedAt: new Date().toISOString(),
  source: meta.source ?? 'Poe API', model: meta.model, botName: meta.botName, realModel: meta.realModel, responseId: meta.responseId,
  promptVersion: meta.promptVersion, promptHash: meta.promptHash, prompt: meta.prompt, refs: meta.refs,
  aspectRatio: meta.aspectRatio, imageSize: meta.imageSize, keyColor: meta.keyColor, section: meta.section,
  generatedAt: meta.createdAt, runId: meta.runId, cost: meta.cost, originalSha256: meta.originalSha256,
  post: meta.post, files, styleCopy, jobDefinition: meta.sourceFile, provenanceNote: meta.provenanceNote,
};
const text = `${JSON.stringify(provenance, null, 2)}\n`;
// 출처 기록에 키가 섞이지 않았는지 확인한다(값은 출력하지 않는다).
const key = process.env.POE_API_KEY;
if (key && text.includes(key)) {
  rmSync(target, { recursive: true, force: true });
  console.log('출처 기록에 키 값이 포함되어 승인을 취소했다.');
  process.exit(1);
}
writeFileSync(join(target, 'provenance.json'), text);
// 작업 정의에 sprites(출력 이름 → frame 이름)가 있으면 자산 도구가 읽는 sprite 원본 묶음을 같이 쓴다(CL09 edit-sheet 부위).
// origin은 후처리가 기준 부위에서 옮긴 pivot이고, 템플릿 부위는 attach(pad = origin − 템플릿 pivot)를 적어 verify-assets가 대조한다.
if (spriteSource) {
  const relProv = `art/approved/${jobId}/provenance.json`;
  const templates = new Map();
  const templateOf = (name) => {
    if (!templates.has(name)) templates.set(name, JSON.parse(readFileSync(join(artRoot, 'templates', `${name}.json`), 'utf8')));
    return templates.get(name);
  };
  const layoutTemplate = spriteSource.layout ? JSON.parse(readFileSync(join(artRoot, spriteSource.layout), 'utf8')).template : null;
  const sprites = [];
  for (const out of meta.post.outputs ?? []) {
    const frame = spriteSource.def.frames[out.name];
    if (!frame) continue;
    // 단일 대상(single)은 origin1x 대신 발 기준점(points1x.foot)을 쓴다(CL16 초상화는 아래 가운데)
    // 키아트(key-art, 로비 원경)는 기준점이 없어 왼쪽 위를 origin으로 쓴다
    const origin = out.origin1x ?? (out.points1x?.foot ? [out.points1x.foot.x, out.points1x.foot.y] : meta.kind === 'key-art' ? [0, 0] : null);
    if (!origin) throw new Error(`${out.name}: origin을 알 수 없다`);
    const sprite = { frame, image2x: `post/${out.name}@2x.png`, image1x: `post/${out.name}@1x.png`, origin };
    if (out.attach && layoutTemplate) {
      const template = templateOf(layoutTemplate);
      const cell = template.cells.find((c) => c.name === out.attach);
      const rel = [(cell.pivot.x - cell.rect.x) / template.unitPx, (cell.pivot.y - cell.rect.y) / template.unitPx];
      sprite.attach = { template: template.id, cell: out.attach, scale: 1, pad: [out.origin1x[0] - rel[0], out.origin1x[1] - rel[1]] };
    }
    sprites.push(sprite);
  }
  const name = jobId.split('/').pop();
  writeFileSync(join(target, `${name}.sprites.json`), `${JSON.stringify({
    schema: 'sirupsaga.sprite-source/1', atlas: spriteSource.def.atlas, status: 'final', provenance: relProv, sprites,
    // 작업 정의의 binding(CL16 NPC 초상화: npcs 항목에 portrait set 추가)
    ...(spriteSource.def.bindings ? { bindings: spriteSource.def.bindings } : {}),
  }, null, 2)}
`);
  console.log(`sprite 원본 묶음: ${name}.sprites.json (frame ${sprites.length}개, atlas ${spriteSource.def.atlas})`);
}
console.log(`승인: ${jobId} #${n} → ${target}${styleCopy ? `, 스타일 기준 ${styleCopy}` : ''} (파일 ${Object.keys(files).length}개)`);
