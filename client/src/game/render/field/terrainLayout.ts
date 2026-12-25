// 발판 체인에서 섬 지형 조각(사각형) 목록을 계산한다(CL08). three.js·DOM을 쓰지 않는 순수 계산이다.
//
// - IslandTerrain이 이 결과로 mesh를 만들고, tools/assets/check-terrain.mjs가 같은 결과로 "발판마다 풀 띠·몸통이 있는지"를 검사한다.
//   그래서 이 파일은 type import 외에 값 import를 `.ts` 확장자로만 한다(Node --experimental-strip-types로 그대로 읽는다).
// - 좌표는 콘텐츠 좌표(x 오른쪽, y 아래, 1x px)다.
// - 체인 분류
//   ground: 폭이 plankMaxWidth보다 넓고 아래에 다른 발판이 거의 없는 체인. 몸통을 카메라 한계 아래까지 채운다.
//   island: 폭이 넓고 아래에 다른 발판이 있는 체인. thickness만큼 몸통 + 밑면(underside) + 뿌리, 양 끝 끝 장식.
//            아래 체인까지 간격(표본 중앙값) g가 좁으면 몸통을 min(0.55g, g − 30)(최소 30px)로 줄인다.
//   plank:  폭이 plankMaxWidth 이하인 짧은 발판. 얇은 나무판과 끝 기둥으로 그린다.
//   content 발판이 모두 oneWay라 계획의 "단방향 → 나무판" 규칙 대신 폭으로 나눈다(CL08.md).
// - 그리기 순서: 위쪽 체인(가장 낮은 점의 y가 작은 것)을 먼저, 아래쪽을 나중에 그린다. 아래 섬이 위 섬 몸통 앞에 온다.
//   체인 안에서는 끝 장식 → 몸통 → 밑면 → 뿌리 → 풀 띠 순서(끝 장식의 안쪽 외곽선을 몸통·띠가 덮는다), 사다리·로프는 모든 지형 뒤(앞)에 그린다.
// - 반복 재료는 조각마다 tile 좌표(재료 칸 단위, 1을 넘으면 반복)를 정점에 둔다. 흙 몸통은 세계 좌표 기준이라 체인이 달라도 무늬가 이어진다.
import { layoutLadders } from "./LadderView.ts";

export interface FootholdLike { id: number; x1: number; y1: number; x2: number; y2: number; previous: number; next: number }
export interface LadderLike { id: string; x: number; y1: number; y2: number; kind: string }
export interface CameraLimits { left: number; right: number; top: number; bottom: number }

/** 재료 frame의 세계 크기와 기준점(1x px) */
export interface PieceMetrics { width: number; height: number; origin: readonly [number, number] }

/** 지형 재료 묶음과 조립 수치. map visual `terrain` 절(mapVisualData.ts)이 채운다. */
export interface TerrainStyle {
  /** 재료 set 접두어. 조각은 `<material>/<piece>`다(예: terrain/forest/grass-top). */
  material: string;
  /** 섬 몸통 두께(발판 선에서 몸통 아래 끝까지) */
  thickness: number;
  /** 몸통 아래에 밑면 띠를 붙인다 */
  underside: boolean;
  /** 뿌리·돌 장식 조각 이름과 간격(px) 범위 */
  roots: string[];
  rootSpacing: readonly [number, number];
  /** 이 폭 이하 체인은 나무판으로 그린다 */
  plankMaxWidth: number;
  /** 끝 장식 세로 분할(frame 행, 1x px): [0, top)은 위, [top, bottom)은 세로 반복, [bottom, 끝)은 아래(뿌리). align 행이 밑면 물결선에 맞는다. */
  cap: { top: number; bottom: number; align: number };
  /** 사다리 그림을 발판 위로 더 올리는 길이, 로프 아래 끝을 띄우는 길이 */
  ladderTop: number;
  ropeBottomGap: number;
}

export type ChainKind = "ground" | "island" | "plank";

export interface TerrainChain {
  index: number;
  footholdIds: number[];
  /** 왼쪽에서 오른쪽으로 단조 증가하는 점 */
  points: { x: number; y: number }[];
  kind: ChainKind;
  /** island: 몸통 두께, ground: 카메라 한계 아래까지의 깊이, plank: 0 */
  thickness: number;
  /** 몸통 아래 끝 y의 최댓값(미니맵·검사용) */
  bottom: number;
}

export type QuadRole = "body" | "underside" | "root" | "band" | "cap" | "plank" | "plank-end" | "ladder" | "rope";

/**
 * 재료 frame 하나를 붙인 사각형(볼록 사각형, 시계 방향 TL·TR·BR·BL).
 * tile은 모서리마다의 재료 칸 단위 좌표다. wrap 축은 shader가 fract로 반복하고, 아닌 축은 0~1이다.
 * rect는 frame 안의 사용할 영역(1x px, [x0, y0, x1, y1])이다. 끝 장식 세로 분할처럼 일부만 쓸 때 쓴다.
 */
export interface TerrainQuad {
  piece: string;
  role: QuadRole;
  /** 체인 번호. 사다리·로프는 -1 */
  chain: number;
  /** [x0, y0, x1, y1, x2, y2, x3, y3] */
  p: number[];
  /** [u0, v0, u1, v1, u2, v2, u3, v3] */
  t: number[];
  rect: readonly [number, number, number, number];
  wrapU: boolean;
  wrapV: boolean;
  /** 사다리 등 재료 이름을 정하지 못한 경우의 이유(검사가 실패로 보고한다) */
  missing?: string;
}

export interface TerrainLayout {
  chains: TerrainChain[];
  /** 그리기 순서 */
  quads: TerrainQuad[];
  /** 몸통 위 끝을 발판 선에서 내리는 거리(풀 띠 아래에 숨긴다) */
  bodyTop: number;
}

export interface TerrainInput {
  footholds: readonly FootholdLike[];
  ladders: readonly LadderLike[];
  camera: CameraLimits;
}

/** 몸통 위 끝은 발판 선 6px 아래(풀 띠의 초록 부분이 덮는다) */
export const BODY_TOP = 6;
/** 몸통 좌우 끝을 끝 장식 안쪽으로 넣는 거리 */
const BODY_INSET = 4;
/** 밑면 띠를 몸통 아래 끝과 겹치는 길이(이음매 방지) */
const UNDERSIDE_OVERLAP = 2;
/** 밑면 띠를 끝 장식 안쪽으로 넣는 거리 */
const UNDERSIDE_INSET = 6;
const ISLAND_MIN_THICKNESS = 30;
const GAP_MARGIN = 30;
const GAP_RATIO = 0.55;
const GROUND_EXTRA = 48;
const SAMPLE_STEP = 8;

export const DEFAULT_TERRAIN_STYLE: TerrainStyle = {
  material: "terrain/forest",
  thickness: 90,
  underside: true,
  roots: ["roots-1", "roots-2"],
  rootSpacing: [70, 130],
  plankMaxWidth: 140,
  cap: { top: 24, bottom: 38, align: 74 },
  ladderTop: 14,
  ropeBottomGap: 8
};

/** 조각 이름 목록(검사·atlas 선로딩용) */
export function terrainPieces(style: TerrainStyle): string[] {
  return ["dirt", "grass-top", "edge-left", "edge-right", "underside", "plank", "plank-end-left", "plank-end-right", "ladder", "rope", ...style.roots];
}

/** previous/next 연결(없으면 끝점 일치)로 이어진 발판을 x 단조 체인으로 묶는다. 뒤로 꺾이면 체인을 나눈다. */
export function buildChains(footholds: readonly FootholdLike[]): { footholdIds: number[]; points: { x: number; y: number }[] }[] {
  const byId = new Map(footholds.map(f => [f.id, f]));
  const valid = footholds.filter(f => f.x2 > f.x1);
  const nextOf = (f: FootholdLike): FootholdLike | undefined => {
    const linked = f.next ? byId.get(f.next) : undefined;
    if (linked && linked.x2 > linked.x1 && linked.x1 === f.x2 && linked.y1 === f.y2) return linked;
    return valid.find(g => g !== f && g.x1 === f.x2 && g.y1 === f.y2);
  };
  const hasPrevious = new Set<number>();
  for (const f of valid) {
    const n = nextOf(f);
    if (n) hasPrevious.add(n.id);
  }
  const used = new Set<number>();
  const chains: { footholdIds: number[]; points: { x: number; y: number }[] }[] = [];
  const walk = (start: FootholdLike) => {
    const ids: number[] = [];
    const points = [{ x: start.x1, y: start.y1 }];
    let current: FootholdLike | undefined = start;
    while (current && !used.has(current.id)) {
      used.add(current.id);
      ids.push(current.id);
      points.push({ x: current.x2, y: current.y2 });
      current = nextOf(current);
    }
    chains.push({ footholdIds: ids, points });
  };
  const ordered = [...valid].sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1 || a.id - b.id);
  for (const f of ordered) if (!hasPrevious.has(f.id) && !used.has(f.id)) walk(f);
  // 순환 등으로 남은 발판
  for (const f of ordered) if (!used.has(f.id)) walk(f);
  return chains;
}

/** 체인 점 사이의 발판 선 y. 범위 밖이면 undefined */
export function chainYAt(points: readonly { x: number; y: number }[], x: number): number | undefined {
  if (x < points[0].x || x > points[points.length - 1].x) return undefined;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (x <= b.x) return b.x === a.x ? Math.min(a.y, b.y) : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
  }
  return points[points.length - 1].y;
}

function samples(x0: number, x1: number): number[] {
  const out: number[] = [];
  const n = Math.max(1, Math.ceil((x1 - x0) / SAMPLE_STEP));
  for (let i = 0; i <= n; i += 1) out.push(x0 + (x1 - x0) * i / n);
  return out;
}

/** seed 난수(mulberry32). 같은 맵이면 같은 장식 위치가 나온다. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quad(piece: string, role: QuadRole, chain: number, p: number[], t: number[], rect: readonly [number, number, number, number], wrapU: boolean, wrapV: boolean): TerrainQuad {
  return { piece, role, chain, p, t, rect, wrapU, wrapV };
}

/** 체인 점을 [xa, xb] 구간으로 자른 선분 목록 */
function clippedSegments(points: readonly { x: number; y: number }[], xa: number, xb: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const x0 = Math.max(a.x, xa);
    const x1 = Math.min(b.x, xb);
    if (x1 <= x0) continue;
    out.push([x0, chainYAt(points, x0)!, x1, chainYAt(points, x1)!]);
  }
  return out;
}

/**
 * 지형 조각을 계산한다. metrics는 조각 이름 → frame 크기·기준점이다. 없는 조각은 건너뛰고(사다리는 missing 표시),
 * 검사 도구가 metrics 누락을 따로 보고한다.
 */
export function layoutTerrain(input: TerrainInput, style: TerrainStyle, metrics: (piece: string) => PieceMetrics | undefined, seed = 1): TerrainLayout {
  const raw = buildChains(input.footholds);
  const chains: TerrainChain[] = raw.map((chain, index) => ({ index, footholdIds: chain.footholdIds, points: chain.points, kind: "island", thickness: 0, bottom: 0 }));

  for (const chain of chains) {
    const pts = chain.points;
    const x0 = pts[0].x;
    const x1 = pts[pts.length - 1].x;
    const width = x1 - x0;
    let below = 0;
    const gaps: number[] = [];
    const xs = samples(x0 + 1, x1 - 1);
    for (const x of xs) {
      const y = chainYAt(pts, x)!;
      let nearest = Infinity;
      for (const other of chains) {
        if (other === chain) continue;
        const oy = chainYAt(other.points, x);
        if (oy !== undefined && oy > y + 4) nearest = Math.min(nearest, oy - y);
      }
      if (nearest < Infinity) {
        below += 1;
        gaps.push(nearest);
      }
    }
    const fraction = below / xs.length;
    const maxY = Math.max(...pts.map(p => p.y));
    if (width <= style.plankMaxWidth) {
      chain.kind = "plank";
      chain.thickness = 0;
      chain.bottom = maxY + 15;
    } else if (fraction < 0.5) {
      chain.kind = "ground";
      chain.bottom = Math.max(input.camera.bottom + GROUND_EXTRA, maxY + style.thickness);
      chain.thickness = chain.bottom - maxY;
    } else {
      chain.kind = "island";
      let thickness = style.thickness;
      // 아래 체인까지 간격의 중앙값으로 두께를 줄인다. 일부만 겹친 체인 때문에 섬 전체가 얇아지지 않게 최솟값 대신 중앙값을 쓴다.
      gaps.sort((a, b) => a - b);
      const gap = gaps[Math.floor(gaps.length / 2)];
      // 아래 섬과 사이가 뚫려 보이도록 몸통+밑면이 간격의 절반 남짓만 차지하게 한다(쌓인 섬이 한 덩어리 탑으로 보이는 결함).
      const fit = Math.round(Math.min(gap * GAP_RATIO, gap - GAP_MARGIN));
      if (fit < thickness) thickness = Math.max(ISLAND_MIN_THICKNESS, fit);
      chain.thickness = thickness;
      chain.bottom = maxY + thickness + (style.underside ? 16 : 0);
    }
  }

  const order = [...chains].sort((a, b) =>
    Math.max(...a.points.map(p => p.y)) - Math.max(...b.points.map(p => p.y)) || a.points[0].x - b.points[0].x || a.index - b.index);
  const quads: TerrainQuad[] = [];
  const random = seededRandom(seed);
  for (const chain of order) {
    if (chain.kind === "plank") quads.push(...plankQuads(chain, metrics));
    else quads.push(...islandQuads(chain, style, metrics, random));
  }
  quads.push(...layoutLadders(input.ladders, style, metrics));
  return { chains, quads, bodyTop: BODY_TOP };
}

function islandQuads(chain: TerrainChain, style: TerrainStyle, metrics: (piece: string) => PieceMetrics | undefined, random: () => number): TerrainQuad[] {
  const out: TerrainQuad[] = [];
  const pts = chain.points;
  const x0 = pts[0].x;
  const xn = pts[pts.length - 1].x;
  const ground = chain.kind === "ground";
  const T = chain.thickness;
  const bottomOf = (y: number) => ground ? chain.bottom : y + T;

  // 끝 장식을 먼저 그리고 몸통·풀 띠가 안쪽 부분을 덮는다. 끝 장식 안쪽 외곽선이 이음매로 보이지 않게 하기 위해서다.
  for (const [piece, point] of [["edge-left", pts[0]], ["edge-right", pts[pts.length - 1]]] as const) {
    const m = metrics(piece);
    if (!m) continue;
    out.push(...capQuads(piece, chain, m, point.x, point.y, ground ? undefined : point.y + T + (style.underside ? 8 : 0), ground ? chain.bottom : undefined, style));
  }

  const dirt = metrics("dirt");
  if (dirt) {
    for (const [xa, ya, xb, yb] of clippedSegments(pts, x0 + BODY_INSET, xn - BODY_INSET)) {
      const p = [xa, ya + BODY_TOP, xb, yb + BODY_TOP, xb, bottomOf(yb), xa, bottomOf(ya)];
      const t: number[] = [];
      for (let i = 0; i < 8; i += 2) t.push(p[i] / dirt.width, p[i + 1] / dirt.height);
      out.push(quad("dirt", "body", chain.index, p, t, [0, 0, dirt.width, dirt.height], true, true));
    }
  }

  const under = metrics("underside");
  if (!ground && style.underside && under) {
    for (const [xa, ya, xb, yb] of clippedSegments(pts, x0 + UNDERSIDE_INSET, xn - UNDERSIDE_INSET)) {
      const top = -under.origin[1] - UNDERSIDE_OVERLAP;
      const p = [xa, ya + T + top, xb, yb + T + top, xb, yb + T + top + under.height, xa, ya + T + top + under.height];
      const ua = (xa - x0) / under.width;
      const ub = (xb - x0) / under.width;
      out.push(quad("underside", "underside", chain.index, p, [ua, 0, ub, 0, ub, 1, ua, 1], [0, 0, under.width, under.height], true, false));
    }
  }

  if (!ground && style.roots.length > 0) {
    let x = x0 + 24 + random() * style.rootSpacing[0];
    while (x < xn - 24) {
      const piece = style.roots[Math.floor(random() * style.roots.length)];
      const m = metrics(piece);
      const y = chainYAt(pts, x)!;
      if (m) {
        const left = Math.round(x - m.origin[0]);
        const top = Math.round(y + T + (style.underside ? 6 : 0) - m.origin[1]);
        out.push(quad(piece, "root", chain.index, [left, top, left + m.width, top, left + m.width, top + m.height, left, top + m.height],
          [0, 0, 1, 0, 1, 1, 0, 1], [0, 0, m.width, m.height], false, false));
      }
      x += style.rootSpacing[0] + random() * (style.rootSpacing[1] - style.rootSpacing[0]);
    }
  }

  const grass = metrics("grass-top");
  if (grass) {
    for (const [xa, ya, xb, yb] of clippedSegments(pts, x0, xn)) {
      const oy = grass.origin[1];
      const p = [xa, ya - oy, xb, yb - oy, xb, yb - oy + grass.height, xa, ya - oy + grass.height];
      const ua = (xa - x0) / grass.width;
      const ub = (xb - x0) / grass.width;
      out.push(quad("grass-top", "band", chain.index, p, [ua, 0, ub, 0, ub, 1, ua, 1], [0, 0, grass.width, grass.height], true, false));
    }
  }

  return out;
}

/**
 * 끝 장식을 세 부분(위·세로 반복·아래)으로 나눠 두께에 맞춘다. 아래 부분의 align 행이 alignY(밑면 물결선)에 온다.
 * ground 체인은 아래 부분 없이 반복 부분을 fillTo(카메라 한계 아래)까지 늘린다.
 */
function capQuads(piece: string, chain: TerrainChain, m: PieceMetrics, ax: number, ay: number, alignY: number | undefined, fillTo: number | undefined, style: TerrainStyle): TerrainQuad[] {
  const out: TerrainQuad[] = [];
  const left = ax - m.origin[0];
  const right = left + m.width;
  const frameTop = ay - m.origin[1];
  const { top: rTop, bottom: rBottom, align } = style.cap;
  const middleStart = frameTop + rTop;
  const bottomStart = alignY !== undefined ? alignY - (align - rBottom) : undefined;
  const middleEnd = bottomStart ?? fillTo ?? middleStart;
  const box = (y0: number, y1: number) => [left, y0, right, y0, right, y1, left, y1];
  if (middleEnd > middleStart) {
    const repeat = (middleEnd - middleStart) / (rBottom - rTop);
    out.push(quad(piece, "cap", chain.index, box(middleStart, middleEnd), [0, 0, 1, 0, 1, repeat, 0, repeat], [0, rTop, m.width, rBottom], false, true));
  }
  if (bottomStart !== undefined) {
    out.push(quad(piece, "cap", chain.index, box(bottomStart, bottomStart + m.height - rBottom), [0, 0, 1, 0, 1, 1, 0, 1], [0, rBottom, m.width, m.height], false, false));
  }
  out.push(quad(piece, "cap", chain.index, box(frameTop, middleStart), [0, 0, 1, 0, 1, 1, 0, 1], [0, 0, m.width, rTop], false, false));
  return out;
}

function plankQuads(chain: TerrainChain, metrics: (piece: string) => PieceMetrics | undefined): TerrainQuad[] {
  const out: TerrainQuad[] = [];
  const pts = chain.points;
  const x0 = pts[0].x;
  const xn = pts[pts.length - 1].x;
  const plank = metrics("plank");
  if (plank) {
    for (const [xa, ya, xb, yb] of clippedSegments(pts, x0, xn)) {
      const oy = plank.origin[1];
      const p = [xa, ya - oy, xb, yb - oy, xb, yb - oy + plank.height, xa, ya - oy + plank.height];
      const ua = (xa - x0) / plank.width;
      const ub = (xb - x0) / plank.width;
      out.push(quad("plank", "plank", chain.index, p, [ua, 0, ub, 0, ub, 1, ua, 1], [0, 0, plank.width, plank.height], true, false));
    }
  }
  for (const [piece, point] of [["plank-end-left", pts[0]], ["plank-end-right", pts[pts.length - 1]]] as const) {
    const m = metrics(piece);
    if (!m) continue;
    const left = point.x - m.origin[0];
    const top = point.y - m.origin[1];
    out.push(quad(piece, "plank-end", chain.index, [left, top, left + m.width, top, left + m.width, top + m.height, left, top + m.height],
      [0, 0, 1, 0, 1, 1, 0, 1], [0, 0, m.width, m.height], false, false));
  }
  return out;
}

/** 볼록 사각형이 점을 덮는지(경계 포함) */
export function quadContains(q: TerrainQuad, x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const ax = q.p[i * 2];
    const ay = q.p[i * 2 + 1];
    const bx = q.p[((i + 1) % 4) * 2];
    const by = q.p[((i + 1) % 4) * 2 + 1];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(cross) < 1e-6) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
}
