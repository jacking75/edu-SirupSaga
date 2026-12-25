// 시각 회귀 비교(CL28 작성, CL30에서 기준 확정). 대표 장면 12개의 현재 스크린샷과 기준 이미지의 픽셀 차이 비율을 보고한다.
//
// 장면: login · channel · character-select · create · town · hunting · pq · npc-dialog · shop · inventory · trade · cashshop
//   - pq 외 11개는 verify-game-journey.js가 `.runtime/visual/current/`에 저장한다.
//   - pq는 서버 PQ 입장(파티 3명+) 없이 같은 렌더 경로를 보도록 개발 장면으로 찍는다:
//     node tools/procart/capture-scene.mjs .runtime/visual/current pq=/?scene=controls&map=103000800&overlay=0 (PNG가 아니면 --png로 바꿔 저장)
// 기준: docs/verification/visual-baseline/<장면>.png(CL30에서 사용자 확인 뒤 `--accept`로 만든다).
//
// 사용: node client/scripts/game/compare-visual.mjs [--current .runtime/visual/current] [--baseline docs/verification/visual-baseline]
//         [--threshold 0.02] [--accept] [--json <결과 파일>]
// 판정: 픽셀마다 RGB 채널 차이 최댓값이 24를 넘으면 "다른 픽셀"이다. 다른 픽셀 비율이 threshold(기본 2%)를 넘으면 FAIL.
//       크기가 다르면 FAIL. 기준이 없으면 MISSING(종료 코드 1). --accept는 현재 이미지를 기준으로 복사한다(사용자 확인 뒤에만).
// 동적 요소(채팅·이름표·드롭 위치·몹 위치)가 있어 0%를 기대하지 않는다. 2%는 자체 결정값이며 CL30 기준 확정 때 장면별로 조정할 수 있다.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const require = createRequire(join(repo, "tools", "assets", "package.json"));
const sharp = require("sharp");

export const SCENES = ["login", "channel", "character-select", "create", "town", "hunting", "pq", "npc-dialog", "shop", "inventory", "trade", "cashshop"];
const args = process.argv.slice(2);
const take = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const current = resolve(repo, take("--current", ".runtime/visual/current"));
const baseline = resolve(repo, take("--baseline", "docs/verification/visual-baseline"));
const threshold = Number(take("--threshold", "0.02"));
const jsonOut = take("--json", undefined);
const accept = args.includes("--accept");
const CHANNEL_TOLERANCE = 24;

async function raw(path) {
  const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const report = [];
let failed = false;
for (const name of SCENES) {
  const now = join(current, `${name}.png`), base = join(baseline, `${name}.png`);
  if (!existsSync(now)) { report.push({ name, result: "NO_CURRENT" }); failed = true; continue; }
  if (accept) { mkdirSync(baseline, { recursive: true }); copyFileSync(now, base); report.push({ name, result: "ACCEPTED" }); continue; }
  if (!existsSync(base)) { report.push({ name, result: "MISSING_BASELINE" }); failed = true; continue; }
  const [a, b] = await Promise.all([raw(now), raw(base)]);
  if (a.width !== b.width || a.height !== b.height) { report.push({ name, result: "FAIL", reason: `size ${a.width}x${a.height} vs ${b.width}x${b.height}` }); failed = true; continue; }
  let different = 0;
  for (let i = 0; i < a.data.length; i += 3) {
    if (Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) > CHANNEL_TOLERANCE) different += 1;
  }
  const ratio = different / (a.width * a.height);
  const result = ratio > threshold ? "FAIL" : "PASS";
  if (result === "FAIL") failed = true;
  report.push({ name, result, ratio: Number(ratio.toFixed(5)) });
}
for (const row of report) console.log(`${row.result.padEnd(16)} ${row.name}${row.ratio !== undefined ? ` ${(row.ratio * 100).toFixed(2)}%` : ""}${row.reason ? ` ${row.reason}` : ""}`);
if (jsonOut) writeFileSync(resolve(repo, jsonOut), `${JSON.stringify({ threshold, current, baseline, report }, null, 2)}\n`);
process.exitCode = failed ? 1 : 0;
