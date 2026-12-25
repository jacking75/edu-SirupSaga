// 맵 편집기 그리기(CL07, 개발 전용): 격자·bounds·발판·사다리·포탈·spawn·점프 높이 띠·시험 캐릭터를 ShapeBatch와 글자 sprite로 그린다.
// 선 두께·표식 크기는 화면 px 기준이라 px(= 1/zoom 세계 px)를 곱한다.
import type { TextStyle } from "../../render/text/BitmapText";
import { slopeDegrees, SLOPE_LIMIT_DEG, type EditorDocument, type Foothold } from "./designModel";
import { CHARACTER_HALF_WIDTH, CHARACTER_HEIGHT, type TestCharacter } from "./physicsProbe";
import type { ShapeBatch } from "../../render/ShapeBatch";

export type Selection =
  | { kind: "foothold"; id: number }
  | { kind: "ladder" | "portal" | "spawn"; id: string }
  | null;

export const selectionKey = (s: NonNullable<Selection>): string => `${s.kind}:${s.id}`;

export interface ViewRect { left: number; top: number; right: number; bottom: number }

export type LabelFn = (text: string, x: number, y: number, style: TextStyle) => void;

export interface DrawState {
  doc: EditorDocument;
  zoom: number;
  view: ViewRect;
  selection: Selection;
  hover: string | null;
  /** 대상 key("foothold:3") → 가장 심한 문제 수준 */
  problems: ReadonlyMap<string, "error" | "warn">;
  showJumpBand: boolean;
  jumpApex: number;
  showLabels: boolean;
}

export const COLORS = {
  background: 0x1b222b,
  boundsFill: 0x27313d,
  boundsLine: 0xc8d4e0,
  grid: 0xffffff,
  axis: 0x7fa8ff,
  oneWay: 0x63d66b,
  solid: 0xffa040,
  invalid: 0xff4a4a,
  warn: 0xffb020,
  selected: 0xffe14a,
  hover: 0xffffff,
  linked: 0x46e0ff,
  free: 0xffffff,
  brokenLink: 0xff40d0,
  jumpBand: 0x4aa8ff,
  ladder: 0xd8a860,
  rope: 0xead9a6,
  grab: 0xffe0a0,
  character: 0xffd84a,
  npc: 0xff9ad5,
  mob: 0xff6a6a,
  test: 0x46e0ff
} as const;

export const PORTAL_COLORS: Record<string, number> = {
  normal: 0x4aa8ff, spawn: 0x9ad09a, script: 0xb48cff, event: 0xff9a40, "event-box": 0xff70b0
};

const base = { size: 11, weight: "normal" as const, background: { color: "rgba(8, 12, 18, 0.72)", radius: 3, padX: 3, padY: 1 } };
export const LABEL_STYLES = {
  foothold: { ...base, color: "#b8f0bc" },
  ladder: { ...base, color: "#f0d8a8" },
  portal: { ...base, color: "#a8d4ff" },
  character: { ...base, color: "#ffe27a" },
  npc: { ...base, color: "#ffc0ec" },
  mob: { ...base, color: "#ffaaaa" },
  error: { ...base, color: "#ff8a8a", weight: "bold" as const },
  info: { ...base, color: "#e8f0ff" },
  test: { ...base, color: "#9ff0ff" }
} satisfies Record<string, TextStyle>;

export function spawnColor(contentId: string): { color: number; style: TextStyle } {
  if (contentId.startsWith("character:")) return { color: COLORS.character, style: LABEL_STYLES.character };
  if (contentId.startsWith("npc:")) return { color: COLORS.npc, style: LABEL_STYLES.npc };
  return { color: COLORS.mob, style: LABEL_STYLES.mob };
}

/** 포탈 표식 사각형(발 위치 기준) */
export const PORTAL_BOX = { halfWidth: 12, height: 56 };
/** spawn 표식 원 중심의 발 위 높이와 반지름(화면 px) */
export const SPAWN_MARK = { lift: 9, radius: 6 };
/** 사다리 잡기 범위(공유 물리 substep: |x − ladder.x| ≤ 12, y1 − 4 ≤ y ≤ y2 + 4) */
export const LADDER_GRAB = { halfWidth: 12, extend: 4 };

/** 격자와 맵 bounds 바탕(지형 미리보기 아래) */
export function drawUnder(under: ShapeBatch, s: DrawState, gridOn: boolean): void {
  const px = 1 / s.zoom;
  const b = s.doc.geometry.bounds;
  under.rect(b.x, b.y, b.width, b.height, COLORS.boundsFill, 1);
  if (!gridOn) return;
  const v = s.view;
  const steps: [number, number][] = [[64, 0.11]];
  if (8 * s.zoom >= 6) steps.unshift([8, 0.045]);
  for (const [step, alpha] of steps) {
    // 8px 선은 64px 굵은 선과 겹치는 자리를 건너뛴다.
    const skip = (value: number) => step === 8 && value % 64 === 0;
    for (let x = Math.floor(v.left / step) * step; x <= v.right; x += step)
      if (!skip(x)) under.line(x, v.top, x, v.bottom, px, COLORS.grid, alpha);
    for (let y = Math.floor(v.top / step) * step; y <= v.bottom; y += step)
      if (!skip(y)) under.line(v.left, y, v.right, y, px, COLORS.grid, alpha);
  }
  under.line(0, v.top, 0, v.bottom, px, COLORS.axis, 0.35);
  under.line(v.left, 0, v.right, 0, px, COLORS.axis, 0.35);
}

function outlineFor(s: DrawState, key: string): number | null {
  if (s.selection && selectionKey(s.selection) === key) return COLORS.selected;
  const level = s.problems.get(key);
  if (level === "error") return COLORS.invalid;
  if (level === "warn") return COLORS.warn;
  return s.hover === key ? COLORS.hover : null;
}

function visible(s: DrawState, x1: number, y1: number, x2: number, y2: number, margin = 80): boolean {
  const v = s.view;
  return Math.max(x1, x2) >= v.left - margin && Math.min(x1, x2) <= v.right + margin
    && Math.max(y1, y2) >= v.top - margin && Math.min(y1, y2) <= v.bottom + margin;
}

/** 판정 지형 전체(지형 미리보기 위) */
export function drawGeometry(over: ShapeBatch, label: LabelFn, s: DrawState): void {
  const px = 1 / s.zoom;
  const g = s.doc.geometry;
  const b = g.bounds;
  over.rectOutline(b.x, b.y, b.width, b.height, 2 * px, COLORS.boundsLine, 0.55);
  const labels = s.showLabels;

  if (s.showJumpBand) for (const f of g.footholds) {
    if (f.x1 >= f.x2 || !visible(s, f.x1, f.y1 - s.jumpApex, f.x2, f.y2)) continue;
    const h = s.jumpApex;
    over.quad(f.x1, f.y1, f.x2, f.y2, f.x2, f.y2 - h, f.x1, f.y1 - h, COLORS.jumpBand, 0.1);
    over.dashed(f.x1, f.y1 - h, f.x2, f.y2 - h, px, 6 * px, 4 * px, COLORS.jumpBand, 0.65);
  }

  // 사다리·로프
  for (const l of g.ladders) {
    if (!visible(s, l.x, l.y1, l.x, l.y2)) continue;
    const key = `ladder:${l.id}`;
    const outline = outlineFor(s, key);
    over.rect(l.x - LADDER_GRAB.halfWidth, l.y1 - LADDER_GRAB.extend, LADDER_GRAB.halfWidth * 2, l.y2 - l.y1 + LADDER_GRAB.extend * 2, COLORS.grab, 0.07);
    if (outline !== null) over.line(l.x, l.y1, l.x, l.y2, 14 * px, outline, 0.55);
    if (l.kind === "rope") {
      over.line(l.x, l.y1, l.x, l.y2, 2.5 * px, COLORS.rope, 1);
      for (let y = l.y1 + 8; y < l.y2; y += 16) over.circle(l.x, y, 2.5 * px, COLORS.rope, 1, 8);
    } else {
      over.line(l.x - 5, l.y1, l.x - 5, l.y2, 2 * px, COLORS.ladder, 1);
      over.line(l.x + 5, l.y1, l.x + 5, l.y2, 2 * px, COLORS.ladder, 1);
      for (let y = l.y1 + 6; y < l.y2; y += 12) over.line(l.x - 5, y, l.x + 5, y, 2 * px, COLORS.ladder, 1);
    }
    for (const y of [l.y1, l.y2]) over.rect(l.x - 3 * px, y - 3 * px, 6 * px, 6 * px, COLORS.free, 0.9);
    if (labels) label(l.id, l.x, l.y1 - 6 * px, LABEL_STYLES.ladder);
  }

  // 발판
  const byId = new Map(g.footholds.map(f => [f.id, f]));
  for (const f of g.footholds) {
    if (!visible(s, f.x1, f.y1, f.x2, f.y2)) continue;
    const key = `foothold:${f.id}`;
    const outline = outlineFor(s, key);
    const invalid = f.x1 >= f.x2;
    const steep = !invalid && slopeDegrees(f) > SLOPE_LIMIT_DEG;
    if (outline !== null) over.line(f.x1, f.y1, f.x2, f.y2, 9 * px, outline, 0.6);
    over.line(f.x1, f.y1, f.x2, f.y2, 3 * px, invalid || steep ? COLORS.invalid : f.oneWay ? COLORS.oneWay : COLORS.solid, 1);
    drawLinks(over, f, byId, px);
    // 발판 id는 선 아래에 둔다(위쪽은 spawn·포탈 표식 자리다).
    if (labels && s.zoom >= 0.55) label(`#${f.id}`, (f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2 + 19 * px, LABEL_STYLES.foothold);
    if (steep) label(`${slopeDegrees(f).toFixed(0)}° > ${SLOPE_LIMIT_DEG}°`, (f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2 + 38 * px, LABEL_STYLES.error);
  }

  // 포탈
  for (const p of g.portals) {
    if (!visible(s, p.x, p.y - PORTAL_BOX.height, p.x, p.y)) continue;
    const key = `portal:${p.id}`;
    const color = PORTAL_COLORS[p.kind] ?? COLORS.invalid;
    const outline = outlineFor(s, key);
    const { halfWidth: hw, height: h } = PORTAL_BOX;
    over.rect(p.x - hw, p.y - h, hw * 2, h, color, 0.28);
    over.rectOutline(p.x - hw, p.y - h, hw * 2, h, (outline === null ? 2 : 3) * px, outline ?? color, 1);
    if (labels) {
      const target = p.targetMapId === s.doc.mapId ? `이 맵/${p.targetPortal}` : `${p.targetMapId}/${p.targetPortal}`;
      label(`${p.id}${p.kind === "normal" ? "" : ` [${p.kind}]`} → ${target}`, p.x, p.y - h - 4 * px, LABEL_STYLES.portal);
    }
  }

  // spawn
  for (const sp of g.spawns) {
    if (!visible(s, sp.x, sp.y - 60, sp.x, sp.y)) continue;
    const key = `spawn:${sp.id}`;
    const { color, style } = spawnColor(sp.contentId);
    const outline = outlineFor(s, key);
    const cy = sp.y - SPAWN_MARK.lift * px;
    if (sp.contentId.startsWith("character:"))
      over.rectOutline(sp.x - CHARACTER_HALF_WIDTH, sp.y - CHARACTER_HEIGHT, CHARACTER_HALF_WIDTH * 2, CHARACTER_HEIGHT, px, color, 0.6);
    over.line(sp.x, cy, sp.x, sp.y, 2 * px, color, 1);
    over.circle(sp.x, cy, SPAWN_MARK.radius * px, color, 1);
    if (outline !== null) over.ring(sp.x, cy, (SPAWN_MARK.radius + 3) * px, 2 * px, outline, 1);
    if (labels) label(sp.contentId, sp.x, cy - (SPAWN_MARK.radius + 3) * px, style);
  }
}

/** 끝점 표식: 연결된 끝(previous/next) = 하늘색 점, 연결 없는 끝 = 흰 네모 테두리, 끝점이 어긋난 연결 = 분홍 점선 */
function drawLinks(over: ShapeBatch, f: Foothold, byId: ReadonlyMap<number, Foothold>, px: number): void {
  const ends: [number, number, number][] = [[f.x1, f.y1, f.previous], [f.x2, f.y2, f.next]];
  for (const [x, y, link] of ends) {
    if (link !== 0) over.circle(x, y, 3.5 * px, COLORS.linked, 1, 10);
    else {
      over.rectOutline(x - 3.5 * px, y - 3.5 * px, 7 * px, 7 * px, 1.5 * px, COLORS.free, 0.95);
    }
  }
  const next = f.next !== 0 ? byId.get(f.next) : undefined;
  if (f.next !== 0 && (!next || next.x1 !== f.x2 || next.y1 !== f.y2)) {
    if (next) over.dashed(f.x2, f.y2, next.x1, next.y1, 2 * px, 5 * px, 4 * px, COLORS.brokenLink, 1);
    else over.ring(f.x2, f.y2, 7 * px, 2 * px, COLORS.brokenLink, 1);
  }
  const previous = f.previous !== 0 ? byId.get(f.previous) : undefined;
  if (f.previous !== 0 && !previous) over.ring(f.x1, f.y1, 7 * px, 2 * px, COLORS.brokenLink, 1);
}

export function drawTestCharacter(over: ShapeBatch, label: LabelFn, character: TestCharacter, alpha: number, zoom: number, error: string | null): void {
  const px = 1 / zoom;
  for (const point of character.trail) over.circle(point.x, point.y - 2, (point.air ? 2 : 1.5) * px, point.air ? COLORS.test : COLORS.free, point.air ? 0.8 : 0.35, 6);
  const { x, y } = character.interpolated(alpha);
  const hw = CHARACTER_HALF_WIDTH;
  const h = CHARACTER_HEIGHT;
  over.rect(x - hw, y - h, hw * 2, h, COLORS.test, 0.3);
  over.rectOutline(x - hw, y - h, hw * 2, h, 2 * px, COLORS.test, 1);
  over.circle(x, y - h + 10, 6, COLORS.test, 0.9, 12);
  const apex = character.lastApex;
  if (apex) {
    over.dashed(apex.x - 30, apex.y, apex.x + 30, apex.y, 1.5 * px, 4 * px, 3 * px, COLORS.test, 0.9);
    label(`최고 ${apex.height}px`, apex.x, apex.y - 3 * px, LABEL_STYLES.test);
  }
  const s = character.current;
  label(error ? `물리 정지: ${error}` : `${s.action}${s.climbingId ? ` ${s.climbingId}` : s.footholdId ? ` #${s.footholdId}` : ""}`, x, y - h - 4 * px, error ? LABEL_STYLES.error : LABEL_STYLES.test);
}
