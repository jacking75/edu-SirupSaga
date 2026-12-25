// 모든 맵의 발판이 섬 지형 그림으로 덮이는지 검사한다(CL08, 계획 10.3절). 실패가 하나라도 있으면 종료 코드 1이다.
//
// 잡는 결함: 발판 선 아래에 풀 띠·몸통(또는 나무판)이 없어 캐릭터가 공중을 걷는 것처럼 보이는 화면,
//            다른 체인의 몸통·풀 띠가 발판 선을 가려 땅속을 걷는 것처럼 보이는 화면,
//            사다리·로프 범위에 재료가 없는 것, 맵 visual이 쓰는 지형 재료·배경·오브젝트 set이 visual index에 없는 것.
//
// 방법: 클라이언트가 실제로 쓰는 조립 코드(client/src/game/render/field/terrainLayout.ts·mapVisualData.ts)를
//       Node 타입 제거(--experimental-strip-types)로 그대로 불러 같은 조각 목록을 만들고,
//       발판마다 4px 간격으로 (x, 발판 y)를 덮는 풀 띠 조각과 (x, 발판 y + 몸통 위 끝 + 2)를 덮는 몸통 조각을 찾는다.
//       재료 크기·기준점은 커밋된 atlas frame JSON에서 읽는다(자산 빌드 뒤에 실행한다).
//
// 사용: node tools/assets/check-terrain.mjs [--maps <maps.json>] [--assets <client/public/assets 대신>] [--quiet]
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CONTENT_DIR, PUBLIC_ASSETS_DIR, REPO_ROOT } from "./lib/common.mjs";

if (!process.features?.typescript) {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", ...process.argv.slice(1)], { stdio: "inherit" });
  process.exit(result.status ?? 1);
}

const FIELD_DIR = join(REPO_ROOT, "client", "src", "game", "render", "field");
const { layoutTerrain, quadContains, terrainPieces } = await import(pathToFileURL(join(FIELD_DIR, "terrainLayout.ts")).href);
const { resolveMapVisual, terrainSetName, visualSetNames, DEFAULT_REGION } = await import(pathToFileURL(join(FIELD_DIR, "mapVisualData.ts")).href);

const arg = name => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const MAPS_PATH = resolve(arg("--maps") ?? join(CONTENT_DIR, "rules", "maps.json"));
const ASSETS = resolve(arg("--assets") ?? PUBLIC_ASSETS_DIR);
const QUIET = process.argv.includes("--quiet");
const STEP = 4;
const BAND_ROLES = new Set(["band", "cap", "plank", "plank-end"]);
const BODY_ROLES = new Set(["body", "cap", "plank", "plank-end"]);
const OCCLUDING_ROLES = new Set(["body", "band", "underside", "cap", "plank"]);

const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const index = readJson(join(ASSETS, "visual-index.json"));
const atlasCache = new Map();
function frameOf(setName) {
  const set = index.sets[setName];
  if (!set) return undefined;
  if (!atlasCache.has(set.atlas)) atlasCache.set(set.atlas, readJson(join(ASSETS, index.atlases[set.atlas])));
  const frame = atlasCache.get(set.atlas).frames[set.frame];
  return frame ? { width: frame.w, height: frame.h, origin: frame.origin } : undefined;
}
const dataCache = new Map();
function data(path) {
  if (!dataCache.has(path)) dataCache.set(path, existsSync(join(ASSETS, path)) ? readJson(join(ASSETS, path)) : null);
  return dataCache.get(path);
}

const maps = readJson(MAPS_PATH).maps;
const failures = [];
let checkedFootholds = 0;
let checkedLadders = 0;
let samplesTotal = 0;
const kindTotals = { ground: 0, island: 0, plank: 0 };

for (const map of maps) {
  const problems = [];
  const entry = index.maps?.[String(map.mapId)];
  const regionPath = index.regions?.[entry?.region ?? DEFAULT_REGION]?.visual ?? index.regions?.[DEFAULT_REGION]?.visual;
  const region = regionPath ? data(regionPath) : null;
  if (!region) problems.push(`지역 기본 세트 '${entry?.region ?? DEFAULT_REGION}'가 없다`);
  const source = entry?.visual ? data(entry.visual) : undefined;
  if (entry?.visual && !source) problems.push(`맵 visual ${entry.visual}이 없다`);
  const visual = resolveMapVisual(map, region ?? {}, source ?? undefined);
  const style = visual.terrain;

  // 재료·참조 set
  const metrics = piece => frameOf(terrainSetName(style, piece));
  const required = new Set(["dirt", "grass-top", "edge-left", "edge-right", ...style.roots]);
  if (style.underside) required.add("underside");
  for (const piece of terrainPieces(style)) if (required.has(piece) && !metrics(piece)) problems.push(`지형 재료 ${terrainSetName(style, piece)}가 visual index에 없다`);
  for (const name of visualSetNames(visual, visual.objects, visual.front)) if (!index.sets[name]) problems.push(`set '${name}'가 visual index에 없다`);

  const layout = layoutTerrain({ footholds: map.footholds, ladders: map.ladders, camera: visual.camera }, style, metrics, map.mapId);
  const chainOf = new Map();
  for (const chain of layout.chains) {
    kindTotals[chain.kind] += 1;
    for (const id of chain.footholdIds) chainOf.set(id, chain);
    if (chain.kind === "plank" && !(metrics("plank") && metrics("plank-end-left") && metrics("plank-end-right"))) problems.push(`나무판 재료(${style.material}/plank*)가 없다`);
  }
  const lastQuadOf = new Map();
  layout.quads.forEach((quad, i) => { if (quad.chain >= 0) lastQuadOf.set(quad.chain, i); });

  for (const f of map.footholds) {
    checkedFootholds += 1;
    const chain = chainOf.get(f.id);
    if (!chain) { problems.push(`발판 ${f.id}가 지형 체인에 들어가지 않았다(x1 ${f.x1} ≥ x2 ${f.x2}?)`); continue; }
    const own = layout.quads.filter(q => q.chain === chain.index);
    const later = layout.quads.slice((lastQuadOf.get(chain.index) ?? -1) + 1).filter(q => q.chain >= 0 && q.chain !== chain.index && OCCLUDING_ROLES.has(q.role));
    let bandGaps = 0, bodyGaps = 0, hidden = 0, firstGap;
    const n = Math.max(1, Math.ceil((f.x2 - f.x1) / STEP));
    for (let i = 0; i <= n; i += 1) {
      const x = f.x1 + (f.x2 - f.x1) * i / n;
      const y = f.y1 + (f.y2 - f.y1) * i / n;
      samplesTotal += 1;
      if (!own.some(q => BAND_ROLES.has(q.role) && quadContains(q, x, y))) { bandGaps += 1; firstGap ??= x; }
      if (!own.some(q => BODY_ROLES.has(q.role) && quadContains(q, x, y + layout.bodyTop + 2))) { bodyGaps += 1; firstGap ??= x; }
      if (later.some(q => quadContains(q, x, y - 1))) hidden += 1;
    }
    if (bandGaps) problems.push(`발판 ${f.id}: 풀 띠가 없는 표본 ${bandGaps}/${n + 1}(x=${Math.round(firstGap)}부터)`);
    if (bodyGaps) problems.push(`발판 ${f.id}: 몸통이 없는 표본 ${bodyGaps}/${n + 1}(x=${Math.round(firstGap)}부터)`);
    if (hidden) problems.push(`발판 ${f.id}: 뒤에 그리는 다른 섬이 발판 선을 가리는 표본 ${hidden}/${n + 1}`);
  }

  for (const ladder of map.ladders) {
    checkedLadders += 1;
    const quads = layout.quads.filter(q => q.chain === -1 && (q.role === "ladder" || q.role === "rope"));
    const missing = quads.find(q => q.missing && quadContains(q, ladder.x, (ladder.y1 + ladder.y2) / 2));
    if (missing) { problems.push(`${ladder.kind} ${ladder.id}: ${missing.missing}`); continue; }
    const bottom = ladder.y2 - (ladder.kind === "rope" ? style.ropeBottomGap : 0);
    let gaps = 0;
    for (let y = ladder.y1; y <= bottom; y += STEP) if (!quads.some(q => !q.missing && quadContains(q, ladder.x, y))) gaps += 1;
    if (gaps) problems.push(`${ladder.kind} ${ladder.id}: 재료가 없는 표본 ${gaps}개`);
  }

  const kinds = layout.chains.reduce((acc, c) => { acc[c.kind] += 1; return acc; }, { ground: 0, island: 0, plank: 0 });
  const summary = `${map.mapId} ${visual.authored ? "visual" : `기본(${visual.region})`} 발판 ${map.footholds.length} 체인 g${kinds.ground}/i${kinds.island}/p${kinds.plank} 사다리 ${map.ladders.length} 조각 ${layout.quads.length}`;
  if (problems.length > 0) {
    failures.push(map.mapId);
    console.error(`실패 ${summary}`);
    for (const problem of problems.slice(0, 20)) console.error(`  - ${problem}`);
  } else if (!QUIET) {
    console.log(`통과 ${summary}`);
  }
}

console.log(`맵 ${maps.length}개, 발판 ${checkedFootholds}개(표본 ${samplesTotal}), 사다리·로프 ${checkedLadders}개, 체인 ground ${kindTotals.ground} · island ${kindTotals.island} · plank ${kindTotals.plank}`);
if (failures.length > 0) {
  console.error(`검사 실패: 맵 ${failures.length}개 (${failures.slice(0, 10).join(", ")}${failures.length > 10 ? " ..." : ""})`);
  process.exit(1);
}
console.log("검사 통과");
