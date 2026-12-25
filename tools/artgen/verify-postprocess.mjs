// CL05 후처리·예산 검사. 실제 결함만 확인한다:
// 1) 키 색 제거: 가장자리 키 색 잔여 0, 대상 내부 손실 없음, 잡티 제거(#FF00FF·#00FF00 두 배경)
// 2) 템플릿 자르기: 비율이 다른 출력에서도 칸·pivot·joint 좌표가 JSON과 일치
// 3) 예산 guard: 상한 근처 원장에서 dry-run과 실제 실행이 네트워크 호출 없이 거절, 동시 요청 예약 포함
// 4) 돈 경로: 로컬 가짜 Poe 서버로 요청 형식, 429 재시도·point 부족 중단, points_history 비용 기록 확인
// 실제 Poe API는 호출하지 않는다. 자식 프로세스에는 가짜 키만 넘긴다.
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_LEDGER_PATH, TOOL_DIR, loadConfig, loadTemplate } from './common.mjs';
import { BudgetGuard, loadLedger } from './budget.mjs';
import {
  cleanKeyed, countKeyResidue, deltaE, encodePng, hexToRgb, postprocessCandidate, rgbToLab, sliceTemplate,
} from './postprocess.mjs';

const config = loadConfig();
const cfg = config.postprocess;
const work = mkdtempSync(join(tmpdir(), 'artgen-verify-'));
const results = [];
const pass = (name, detail) => { results.push(name); console.log(`통과: ${name}${detail ? ` (${detail})` : ''}`); };

// ---------- 1. 키 색 제거 ----------

/** 4×4 초표본으로 안티앨리어싱된 대상을 그린다. paint(x, y) → RGB 또는 null(배경). */
function supersample(w, h, keyHex, paint) {
  const key = hexToRgb(keyHex);
  const data = new Uint8Array(w * h * 4);
  const coverage = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, inside = 0;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const c = paint(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4);
          const v = c ?? key;
          if (c) inside++;
          r += v[0]; g += v[1]; b += v[2];
        }
      }
      const o = (y * w + x) * 4;
      data[o] = Math.round(r / 16); data[o + 1] = Math.round(g / 16); data[o + 2] = Math.round(b / 16); data[o + 3] = 255;
      coverage[y * w + x] = inside / 16;
    }
  }
  return { img: { width: w, height: h, data }, coverage };
}

// 512px 캔버스. 모양은 256 기준 좌표(u, v)로 정의하고 2배로 그린다.
// 잡티는 3×3px: 알파 침식만으로는 가운데 1px이 남고, 잡티 제거(512²에서 최소 12px)가 있어야 사라진다.
const CANVAS = 512;
function subjectPainter({ fill, outline, eye, nearKey }) {
  return (px, py) => {
    const x = px / 2, y = py / 2;
    const d = Math.hypot(x - 128, y - 140);
    const antenna = Math.abs((x - 128) - (140 - y) * 0.4) < 2.5 && y > 40 && y < 66; // u 157~171, v 40~66의 가는 더듬이
    const speck = (px >= 20 && px < 23 && py >= 20 && py < 23) || (px >= 470 && px < 473 && py >= 460 && py < 463);
    if (speck) return [40, 40, 200];
    if (d > 80 && !antenna) return null;
    if (antenna) return outline;
    if (d > 76) return outline;
    if (Math.hypot(x - 100, y - 120) < 10) return eye;
    if (Math.abs(x - 140) < 14 && Math.abs(y - 165) < 10) return nearKey; // 키와 비슷한 내부 색
    return fill;
  };
}

/** 경사 알파만 적용하고 despill하지 않은 결과. 잔여 검사 함수가 실제 테두리를 잡는지 확인하는 대조군이다. */
function naiveKey(img, keyHex) {
  const keyLab = rgbToLab(...hexToRgb(keyHex));
  const data = new Uint8Array(img.data);
  for (let i = 0; i < img.width * img.height; i++) {
    const d = deltaE(rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]), keyLab);
    data[i * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (d - cfg.keyTransparentDeltaE) / (cfg.keyOpaqueDeltaE - cfg.keyTransparentDeltaE))));
  }
  return { width: img.width, height: img.height, data };
}

const cases = [
  { keyHex: '#FF00FF', colors: { fill: [76, 175, 80], outline: [46, 59, 31], eye: [255, 255, 255], nearKey: [190, 70, 200] } },
  { keyHex: '#00FF00', colors: { fill: [240, 98, 146], outline: [90, 35, 51], eye: [255, 255, 255], nearKey: [120, 215, 90] } },
];
for (const { keyHex, colors } of cases) {
  const keyLab = rgbToLab(...hexToRgb(keyHex));
  const nearDelta = deltaE(rgbToLab(...colors.nearKey), keyLab);
  assert.ok(nearDelta > cfg.keyTransparentDeltaE && nearDelta < cfg.keyOpaqueDeltaE, `${keyHex} 대조 색이 경사 구간에 있어야 내부 손실 검사가 의미 있다(ΔE ${nearDelta.toFixed(1)})`);
  const { img, coverage } = supersample(CANVAS, CANVAS, keyHex, subjectPainter(colors));
  const { img: keyed } = cleanKeyed(img, keyHex, cfg);

  const naiveResidue = countKeyResidue(naiveKey(img, keyHex), keyHex, cfg);
  assert.ok(naiveResidue > 0, `${keyHex} despill 없는 대조군에서 잔여가 검출되어야 한다`);
  const residue = countKeyResidue(keyed, keyHex, cfg);
  assert.equal(residue, 0, `${keyHex} 가장자리 키 색 잔여 픽셀`);

  // 내부: 자신과 반경 3px 이내가 모두 완전 피복인 픽셀은 알파 255이고 색이 원본과 같아야 한다.
  let interior = 0, lost = 0, nearKeyKept = 0;
  for (let y = 3; y < CANVAS - 3; y++) {
    for (let x = 3; x < CANVAS - 3; x++) {
      let full = true;
      for (let dy = -3; dy <= 3 && full; dy++) for (let dx = -3; dx <= 3 && full; dx++) if (coverage[(y + dy) * CANVAS + x + dx] < 1) full = false;
      if (!full) continue;
      interior++;
      const o = (y * CANVAS + x) * 4;
      const same = keyed.data[o + 3] === 255 && keyed.data[o] === img.data[o] && keyed.data[o + 1] === img.data[o + 1] && keyed.data[o + 2] === img.data[o + 2];
      if (!same) lost++;
      else if (img.data[o] === colors.nearKey[0] && img.data[o + 1] === colors.nearKey[1]) nearKeyKept++;
    }
  }
  assert.ok(interior > 60000, '내부 픽셀 표본이 충분해야 한다');
  assert.equal(lost, 0, `${keyHex} 대상 내부 픽셀 손실`);
  assert.ok(nearKeyKept > 1200, `${keyHex} 키와 비슷한 내부 색 영역이 유지되어야 한다`);

  // 배경과 잡티: 대상에서 4px 이상 떨어진 픽셀은 모두 투명이어야 한다.
  let opaqueOutside = 0;
  for (let y = 0; y < CANVAS; y++) {
    for (let x = 0; x < CANVAS; x++) {
      const u = x / 2, v = y / 2;
      const nearSubject = Math.hypot(u - 128, v - 140) < 82 || (v > 38 && v < 68 && u > 152 && u < 176);
      if (!nearSubject && keyed.data[(y * CANVAS + x) * 4 + 3] !== 0) opaqueOutside++;
    }
  }
  assert.equal(opaqueOutside, 0, `${keyHex} 배경·잡티가 남았다`);

  // 축소·sharpen을 거친 최종 출력에도 잔여가 없어야 한다.
  const job = { kind: 'single', keyColor: keyHex, post: { targetHeight: 40 } };
  const { report } = await postprocessCandidate(await encodePng(img), job, config, loadTemplate);
  assert.equal(report.keyResidue, 0, `${keyHex} 후처리 보고 잔여`);
  assert.equal(report.outputResidue, 0, `${keyHex} 축소 출력 잔여`);
  pass(`키 색 제거 ${keyHex}`, `대조군 잔여 ${naiveResidue} → 0, 내부 ${interior}px 손실 0, 키 근접색 ${nearKeyKept}px 유지`);
}

// 실제 생성 배경: 지시한 #FF00FF가 아니라 (255,60,250) 근처에 얼룩·그라데이션이 있다(2026-10-05 Pro 후보 실측).
// 설정 키 색과 고정 임계값만 쓰면 배경 얼룩이 대량으로 남는다. 테두리 추정 키 색으로 제거되어야 한다.
{
  const { img, coverage } = supersample(CANVAS, CANVAS, '#FF3CFA', subjectPainter(cases[0].colors));
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed % 21) - 10; };
  for (let i = 0; i < CANVAS * CANVAS; i++) {
    if (coverage[i] > 0) continue;
    const y = Math.floor(i / CANVAS), gradient = Math.round((y / CANVAS) * 12);
    for (let c = 0; c < 3; c++) img.data[i * 4 + c] = Math.max(0, Math.min(255, img.data[i * 4 + c] + noise() - (c === 0 ? gradient : 0)));
  }
  const job = { kind: 'single', keyColor: '#FF00FF', post: { targetHeight: 40 } };
  const { report } = await postprocessCandidate(await encodePng(img), job, config, loadTemplate);
  assert.equal(report.keyResidue, 0, `얼룩진 실제형 배경의 키 색 잔여 ${report.keyResidue}(추정 키 ${report.keyEstimate?.hex})`);
  assert.equal(report.outputResidue, 0, '얼룩진 실제형 배경의 축소 출력 잔여');
  pass('키 색 제거 실제형 배경', `설정 #FF00FF, 추정 ${report.keyEstimate.hex}, 투명 임계 ΔE ${report.keyEstimate.t0}, 잔여 0`);
}

// ---------- 2. 템플릿 자르기 ----------

const CELL_COLORS = [[46, 125, 50], [21, 101, 192], [249, 168, 37], [109, 76, 65], [0, 131, 143], [85, 139, 47], [239, 108, 0], [40, 53, 147], [78, 52, 46]];
const PIVOT_COLOR = [16, 16, 16];
const JOINT_COLOR = [240, 240, 240];
const near = (data, o, c) => Math.abs(data[o] - c[0]) <= 6 && Math.abs(data[o + 1] - c[1]) <= 6 && Math.abs(data[o + 2] - c[2]) <= 6 && data[o + 3] === 255;

function centroid(img, color, around, radius) {
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (around && Math.hypot(x + 0.5 - around.x, y + 0.5 - around.y) > radius) continue;
      if (near(img.data, (y * img.width + x) * 4, color)) { sx += x + 0.5; sy += y + 0.5; n++; }
    }
  }
  return n ? { x: sx / n, y: sy / n, n } : null;
}

for (const name of ['humanoid-parts-v1', 'mob-parts-v1']) {
  const template = loadTemplate(name);
  const out = 768; // 템플릿(1024)과 다른 출력 크기에서 비례 변환을 검사한다.
  const f = out / template.width;
  const dot = (p, r) => (x, y) => Math.hypot(x - p.x * f, y - p.y * f) < r;
  const cellsScaled = template.cells.map((c, i) => ({
    color: CELL_COLORS[i],
    x0: (c.rect.x + 10) * f, y0: (c.rect.y + 10) * f, x1: (c.rect.x + c.rect.w - 10) * f, y1: (c.rect.y + c.rect.h - 10) * f,
    pivot: dot(c.pivot, 4), joints: Object.values(c.joints).map((p) => dot(p, 4)),
  }));
  const { img } = supersample(out, out, '#FF00FF', (x, y) => {
    for (const c of cellsScaled) {
      if (c.pivot(x, y)) return PIVOT_COLOR;
      if (c.joints.some((j) => j(x, y))) return JOINT_COLOR;
      if (x >= c.x0 && x < c.x1 && y >= c.y0 && y < c.y1) return c.color;
    }
    return null;
  });
  const { img: keyed } = cleanKeyed(img, '#FF00FF', cfg);
  const parts = sliceTemplate(keyed, template, cfg, { trim: true });
  assert.equal(parts.length, template.cells.length);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const cell = template.cells[i];
    assert.ok(!part.empty, `${name}/${part.name} 비어 있다`);
    // 다른 칸 색이 섞이지 않아야 한다(칸 경계 어긋남).
    for (let j = 0; j < CELL_COLORS.length; j++) {
      const c = centroid(part.img, CELL_COLORS[j]);
      if (j === i) assert.ok(c && c.n > 100, `${name}/${part.name} 자기 칸 색이 없다`);
      else assert.equal(c, null, `${name}/${part.name}에 ${template.cells[j]?.name ?? j} 칸 색이 섞였다`);
    }
    const expectW = Math.round((cell.rect.w - 20) * f) + 2 * cfg.trimPaddingPx;
    const expectH = Math.round((cell.rect.h - 20) * f) + 2 * cfg.trimPaddingPx;
    assert.ok(Math.abs(part.img.width - expectW) <= 3 && Math.abs(part.img.height - expectH) <= 3, `${name}/${part.name} 크기 ${part.img.width}x${part.img.height} ≠ ${expectW}x${expectH}`);
    const pc = centroid(part.img, PIVOT_COLOR, part.pivot, 8);
    assert.ok(pc && Math.hypot(pc.x - part.pivot.x, pc.y - part.pivot.y) <= 1, `${name}/${part.name} pivot 좌표 어긋남`);
    for (const [jn, jp] of Object.entries(part.joints)) {
      const jc = centroid(part.img, JOINT_COLOR, jp, 8);
      assert.ok(jc && Math.hypot(jc.x - jp.x, jc.y - jp.y) <= 1, `${name}/${part.name} joint ${jn} 좌표 어긋남`);
    }
  }
  pass(`템플릿 자르기 ${name}`, `${parts.length}칸, 출력 ${out}px에서 칸 색 혼입 0, pivot·joint 오차 1px 이하`);
}

// ---------- 3. 예산 guard ----------

const trapModule = join(work, 'fetch-trap.mjs');
writeFileSync(trapModule, "import { writeFileSync } from 'node:fs';\nglobalThis.fetch = async (url) => { writeFileSync(process.env.ARTGEN_FETCH_TRAP, String(url)); throw new Error('verify: network blocked'); };\n");
// 실제 원장은 사용할수록 늘어나므로 검사 기준은 고정된 첫 항목(시험 사용액)만 쓴다.
const baseLedger = { version: 1, entries: [loadLedger(DEFAULT_LEDGER_PATH).entries[0]] };
const childEnv = (extra = {}) => ({ ...process.env, POE_API_KEY: 'dummy-test-key', ...extra });

function runTool(args, ledgerEntries, label) {
  const dir = mkdtempSync(join(work, `${label}-`));
  const ledgerPath = join(dir, 'ledger.json');
  writeFileSync(ledgerPath, JSON.stringify({ entries: ledgerEntries }));
  const trap = join(dir, 'fetch-called');
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(trapModule).href, join(TOOL_DIR, 'run.mjs'), ...args, '--ledger', ledgerPath, '--runtime-dir', join(dir, 'rt')],
    { encoding: 'utf8', env: childEnv({ ARTGEN_FETCH_TRAP: trap }) });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, fetched: existsSync(trap) };
}

const styleJob = join(TOOL_DIR, '..', '..', 'assets-src', 'art', 'jobs', 'style', 'mob-moss-pebble.json');
const nearCap = [...baseLedger.entries, { time: '2026-10-01T00:00:00Z', section: 'CL16', model: 'nano-banana-2', requests: 1, costUsd: config.budget.budgetUsdTotal - 0.6, costSource: 'manual' }];
const sectionFull = [...baseLedger.entries, { time: '2026-10-01T00:00:00Z', section: 'CL05', model: 'nano-banana-pro', requests: 1, costUsd: 3.4, costSource: 'manual' }];
for (const [label, entries, reason] of [['near-cap', nearCap, '총액 상한 초과'], ['section-full', sectionFull, '구간 CL05 배정 초과']]) {
  for (const mode of ['dry', 'real']) {
    const r = runTool(mode === 'dry' ? ['--dry-run', styleJob] : [styleJob], entries, `${label}-${mode}`);
    assert.equal(r.status, 2, `${label} ${mode} 종료 코드 2여야 한다\n${r.out}`);
    assert.ok(r.out.includes('판정: 거절') && r.out.includes(reason), `${label} ${mode} 거절 사유\n${r.out}`);
    assert.equal(r.fetched, false, `${label} ${mode}에서 네트워크 호출이 있었다`);
  }
}
pass('예산 guard 사전 거절', '총액 상한·구간 배정 각각 dry-run/실제 실행 모두 종료 코드 2, fetch 0회');

{
  // 요청마다 다시 확인: 남은 금액 $0.30에서 Pro(예상 $0.154) 두 번째 요청은 진행 중 첫 요청을 합쳐 거절되어야 한다.
  const ledgerPath = join(work, 'guard-ledger.json');
  const ledger = { entries: [...baseLedger.entries, { time: '2026-10-01T00:00:00Z', section: 'CL16', model: 'x', requests: 1, costUsd: config.budget.budgetUsdTotal - 0.79, costSource: 'manual' }] };
  writeFileSync(ledgerPath, JSON.stringify(ledger));
  const guard = new BudgetGuard(config, ledger, ledgerPath);
  const first = guard.tryReserve('nano-banana-pro', 'reserve', { jobId: 'verify' });
  assert.ok(first.ok, '첫 요청은 허용되어야 한다');
  const saved = JSON.parse(readFileSync(ledgerPath, 'utf8'));
  assert.ok(saved.entries.some((e) => e.outcome === 'pending' && e.costUsd > 0), '요청 전에 pending 예상 비용이 원장 파일에 저장되어야 한다(중단 시 누락 방지)');
  const second = guard.tryReserve('nano-banana-pro', 'reserve', { jobId: 'verify' });
  assert.equal(second.ok, false, '진행 중 요청을 합치면 두 번째 요청은 거절되어야 한다');
  pass('예산 guard 요청별 재확인', `두 번째 요청 거절: ${second.reason}`);
}

// ---------- 4. 가짜 Poe 서버로 돈 경로 확인 ----------

{
  const { img } = supersample(CANVAS, CANVAS, '#FF00FF', subjectPainter(cases[0].colors));
  const pngB64 = (await encodePng(img)).toString('base64');
  const history = [{ creation_time: 1, bot_name: 'Nano-Banana-2', query_id: 'old-1', cost_usd: '0.068', cost_points: 2260 }];
  const problems = [];
  let posts = 0;
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (req.headers.authorization !== 'Bearer dummy-test-key') problems.push(`인증 헤더 형식: ${req.method} ${req.url}`);
      if (req.method === 'GET' && req.url === '/usage/current_balance') return send(200, { current_point_balance: 50000 - history.slice(1).length * 2260 });
      // 실제 Poe처럼 새 항목은 처음 몇 번 조회할 때 비용 0으로 보이다가 확정된다(2026-10-05 실측).
      if (req.method === 'GET' && req.url.startsWith('/usage/points_history')) {
        const data = history.map((h) => { const seen = (h.reads = (h.reads ?? 0) + 1); const { reads, ...rest } = h; return seen <= 2 && h.query_id !== 'old-1' ? { ...rest, cost_usd: '0', cost_points: 0 } : rest; });
        return send(200, { data: data.reverse() });
      }
      if (req.method === 'POST' && req.url === '/v1/responses') {
        posts++;
        const b = JSON.parse(body);
        const content = b.input?.[0]?.content ?? [];
        if (b.model !== 'nano-banana-2' || b.image_size !== '1K' || b.image_only !== true || b.aspect_ratio !== '1:1'
          || b.input?.[0]?.role !== 'user' || content[0]?.type !== 'input_text' || !content[1]?.image_url?.startsWith('data:image/png;base64,iVBORw0KGgo')) {
          problems.push(`요청 본문 형식: ${JSON.stringify({ ...b, input: '...' })}`);
        }
        if (posts === 1) return send(429, { error: { message: 'rate limited' } });
        if (posts === 4) return send(402, { error: { message: 'Insufficient points' } });
        history.push({ creation_time: Date.now() * 1000 + posts, bot_name: 'Nano-Banana-2', query_id: `q-${posts}`, cost_usd: '0.068', cost_points: 2260 });
        return send(200, { id: `resp-${posts}`, model: 'gemini-3.1-flash-image', output: [{ type: 'image_generation_call', result: pngB64 }] });
      }
      send(404, { error: 'not found' });
    });
  });
  // 프로젝트 포트는 25041~25049만 쓴다. 비어 있는 포트를 위에서부터 고른다.
  for (let port = 25049; ; port--) {
    if (port < 25041) throw new Error('25041~25049에 빈 포트가 없다.');
    const listening = await new Promise((resolve, reject) => {
      server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(false) : reject(error)));
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (listening) break;
  }
  const dir = mkdtempSync(join(work, 'fake-poe-'));
  const testConfig = structuredClone(config);
  Object.assign(testConfig.api, { baseUrl: `http://127.0.0.1:${server.address().port}`, backoffBaseMs: 50, historyPollDelayMs: 20 });
  writeFileSync(join(dir, 'config.json'), JSON.stringify(testConfig));
  writeFileSync(join(dir, 'ledger.json'), JSON.stringify({ entries: baseLedger.entries }));
  mkdirSync(join(dir, 'jobs'));
  writeFileSync(join(dir, 'jobs', 'job.json'), JSON.stringify({
    id: 'verify/fake-mob', section: 'CL05', kind: 'single', model: 'nano-banana-2', subject: 'A small round test creature for verification.',
    refs: ['templates/world-edit/mob-100101.webp'], keyColor: '#FF00FF', aspectRatio: '1:1', imageSize: '1K', candidates: 3, post: { targetHeight: 40 },
  }));
  const child = spawn(process.execPath, [join(TOOL_DIR, 'run.mjs'), '--config', join(dir, 'config.json'), '--ledger', join(dir, 'ledger.json'), '--runtime-dir', join(dir, 'rt'), join(dir, 'jobs', 'job.json')],
    { env: childEnv() });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const status = await new Promise((r) => child.on('close', r));
  server.close();

  assert.deepEqual(problems, [], '요청 형식 문제');
  assert.equal(status, 3, `point 부족 응답 후 종료 코드 3이어야 한다\n${out}`);
  assert.equal(posts, 4, `429 재시도 1회와 point 부족 1회를 포함해 생성 요청은 4번이어야 한다(point 부족 뒤 추가 요청 없음)\n${out}`);
  const ledger = JSON.parse(readFileSync(join(dir, 'ledger.json'), 'utf8'));
  const added = ledger.entries.slice(baseLedger.entries.length);
  assert.equal(added.length, 4, `시도마다 원장 항목이 있어야 한다(재시도 포함)\n${JSON.stringify(added, null, 2)}`);
  const charged = added.filter((e) => e.costSource?.startsWith('points_history'));
  assert.deepEqual(charged.map((e) => e.queryId).sort(), ['q-2', 'q-3'], '성공 요청마다 서로 다른 points_history 항목을 기록해야 한다');
  assert.ok(charged.every((e) => e.costPoints === 2260), `확정 전 비용 0을 원장에 남기면 안 된다
${JSON.stringify(charged, null, 2)}`);
  assert.ok(!added.some((e) => e.queryId === 'old-1'), '실행 전 기록을 이번 비용으로 짝지으면 안 된다');
  assert.ok(added.every((e) => e.outcome !== 'pending'), 'pending 항목이 남으면 안 된다');
  const sum = added.reduce((s, e) => s + Math.round(e.costUsd * 1e6), 0) / 1e6;
  assert.equal(sum, 0.136, `이번 실행 원장 합계 ${sum}`);
  const metas = [];
  const walk = (d) => { for (const n of readdirSync(d, { withFileTypes: true })) { const p = join(d, n.name); if (n.isDirectory()) walk(p); else if (n.name === 'meta.json') metas.push(JSON.parse(readFileSync(p, 'utf8'))); } };
  walk(join(dir, 'rt'));
  assert.equal(metas.length, 2, '성공한 후보 2개의 meta.json');
  for (const m of metas) {
    assert.equal(m.realModel, 'gemini-3.1-flash-image');
    assert.equal(m.post.keyResidue, 0);
    assert.ok(JSON.stringify(m).indexOf('dummy-test-key') < 0, 'meta.json에 키가 있으면 안 된다');
  }
  assert.ok(!JSON.stringify(ledger).includes('dummy-test-key'), '원장에 키가 있으면 안 된다');
  assert.ok(!out.includes('dummy-test-key'), '출력에 키가 있으면 안 된다');
  pass('가짜 Poe 서버 돈 경로', `요청 ${posts}회, 원장 항목 ${added.length}개 합계 $${sum}, point 부족 즉시 중단`);
}

// ---------- 5. 편집 기준 시트 정렬(CL09 edit-sheet) ----------
// 생성 모델은 편집 결과를 몇 px 옮기거나 조금 키워 그린다. 정렬이 틀리면 부위 pivot이 관절에서 벗어나 리그에서 틈이 생긴다.
// 커밋된 피부 기준 시트를 (12, −8) 이동·1.04배로 바꾼 가짜 결과에서 칸마다 변환을 1px·0.02 안으로 되찾고, 출력 origin이 기준 부위 origin과 같아야 한다.
{
  const { postprocessEditSheet } = await import('./editsheet.mjs');
  const { decodePng } = await import('./postprocess.mjs');
  const layoutPath = 'templates/avatar-edit/skin-base.layout.json';
  const layout = JSON.parse(readFileSync(join(TOOL_DIR, '..', '..', 'assets-src', 'art', layoutPath), 'utf8'));
  const raw = await decodePng(readFileSync(join(TOOL_DIR, '..', '..', 'assets-src', 'art', layout.sheet)));
  const dx = 12, dy = -8, s = 1.04, c = 512;
  const out = { width: raw.width, height: raw.height, data: new Uint8Array(raw.data.length) };
  for (let y = 0; y < raw.height; y++) for (let x = 0; x < raw.width; x++) {
    const sx = Math.round((x - dx - c) / s + c), sy = Math.round((y - dy - c) / s + c), o = (y * raw.width + x) * 4;
    if (sx < 0 || sy < 0 || sx >= raw.width || sy >= raw.height) { out.data[o] = 255; out.data[o + 2] = 255; out.data[o + 3] = 255; continue; }
    out.data.set(raw.data.subarray((sy * raw.width + sx) * 4, (sy * raw.width + sx) * 4 + 4), o);
  }
  const { img: keyed } = cleanKeyed(out, '#FF00FF', cfg);
  const { report } = await postprocessEditSheet(keyed, { layout: layoutPath }, config);
  for (const cell of report.cells) {
    const base = layout.cells.find((x) => x.name === cell.name);
    const expect = [(s - 1) * (base.pivot[0] - c) + dx, (s - 1) * (base.pivot[1] - c) + dy];
    assert.ok(Math.abs(cell.register.tx - expect[0]) <= 1.5 && Math.abs(cell.register.ty - expect[1]) <= 1.5 && Math.abs(cell.register.s - s) <= 0.02,
      `${cell.name}: 정렬 ${JSON.stringify(cell.register)}가 기대 이동 ${expect.map((v) => v.toFixed(1))}·크기 ${s}와 다르다`);
    assert.deepEqual(cell.outputs[0].origin1x, base.baseFrame.origin, `${cell.name}: 출력 origin이 기준 부위 origin과 다르다`);
  }
  pass('편집 기준 시트 정렬', `칸 ${report.cells.length}개, 이동 1.5px·크기 0.02 안, origin = 템플릿 pivot`);
}

rmSync(work, { recursive: true, force: true });
console.log(`\n모든 검사 통과: ${results.length}개`);
