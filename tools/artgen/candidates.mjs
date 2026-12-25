// .runtime/artgen의 후보 목록 읽기(review·approve 공용). 네트워크를 쓰지 않는다.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** 모든 후보의 meta.json을 읽어 작업별로 묶는다. 작업마다 가장 최근 cacheKey 묶음을 current로 둔다. */
export function listCandidates(runtimeDir) {
  const metas = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === 'meta.json') metas.push({ ...JSON.parse(readFileSync(path, 'utf8')), dir: dirname(path) });
    }
  };
  walk(runtimeDir);
  const jobs = new Map();
  for (const m of metas) {
    if (!jobs.has(m.jobId)) jobs.set(m.jobId, []);
    jobs.get(m.jobId).push(m);
  }
  return [...jobs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([jobId, list]) => {
    const latest = list.reduce((best, m) => (m.createdAt > best.createdAt ? m : best));
    const current = list.filter((m) => m.cacheKey === latest.cacheKey).sort((a, b) => a.candidate - b.candidate);
    return { jobId, current, olderCount: list.length - current.length };
  });
}
