// 전 지역 적용(CL26)의 일반 맵 지형 설계 생성기. 결과는 CL07 맵 설계 형식(sirupsaga.map-design/1, replace-geometry)이며
// apply-map-design.mjs → verify-content → EventTool --reach → --promote 경로로 운영 content에 반영한다.
//
//   node tools/content/design-region-maps.mjs [--content content] [--list]   → assets-src/maps/designs/<mapId>.json
//
// 설계 규칙(기존 서버 검사·브라우저 시나리오의 좌표 계약을 깨지 않는 "위층 섬 추가" 재설계)
// - 기존 발판·사다리·포탈·spawn은 좌표·ID를 그대로 둔다. 바닥 발판(가장 긴 수평 발판) 위로 120px 간격의 층(최대 3층)에 떠 있는 섬을 더한다.
// - 새 섬은 기존 발판과 가로 160px 안에서 겹치면 그 발판보다 120px 이상 높아야 한다. 최고 점프(73.7px, 하스트 112.9px)로
//   닿지 않으므로 기존 시나리오가 점프·낙하하다 새 섬에 올라서는 일이 없다. 기존 발판 아래에도 두지 않는다(걸어 떨어질 때 새 섬에 걸리지 않게).
// - 각 섬은 아래 면(바닥이나 아래층 새 섬)에서 올라가는 사다리·로프 하나로 이어진다. 사다리는 포탈·NPC·캐릭터 spawn·기존 사다리에서
//   60px 이상 떨어뜨린다(포탈의 위 방향키·NPC 클릭과 겹치지 않게). 몹 spawn은 더하지 않는다.
// - 대상: 마을·필드 성격의 일반 맵(택시 목적지·GM 마을·원본 NPC 목적지). PQ 퍼즐·이벤트 이동 임시 맵·보스 맵·자유시장·NPC 허브·
//   물속 시험 맵·CL07 사냥터·점프 퀘스트 맵은 지형을 바꾸지 않는다(지역 그림만 입힌다).
// 배치는 맵 ID seed 난수로 결정적이다. Q03 자체 지형이며 원본 좌표가 아니다.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const contentRoot = resolve(option('--content') ?? 'content');
const outDir = resolve('assets-src/maps/designs');
const readJson = path => JSON.parse(readFileSync(join(contentRoot, path), 'utf8'));

const TIER_STEP = 120;
const MAX_TIERS = 3;
const NEAR_X = 160;
const LADDER_CLEAR = 60;
const HEADROOM = 100;

const TOWN_EVENT_MAPS = new Set([103000000, 60000, 1010000, 101000000, 211000000, 200000000, 220000000, 221000000, 230000000, 105040300]);
const PLAIN_MAPS = new Set([100000000, 104000000, 102000000, 105070001]);
const KEEP = new Set([100000001, 100010000, 280020000, 103020010, 103020020]);

function isTarget(map, eventIds) {
  if (KEEP.has(map.mapId)) return false;
  if (PLAIN_MAPS.has(map.mapId) || TOWN_EVENT_MAPS.has(map.mapId)) return true;
  if (eventIds.has(map.mapId)) return false;
  return /^원본 NPC (목적지|조건 지도)/.test(map.name);
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function design(map) {
  const random = rng(map.mapId * 2654435761);
  const range = (a, b) => a + (b - a) * random();
  const flat = map.footholds.filter(f => f.y1 === f.y2);
  if (flat.length === 0) return undefined;
  const ground = flat.reduce((a, b) => (b.x2 - b.x1 > a.x2 - a.x1 ? b : a));
  const G = ground.y1;
  const others = map.footholds.filter(f => f.id !== ground.id);
  const blocked = [
    ...map.portals.map(p => p.x),
    ...map.spawns.filter(s => !s.contentId.startsWith('mob:')).map(s => s.x),
    ...map.ladders.map(l => l.x)
  ];
  const islands = [];
  const ladders = [];
  let nextId = Math.max(...map.footholds.map(f => f.id)) + 1;
  const okAgainstExisting = (a, b, y) => others.every(f => {
    const gap = Math.max(0, a - Math.max(f.x1, f.x2), Math.min(f.x1, f.x2) - b);
    if (gap >= NEAR_X) return true;
    return Math.min(f.y1, f.y2) - y >= TIER_STEP;
  });
  const surfaceBelow = (x, y) => {
    // x에서 y 아래로 가장 가까운 면(새 섬 또는 바닥). 기존 바닥 외 발판에는 사다리를 세우지 않는다.
    let best = x >= ground.x1 && x <= ground.x2 ? { y: G, island: undefined } : undefined;
    for (const island of islands) if (island.y > y && x >= island.x1 && x <= island.x2 && (!best || island.y < best.y)) best = { y: island.y, island };
    return best;
  };
  const freeForLadder = x => blocked.every(b => Math.abs(b - x) >= LADDER_CLEAR) && ladders.every(l => Math.abs(l.x - x) >= LADDER_CLEAR);
  const crossesExisting = (x, top, bottom) => others.some(f => x >= Math.min(f.x1, f.x2) - 4 && x <= Math.max(f.x1, f.x2) + 4 && Math.min(f.y1, f.y2) > top && Math.min(f.y1, f.y2) < bottom);
  for (let tier = 1; tier <= MAX_TIERS; tier += 1) {
    const y = G - TIER_STEP * tier;
    if (y < map.bounds.y + HEADROOM) break;
    let x = ground.x1 + 40 + range(0, 160);
    while (x < ground.x2 - 220) {
      const w = Math.round(range(180, 340));
      const a = Math.round(x), b = Math.min(Math.round(x + w), ground.x2 - 40);
      x = b + range(90, 220);
      if (b - a < 160 || !okAgainstExisting(a, b, y)) continue;
      // 아래층(바로 아래 새 섬 또는 바닥)에서 올라오는 사다리 자리
      let ladder;
      for (let lx = a + 30; lx <= b - 30; lx += 8) {
        if (!freeForLadder(lx)) continue;
        const below = surfaceBelow(lx, y);
        if (!below) continue;
        if (tier > 1 && below.island === undefined && islands.some(i => i.y > y && i.y < G && lx >= i.x1 - 4 && lx <= i.x2 + 4)) continue;
        if (crossesExisting(lx, y, below.y)) continue;
        ladder = { x: lx, y1: y, y2: below.y };
        break;
      }
      if (!ladder) continue;
      const island = { id: nextId++, x1: a, y1: y, x2: b, y2: y, previous: 0, next: 0, oneWay: true };
      islands.push({ ...island, y });
      ladders.push({ id: `cl26-${tier}-${ladders.length + 1}`, x: ladder.x, y1: ladder.y1, y2: ladder.y2, kind: random() < 0.5 ? 'ladder' : 'rope' });
    }
  }
  if (islands.length === 0) return undefined;
  return {
    schema: 'sirupsaga.map-design/1',
    mapId: map.mapId,
    mode: 'replace-geometry',
    note: `CL26 지역 재설계(design-region-maps.mjs 자동 생성): 기존 발판 ${map.footholds.length}개·사다리 ${map.ladders.length}개·포탈·spawn은 그대로 두고 바닥 위 ${TIER_STEP}px 간격 층에 섬 ${islands.length}개와 사다리·로프 ${ladders.length}개를 더했다. Q03 자체 지형이며 원본 좌표가 아니다.`,
    footholds: [...map.footholds, ...islands.map(({ y, ...rest }) => rest)],
    ladders: [...map.ladders, ...ladders]
  };
}

const maps = readJson('rules/maps.json').maps;
const eventIds = new Set(readJson('rules/event-maps.json').maps.map(m => m.mapId));
const targets = maps.filter(map => isTarget(map, eventIds));
mkdirSync(outDir, { recursive: true });
const written = [];
for (const map of targets) {
  const path = join(outDir, `${map.mapId}.json`);
  if (existsSync(path) && !JSON.parse(readFileSync(path, 'utf8')).note?.startsWith('CL26 지역 재설계')) continue; // 손으로 만든 설계는 덮지 않는다
  const result = design(map);
  if (!result) { console.log(`건너뜀(섬 자리 없음): ${map.mapId}`); continue; }
  if (args.includes('--list')) { console.log(`${map.mapId}\t섬 ${result.footholds.length - map.footholds.length}`); continue; }
  writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
  written.push(path);
}
console.log(`대상 ${targets.length}맵, 설계 ${written.length}개를 썼다.`);
for (const path of written) console.log(path);
