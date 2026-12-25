// 맵 편집기(CL07)의 문서 모델: content 맵·설계 파일(`sirupsaga.map-design/1`) 읽기, 설계 내보내기, 발판 기하 계산, 검사.
// DOM·three.js를 import하지 않는다. 좌표는 content와 같은 x 오른쪽·y 아래 정수 px다.
//
// 설계 형식은 tools/content/apply-map-design.mjs가 읽는 형식과 같다.
//   - content에 있는 맵: mode `replace-geometry`(준 항목만 바꾼다)
//   - content에 없는 맵: mode `new`(name·rules·bounds·footholds·ladders·portals·spawns 필수)
// 이벤트 맵(event-maps.json에도 있는 맵)은 반영 도구가 portals·spawns를 이벤트 맵 쪽에도 덮어쓰므로,
// 바꾸지 않은 portals·spawns는 내보내지 않는다(이벤트 맵 전용 spawn을 지우지 않기 위해서다).
import type { Bounds, MapContent } from "../../../content";

export type Foothold = MapContent["footholds"][number];
export type Ladder = MapContent["ladders"][number];
export type Portal = MapContent["portals"][number];
export type Spawn = MapContent["spawns"][number];
/** 설계·content 파일의 맵 규칙. 생성 DTO(MapMovementRules)의 returnMapId는 파일에 없을 수 있다. */
export interface MapRules {
  swim: boolean;
  jumpAllowed: boolean;
  fieldLimitRaw?: string | null;
  reconstructionStatus: string;
  returnMapId?: number;
}

export const MAP_DESIGN_SCHEMA = "sirupsaga.map-design/1";
/** 격자 맞춤 간격(px) */
export const GRID = 8;
/** 경사 상한(자체 결정, 계획 CL07) */
export const SLOPE_LIMIT_DEG = 45;
/** spawn이 발판 위로 인정되는 거리(EventTool --reach와 같은 ±2px) */
export const SPAWN_ON_FOOTHOLD_TOLERANCE = 2;
/** 몹 하나당 발판 길이 밀집 기준(EventTool --reach 보고 기준과 같은 자체 기준) */
export const MOB_DENSITY_MIN_PX = 60;
export const PORTAL_KINDS = ["normal", "spawn", "script", "event", "event-box"] as const;

export interface Geometry {
  bounds: Bounds;
  footholds: Foothold[];
  ladders: Ladder[];
  portals: Portal[];
  spawns: Spawn[];
}

export interface DesignLink {
  mapId: number;
  portal: Portal;
}

export interface MapDesign {
  schema: typeof MAP_DESIGN_SCHEMA;
  mapId: number;
  mode: "replace-geometry" | "new";
  name?: string;
  note?: string;
  bounds?: Bounds;
  footholds?: Foothold[];
  ladders?: Ladder[];
  portals?: Portal[];
  spawns?: Spawn[];
  rules?: MapRules;
  evidenceIds?: string[];
  links?: DesignLink[];
}

/** 편집 중인 문서 */
export interface EditorDocument {
  mapId: number;
  name: string;
  note: string;
  geometry: Geometry;
  /** 운영 content의 지형. 없으면 새 맵(mode new)이다. 바꾼 항목 비교에 쓴다. */
  base: Geometry | null;
  /** event-maps.json에도 있는 맵 */
  eventMap: boolean;
  rules: MapRules | null;
  evidenceIds: string[] | null;
  links: DesignLink[];
  /** 불러온 곳(표시용) */
  source: string;
}

const clone = <T>(value: T): T => structuredClone(value);

// content·설계와 같은 key 순서로 다시 만든다. 내보낸 파일과 반영 결과의 key 순서가 운영 content와 같아진다.
export const normalizeBounds = (b: Bounds): Bounds => ({ x: b.x, y: b.y, width: b.width, height: b.height });
export const normalizeFoothold = (f: Foothold): Foothold =>
  ({ id: f.id, x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2, previous: f.previous, next: f.next, oneWay: f.oneWay });
export const normalizeLadder = (l: Ladder): Ladder => ({ id: l.id, x: l.x, y1: l.y1, y2: l.y2, kind: l.kind });
export const normalizePortal = (p: Portal): Portal =>
  ({ id: p.id, x: p.x, y: p.y, targetMapId: p.targetMapId, targetPortal: p.targetPortal, kind: p.kind });
export const normalizeSpawn = (s: Spawn): Spawn => ({ id: s.id, contentId: s.contentId, x: s.x, y: s.y, footholdId: s.footholdId });

function normalizeGeometry(g: Geometry): Geometry {
  return {
    bounds: normalizeBounds(g.bounds), footholds: g.footholds.map(normalizeFoothold), ladders: g.ladders.map(normalizeLadder),
    portals: g.portals.map(normalizePortal), spawns: g.spawns.map(normalizeSpawn)
  };
}

export function geometryOf(map: MapContent): Geometry {
  return normalizeGeometry({ bounds: map.bounds, footholds: map.footholds, ladders: map.ladders, portals: map.portals, spawns: map.spawns });
}

export function documentFromContent(map: MapContent, eventMap: boolean): EditorDocument {
  return {
    mapId: map.mapId, name: map.name, note: "", geometry: geometryOf(map), base: geometryOf(map), eventMap,
    rules: map.rules ? clone(map.rules as MapRules) : null, evidenceIds: null, links: [], source: "content"
  };
}

/** 새 맵 문서. 바닥 발판 하나와 캐릭터 시작 위치를 둔다. */
export function emptyDocument(mapId: number): EditorDocument {
  return {
    mapId, name: `새 맵 ${mapId}`, note: "", eventMap: false, base: null, links: [], evidenceIds: null, source: "empty",
    rules: { swim: false, jumpAllowed: true, fieldLimitRaw: null, reconstructionStatus: "provisional" },
    geometry: {
      bounds: { x: -800, y: -400, width: 1600, height: 800 },
      footholds: [{ id: 1, x1: -780, y1: 300, x2: 780, y2: 300, previous: 0, next: 0, oneWay: true }],
      ladders: [], portals: [],
      spawns: [{ id: "player-start", contentId: "character:test", x: 0, y: 300, footholdId: 1 }]
    }
  };
}

/** JSON을 설계로 읽는다. 형식이 다르면 예외. */
export function parseDesign(json: unknown, label = "설계"): MapDesign {
  const d = json as Partial<MapDesign> | null;
  if (!d || typeof d !== "object") throw new Error(`${label}: JSON 객체가 아니다`);
  if (d.schema !== MAP_DESIGN_SCHEMA) throw new Error(`${label}: schema가 ${MAP_DESIGN_SCHEMA}가 아니다`);
  if (!Number.isInteger(d.mapId)) throw new Error(`${label}: mapId가 없다`);
  if (d.mode !== "replace-geometry" && d.mode !== "new") throw new Error(`${label}: mode는 replace-geometry 또는 new다`);
  if (d.mode === "new") {
    if (!d.bounds) throw new Error(`${label}: 새 맵 설계에 bounds가 없다`);
    for (const key of ["footholds", "ladders", "portals", "spawns"] as const)
      if (!Array.isArray(d[key])) throw new Error(`${label}: 새 맵 설계에 ${key}가 없다`);
  }
  return d as MapDesign;
}

/**
 * 설계를 문서로 만든다. content 맵(base)이 있으면 그 위에 설계 항목을 덮는다(반영 도구의 replace-geometry와 같다).
 * mode new 설계라도 이미 content에 편입된 맵이면 base가 있으므로 내보낼 때 replace-geometry가 된다.
 */
export function documentFromDesign(design: MapDesign, baseMap: MapContent | null, eventMap: boolean, source: string): EditorDocument {
  if (!baseMap && design.mode === "replace-geometry") throw new Error(`설계 ${design.mapId}는 replace-geometry인데 content에 맵이 없다`);
  const base = baseMap ? geometryOf(baseMap) : null;
  const pick = <K extends keyof Geometry>(key: K): Geometry[K] => clone((design[key] as Geometry[K] | undefined) ?? base![key]);
  const geometry = normalizeGeometry({
    bounds: pick("bounds"), footholds: pick("footholds"), ladders: pick("ladders"), portals: pick("portals"), spawns: pick("spawns")
  });
  return {
    mapId: design.mapId, name: design.name ?? baseMap?.name ?? `새 맵 ${design.mapId}`, note: design.note ?? "", geometry, base, eventMap,
    rules: clone((design.rules ?? baseMap?.rules ?? null) as MapRules | null), evidenceIds: design.evidenceIds ? [...design.evidenceIds] : null,
    links: clone(design.links ?? []), source
  };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 설계 파일 내용. key 순서는 기존 설계 파일과 같다. */
export function exportDesign(doc: EditorDocument): MapDesign {
  const g = normalizeGeometry(doc.geometry);
  const isNew = doc.base === null;
  const design: MapDesign = { schema: MAP_DESIGN_SCHEMA, mapId: doc.mapId, mode: isNew ? "new" : "replace-geometry", name: doc.name };
  if (doc.note.trim()) design.note = doc.note.trim();
  design.bounds = g.bounds;
  design.footholds = g.footholds;
  design.ladders = g.ladders;
  // 이벤트 맵은 바꾼 portals·spawns만 낸다(위 머리말).
  if (isNew || !doc.eventMap || !same(g.portals, doc.base!.portals)) design.portals = g.portals;
  if (isNew || !doc.eventMap || !same(g.spawns, doc.base!.spawns)) design.spawns = g.spawns;
  if (isNew) {
    design.rules = doc.rules ?? { swim: false, jumpAllowed: true, fieldLimitRaw: null, reconstructionStatus: "provisional" };
    design.evidenceIds = doc.evidenceIds ?? [`map-design:${doc.mapId}`];
  }
  if (doc.links.length > 0) design.links = clone(doc.links);
  return design;
}

/** 바뀐 항목 이름(표시용) */
export function changedSections(doc: EditorDocument): string[] {
  if (!doc.base) return ["new"];
  const g = normalizeGeometry(doc.geometry);
  return (["bounds", "footholds", "ladders", "portals", "spawns"] as const).filter(key => !same(g[key], doc.base![key]));
}

// ---- 기하 ----

export const snap = (value: number, grid = GRID): number => Math.round(value / grid) * grid;

/** 발판 윗면 y(x는 발판 범위로 자른다) */
export function surfaceY(f: Foothold, x: number): number {
  const cx = Math.min(f.x2, Math.max(f.x1, x));
  return f.y1 + (cx - f.x1) * (f.y2 - f.y1) / (f.x2 - f.x1);
}

export function slopeDegrees(f: Foothold): number {
  return Math.atan2(Math.abs(f.y2 - f.y1), Math.abs(f.x2 - f.x1)) * 180 / Math.PI;
}

/**
 * 점 (x, y) 아래(위로 tolerance px까지 포함)에서 가장 가까운 발판. spawn·포탈 놓기에 쓴다.
 * 범위에 x가 들어가는 발판이 없으면 undefined.
 */
export function footholdBelow(footholds: readonly Foothold[], x: number, y: number, tolerance = 12): Foothold | undefined {
  let best: Foothold | undefined;
  let bestY = Infinity;
  for (const f of footholds) {
    if (f.x1 >= f.x2 || x < f.x1 || x > f.x2) continue;
    const sy = surfaceY(f, x);
    if (sy >= y - tolerance && sy < bestY) { best = f; bestY = sy; }
  }
  return best;
}

/** spawn을 아래 발판에 붙인다(y는 윗면을 반올림한 정수). 발판이 없으면 footholdId 0. */
export function placeOnFoothold<T extends { x: number; y: number }>(footholds: readonly Foothold[], point: T): T & { footholdId: number } {
  const f = footholdBelow(footholds, point.x, point.y);
  return f ? { ...point, y: Math.round(surfaceY(f, point.x)), footholdId: f.id } : { ...point, footholdId: 0 };
}

export function nextFootholdId(footholds: readonly Foothold[]): number {
  return footholds.reduce((max, f) => Math.max(max, f.id), 0) + 1;
}

export function uniqueId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  for (let n = 1; ; n += 1) if (!set.has(`${prefix}-${n}`)) return `${prefix}-${n}`;
}

/** 발판 체인(previous/next로 이어진 발판들)의 id */
export function chainOf(footholds: readonly Foothold[], id: number): Set<number> {
  const byId = new Map(footholds.map(f => [f.id, f]));
  const result = new Set<number>();
  const stack = [id];
  while (stack.length > 0) {
    const current = byId.get(stack.pop()!);
    if (!current || result.has(current.id)) continue;
    result.add(current.id);
    for (const link of [current.previous, current.next]) if (link !== 0) stack.push(link);
  }
  // 다른 발판이 이 체인을 가리키는 경우(한쪽만 연결)도 포함한다.
  for (const f of footholds) if (!result.has(f.id) && (result.has(f.previous) || result.has(f.next))) result.add(f.id);
  return result;
}

/**
 * 끝점 자동 연결: ids 발판의 previous/next를 끝점이 만나는 발판으로 다시 정한다.
 * - f의 시작점(x1, y1)이 g의 끝점(x2, y2)과 같으면 f.previous = g, g.next = f
 * - 끝점이 더 이상 만나지 않는 연결은 끊는다(양쪽 모두).
 * 운영 content 236맵의 연결은 모두 끝점이 만나는 경우와 일치한다(편집기 작성 시 확인).
 */
export function autoConnect(footholds: Foothold[], ids: Iterable<number>): void {
  const byId = new Map(footholds.map(f => [f.id, f]));
  for (const id of ids) {
    const f = byId.get(id);
    if (!f) continue;
    // 끊어진 연결 정리
    for (const g of footholds) {
      if (g.next === f.id && !(g.x2 === f.x1 && g.y2 === f.y1)) g.next = 0;
      if (g.previous === f.id && !(g.x1 === f.x2 && g.y1 === f.y2)) g.previous = 0;
    }
    const previous = footholds.find(g => g !== f && g.x2 === f.x1 && g.y2 === f.y1 && g.x1 < g.x2);
    const next = footholds.find(g => g !== f && g.x1 === f.x2 && g.y1 === f.y2 && g.x1 < g.x2);
    f.previous = previous?.id ?? 0;
    f.next = next?.id ?? 0;
    if (previous) previous.next = f.id;
    if (next) next.previous = f.id;
  }
}

/** x1 > x2이면 끝점을 맞바꾼다(연결은 autoConnect로 다시 정한다). */
export function orientFoothold(f: Foothold): void {
  if (f.x1 > f.x2) [f.x1, f.y1, f.x2, f.y2] = [f.x2, f.y2, f.x1, f.y1];
}

/** 발판 삭제: 가리키는 연결을 끊고 그 발판 위 spawn을 아래 발판에 다시 붙인다. */
export function deleteFoothold(g: Geometry, id: number): void {
  g.footholds = g.footholds.filter(f => f.id !== id);
  for (const f of g.footholds) {
    if (f.previous === id) f.previous = 0;
    if (f.next === id) f.next = 0;
  }
  g.spawns = g.spawns.map(s => s.footholdId === id ? placeOnFoothold(g.footholds, s) : s);
}

// ---- 검사 ----

export type ProblemTarget =
  | { kind: "foothold"; id: number }
  | { kind: "ladder" | "portal" | "spawn"; id: string }
  | { kind: "map" };

export interface Problem {
  level: "error" | "warn";
  text: string;
  target: ProblemTarget;
}

export interface ValidationContext {
  /** 맵 id → 포탈 id 목록(운영 content). 이 맵 자신은 편집 중인 값으로 대신한다. */
  portalsByMap: ReadonlyMap<number, ReadonlySet<string>>;
  /** 다른 맵에서 이 맵으로 들어오는 포탈 */
  incoming: readonly { mapId: number; portalId: string; targetPortal: string }[];
  /** content actor id. 비어 있으면 검사하지 않는다. */
  actorIds: ReadonlySet<string>;
}

/**
 * 반영 도구(apply-map-design.mjs)가 거절할 오류와 도달·표현에 영향을 주는 경고를 모은다.
 * 도달 가능 여부는 여기서 판정하지 않는다(EventTool --reach가 판정한다).
 */
export function validate(doc: EditorDocument, ctx: ValidationContext): Problem[] {
  const g = doc.geometry;
  const out: Problem[] = [];
  const err = (text: string, target: ProblemTarget) => out.push({ level: "error", text, target });
  const warn = (text: string, target: ProblemTarget) => out.push({ level: "warn", text, target });
  const map: ProblemTarget = { kind: "map" };
  const b = g.bounds;
  if (b.width <= 22 || b.height <= 46) err("bounds가 너무 작다", map);
  const inBounds = (x: number, y: number) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
  const ints = (values: number[]) => values.every(v => Number.isInteger(v) && Math.abs(v) <= 32768);
  if (!ints([b.x, b.y, b.width, b.height])) err("bounds는 ±32768 정수여야 한다", map);

  const ids = new Set<number>();
  for (const f of g.footholds) {
    const t: ProblemTarget = { kind: "foothold", id: f.id };
    if (!ints([f.id, f.x1, f.y1, f.x2, f.y2, f.previous, f.next])) err(`발판 ${f.id}: 좌표는 ±32768 정수여야 한다`, t);
    if (f.id <= 0 || ids.has(f.id)) err(`발판 id ${f.id}가 0 이하이거나 중복이다`, t);
    ids.add(f.id);
    if (f.x1 >= f.x2) err(`발판 ${f.id}: x1 < x2가 아니다(세로 벽은 만들 수 없다)`, t);
    else if (slopeDegrees(f) > SLOPE_LIMIT_DEG) warn(`발판 ${f.id}: 경사 ${slopeDegrees(f).toFixed(1)}°가 상한 ${SLOPE_LIMIT_DEG}°를 넘는다`, t);
    if (!inBounds(f.x1, f.y1) || !inBounds(f.x2, f.y2)) warn(`발판 ${f.id}: bounds 밖에 있다`, t);
  }
  const byId = new Map(g.footholds.map(f => [f.id, f]));
  for (const f of g.footholds) {
    const t: ProblemTarget = { kind: "foothold", id: f.id };
    for (const [name, link] of [["previous", f.previous], ["next", f.next]] as const) {
      if (link === 0) continue;
      const other = byId.get(link);
      if (!other) err(`발판 ${f.id}: ${name} ${link}가 없다`, t);
      else if (name === "next" ? other.x1 !== f.x2 || other.y1 !== f.y2 : other.x2 !== f.x1 || other.y2 !== f.y1)
        warn(`발판 ${f.id}: ${name} ${link}와 끝점이 만나지 않는다`, t);
    }
  }

  const ladderIds = new Set<string>();
  for (const l of g.ladders) {
    const t: ProblemTarget = { kind: "ladder", id: l.id };
    if (!l.id || ladderIds.has(l.id)) err(`사다리 id "${l.id}"가 비었거나 중복이다`, t);
    ladderIds.add(l.id);
    if (l.kind !== "ladder" && l.kind !== "rope") err(`사다리 ${l.id}: kind는 ladder 또는 rope다`, t);
    if (!ints([l.x, l.y1, l.y2]) || l.y1 >= l.y2) err(`사다리 ${l.id}: y1 < y2 정수여야 한다`, t);
    if (!inBounds(l.x, l.y1) || !inBounds(l.x, l.y2)) warn(`사다리 ${l.id}: bounds 밖에 있다`, t);
  }

  const portalIds = new Set<string>();
  for (const p of g.portals) {
    if (!p.id || portalIds.has(p.id)) err(`포탈 id "${p.id}"가 비었거나 중복이다`, { kind: "portal", id: p.id });
    portalIds.add(p.id);
  }
  for (const p of g.portals) {
    const t: ProblemTarget = { kind: "portal", id: p.id };
    if (!ints([p.x, p.y])) err(`포탈 ${p.id}: 좌표는 ±32768 정수여야 한다`, t);
    if (!Number.isInteger(p.targetMapId)) err(`포탈 ${p.id}: 목적지 맵은 정수여야 한다`, t);
    const targets = p.targetMapId === doc.mapId ? portalIds : ctx.portalsByMap.get(p.targetMapId);
    if (!targets) err(`포탈 ${p.id}: 목적지 맵 ${p.targetMapId}가 content에 없다`, t);
    else if (!targets.has(p.targetPortal)) err(`포탈 ${p.id}: 목적지 ${p.targetMapId}/${p.targetPortal} 포탈이 없다`, t);
    if (!inBounds(p.x, p.y)) warn(`포탈 ${p.id}: bounds 밖에 있다`, t);
  }
  const linked = new Set(doc.links.map(link => `${link.mapId}/${link.portal.id}`));
  for (const ref of ctx.incoming) {
    if (linked.has(`${ref.mapId}/${ref.portalId}`)) continue;
    if (!portalIds.has(ref.targetPortal)) err(`들어오는 포탈 ${ref.mapId}/${ref.portalId}가 가리키는 "${ref.targetPortal}" 포탈이 없다`, map);
  }
  for (const link of doc.links)
    if (link.portal.targetMapId === doc.mapId && !portalIds.has(link.portal.targetPortal))
      err(`links ${link.mapId}/${link.portal.id}가 가리키는 "${link.portal.targetPortal}" 포탈이 없다`, map);

  const spawnIds = new Set<string>();
  const mobsPerFoothold = new Map<number, number>();
  for (const s of g.spawns) {
    const t: ProblemTarget = { kind: "spawn", id: s.id };
    if (!s.id || spawnIds.has(s.id)) err(`spawn id "${s.id}"가 비었거나 중복이다`, t);
    spawnIds.add(s.id);
    if (!ints([s.x, s.y, s.footholdId])) err(`spawn ${s.id}: 좌표는 정수여야 한다`, t);
    const f = byId.get(s.footholdId);
    if (!f) err(`spawn ${s.id}: 발판 ${s.footholdId}가 없다`, t);
    else if (s.x < f.x1 || s.x > f.x2 || Math.abs(surfaceY(f, s.x) - s.y) > SPAWN_ON_FOOTHOLD_TOLERANCE)
      err(`spawn ${s.id}: 발판 ${f.id} 위(±${SPAWN_ON_FOOTHOLD_TOLERANCE}px)에 있지 않다`, t);
    if (!s.contentId.startsWith("character:") && ctx.actorIds.size > 0 && !ctx.actorIds.has(s.contentId))
      err(`spawn ${s.id}: actor ${s.contentId}가 content에 없다`, t);
    if (s.contentId.startsWith("mob:") && f) mobsPerFoothold.set(f.id, (mobsPerFoothold.get(f.id) ?? 0) + 1);
  }
  for (const [id, count] of mobsPerFoothold) {
    const f = byId.get(id)!;
    if ((f.x2 - f.x1) / count < MOB_DENSITY_MIN_PX) warn(`발판 ${id}: 몹 ${count}마리에 길이 ${f.x2 - f.x1}px(몹당 ${MOB_DENSITY_MIN_PX}px 미만)`, { kind: "foothold", id });
  }
  if (!g.spawns.some(s => s.contentId.startsWith("character:")) && !g.portals.some(p => p.kind === "spawn"))
    warn("캐릭터 시작 위치(character:* spawn)나 spawn 포탈이 없다", map);
  return out;
}
