// artgen 공용: 경로, 설정·작업 정의 로드, hash. 네트워크와 키를 다루지 않는다.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, relative, sep } from 'node:path';

export const TOOL_DIR = import.meta.dirname;
export const REPO_ROOT = resolve(TOOL_DIR, '..', '..');
export const ART_ROOT = join(REPO_ROOT, 'assets-src', 'art');
export const DEFAULT_CONFIG_PATH = join(TOOL_DIR, 'artgen.config.json');
export const DEFAULT_LEDGER_PATH = join(ART_ROOT, 'budget-ledger.json');
export const DEFAULT_RUNTIME_DIR = join(REPO_ROOT, '.runtime', 'artgen');
export const TEMPLATE_DIR = join(ART_ROOT, 'templates');

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function loadConfig(path = DEFAULT_CONFIG_PATH) {
  const config = readJson(path);
  if (config.imageSize !== '1K' || config.allowedImageSizes.some((s) => s !== '1K')) {
    throw new Error('설정 오류: 이미지 크기는 1K로 고정한다(계획 6.4.7)');
  }
  return config;
}

export function loadTemplate(name) {
  const path = join(TEMPLATE_DIR, `${name}.json`);
  if (!existsSync(path)) throw new Error(`템플릿이 없다: ${name}`);
  return readJson(path);
}

/** 작업 정의 파일·디렉토리 인자를 작업 목록으로 펼친다. 파일은 단일 작업 또는 { jobs: [...] } 형식이다. */
export function loadJobs(args, config) {
  const files = [];
  for (const arg of args) {
    const path = resolve(arg);
    if (!existsSync(path)) throw new Error(`작업 정의가 없다: ${arg}`);
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) if (name.endsWith('.json')) files.push(join(path, name));
    } else files.push(path);
  }
  const jobs = [];
  const seen = new Set();
  for (const file of files) {
    const data = readJson(file);
    for (const job of Array.isArray(data.jobs) ? data.jobs : [data]) {
      validateJob(job, config, file);
      if (seen.has(job.id)) throw new Error(`작업 ID 중복: ${job.id}`);
      seen.add(job.id);
      jobs.push({ ...job, sourceFile: relative(REPO_ROOT, file).split(sep).join('/') });
    }
  }
  return jobs;
}

const KINDS = new Set(['single', 'part-sheet', 'key-art', 'material-sheet', 'edit-sheet']);

export function validateJob(job, config, file = '') {
  const where = `${file} ${job.id ?? '(id 없음)'}`;
  const fail = (msg) => { throw new Error(`작업 정의 오류(${where}): ${msg}`); };
  if (!/^[a-z0-9][a-z0-9/-]*$/.test(job.id ?? '')) fail('id는 소문자·숫자·/·- 만 쓴다');
  if (!KINDS.has(job.kind)) fail(`kind는 ${[...KINDS].join('/')} 중 하나다`);
  if (!config.models[job.model]) fail(`모델 ${job.model}이 설정에 없다`);
  if (!config.budget.sections.some((s) => s.name === job.section)) fail(`구간 ${job.section}이 설정에 없다`);
  if ((job.imageSize ?? '1K') !== config.imageSize) fail('imageSize는 1K만 허용한다');
  if (!config.allowedAspectRatios.includes(job.aspectRatio)) fail(`aspectRatio ${job.aspectRatio}는 지원하지 않는다`);
  if (!Number.isInteger(job.candidates) || job.candidates < 1 || job.candidates > 4) fail('candidates는 1~4다');
  if (typeof job.subject !== 'string' || job.subject.length < 10) fail('subject가 비었다');
  const refs = job.refs ?? [];
  if (refs.length > config.maxRefsPerJob) fail(`참조 이미지는 ${config.maxRefsPerJob}장 이하다`);
  for (const ref of refs) if (!existsSync(join(ART_ROOT, ref))) fail(`참조 이미지가 없다: ${ref}`);
  const keyed = job.kind !== 'key-art';
  if (keyed && !['#FF00FF', '#00FF00'].includes(job.keyColor)) fail('키 배경은 #FF00FF 또는 #00FF00이다');
  if (job.kind === 'edit-sheet') {
    // 편집 기준 시트(CL09): 첫 참조 이미지가 layout의 기준 시트여야 한다(후처리가 이 시트와 정렬한다).
    if (typeof job.layout !== 'string' || !existsSync(join(ART_ROOT, job.layout))) fail('edit-sheet는 layout(assets-src/art 기준 경로)이 필요하다');
    const layout = readJson(join(ART_ROOT, job.layout));
    if (refs[0] !== layout.sheet) fail(`첫 참조 이미지는 기준 시트 ${layout.sheet}여야 한다`);
    // 기준 시트 비율과 요청 비율이 같아야 한다(CL16 배경 띠는 21:9 시트)
    const [aw, ah] = job.aspectRatio.split(':').map(Number);
    if (Math.abs((aw / ah) / (layout.width / layout.height) - 1) > 0.02) fail(`aspectRatio ${job.aspectRatio}가 기준 시트 비율과 다르다`);
  }
  if (job.kind === 'part-sheet') {
    if (!job.template) fail('part-sheet는 template이 필요하다');
    loadTemplate(job.template);
  }
}

export function refInfo(job) {
  return (job.refs ?? []).map((ref) => {
    const bytes = readFileSync(join(ART_ROOT, ref));
    return { path: ref, sha256: sha256(bytes), bytes };
  });
}

export function kstDay(time) {
  return new Date(time).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
}

export function parseArgs(argv, flags, valued) {
  const options = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (flags.includes(arg)) options[arg.slice(2)] = true;
    else if (valued.includes(arg)) {
      if (i + 1 >= argv.length) throw new Error(`${arg} 값이 없다`);
      options[arg.slice(2)] = argv[++i];
    } else if (arg.startsWith('--')) throw new Error(`알 수 없는 옵션: ${arg}`);
    else options._.push(arg);
  }
  return options;
}
