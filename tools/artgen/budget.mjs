// Poe 사용액 원장과 예산 검사(계획 6.4.7). 네트워크를 쓰지 않는다.
// 금액은 부동소수 누적 오차를 피하려고 내부에서 micro-USD 정수로 계산한다.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { kstDay } from './common.mjs';

const MICRO = 1_000_000;
export const toMicro = (usd) => Math.round(Number(usd) * MICRO);
export const fromMicro = (micro) => micro / MICRO;
export const usd = (micro) => `$${fromMicro(micro).toFixed(4)}`;

export function loadLedger(path) {
  // 원장이 없으면 사용액 0으로 오인하므로 새로 만들지 않고 멈춘다.
  if (!existsSync(path)) throw new Error(`원장 파일이 없다: ${path}`);
  const ledger = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(ledger.entries) || ledger.entries.length === 0) throw new Error('원장 entries가 비었다(시험 사용액 첫 항목이 있어야 한다)');
  return ledger;
}

export function saveLedger(path, ledger) {
  const temp = `${path}.tmp`;
  writeFileSync(temp, `${JSON.stringify(ledger, null, 2)}\n`);
  renameSync(temp, path);
}

export function estimateMicro(config, model) {
  const unit = config.models[model]?.unitUsd1K;
  if (!(unit > 0)) throw new Error(`모델 단가가 없다: ${model}`);
  return Math.ceil(toMicro(unit) * (1 + config.budget.estimateMargin));
}

export function estimatePoints(config, model) {
  return Math.ceil(config.models[model].unitPoints1K * (1 + config.budget.estimateMargin));
}

export function summarize(ledger, config, now = Date.now()) {
  const today = kstDay(now);
  const bySection = {};
  let totalMicro = 0;
  let requestsToday = 0;
  let pending = 0;
  for (const entry of ledger.entries) {
    const micro = toMicro(entry.costUsd ?? 0);
    totalMicro += micro;
    bySection[entry.section] = (bySection[entry.section] ?? 0) + micro;
    if (kstDay(entry.time) === today) requestsToday += entry.requests ?? 1;
    if (entry.outcome === 'pending') pending++;
  }
  return { totalMicro, bySection, requestsToday, pending, capMicro: toMicro(config.budget.budgetUsdTotal) };
}

/** 구간 사용 가능액. carryOverUnused이면 앞 구간의 남은 금액이 다음 구간으로 넘어간다(뒤 구간 배정을 앞에서 쓰지는 않는다). */
export function sectionAvailableMicro(config, bySection, section) {
  let carry = 0;
  for (const s of config.budget.sections) {
    const available = toMicro(s.allocationUsd) + carry - (bySection[s.name] ?? 0);
    if (s.name === section) return available;
    carry = config.budget.carryOverUnused ? Math.max(0, available) : 0;
  }
  throw new Error(`구간이 설정에 없다: ${section}`);
}

/** 실행 전 검사. requests: [{ model, section }]. 하나라도 넘으면 ok=false이고 요청을 하나도 보내지 않는다. */
export function planCheck(config, ledger, requests, now = Date.now()) {
  const summary = summarize(ledger, config, now);
  const reasons = [];
  let estMicro = 0;
  const estBySection = {};
  for (const r of requests) {
    const e = estimateMicro(config, r.model);
    estMicro += e;
    estBySection[r.section] = (estBySection[r.section] ?? 0) + e;
  }
  if (summary.totalMicro + estMicro > summary.capMicro) {
    reasons.push(`총액 상한 초과: 원장 ${usd(summary.totalMicro)} + 예상 ${usd(estMicro)} > ${usd(summary.capMicro)}`);
  }
  const sections = {};
  for (const [section, e] of Object.entries(estBySection)) {
    const available = sectionAvailableMicro(config, summary.bySection, section);
    sections[section] = { estMicro: e, availableMicro: available, spentMicro: summary.bySection[section] ?? 0 };
    if (e > available) reasons.push(`구간 ${section} 배정 초과: 예상 ${usd(e)} > 사용 가능 ${usd(available)}`);
  }
  const { maxRequestsPerRun, maxRequestsPerDay } = config.budget;
  if (requests.length > maxRequestsPerRun) reasons.push(`실행당 요청 상한 초과: ${requests.length} > ${maxRequestsPerRun}`);
  if (summary.requestsToday + requests.length > maxRequestsPerDay) {
    reasons.push(`하루 요청 상한 초과: 오늘 ${summary.requestsToday} + ${requests.length} > ${maxRequestsPerDay}`);
  }
  return { ok: reasons.length === 0, reasons, estMicro, sections, summary };
}

/**
 * 요청 하나마다 다시 확인하는 guard.
 * 허용하면 요청을 보내기 전에 예상 비용으로 pending 항목을 원장에 저장한다. 그래서
 * (1) 동시에 진행 중인 요청까지 합쳐 상한을 검사하고,
 * (2) 실행이 중간에 죽어도 보낸 요청이 예상 비용으로 남아 사용액을 적게 보지 않는다.
 * 응답 후 settle이 실제 비용으로 고친다.
 */
export class BudgetGuard {
  constructor(config, ledger, ledgerPath, now = () => Date.now()) {
    this.config = config;
    this.ledger = ledger;
    this.ledgerPath = ledgerPath;
    this.now = now;
    this.runRequests = 0;
  }

  tryReserve(model, section, info = {}) {
    const summary = summarize(this.ledger, this.config, this.now());
    const est = estimateMicro(this.config, model);
    const available = sectionAvailableMicro(this.config, summary.bySection, section);
    const { maxRequestsPerRun, maxRequestsPerDay } = this.config.budget;
    let reason = null;
    if (summary.totalMicro + est > summary.capMicro) {
      reason = `총액 상한: 원장(진행 중 포함) ${usd(summary.totalMicro)} + 예상 ${usd(est)} > ${usd(summary.capMicro)}`;
    } else if (available < est) {
      reason = `구간 ${section} 배정 소진: 사용 가능 ${usd(available)} < 예상 ${usd(est)}`;
    } else if (this.runRequests + 1 > maxRequestsPerRun) {
      reason = `실행당 요청 상한 ${maxRequestsPerRun}`;
    } else if (summary.requestsToday + 1 > maxRequestsPerDay) {
      reason = `하루 요청 상한 ${maxRequestsPerDay}`;
    }
    if (reason) return { ok: false, reason };
    const entry = {
      time: new Date(this.now()).toISOString(),
      ...info,
      section,
      model,
      outcome: 'pending',
      requests: 1,
      costPoints: null,
      costUsd: fromMicro(est),
      costSource: 'pending-estimate',
    };
    this.ledger.entries.push(entry);
    this.save();
    this.runRequests++;
    return { ok: true, entry, est };
  }

  /** 요청을 보냈다면 성공·실패·재시도 모두 호출한다. 비용을 확인하지 못하면 호출자가 예상 비용을 넣는다. */
  settle(entry, fields) {
    Object.assign(entry, fields);
    this.save();
  }

  /** 요청을 보내지 않은 예약만 취소한다. */
  cancel(entry) {
    this.ledger.entries.splice(this.ledger.entries.indexOf(entry), 1);
    this.runRequests--;
    this.save();
  }

  save() {
    saveLedger(this.ledgerPath, this.ledger);
  }
}
