// 작업 정의 → Codex CLI 이미지 생성 후보·후처리(2026-10-10 사용자 결정: Poe 예산 밖 그림은 Codex CLI 이미지 생성으로 만든다).
// run.mjs와 같은 후보 디렉토리(.runtime/artgen/<jobId>/<cacheKey>-<n>/original.png·meta.json·post/)를 쓰므로 review·approve를 그대로 쓴다.
// Poe 원장에는 기록하지 않는다(Poe 비용이 아니다). Codex는 ChatGPT 로그인 사용량을 쓴다.
// 사용법: node tools/artgen/codex-run.mjs [--dry-run] [--force] [--concurrency <n>] [--only <jobId,...>] [--extra <추가 지시>] [--revise <수정 지시>] <작업 파일|디렉토리...>
// --extra는 재생성 때 결함을 바로잡는 지시(예: 분리된 머리에 눈을 그리지 마라)를 Codex 지시 끝에 붙인다. 이미지 문장(cacheKey)은 바꾸지 않고 meta.extraInstruction에 남긴다.
// --revise는 새로 그리지 않고 현재 후보 원본(original.png)만 입력으로 넣어 지시한 부분만 고치게 한다(예: 분리된 머리 부위의 눈 지우기). 이전 원본은 original.before-revise.png로 남긴다.
// 종료 코드: 0 성공, 1 오류, 3 일부 후보 실패.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { DEFAULT_RUNTIME_DIR, REPO_ROOT, loadConfig, loadJobs, loadTemplate, parseArgs, refInfo, sha256 } from './common.mjs';
import { buildPrompt, promptHash, PROMPT_VERSION } from './prompts.mjs';
import { encodePng, postprocessCandidate } from './postprocess.mjs';

const rel = (p) => relative(REPO_ROOT, p).split(sep).join('/');
const CODEX_HOME = process.env.CODEX_HOME ?? join(homedir(), '.codex');
const TIMEOUT_MS = 15 * 60 * 1000;

// Codex 에이전트에게 주는 지시. 이미지 문장(buildPrompt)은 Poe와 같고, 도구 사용 방법만 덧붙인다.
// 1:1이 아닌 작업(배경 층 3:2 시트)은 가로 1536x1024를 요청한다. Codex 이미지 도구가 만드는 크기는 정사각·3:2·2:3이다.
const SIZE_TEXT = { '1:1': 'square 1024x1024', '3:2': 'landscape 1536x1024', '2:3': 'portrait 1024x1536' };
const wrap = (prompt, refCount, extra, aspect = '1:1', kind = 'edit-sheet') => [
  `Use your built-in image generation tool exactly once to produce exactly one ${SIZE_TEXT[aspect] ?? SIZE_TEXT['1:1']} PNG image.`,
  // 편집이 아닌 작업(single·key-art)의 첨부 그림은 화풍 참고용이다
  kind !== 'edit-sheet' ? 'The attached images are style references only (use them as image inputs for style, not as a base to edit).' : refCount > 1
    ? 'The first attached image is the base image to edit (use it as the image input of the edit). The other attached images are style references only.'
    : 'The attached image is the base image to edit (use it as the image input of the edit).',
  'Do not run shell commands, do not read or write files, and do not ask questions. After the image is generated, reply with the single word DONE.',
  '',
  'Image brief:',
  prompt,
  ...(extra ? ['', `Additional correction: ${extra}`] : []),
].join('\n');

function runCodex(text, images, workDir) {
  return new Promise((resolve) => {
    const args = ['exec', '--skip-git-repo-check', '--json', '-s', 'read-only', '-C', workDir];
    for (const img of images) args.push('-i', img);
    args.push('-');
    const child = spawn('codex', args, { shell: process.platform === 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      const events = out.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const threadId = events.find((e) => e.type === 'thread.started')?.thread_id ?? null;
      resolve({ code, threadId, events, stderr: err.slice(-2000) });
    });
    child.stdin.end(text);
  });
}

function generatedImage(threadId) {
  const dir = join(CODEX_HOME, 'generated_images', threadId);
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  return files.length ? join(dir, files[files.length - 1]) : null;
}

async function writePost(candidateDir, original, job, config) {
  const postDir = join(candidateDir, 'post');
  mkdirSync(postDir, { recursive: true });
  try {
    const { outputs, report } = await postprocessCandidate(original, job, config, loadTemplate);
    for (const o of outputs) {
      writeFileSync(join(postDir, `${o.name}@2x.png`), await encodePng(o.img2));
      writeFileSync(join(postDir, `${o.name}@1x.png`), await encodePng(o.img1));
    }
    const post = { ...report, outputs: outputs.map((o) => o.info) };
    writeFileSync(join(postDir, 'post.json'), `${JSON.stringify(post, null, 2)}\n`);
    return post;
  } catch (error) {
    const post = { error: String(error.message ?? error) };
    writeFileSync(join(postDir, 'post.json'), `${JSON.stringify(post, null, 2)}\n`);
    return post;
  }
}

const opts = parseArgs(process.argv.slice(2), ['--dry-run', '--force', '--repost'], ['--concurrency', '--only', '--runtime-dir', '--extra', '--revise']);
const config = loadConfig();
// Codex 작업(model codex-image, section codex)이 작업 검사를 통과하게 메모리에서만 더한다. Poe 예산 설정은 바꾸지 않는다.
config.models['codex-image'] = { botName: null, unitUsd1K: 0, unitPoints1K: 0 };
config.budget.sections.push({ name: 'codex', allocationUsd: 0, purpose: 'Codex CLI 이미지 생성(Poe 비용 없음)' });
const runtimeDir = opts['runtime-dir'] ?? DEFAULT_RUNTIME_DIR;
const only = opts.only ? new Set(opts.only.split(',')) : null;
const jobs = loadJobs(opts._, config).filter((j) => !only || only.has(j.id));
const runId = `codex-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const workDir = join(tmpdir(), 'sirupsaga-codex-art');
mkdirSync(workDir, { recursive: true });

const requests = [];
for (const job of jobs) {
  const prompt = buildPrompt(job);
  const refs = refInfo(job);
  const cacheKey = sha256(JSON.stringify({ v: PROMPT_VERSION, backend: 'codex', prompt, refs: refs.map((r) => r.sha256), aspectRatio: job.aspectRatio, keyColor: job.keyColor ?? null }));
  for (let n = 1; n <= job.candidates; n++) {
    const dir = join(runtimeDir, ...job.id.split('/'), `${cacheKey.slice(0, 12)}-${n}`);
    // --repost: 생성 없이 기존 후보의 후처리만 다시 한다(후처리 규칙을 고친 뒤)
    if (opts.repost) {
      if (existsSync(join(dir, 'meta.json'))) {
        const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
        meta.post = await writePost(dir, readFileSync(join(dir, 'original.png')), job, config);
        writeFileSync(join(dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}
`);
        console.log(`  후처리 ${job.id} #${n}${meta.post.error ? `: 오류 ${meta.post.error}` : ''}`);
      }
      continue;
    }
    if (!opts.force && !opts.revise && existsSync(join(dir, 'meta.json'))) continue;
    requests.push({ job, prompt, refs, cacheKey, n, dir });
  }
}
console.log(`Codex 이미지 생성: 작업 ${jobs.length}개, 요청 ${requests.length}건${opts['dry-run'] ? ' (dry-run)' : ''}`);
if (opts['dry-run']) {
  if (requests[0]) console.log(wrap(requests[0].prompt, requests[0].refs.length, opts.extra, requests[0].job.aspectRatio, requests[0].job.kind));
  process.exit(0);
}

const failed = [];
let done = 0;
const reviseText = (instruction) => [
  'Use your built-in image generation tool exactly once to edit the attached image and produce exactly one PNG image with the same aspect ratio as the attached image.',
  'Return the whole picture with the same canvas framing. Change only what the instruction asks; keep every other piece, position, size, color, outline and the flat magenta background exactly the same.',
  'Do not run shell commands, do not read or write files, and do not ask questions. After the image is generated, reply with the single word DONE.',
  '',
  `Instruction: ${instruction}`,
].join('\n');

const runOne = async (r) => {
  const started = Date.now();
  const base = join(r.dir, 'original.png');
  if (opts.revise && !existsSync(base)) { failed.push(`${r.job.id} #${r.n}`); console.log(`  실패 ${r.job.id}: 고칠 후보가 없다`); return; }
  const result = opts.revise
    ? await runCodex(reviseText(opts.revise), [base], workDir)
    : await runCodex(wrap(r.prompt, r.refs.length, opts.extra, r.job.aspectRatio, r.job.kind), r.refs.map((x) => join(REPO_ROOT, 'assets-src', 'art', x.path)), workDir);
  const image = result.threadId ? generatedImage(result.threadId) : null;
  const label = `${r.job.id} #${r.n}`;
  if (!image) {
    failed.push(label);
    console.log(`  실패 ${label}: exit ${result.code}, thread ${result.threadId ?? '-'} ${result.stderr.split('\n').filter(Boolean).slice(-2).join(' | ')}`);
    return;
  }
  mkdirSync(r.dir, { recursive: true });
  if (opts.revise) copyFileSync(base, join(r.dir, 'original.before-revise.png'));
  copyFileSync(image, join(r.dir, 'original.png'));
  const original = readFileSync(join(r.dir, 'original.png'));
  const meta = {
    jobId: r.job.id, title: r.job.title ?? null, kind: r.job.kind, candidate: r.n, cacheKey: r.cacheKey,
    source: 'Codex CLI', model: r.job.model, botName: null, realModel: 'codex image_generation', responseId: result.threadId,
    promptVersion: PROMPT_VERSION, promptHash: promptHash(r.prompt), prompt: r.prompt,
    refs: r.refs.map((x) => ({ path: x.path, sha256: x.sha256 })),
    aspectRatio: r.job.aspectRatio, imageSize: null, keyColor: r.job.keyColor ?? null, section: r.job.section,
    createdAt: new Date().toISOString(), durationMs: Date.now() - started, originalSha256: sha256(original),
    cost: { costSource: 'codex-subscription', costUsd: 0 }, runId,
    provenanceNote: 'Codex CLI 내장 이미지 생성 도구 출력(OpenAI 이미지 모델). Poe 원장 비용 없음.',
    sourceFile: r.job.sourceFile,
    ...(opts.extra ? { extraInstruction: opts.extra } : {}),
    ...(opts.revise ? { reviseInstruction: opts.revise } : {}),
  };
  meta.post = await writePost(r.dir, original, r.job, config);
  writeFileSync(join(r.dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  done++;
  console.log(`  완료 ${label}: ${((Date.now() - started) / 1000).toFixed(0)}초${meta.post.error ? `, 후처리 실패: ${meta.post.error}` : ''} → ${rel(r.dir)}`);
};

const queue = [...requests];
const worker = async () => { while (queue.length) await runOne(queue.shift()); };
await Promise.all(Array.from({ length: Math.max(1, Number(opts.concurrency ?? 3)) }, worker));
console.log(`결과: 생성 ${done}건, 실패 ${failed.length}건${failed.length ? `: ${failed.join(', ')}` : ''}`);
process.exit(failed.length ? 3 : 0);
