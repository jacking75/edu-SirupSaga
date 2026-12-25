// 작업 정의 → 후보 생성·후처리(계획 6.4.5 1단계, 6.4.7 예산 강제).
// 사용법: node tools/artgen/run.mjs [--dry-run] [--repost] [--charge-section <구간>]
//         [--config <설정>] [--ledger <원장>] [--runtime-dir <디렉토리>] <작업 파일|디렉토리...>
// --dry-run은 네트워크와 키를 쓰지 않고 프롬프트·개수·예상 비용·원장 잔액만 출력한다.
// 종료 코드: 0 성공, 1 오류, 2 예산·상한으로 거절(요청 없음), 3 실행 중 중단(point 부족·인증·예산 소진 등).
import { existsSync, mkdirSync, openSync, closeSync, unlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  DEFAULT_CONFIG_PATH, DEFAULT_LEDGER_PATH, DEFAULT_RUNTIME_DIR, REPO_ROOT,
  loadConfig, loadJobs, loadTemplate, parseArgs, refInfo, sha256,
} from './common.mjs';
import { BudgetGuard, estimateMicro, estimatePoints, fromMicro, loadLedger, planCheck, summarize, sectionAvailableMicro, toMicro, usd } from './budget.mjs';
import { buildPrompt, promptHash, PROMPT_VERSION } from './prompts.mjs';
import { encodePng, postprocessCandidate } from './postprocess.mjs';
import { MissingKeyError, PoeApiError, PoeImageClient } from './PoeImageClient.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rel = (p) => relative(REPO_ROOT, p).split(sep).join('/');

function planJobs(jobs, runtimeDir, chargeSection) {
  return jobs.map((job) => {
    const section = chargeSection ?? job.section;
    const prompt = buildPrompt(job);
    const refs = refInfo(job);
    const cacheKey = sha256(JSON.stringify({
      v: PROMPT_VERSION, model: job.model, prompt, refs: refs.map((r) => r.sha256), aspectRatio: job.aspectRatio, imageSize: '1K', keyColor: job.keyColor ?? null,
    }));
    const jobDir = join(runtimeDir, ...job.id.split('/'));
    const candidates = [];
    for (let n = 1; n <= job.candidates; n++) {
      const dir = join(jobDir, `${cacheKey.slice(0, 12)}-${n}`);
      const cached = existsSync(join(dir, 'original.png')) && existsSync(join(dir, 'meta.json'));
      candidates.push({ n, dir, cached });
    }
    return { job, section, prompt, refs, cacheKey, candidates };
  });
}

function printPlan(plans, check, config, dryRun) {
  console.log(dryRun ? 'artgen 계획(dry-run: 요청을 보내지 않는다)' : 'artgen 계획');
  const rows = [['작업', '모델', '구간', '후보', '캐시', '요청', '예상']];
  let total = 0;
  for (const p of plans) {
    const req = p.candidates.filter((c) => !c.cached).length;
    const est = req * estimateMicro(config, p.job.model);
    total += req;
    rows.push([p.job.id, p.job.model, p.section, String(p.job.candidates), String(p.job.candidates - req), String(req), usd(est)]);
  }
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  for (const r of rows) console.log(`  ${r.map((v, i) => v.padEnd(widths[i])).join('  ')}`);
  const s = check.summary;
  console.log(`요청 ${total}건, 예상 ${usd(check.estMicro)}(실측 단가 + ${Math.round(config.budget.estimateMargin * 100)}% 여유)`);
  console.log(`원장: 사용 ${usd(s.totalMicro)} / 상한 ${usd(s.capMicro)}, 남은 금액 ${usd(s.capMicro - s.totalMicro)}, 오늘 요청 ${s.requestsToday}/${config.budget.maxRequestsPerDay}, 실행당 상한 ${config.budget.maxRequestsPerRun}`);
  if (s.pending > 0) console.log(`주의: 원장에 확인되지 않은 pending 항목 ${s.pending}개가 있다(예상 비용으로 계산함). points_history로 확인 후 정리한다.`);
  for (const [section, v] of Object.entries(check.sections)) {
    console.log(`구간 ${section}: 사용 ${usd(v.spentMicro)}, 사용 가능 ${usd(v.availableMicro)}, 이번 예상 ${usd(v.estMicro)}, 실행 후 남음 ${usd(v.availableMicro - v.estMicro)}`);
  }
  console.log(check.ok ? '판정: 허용' : `판정: 거절\n${check.reasons.map((r) => `  - ${r}`).join('\n')}`);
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
    console.log(`  후처리 실패: ${post.error}`);
    return post;
  }
}

function acquireLock(runtimeDir) {
  mkdirSync(runtimeDir, { recursive: true });
  const path = join(runtimeDir, 'run.lock');
  try {
    const fd = openSync(path, 'wx');
    writeFileSync(fd, JSON.stringify({ pid: process.pid, time: new Date().toISOString() }));
    closeSync(fd);
  } catch {
    throw new Error(`다른 artgen 실행이 진행 중이거나 비정상 종료했다(${rel(path)}). 원장 pending 항목을 확인한 뒤 잠금 파일을 지운다.`);
  }
  return () => { try { unlinkSync(path); } catch { /* 이미 없음 */ } };
}

async function execute({ plans, config, ledger, ledgerPath, client }) {
  const runId = `run-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const api = config.api;
  const requests = plans.flatMap((p) => p.candidates.filter((c) => !c.cached).map((c) => ({ plan: p, candidate: c })));

  // 잔여 point 확인: 계정 잔액이 예상보다 적으면 생성 요청을 보내지 않는다.
  const balance = await client.getCurrentBalance();
  const needPoints = requests.reduce((sum, r) => sum + estimatePoints(config, r.plan.job.model), 0);
  console.log(`Poe 잔여 point: ${balance}, 이번 예상 point: ${needPoints}`);
  if (!(balance >= needPoints)) {
    console.log('거절: 계정 잔여 point가 예상보다 적다. 생성 요청을 보내지 않았다.');
    return 2;
  }

  // points_history 기준선: 이미 있던 항목과 원장에 기록된 query_id는 이번 실행 비용으로 짝짓지 않는다.
  const known = new Set(ledger.entries.map((e) => e.queryId).filter(Boolean));
  for (const h of await client.getPointsHistory(api.historyLimit)) known.add(h.queryId);

  const guard = new BudgetGuard(config, ledger, ledgerPath);
  const state = { abort: null, refused: [], failed: [], done: 0 };
  const runEntries = [];
  let historyLock = Promise.resolve();

  // 이번 요청의 비용을 points_history에서 찾는다. 동시에 끝난 요청이 같은 항목을 가져가지 않게 직렬화한다.
  const claimCharge = (botName, expectCharge) => {
    const task = historyLock.then(async () => {
      const attempts = expectCharge ? api.historyPollAttempts : 1;
      for (let i = 0; i < attempts; i++) {
        if (i > 0) await sleep(api.historyPollDelayMs);
        let history;
        try { history = await client.getPointsHistory(api.historyLimit); } catch (error) {
          console.log(`  points_history 읽기 실패: ${error.message}`);
          return null;
        }
        // points_history는 요청 직후 비용 0으로 먼저 나타나고 몇 초 뒤 실제 비용으로 확정된다(2026-10-05 실측).
        // 0인 항목은 아직 확정되지 않은 것으로 보고 짝짓지 않는다. 끝까지 확정되지 않으면 예상 비용으로 남기고 정산에서 고친다.
        const fresh = history
          .filter((h) => h.botName.toLowerCase() === botName.toLowerCase() && !known.has(h.queryId) && h.costPoints > 0)
          .sort((a, b) => b.creationTimeUs - a.creationTimeUs);
        if (fresh.length > 0) { known.add(fresh[0].queryId); return fresh[0]; }
      }
      return null;
    });
    historyLock = task.catch(() => null);
    return task;
  };

  const runOne = async ({ plan, candidate }) => {
    const { job, section, prompt, refs } = plan;
    const model = config.models[job.model];
    for (let attempt = 1; ; attempt++) {
      if (state.abort) return;
      const reserve = guard.tryReserve(job.model, section, { runId, jobId: job.id, candidate: candidate.n, attempt, botName: model.botName });
      if (!reserve.ok) {
        state.abort = { exit: 3, reason: `예산 guard 거절: ${reserve.reason}` };
        return;
      }
      runEntries.push(reserve.entry);
      const started = Date.now();
      let result = null, error = null;
      try {
        result = await client.generateImage({ model: job.model, prompt, refs, aspectRatio: job.aspectRatio, imageSize: config.imageSize });
      } catch (e) {
        error = e instanceof PoeApiError ? e : new PoeApiError('bad-response', 0, String(e?.message ?? e));
      }
      const durationMs = Date.now() - started;
      // 성공만 points_history 항목을 짝짓는다. 실패 요청이 짝을 지으면 동시에 끝난 성공 요청의 비용을 가져갈 수 있다.
      // 실패는 실행 중에는 예상 비용으로 두고(적게 보지 않게) 실행 끝 정산에서 실제 과금 여부로 고친다.
      const charge = error ? null : await claimCharge(model.botName, true);
      const estimate = { queryId: null, costPoints: estimatePoints(config, job.model), costUsd: fromMicro(reserve.est) };
      const cost = charge
        ? { queryId: charge.queryId, costPoints: charge.costPoints, costUsd: charge.costUsd, costSource: 'points_history' }
        : { ...estimate, costSource: error ? 'estimate-failed' : 'estimate' };
      guard.settle(reserve.entry, {
        time: new Date().toISOString(),
        outcome: error ? error.kind : 'ok',
        realModel: result?.realModel ?? null,
        durationMs,
        ...cost,
        ...(error ? { error: `HTTP ${error.status}: ${error.message.slice(0, 300)}` } : {}),
      });
      const label = `${job.id} #${candidate.n} 시도 ${attempt}`;
      if (!error) {
        mkdirSync(candidate.dir, { recursive: true });
        writeFileSync(join(candidate.dir, 'original.png'), result.image);
        const meta = {
          jobId: job.id, title: job.title ?? null, kind: job.kind, candidate: candidate.n, cacheKey: plan.cacheKey,
          model: job.model, botName: model.botName, realModel: result.realModel, responseId: result.responseId,
          promptVersion: PROMPT_VERSION, promptHash: promptHash(prompt), prompt,
          refs: refs.map((r) => ({ path: r.path, sha256: r.sha256 })),
          aspectRatio: job.aspectRatio, imageSize: config.imageSize, keyColor: job.keyColor ?? null, section,
          createdAt: new Date().toISOString(), durationMs, originalSha256: sha256(result.image),
          cost, runId, responseText: result.text || null,
          provenanceNote: 'Poe API 경유 Google Gemini 이미지 모델 출력. SynthID 워터마크가 포함된 것으로 본다.',
          sourceFile: job.sourceFile,
        };
        if (result.realModel && model.expectedRealModel && result.realModel !== model.expectedRealModel) {
          console.log(`  주의: 실제 모델 ${result.realModel}이 설정의 예상 ${model.expectedRealModel}과 다르다`);
        }
        meta.post = await writePost(candidate.dir, result.image, job, config);
        writeFileSync(join(candidate.dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
        state.done++;
        console.log(`  완료 ${label}: ${result.realModel ?? '?'} ${(durationMs / 1000).toFixed(1)}초, ${cost.costSource} ${cost.costPoints} point $${cost.costUsd}`);
        return;
      }
      console.log(`  실패 ${label}: ${error.kind} ${error.message.slice(0, 200)} (비용 ${cost.costSource} $${cost.costUsd})`);
      if (error.kind === 'insufficient-points') { state.abort = { exit: 3, reason: 'Poe point 부족 응답. 즉시 중단했다.' }; return; }
      if (['auth', 'bad-request', 'bad-response'].includes(error.kind)) { state.abort = { exit: 3, reason: `재시도하지 않는 오류(${error.kind}). 중단했다.` }; return; }
      if (error.kind === 'refused') { state.refused.push(`${job.id} #${candidate.n}`); return; }
      if (error.retryable && attempt <= api.maxRetries) {
        const delay = Math.min(api.backoffMaxMs, api.backoffBaseMs * 2 ** (attempt - 1));
        console.log(`  ${delay}ms 후 재시도(재시도도 원장과 요청 상한에 포함한다)`);
        await sleep(delay);
        continue;
      }
      state.failed.push(`${job.id} #${candidate.n}`);
      return;
    }
  };

  const queue = [...requests];
  const worker = async () => { while (queue.length > 0 && !state.abort) await runOne(queue.shift()); };
  await Promise.all(Array.from({ length: Math.max(1, config.concurrency) }, worker));

  await reconcile({ client, config, guard, known, runEntries, runId });
  await balanceCheck({ client, config, guard, runEntries, runId, balanceBefore: balance });

  const spent = runEntries.reduce((sum, e) => sum + toMicro(e.costUsd ?? 0), 0);
  const s = summarize(ledger, config);
  console.log(`실행 결과: 생성 ${state.done}건, 시도 ${runEntries.length}건, 이번 실행 비용 ${usd(spent)}`);
  console.log(`원장 합계 ${usd(s.totalMicro)} / 상한 ${usd(s.capMicro)}, 남은 금액 ${usd(s.capMicro - s.totalMicro)}`);
  for (const section of new Set(plans.map((p) => p.section))) {
    console.log(`구간 ${section} 사용 가능 ${usd(sectionAvailableMicro(config, s.bySection, section))}`);
  }
  if (state.refused.length) console.log(`안전 필터 거절(프롬프트 수정 대상): ${state.refused.join(', ')}`);
  if (state.failed.length) console.log(`재시도 후 실패: ${state.failed.join(', ')}`);
  if (state.abort) { console.log(`중단: ${state.abort.reason}`); return state.abort.exit; }
  return 0;
}

/**
 * 실행 끝에 points_history를 다시 읽어 아직 짝짓지 못한 이번 실행 비용을 원장에 반영한다.
 * 예상 비용으로 기록한 항목(성공 estimate, 실패 estimate-failed)을 먼저 실제 값으로 바꾸고, 남는 비용은 unpaired로 추가한다.
 * 그 뒤에도 남은 estimate-failed는 과금 기록이 없으므로 0으로 고친다. 기록을 읽지 못하면 예상 비용으로 남겨 적게 보지 않는다.
 */
async function reconcile({ client, config, guard, known, runEntries, runId }) {
  if (runEntries.length === 0) return;
  // 마지막 요청의 비용이 확정될 시간을 둔다.
  await sleep(config.api.historyPollDelayMs * 4);
  let history;
  try { history = await client.getPointsHistory(config.api.historyLimit); } catch (error) {
    console.log(`정산용 points_history 읽기 실패: ${error.message}. 원장의 estimate 항목은 예상 비용으로 남는다.`);
    return;
  }
  // 이미 짝지은 항목도 query_id로 확정 비용을 다시 읽어 고친다.
  for (const e of runEntries.filter((x) => x.queryId)) {
    const h = history.find((x) => x.queryId === e.queryId);
    if (h && h.costPoints > 0 && (h.costPoints !== e.costPoints || h.costUsd !== e.costUsd)) {
      console.log(`정산: ${e.jobId} ${e.queryId} ${e.costPoints} → ${h.costPoints} point $${h.costUsd}`);
      guard.settle(e, { costPoints: h.costPoints, costUsd: h.costUsd, costSource: 'points_history-final' });
    }
  }
  const bots = new Map(runEntries.map((e) => [e.botName.toLowerCase(), e]));
  const extras = history
    .filter((h) => bots.has(h.botName.toLowerCase()) && !known.has(h.queryId) && h.costPoints > 0)
    .sort((a, b) => a.creationTimeUs - b.creationTimeUs);
  for (const h of extras) {
    known.add(h.queryId);
    const bot = h.botName.toLowerCase();
    const target = runEntries.find((e) => ['estimate', 'estimate-failed'].includes(e.costSource) && e.botName.toLowerCase() === bot);
    const fields = { queryId: h.queryId, costPoints: h.costPoints, costUsd: h.costUsd };
    if (target) {
      guard.settle(target, { ...fields, costSource: 'points_history-reconciled' });
    } else {
      const last = bots.get(bot);
      const entry = {
        time: new Date().toISOString(), runId, jobId: 'unpaired', section: last.section, model: last.model, botName: last.botName,
        outcome: 'unpaired-charge', requests: 0, ...fields, costSource: 'points_history-unpaired',
      };
      guard.ledger.entries.push(entry);
      runEntries.push(entry);
      guard.save();
    }
    console.log(`정산: ${h.botName} ${h.queryId} ${h.costPoints} point $${h.costUsd} ${target ? '(예상 항목 교체)' : '(짝 없는 비용 추가)'}`);
  }
  for (const e of runEntries.filter((x) => x.costSource === 'estimate-failed')) {
    guard.settle(e, { costPoints: 0, costUsd: 0, costSource: 'none-observed' });
  }
  const unresolved = runEntries.filter((x) => x.costSource === 'estimate').length;
  if (unresolved > 0) console.log(`주의: 비용을 확인하지 못한 성공 요청 ${unresolved}건은 예상 비용으로 남는다.`);
}

/**
 * 실행 전후 계정 잔액 감소량이 이번 실행에 기록한 point보다 크면 차이를 보정 항목으로 원장에 더한다.
 * points_history 짝짓기가 틀려도 원장이 실제 사용액보다 적어지지 않게 하는 마지막 안전장치다.
 * 같은 계정의 다른 사용이나 일일 지급이 끼면 값이 어긋날 수 있으므로, 원장을 늘리는 방향으로만 고친다.
 */
async function balanceCheck({ client, config, guard, runEntries, runId, balanceBefore }) {
  if (runEntries.length === 0) return;
  let after;
  try { after = await client.getCurrentBalance(); } catch (error) { console.log(`잔액 재조회 실패: ${error.message}`); return; }
  const used = balanceBefore - after;
  const recorded = runEntries.reduce((sum, e) => sum + (Number(e.costPoints) || 0), 0);
  console.log(`잔액 확인: 실행 전 ${balanceBefore}, 실행 후 ${after}, 감소 ${used} point, 원장 기록 ${recorded} point`);
  if (used <= recorded) return;
  const last = runEntries[runEntries.length - 1];
  const model = config.models[last.model];
  const usdPerPoint = model.unitUsd1K / model.unitPoints1K;
  const missingPoints = used - recorded;
  const entry = {
    time: new Date().toISOString(), runId, jobId: 'balance-adjustment', section: last.section, model: last.model, botName: last.botName,
    outcome: 'balance-adjustment', requests: 0, costPoints: missingPoints, costUsd: Math.ceil(missingPoints * usdPerPoint * 1e6) / 1e6, costSource: 'balance-delta',
  };
  guard.ledger.entries.push(entry);
  runEntries.push(entry);
  guard.save();
  console.log(`주의: 잔액 감소가 원장보다 ${missingPoints} point 많아 보정 항목 $${entry.costUsd}을 추가했다.`);
}

/** 원장의 points_history 항목을 query_id로 다시 읽어 확정 비용으로 고친다. 생성 비용 없음. */
async function reconcileLedger(config, ledgerPath) {
  let client;
  try { client = PoeImageClient.fromEnv(config.api); } catch (error) {
    if (error instanceof MissingKeyError) { console.log(error.message); return 1; }
    throw error;
  }
  const ledger = loadLedger(ledgerPath);
  const guard = new BudgetGuard(config, ledger, ledgerPath);
  const history = await client.getPointsHistory(100);
  let fixed = 0;
  for (const e of ledger.entries.filter((x) => x.queryId)) {
    const h = history.find((x) => x.queryId === e.queryId);
    if (!h) continue;
    if (h.costPoints > 0 && (h.costPoints !== e.costPoints || h.costUsd !== e.costUsd)) {
      console.log(`정정: ${e.jobId} #${e.candidate ?? '-'} ${e.queryId} ${e.costPoints} point $${e.costUsd} → ${h.costPoints} point $${h.costUsd}`);
      guard.settle(e, { costPoints: h.costPoints, costUsd: h.costUsd, costSource: 'points_history-final' });
      fixed++;
    }
  }
  const s = summarize(ledger, config);
  console.log(`정정 ${fixed}건. 원장 합계 ${usd(s.totalMicro)} / 상한 ${usd(s.capMicro)}, 남은 금액 ${usd(s.capMicro - s.totalMicro)}`);
  return 0;
}

/** 생성 없이 조회만 한다: 모델 목록에서 설정 모델 존재 여부, 잔여 point, 최근 사용 기록. 키 값은 출력하지 않는다. */
async function checkApi(config) {
  let client;
  try { client = PoeImageClient.fromEnv(config.api); } catch (error) {
    if (error instanceof MissingKeyError) { console.log(error.message); return 1; }
    throw error;
  }
  console.log('POE_API_KEY: 있음');
  const models = await client.listModels();
  console.log(`모델 목록 ${models.length}개`);
  for (const id of Object.keys(config.models)) console.log(`  ${id}: ${models.includes(id) ? '있음' : '없음'}`);
  const banana = models.filter((m) => /banana/i.test(m));
  console.log(`  banana 계열: ${banana.join(', ')}`);
  console.log(`잔여 point: ${await client.getCurrentBalance()}`);
  const history = await client.getPointsHistory(10);
  for (const h of history) console.log(`  ${new Date(h.creationTimeUs / 1000).toISOString()} ${h.botName} ${h.costPoints} point $${h.costUsd} ${h.queryId}`);
  return 0;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2), ['--dry-run', '--repost', '--check-api', '--reconcile-ledger', '--help'], ['--config', '--ledger', '--runtime-dir', '--charge-section']);
  const config = loadConfig(opts.config ?? DEFAULT_CONFIG_PATH);
  if (opts['check-api']) return checkApi(config);
  if (opts['reconcile-ledger']) return reconcileLedger(config, opts.ledger ?? DEFAULT_LEDGER_PATH);
  if (opts.help || opts._.length === 0) {
    console.log('사용법: node tools/artgen/run.mjs [--dry-run] [--repost] [--charge-section <구간>] [--config <설정>] [--ledger <원장>] [--runtime-dir <디렉토리>] <작업 파일|디렉토리...>');
    console.log('       node tools/artgen/run.mjs --check-api   (모델 목록·잔여 point·최근 사용 기록만 조회한다. 생성 비용 없음)');
    return opts.help ? 0 : 1;
  }
  const ledgerPath = opts.ledger ?? DEFAULT_LEDGER_PATH;
  const runtimeDir = opts['runtime-dir'] ?? DEFAULT_RUNTIME_DIR;
  const chargeSection = opts['charge-section'];
  if (chargeSection && !config.budget.sections.some((s) => s.name === chargeSection)) throw new Error(`구간이 설정에 없다: ${chargeSection}`);
  const jobs = loadJobs(opts._, config);
  const ledger = loadLedger(ledgerPath);
  const plans = planJobs(jobs, runtimeDir, chargeSection);
  const requests = plans.flatMap((p) => p.candidates.filter((c) => !c.cached).map(() => ({ model: p.job.model, section: p.section })));
  const check = planCheck(config, ledger, requests);
  printPlan(plans, check, config, opts['dry-run']);

  if (opts['dry-run']) {
    for (const p of plans) {
      console.log(`\n--- ${p.job.id} (${p.job.kind}, ${p.job.aspectRatio}, 참조 ${p.refs.length}장${p.refs.map((r) => ` ${r.path}`).join(',')}) prompt ${promptHash(p.prompt).slice(0, 12)}`);
      console.log(p.prompt);
    }
    return check.ok ? 0 : 2;
  }
  if (!check.ok) {
    console.log('예산·상한 검사에서 거절되어 요청을 하나도 보내지 않았다.');
    return 2;
  }

  // 캐시된 후보는 요청 없이 후처리만 다시 한다(--repost 또는 post.json 없음).
  for (const p of plans) {
    for (const c of p.candidates.filter((x) => x.cached)) {
      if (!opts.repost && existsSync(join(c.dir, 'post', 'post.json'))) continue;
      const metaPath = join(c.dir, 'meta.json');
      const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
      meta.post = await writePost(c.dir, readFileSync(join(c.dir, 'original.png')), p.job, config);
      writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
      console.log(`캐시 후보 후처리: ${p.job.id} #${c.n}`);
    }
  }
  if (requests.length === 0) {
    console.log('새로 보낼 요청이 없다(모두 캐시).');
    return 0;
  }

  let client;
  try {
    client = PoeImageClient.fromEnv(config.api);
  } catch (error) {
    if (error instanceof MissingKeyError) { console.log(error.message); return 1; }
    throw error;
  }
  const release = acquireLock(runtimeDir);
  try {
    return await execute({ plans, config, ledger, ledgerPath, client });
  } finally {
    release();
  }
}

main().then(
  (code) => { process.exitCode = code; },
  (error) => { console.error(`오류: ${error.message}`); process.exitCode = 1; },
);
