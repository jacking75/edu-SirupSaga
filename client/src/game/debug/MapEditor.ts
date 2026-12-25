// 개발 전용 맵 편집기(CL07): `/play/?editor=<mapId>`. 개발 빌드(또는 VITE_DEV_SCENES=1 빌드)에서만 main.ts가 동적 import한다.
//
// - 지형을 Vite 개발 서버의 읽기 전용 경로(vite.config.ts `sirupDevFiles`)로 읽는다. API 서버가 없어도 된다.
//   기본: 운영 content(rules/maps.json)의 맵. content에 없으면 저장소 설계(assets-src/maps/designs/<mapId>.json), 그것도 없으면 빈 새 맵.
//   `&source=design`: 저장소 설계 파일을 content 위에 덮어 연다(반영 도구의 replace-geometry와 같은 규칙).
// - CL06 렌더러로 격자·발판·사다리·포탈·spawn·점프 높이 띠·시험 캐릭터를 그린다(editor/draw.ts).
// - 저장은 `sirupsaga.map-design/1` 설계 파일 내려받기다. 편집기는 content를 직접 쓰지 않는다(반영은 apply-map-design.mjs).
// - 검증 hook: window.__sirupMapEditor.exportDesign(), `&dump=design`이면 설계 JSON을 <script id="sirup-map-design-export">에 쓴다.
// - 화면 확인용 query: `&zoom=1&cx=-700&cy=100`(보기), `&test=x,y`(시험 캐릭터), `&testRun=1`(오른쪽으로 달리며 반복 점프),
//   `&select=foothold:12`(선택).
import type { MapContent } from "../../content";
import { LayerGroup, sortKey } from "../render/Layers";
import type { FrameInfo } from "../render/RenderLoop";
import type { Renderer } from "../render/Renderer";
import type { TextStyle } from "../render/text/BitmapText";
import type { DevSceneContext, DevSceneModule, DevSceneRuntime } from "./devScenes";
import {
  autoConnect, changedSections, chainOf, deleteFoothold, documentFromContent, documentFromDesign, emptyDocument, exportDesign,
  footholdBelow, GRID, nextFootholdId, orientFoothold, parseDesign, placeOnFoothold, slopeDegrees, SLOPE_LIMIT_DEG, snap, surfaceY,
  uniqueId, validate, type EditorDocument, type Foothold, type Geometry, type Ladder, type MapDesign, type Problem, type ProblemTarget,
  type ValidationContext
} from "./editor/designModel";
import { loadDevContent, loadRepoDesign, type DevContent } from "./editor/devContent";
import {
  COLORS, drawGeometry, drawTestCharacter, drawUnder, LABEL_STYLES, LADDER_GRAB, PORTAL_BOX, selectionKey, SPAWN_MARK,
  type DrawState, type LabelFn, type Selection, type ViewRect
} from "./editor/draw";
import { EditorPanel, type PanelActions, type ToggleName, type Tool } from "./editor/panel";
import { measureJump, physicsWorldOf, TestCharacter, type JumpProfile } from "./editor/physicsProbe";
import { ShapeBatch } from "../render/ShapeBatch";
import { loadTerrainPreview, type TerrainPreview, type TerrainPreviewFactory } from "./editor/terrainPreview";

const LABEL_Z = sortKey(LayerGroup.WORLD_UI, 0);
const PANEL_CSS_WIDTH = 300;
const HISTORY_LIMIT = 200;
const ZOOM_MIN = 0.15;
const ZOOM_MAX = 6;
const PAN_SPEED = 700;
/** 끝점 붙기·선택 거리(화면 px) */
const SNAP_RADIUS = 10;
const HIT_RADIUS = 8;

type Hit =
  | { kind: "endpoint"; id: number; end: 1 | 2 }
  | { kind: "ladder-end"; id: string; end: 1 | 2 }
  | { kind: "foothold"; id: number }
  | { kind: "ladder" | "portal" | "spawn"; id: string };

type Drag =
  | { type: "pan"; sx: number; sy: number; cx: number; cy: number }
  | { type: "endpoint"; id: number; end: 1 | 2; partner: { id: number; end: 1 | 2 } | null; before: string }
  | { type: "footholds"; ids: number[]; start: Point; original: Geometry; before: string }
  | { type: "ladder"; id: string; part: "body" | 1 | 2; start: Point; original: Ladder; before: string }
  | { type: "portal" | "spawn"; id: string; before: string }
  | { type: "create-ladder"; kind: "ladder" | "rope"; x: number; y1: number; y2: number };

interface Point { x: number; y: number }

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

function distanceToSegment(p: Point, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / lengthSq));
  return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy));
}

class MapEditor implements DevSceneRuntime {
  private readonly renderer: Renderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly params: URLSearchParams;
  private content!: DevContent;
  private doc!: EditorDocument;
  private repoDesign: MapDesign | null = null;
  private jump!: JumpProfile;
  private panel!: EditorPanel;
  private readonly under = new ShapeBatch();
  private readonly over = new ShapeBatch();
  private view = { cx: 0, cy: 0, zoom: 1 };
  private tool: Tool = "select";
  private toggles: Record<ToggleName, boolean> = { snap: true, jumpBand: true, labels: true, newOneWay: true, terrain: false };
  private selection: Selection = null;
  private hover: string | null = null;
  private drag: Drag | null = null;
  private chain: Point | null = null;
  private mouse: { sx: number; sy: number; inside: boolean } = { sx: 0, sy: 0, inside: false };
  private readonly keys = new Set<string>();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private problems: Problem[] = [];
  private problemLevels = new Map<string, "error" | "warn">();
  private validation!: ValidationContext;
  private newSpawnContentId = "mob:100100";
  private message = "";
  private test: TestCharacter | null = null;
  private testError: string | null = null;
  private testRun = false;
  private testTicks = 0;
  private terrainFactory: TerrainPreviewFactory | null = null;
  private terrainReason = "확인 중";
  private terrain: TerrainPreview | null = null;
  private readonly disposers: (() => void)[] = [];

  constructor(private readonly ctx: DevSceneContext) {
    this.renderer = ctx.renderer;
    this.canvas = ctx.viewport.canvas;
    this.params = ctx.params;
  }

  async init(): Promise<void> {
    const mapId = Number(this.params.get("editor") ?? this.params.get("map"));
    if (!Number.isInteger(mapId) || mapId <= 0) throw new Error("`?editor=<mapId>`가 필요하다");
    this.renderer.three.setClearColor(COLORS.background, 1);
    this.disposers.push(this.renderer.layers.add(this.under.mesh, sortKey(LayerGroup.BACKGROUND, 1)));
    this.disposers.push(this.renderer.layers.add(this.over.mesh, sortKey(LayerGroup.FOREGROUND, 0)));
    this.jump = measureJump();
    this.content = await loadDevContent();
    const terrain = await loadTerrainPreview();
    this.terrainFactory = terrain.factory;
    this.terrainReason = terrain.reason;
    this.panel = new EditorPanel(this.panelActions(), this.content.actors);
    await this.openMap(mapId, this.params.get("source") === "design" ? "design" : "auto");
    this.applyQueryView();
    this.bindInput();
    this.ctx.overlay.attach({ extra: () => this.overlayLines() });
    Object.assign(window, {
      __sirupMapEditor: {
        exportDesign: () => exportDesign(this.doc),
        problems: () => this.problems.map(p => ({ ...p })),
        document: () => structuredClone(this.doc),
        loadDesign: (json: unknown) => this.openDesign(parseDesign(json), "hook"),
        /** 세계 좌표 → 브라우저 client 좌표(CSS px). 입력 자동화 확인용 */
        screenOf: (x: number, y: number) => this.clientOf({ x, y })
      }
    });
    if (this.params.get("dump") === "design") {
      const script = document.createElement("script");
      script.type = "application/json";
      script.id = "sirup-map-design-export";
      script.textContent = JSON.stringify(exportDesign(this.doc));
      document.body.append(script);
    }
    document.documentElement.dataset.mapEditor = "ready";
  }

  // ---- 문서 열기 ----

  private contentMap(mapId: number): MapContent | null {
    return this.content.maps.find(map => map.mapId === mapId) ?? null;
  }

  private async openMap(mapId: number, prefer: "auto" | "design"): Promise<void> {
    this.repoDesign = await loadRepoDesign(mapId).catch(error => {
      this.message = `저장소 설계를 읽지 못했다: ${error instanceof Error ? error.message : String(error)}`;
      return null;
    });
    const map = this.contentMap(mapId);
    if (prefer === "design" && this.repoDesign) this.setDocument(documentFromDesign(this.repoDesign, map, this.content.eventMapIds.has(mapId), `design:assets-src/maps/designs/${mapId}.json`));
    else if (map) this.setDocument(documentFromContent(map, this.content.eventMapIds.has(mapId)));
    else if (this.repoDesign) this.setDocument(documentFromDesign(this.repoDesign, null, false, `design:assets-src/maps/designs/${mapId}.json`));
    else this.setDocument(emptyDocument(mapId));
    this.fit();
  }

  private openDesign(design: MapDesign, source: string): void {
    const sameMap = design.mapId === this.doc.mapId;
    this.setDocument(documentFromDesign(design, this.contentMap(design.mapId), this.content.eventMapIds.has(design.mapId), source));
    if (!sameMap) this.fit();
  }

  private setDocument(doc: EditorDocument): void {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.selection = null;
    this.chain = null;
    this.drag = null;
    const mapId = doc.mapId;
    const portalsByMap = new Map<number, Set<string>>();
    const incoming: ValidationContext["incoming"][number][] = [];
    for (const map of this.content.maps) {
      if (map.mapId === mapId) continue;
      portalsByMap.set(map.mapId, new Set(map.portals.map(p => p.id)));
      for (const p of map.portals) if (p.targetMapId === mapId) incoming.push({ mapId: map.mapId, portalId: p.id, targetPortal: p.targetPortal });
    }
    this.validation = { portalsByMap, incoming, actorIds: new Set(this.content.actors.map(a => a.contentId)) };
    const firstMob = doc.geometry.spawns.find(s => s.contentId.startsWith("mob:"));
    if (firstMob) this.newSpawnContentId = firstMob.contentId;
    this.terrain?.dispose();
    this.terrain = null;
    if (this.toggles.terrain) this.enableTerrain(true);
    this.geometryChanged();
    document.title = `SirupSaga 맵 편집기 · ${doc.mapId}`;
  }

  // ---- 변경·되돌리기 ----

  private snapshot(): string {
    return JSON.stringify(this.doc.geometry);
  }

  private commit(before: string): void {
    if (before === this.snapshot()) {
      this.refreshPanel();
      return;
    }
    this.undoStack.push(before);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.geometryChanged();
  }

  private mutate(change: (g: Geometry) => void): void {
    const before = this.snapshot();
    change(this.doc.geometry);
    this.commit(before);
  }

  private undo(): void {
    const previous = this.undoStack.pop();
    if (previous === undefined) return;
    this.redoStack.push(this.snapshot());
    this.doc.geometry = JSON.parse(previous) as Geometry;
    this.dropMissingSelection();
    this.geometryChanged();
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (next === undefined) return;
    this.undoStack.push(this.snapshot());
    this.doc.geometry = JSON.parse(next) as Geometry;
    this.dropMissingSelection();
    this.geometryChanged();
  }

  private dropMissingSelection(): void {
    const s = this.selection;
    if (!s) return;
    const g = this.doc.geometry;
    const exists = s.kind === "foothold" ? g.footholds.some(f => f.id === s.id)
      : s.kind === "ladder" ? g.ladders.some(l => l.id === s.id)
        : s.kind === "portal" ? g.portals.some(p => p.id === s.id) : g.spawns.some(v => v.id === s.id);
    if (!exists) this.selection = null;
  }

  /** 지형이 바뀐 뒤: 검사·시험 캐릭터 물리 세계·지형 미리보기·패널을 갱신한다. */
  private geometryChanged(): void {
    this.problems = validate(this.doc, this.validation);
    this.problemLevels = new Map();
    for (const p of this.problems) {
      if (p.target.kind === "map") continue;
      const key = `${p.target.kind}:${p.target.id}`;
      if (p.level === "error" || !this.problemLevels.has(key)) this.problemLevels.set(key, p.level);
    }
    if (this.test) this.rebuildTestWorld();
    this.terrain?.update(this.previewMap());
    this.refreshPanel();
  }

  private refreshPanel(): void {
    this.panel.refresh({
      doc: this.doc, selection: this.selection, tool: this.tool, toggles: this.toggles, problems: this.problems,
      changed: changedSections(this.doc), jump: this.jump, canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0,
      terrain: { available: this.terrainFactory !== null, reason: this.terrainReason }, repoDesign: this.repoDesign !== null,
      testActive: this.test !== null, newSpawnContentId: this.newSpawnContentId, message: this.message
    });
  }

  private say(text: string): void {
    this.message = text;
    this.refreshPanel();
  }

  // ---- 보기 ----

  private get fitInfo() { return this.ctx.viewport.fit; }

  /** 패널이 가리는 논리 px 폭 */
  private panelLogicalWidth(): number {
    return PANEL_CSS_WIDTH * this.fitInfo.width / this.fitInfo.cssWidth;
  }

  private fit(): void {
    const b = this.doc.geometry.bounds;
    const width = this.fitInfo.width - this.panelLogicalWidth() - 40;
    const height = this.fitInfo.height - 120;
    const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.min(width / b.width, height / b.height)));
    this.view = { zoom, cx: b.x + b.width / 2 + this.panelLogicalWidth() / 2 / zoom, cy: b.y + b.height / 2 - 30 / zoom };
  }

  private applyQueryView(): void {
    const number = (name: string) => this.params.has(name) && Number.isFinite(Number(this.params.get(name))) ? Number(this.params.get(name)) : undefined;
    const zoom = number("zoom");
    if (zoom !== undefined) this.view.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom));
    this.view.cx = number("cx") ?? this.view.cx;
    this.view.cy = number("cy") ?? this.view.cy;
    const select = this.params.get("select");
    if (select) {
      const [kind, id] = select.split(":");
      if (kind === "foothold") this.selection = { kind, id: Number(id) };
      else if (kind === "ladder" || kind === "portal" || kind === "spawn") this.selection = { kind, id };
      this.dropMissingSelection();
    }
    const test = this.params.get("test");
    if (test) {
      const [x, y] = test.split(",").map(Number);
      if (Number.isFinite(x) && Number.isFinite(y)) this.startTest({ x, y });
      this.testRun = this.params.get("testRun") === "1";
    }
    this.refreshPanel();
  }

  private applyView(): void {
    const camera = this.renderer.camera;
    camera.lookAt(this.view.cx, this.view.cy);
    if (camera.three.zoom !== this.view.zoom) {
      camera.three.zoom = this.view.zoom;
      camera.three.updateProjectionMatrix();
    }
  }

  private viewRect(): ViewRect {
    const camera = this.renderer.camera;
    const w = camera.viewWidth;
    const h = camera.viewHeight;
    const z = this.view.zoom;
    const cx = camera.viewLeft + w / 2;
    const cy = camera.viewTop + h / 2;
    return { left: cx - w / 2 / z, right: cx + w / 2 / z, top: cy - h / 2 / z, bottom: cy + h / 2 / z };
  }

  private toWorld(sx: number, sy: number): Point {
    const camera = this.renderer.camera;
    const w = camera.viewWidth;
    const h = camera.viewHeight;
    return { x: camera.viewLeft + w / 2 + (sx - w / 2) / this.view.zoom, y: camera.viewTop + h / 2 + (sy - h / 2) / this.view.zoom };
  }

  private clientOf(p: Point): { x: number; y: number } {
    const camera = this.renderer.camera;
    const rect = this.canvas.getBoundingClientRect();
    const sx = (p.x - camera.viewLeft - camera.viewWidth / 2) * this.view.zoom + camera.viewWidth / 2;
    const sy = (p.y - camera.viewTop - camera.viewHeight / 2) * this.view.zoom + camera.viewHeight / 2;
    return { x: rect.left + sx * rect.width / this.fitInfo.width, y: rect.top + sy * rect.height / this.fitInfo.height };
  }

  private screenPoint(event: MouseEvent): { sx: number; sy: number; inside: boolean } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = (event.clientX - rect.left) / rect.width * this.fitInfo.width;
    const sy = (event.clientY - rect.top) / rect.height * this.fitInfo.height;
    return { sx, sy, inside: sx >= 0 && sy >= 0 && sx <= this.fitInfo.width && sy <= this.fitInfo.height };
  }

  private zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.toWorld(sx, sy);
    const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.view.zoom * factor));
    const w = this.renderer.camera.viewWidth;
    const h = this.renderer.camera.viewHeight;
    this.view = { zoom, cx: before.x - (sx - w / 2) / zoom, cy: before.y - (sy - h / 2) / zoom };
  }

  // ---- 맞춤·찾기 ----

  /** 다른 발판 끝점(가까우면) → 격자(켜져 있으면) → 정수 */
  private snapPoint(p: Point, exclude: ReadonlySet<number> = new Set()): Point {
    const r = SNAP_RADIUS / this.view.zoom;
    let best: Point | null = null;
    let bestDistance = r;
    for (const f of this.doc.geometry.footholds) {
      if (exclude.has(f.id)) continue;
      for (const [x, y] of [[f.x1, f.y1], [f.x2, f.y2]]) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d <= bestDistance) { best = { x, y }; bestDistance = d; }
      }
    }
    if (best) return best;
    return this.toggles.snap ? { x: snap(p.x), y: snap(p.y) } : { x: Math.round(p.x), y: Math.round(p.y) };
  }

  private snapValue(value: number): number {
    return this.toggles.snap ? snap(value) : Math.round(value);
  }

  private hitTest(p: Point): Hit | null {
    const g = this.doc.geometry;
    const r = HIT_RADIUS / this.view.zoom;
    const px = 1 / this.view.zoom;
    const selectedFoothold = this.selection?.kind === "foothold" ? this.selection.id : null;
    const endpoints = [...g.footholds].sort((a, b) => Number(b.id === selectedFoothold) - Number(a.id === selectedFoothold));
    for (const f of endpoints) {
      if (Math.hypot(p.x - f.x1, p.y - f.y1) <= r) return { kind: "endpoint", id: f.id, end: 1 };
      if (Math.hypot(p.x - f.x2, p.y - f.y2) <= r) return { kind: "endpoint", id: f.id, end: 2 };
    }
    for (const l of g.ladders) {
      if (Math.hypot(p.x - l.x, p.y - l.y1) <= r) return { kind: "ladder-end", id: l.id, end: 1 };
      if (Math.hypot(p.x - l.x, p.y - l.y2) <= r) return { kind: "ladder-end", id: l.id, end: 2 };
    }
    for (const s of g.spawns) if (Math.hypot(p.x - s.x, p.y - (s.y - SPAWN_MARK.lift * px)) <= Math.max(r, (SPAWN_MARK.radius + 3) * px)) return { kind: "spawn", id: s.id };
    for (const v of g.portals)
      if (Math.abs(p.x - v.x) <= PORTAL_BOX.halfWidth && p.y >= v.y - PORTAL_BOX.height && p.y <= v.y + r) return { kind: "portal", id: v.id };
    for (const l of g.ladders) if (Math.abs(p.x - l.x) <= Math.max(r, 7) && p.y >= l.y1 && p.y <= l.y2) return { kind: "ladder", id: l.id };
    let best: Hit | null = null;
    let bestDistance = r;
    for (const f of g.footholds) {
      const d = distanceToSegment(p, f.x1, f.y1, f.x2, f.y2);
      if (d <= bestDistance) { best = { kind: "foothold", id: f.id }; bestDistance = d; }
    }
    return best;
  }

  private static selectionOf(hit: Hit): NonNullable<Selection> {
    if (hit.kind === "endpoint" || hit.kind === "foothold") return { kind: "foothold", id: hit.id };
    if (hit.kind === "ladder-end") return { kind: "ladder", id: hit.id };
    return { kind: hit.kind, id: hit.id };
  }

  private foothold(id: number): Foothold | undefined {
    return this.doc.geometry.footholds.find(f => f.id === id);
  }

  /** 발판 모양이 바뀐 뒤 그 발판 위 spawn을 윗면에 다시 붙인다. */
  private resettleSpawns(ids: Iterable<number>): void {
    const set = new Set(ids);
    const g = this.doc.geometry;
    g.spawns = g.spawns.map(s => {
      if (!set.has(s.footholdId)) return s;
      const f = this.foothold(s.footholdId);
      if (f && f.x1 < f.x2 && s.x >= f.x1 && s.x <= f.x2) return { ...s, y: Math.round(surfaceY(f, s.x)) };
      return placeOnFoothold(g.footholds, s);
    });
  }

  // ---- 입력 ----

  private bindInput(): void {
    const on = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, handler: (event: WindowEventMap[K]) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options);
      this.disposers.push(() => target.removeEventListener(type, handler as EventListener, options));
    };
    on(this.canvas, "mousedown", event => this.onMouseDown(event));
    on(window, "mousemove", event => this.onMouseMove(event));
    on(window, "mouseup", event => this.onMouseUp(event));
    on(this.canvas, "wheel", event => {
      event.preventDefault();
      const p = this.screenPoint(event);
      this.zoomAt(p.sx, p.sy, event.deltaY < 0 ? 1.2 : 1 / 1.2);
    }, { passive: false });
    on(this.canvas, "contextmenu", event => event.preventDefault());
    on(window, "keydown", event => this.onKeyDown(event));
    on(window, "keyup", event => this.keys.delete(event.code));
    on(window, "blur", () => this.keys.clear());
  }

  private onMouseDown(event: MouseEvent): void {
    const s = this.screenPoint(event);
    this.mouse = s;
    const w = this.toWorld(s.sx, s.sy);
    const panStart: Drag = { type: "pan", sx: s.sx, sy: s.sy, cx: this.view.cx, cy: this.view.cy };
    if (event.button === 2 && this.tool === "foothold" && this.chain) {
      this.chain = null;
      return;
    }
    if (event.button === 1 || event.button === 2) {
      event.preventDefault();
      this.drag = panStart;
      return;
    }
    if (event.button !== 0) return;
    const g = this.doc.geometry;
    switch (this.tool) {
      case "select": {
        const hit = this.hitTest(w);
        if (!hit) {
          this.selection = null;
          this.drag = panStart;
          this.refreshPanel();
          return;
        }
        this.selection = MapEditor.selectionOf(hit);
        const before = this.snapshot();
        if (hit.kind === "endpoint") {
          const f = this.foothold(hit.id)!;
          // 연결된(끝점이 만나는) 이웃 끝점은 함께 움직인다. Shift면 떼어 낸다.
          const link = hit.end === 1 ? f.previous : f.next;
          const other = link !== 0 ? this.foothold(link) : undefined;
          const meets = other && (hit.end === 1 ? other.x2 === f.x1 && other.y2 === f.y1 : other.x1 === f.x2 && other.y1 === f.y2);
          this.drag = { type: "endpoint", id: f.id, end: hit.end, partner: meets && !event.shiftKey ? { id: other.id, end: hit.end === 1 ? 2 : 1 } : null, before };
        } else if (hit.kind === "foothold") {
          const ids = event.shiftKey ? [hit.id] : [...chainOf(g.footholds, hit.id)];
          this.drag = { type: "footholds", ids, start: w, original: structuredClone(g), before };
        } else if (hit.kind === "ladder" || hit.kind === "ladder-end") {
          const ladder = g.ladders.find(l => l.id === hit.id)!;
          this.drag = { type: "ladder", id: hit.id, part: "end" in hit ? hit.end : "body", start: w, original: { ...ladder }, before };
        } else {
          this.drag = { type: hit.kind, id: hit.id, before };
        }
        this.refreshPanel();
        return;
      }
      case "foothold": {
        const p = this.snapPoint(w);
        if (this.chain) this.addSegment(this.chain, p);
        else this.chain = p;
        return;
      }
      case "ladder":
      case "rope": {
        const x = this.snapValue(w.x);
        const y = this.snapValue(w.y);
        this.drag = { type: "create-ladder", kind: this.tool, x, y1: y, y2: y };
        return;
      }
      case "portal": {
        const p = this.placePortalPoint(this.snapPoint(w));
        const id = uniqueId("portal", g.portals.map(v => v.id));
        this.mutate(geometry => geometry.portals.push({ id, x: p.x, y: p.y, targetMapId: 0, targetPortal: "", kind: "normal" }));
        this.selection = { kind: "portal", id };
        this.say(`포탈 ${id}를 놓았다. 오른쪽 패널에서 목적지(targetMapId·targetPortal)를 정한다.`);
        return;
      }
      case "spawn": {
        const contentId = this.newSpawnContentId || "mob:100100";
        const prefix = contentId.startsWith("character:") ? "player" : contentId.split(":")[0] || "spawn";
        const id = uniqueId(prefix, g.spawns.map(v => v.id));
        const placed = placeOnFoothold(g.footholds, { id, contentId, x: this.snapValue(w.x), y: Math.round(w.y) });
        this.mutate(geometry => geometry.spawns.push(placed));
        this.selection = { kind: "spawn", id };
        this.say(placed.footholdId ? `spawn ${id}를 발판 #${placed.footholdId}에 놓았다.` : `spawn ${id} 아래에 발판이 없다.`);
        return;
      }
    }
  }

  /** 포탈은 아래 24px 안의 발판 윗면에 놓는다. */
  private placePortalPoint(p: Point): Point {
    const f = footholdBelow(this.doc.geometry.footholds, p.x, p.y, 24);
    if (f && surfaceY(f, p.x) - p.y <= 24) return { x: p.x, y: Math.round(surfaceY(f, p.x)) };
    return p;
  }

  private addSegment(from: Point, to: Point): void {
    if (from.x === to.x) {
      this.say(from.y === to.y ? "같은 점이다." : "세로 선분은 발판이 될 수 없다(x1 < x2).");
      return;
    }
    const [a, b] = from.x < to.x ? [from, to] : [to, from];
    const id = nextFootholdId(this.doc.geometry.footholds);
    const oneWay = this.toggles.newOneWay;
    this.mutate(g => {
      g.footholds.push({ id, x1: a.x, y1: a.y, x2: b.x, y2: b.y, previous: 0, next: 0, oneWay });
      autoConnect(g.footholds, [id]);
    });
    this.selection = { kind: "foothold", id };
    this.chain = to;
    const f = this.foothold(id)!;
    const deg = slopeDegrees(f);
    this.say(`발판 #${id}(${f.x2 - f.x1}px, 경사 ${deg.toFixed(1)}°${deg > SLOPE_LIMIT_DEG ? ` — 상한 ${SLOPE_LIMIT_DEG}° 초과` : ""}) 연결 ${f.previous || "-"}/${f.next || "-"}`);
  }

  private onMouseMove(event: MouseEvent): void {
    const s = this.screenPoint(event);
    this.mouse = s;
    const w = this.toWorld(s.sx, s.sy);
    const drag = this.drag;
    const g = this.doc.geometry;
    if (!drag) {
      const hit = this.tool === "select" && s.inside ? this.hitTest(w) : null;
      this.hover = hit ? selectionKey(MapEditor.selectionOf(hit)) : null;
      this.canvas.style.cursor = this.tool !== "select" ? "crosshair" : hit ? "move" : "default";
      return;
    }
    switch (drag.type) {
      case "pan":
        this.view.cx = drag.cx - (s.sx - drag.sx) / this.view.zoom;
        this.view.cy = drag.cy - (s.sy - drag.sy) / this.view.zoom;
        return;
      case "endpoint": {
        const exclude = new Set([drag.id, ...(drag.partner ? [drag.partner.id] : [])]);
        const p = this.snapPoint(w, exclude);
        for (const [id, end] of [[drag.id, drag.end], ...(drag.partner ? [[drag.partner.id, drag.partner.end]] : [])] as [number, 1 | 2][]) {
          const f = this.foothold(id);
          if (!f) continue;
          if (end === 1) { f.x1 = p.x; f.y1 = p.y; } else { f.x2 = p.x; f.y2 = p.y; }
        }
        return;
      }
      case "footholds": {
        const dx = this.snapValue(w.x - drag.start.x);
        const dy = this.snapValue(w.y - drag.start.y);
        const ids = new Set(drag.ids);
        for (const f of g.footholds) {
          if (!ids.has(f.id)) continue;
          const o = drag.original.footholds.find(v => v.id === f.id)!;
          f.x1 = o.x1 + dx; f.y1 = o.y1 + dy; f.x2 = o.x2 + dx; f.y2 = o.y2 + dy;
        }
        // 섬 위 spawn·포탈도 함께 옮긴다.
        g.spawns.forEach((v, i) => {
          if (!ids.has(v.footholdId)) return;
          const o = drag.original.spawns[i];
          if (o && o.id === v.id) { v.x = o.x + dx; v.y = o.y + dy; }
        });
        g.portals.forEach((v, i) => {
          const o = drag.original.portals[i];
          if (!o || o.id !== v.id) return;
          const on = drag.original.footholds.some(f => ids.has(f.id) && f.x1 < f.x2 && o.x >= f.x1 && o.x <= f.x2 && Math.abs(surfaceY(f, o.x) - o.y) <= 2);
          if (on) { v.x = o.x + dx; v.y = o.y + dy; }
        });
        return;
      }
      case "ladder": {
        const l = g.ladders.find(v => v.id === drag.id);
        if (!l) return;
        if (drag.part === "body") {
          const dx = this.snapValue(w.x - drag.start.x);
          const dy = this.snapValue(w.y - drag.start.y);
          l.x = drag.original.x + dx; l.y1 = drag.original.y1 + dy; l.y2 = drag.original.y2 + dy;
        } else if (drag.part === 1) l.y1 = this.ladderEndY(l.x, w.y);
        else l.y2 = this.ladderEndY(l.x, w.y);
        return;
      }
      case "portal": {
        const v = g.portals.find(p => p.id === drag.id);
        if (v) Object.assign(v, this.placePortalPoint(this.snapPoint(w)));
        return;
      }
      case "spawn": {
        const index = g.spawns.findIndex(v => v.id === drag.id);
        if (index >= 0) g.spawns[index] = placeOnFoothold(g.footholds, { ...g.spawns[index], x: this.snapValue(w.x), y: Math.round(w.y) });
        return;
      }
      case "create-ladder":
        drag.y2 = this.ladderEndY(drag.x, w.y);
        return;
    }
  }

  /** 사다리 끝은 가까운 발판 윗면(화면 10px 안)에 붙고, 없으면 격자에 맞춘다. */
  private ladderEndY(x: number, y: number): number {
    const r = SNAP_RADIUS / this.view.zoom;
    for (const f of this.doc.geometry.footholds) {
      if (f.x1 >= f.x2 || x < f.x1 || x > f.x2) continue;
      const sy = surfaceY(f, x);
      if (Math.abs(sy - y) <= r) return Math.round(sy);
    }
    return this.snapValue(y);
  }

  private onMouseUp(_event: MouseEvent): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag) return;
    const g = this.doc.geometry;
    switch (drag.type) {
      case "pan":
        return;
      case "endpoint": {
        const ids = [drag.id, ...(drag.partner ? [drag.partner.id] : [])];
        for (const id of ids) {
          const f = this.foothold(id);
          if (f) orientFoothold(f);
        }
        autoConnect(g.footholds, ids);
        this.resettleSpawns(ids);
        this.commit(drag.before);
        const f = this.foothold(drag.id);
        if (f) this.say(f.x1 === f.x2 ? `발판 #${f.id}: 세로 선분이 되었다(오류).` : `발판 #${f.id} 경사 ${slopeDegrees(f).toFixed(1)}° 연결 ${f.previous || "-"}/${f.next || "-"}`);
        return;
      }
      case "footholds":
        autoConnect(g.footholds, drag.ids);
        this.resettleSpawns(drag.ids);
        this.commit(drag.before);
        return;
      case "ladder": {
        const l = g.ladders.find(v => v.id === drag.id);
        if (l && l.y1 > l.y2) [l.y1, l.y2] = [l.y2, l.y1];
        this.commit(drag.before);
        return;
      }
      case "portal":
      case "spawn":
        this.commit(drag.before);
        return;
      case "create-ladder": {
        const y1 = Math.min(drag.y1, drag.y2);
        const y2 = Math.max(drag.y1, drag.y2);
        if (y2 - y1 < 16) {
          this.say("사다리·로프는 위아래로 16px 이상 끌어 만든다.");
          return;
        }
        const id = uniqueId(drag.kind, g.ladders.map(l => l.id));
        this.mutate(geometry => geometry.ladders.push({ id, x: drag.x, y1, y2, kind: drag.kind }));
        this.selection = { kind: "ladder", id };
        this.refreshPanel();
        return;
      }
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (isTyping(event.target)) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl) {
      if (event.code === "KeyZ") { event.preventDefault(); if (event.shiftKey) this.redo(); else this.undo(); }
      else if (event.code === "KeyY") { event.preventDefault(); this.redo(); }
      else if (event.code === "KeyS") { event.preventDefault(); this.download(); }
      return;
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(event.code)) event.preventDefault();
    this.keys.add(event.code);
    if (event.repeat) return;
    const tools: Record<string, Tool> = { KeyV: "select", KeyF: "foothold", KeyL: "ladder", KeyR: "rope", KeyP: "portal", KeyS: "spawn" };
    if (tools[event.code]) {
      this.setTool(tools[event.code]);
      return;
    }
    switch (event.code) {
      case "KeyT":
        if (this.test) this.stopTest();
        else this.startTest(this.mouse.inside ? this.toWorld(this.mouse.sx, this.mouse.sy) : null);
        break;
      case "KeyJ": this.setToggle("jumpBand", !this.toggles.jumpBand); break;
      case "KeyG": this.setToggle("snap", !this.toggles.snap); break;
      case "Home": case "Digit0": this.fit(); break;
      case "Equal": case "NumpadAdd": this.zoomAt(this.fitInfo.width / 2, this.fitInfo.height / 2, 1.25); break;
      case "Minus": case "NumpadSubtract": this.zoomAt(this.fitInfo.width / 2, this.fitInfo.height / 2, 1 / 1.25); break;
      case "Delete": case "Backspace": this.deleteSelection(); break;
      case "Escape":
        if (this.chain) this.chain = null;
        else if (this.drag) this.cancelDrag();
        else { this.selection = null; this.refreshPanel(); }
        break;
    }
  }

  private cancelDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (drag && "before" in drag) {
      this.doc.geometry = JSON.parse(drag.before) as Geometry;
      this.geometryChanged();
    }
  }

  private setTool(tool: Tool): void {
    this.tool = tool;
    this.chain = null;
    this.hover = null;
    this.refreshPanel();
  }

  private setToggle(name: ToggleName, value: boolean): void {
    this.toggles[name] = value;
    if (name === "terrain") this.enableTerrain(value);
    this.refreshPanel();
  }

  private deleteSelection(): void {
    const s = this.selection;
    if (!s) return;
    this.mutate(g => {
      if (s.kind === "foothold") deleteFoothold(g, s.id);
      else if (s.kind === "ladder") g.ladders = g.ladders.filter(l => l.id !== s.id);
      else if (s.kind === "portal") g.portals = g.portals.filter(p => p.id !== s.id);
      else g.spawns = g.spawns.filter(v => v.id !== s.id);
    });
    this.selection = null;
    this.say(`${s.kind} ${s.id}를 지웠다.`);
  }

  // ---- 패널 동작 ----

  private panelActions(): PanelActions {
    return {
      setTool: tool => this.setTool(tool),
      setToggle: (name, value) => this.setToggle(name, value),
      edit: (target, field, value) => this.editField(target, field, value),
      select: target => this.selectTarget(target),
      deleteSelection: () => this.deleteSelection(),
      attachSpawn: () => {
        const s = this.selection;
        if (s?.kind !== "spawn") return;
        this.mutate(g => { g.spawns = g.spawns.map(v => v.id === s.id ? placeOnFoothold(g.footholds, v) : v); });
      },
      setNewSpawnContentId: contentId => { this.newSpawnContentId = contentId; this.setTool("spawn"); },
      download: () => this.download(),
      openFile: file => void this.openFile(file),
      loadRepoDesign: () => {
        if (!this.repoDesign) return;
        this.openDesign(this.repoDesign, `design:assets-src/maps/designs/${this.repoDesign.mapId}.json`);
        this.say("저장소 설계를 열었다.");
      },
      reloadContent: () => void this.reloadContent(),
      undo: () => this.undo(),
      redo: () => this.redo(),
      fit: () => this.fit()
    };
  }

  private selectTarget(target: ProblemTarget): void {
    if (target.kind === "map") {
      this.selection = null;
      this.refreshPanel();
      return;
    }
    this.selection = target.kind === "foothold" ? { kind: "foothold", id: target.id } : { kind: target.kind, id: target.id };
    const g = this.doc.geometry;
    const at: Point | undefined = target.kind === "foothold"
      ? (f => f && { x: (f.x1 + f.x2) / 2, y: (f.y1 + f.y2) / 2 })(g.footholds.find(f => f.id === target.id))
      : target.kind === "ladder" ? (l => l && { x: l.x, y: (l.y1 + l.y2) / 2 })(g.ladders.find(l => l.id === target.id))
        : (target.kind === "portal" ? g.portals : g.spawns).find(v => v.id === target.id);
    if (at) {
      this.view.cx = at.x + this.panelLogicalWidth() / 2 / this.view.zoom;
      this.view.cy = at.y;
    }
    this.refreshPanel();
  }

  private editField(target: ProblemTarget, field: string, raw: string): void {
    const number = Number(raw);
    const isInt = raw.trim() !== "" && Number.isInteger(number);
    const needInt = () => {
      if (!isInt) throw new Error(`${field}는 정수여야 한다`);
      return number;
    };
    try {
      if (target.kind === "map") {
        if (field === "name") { this.doc.name = raw.trim(); this.refreshPanel(); return; }
        if (field === "note") { this.doc.note = raw; this.refreshPanel(); return; }
        const value = needInt();
        this.mutate(g => { g.bounds = { ...g.bounds, [field]: value }; });
        return;
      }
      const before = this.snapshot();
      const g = this.doc.geometry;
      if (target.kind === "foothold") {
        const f = this.foothold(target.id);
        if (!f) return;
        if (field === "oneWay") f.oneWay = raw === "true";
        else {
          (f as unknown as Record<string, number>)[field] = needInt();
          orientFoothold(f);
          autoConnect(g.footholds, [f.id]);
          this.resettleSpawns([f.id]);
        }
      } else if (target.kind === "ladder") {
        const l = g.ladders.find(v => v.id === target.id);
        if (!l) return;
        if (field === "id") { l.id = raw.trim(); this.selection = { kind: "ladder", id: l.id }; }
        else if (field === "kind") l.kind = raw;
        else (l as unknown as Record<string, number>)[field] = needInt();
      } else if (target.kind === "portal") {
        const p = g.portals.find(v => v.id === target.id);
        if (!p) return;
        if (field === "id") { p.id = raw.trim(); this.selection = { kind: "portal", id: p.id }; }
        else if (field === "kind" || field === "targetPortal") p[field] = raw.trim();
        else (p as unknown as Record<string, number>)[field] = needInt();
      } else {
        const index = g.spawns.findIndex(v => v.id === target.id);
        if (index < 0) return;
        const s = g.spawns[index];
        if (field === "id") { s.id = raw.trim(); this.selection = { kind: "spawn", id: s.id }; }
        else if (field === "contentId") s.contentId = raw.trim();
        else {
          (s as unknown as Record<string, number>)[field] = needInt();
          g.spawns[index] = placeOnFoothold(g.footholds, s);
        }
      }
      this.commit(before);
    } catch (error) {
      this.say(error instanceof Error ? error.message : String(error));
    }
  }

  private download(): void {
    const design = exportDesign(this.doc);
    const errors = this.problems.filter(p => p.level === "error").length;
    const blob = new Blob([JSON.stringify(design, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${this.doc.mapId}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.say(`${this.doc.mapId}.json(${design.mode})을 내려받았다.${errors ? ` 오류 ${errors}개가 있어 반영 도구가 거절한다.` : ""}`);
  }

  private async openFile(file: File): Promise<void> {
    try {
      const design = parseDesign(JSON.parse(await file.text()), file.name);
      if (design.mapId !== this.doc.mapId) {
        this.repoDesign = await loadRepoDesign(design.mapId).catch(() => null);
        history.replaceState(null, "", `?editor=${design.mapId}`);
      }
      this.openDesign(design, `file:${file.name}`);
      this.say(`${file.name}을 열었다.`);
    } catch (error) {
      this.say(`설계 파일을 열지 못했다: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async reloadContent(): Promise<void> {
    try {
      this.content = await loadDevContent();
      const map = this.contentMap(this.doc.mapId);
      if (map) this.setDocument(documentFromContent(map, this.content.eventMapIds.has(map.mapId)));
      this.say(map ? "content를 다시 읽었다." : "content에 이 맵이 없다.");
    } catch (error) {
      this.say(`content를 읽지 못했다: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ---- 시험 캐릭터·지형 미리보기 ----

  private startTest(at: Point | null): void {
    const g = this.doc.geometry;
    const start = at ?? g.spawns.find(s => s.contentId.startsWith("character:")) ?? { x: g.bounds.x + g.bounds.width / 2, y: g.bounds.y + g.bounds.height / 2 };
    try {
      const world = physicsWorldOf(g, this.doc.rules?.swim ?? false, this.doc.rules?.jumpAllowed ?? true);
      const b = g.bounds;
      const x = Math.round(Math.min(b.x + b.width - 12, Math.max(b.x + 12, start.x)));
      const y = Math.round(Math.min(b.y + b.height, Math.max(b.y + 47, start.y)));
      this.test = new TestCharacter(world, x, y);
      this.testError = null;
      this.testTicks = 0;
      this.say("시험 캐릭터: ←→ 걷기, ↑↓ 사다리, Space 점프, ↓+Space 아래 점프, T 끄기");
    } catch (error) {
      this.say(`시험 캐릭터를 놓지 못했다(물리 세계 오류 ${error instanceof Error ? error.message : String(error)})`);
    }
  }

  private stopTest(): void {
    this.test = null;
    this.testRun = false;
    this.refreshPanel();
  }

  private rebuildTestWorld(): void {
    try {
      this.test!.setWorld(physicsWorldOf(this.doc.geometry, this.doc.rules?.swim ?? false, this.doc.rules?.jumpAllowed ?? true));
      this.testError = null;
    } catch (error) {
      this.testError = error instanceof Error ? error.message : String(error);
    }
  }

  private previewMap() {
    const g = this.doc.geometry;
    return { mapId: this.doc.mapId, name: this.doc.name, bounds: g.bounds, footholds: g.footholds, ladders: g.ladders, portals: g.portals, spawns: g.spawns };
  }

  private enableTerrain(on: boolean): void {
    if (on && this.terrainFactory) {
      if (!this.terrain) this.terrain = this.terrainFactory(this.renderer, this.previewMap());
      this.terrain.setVisible(true);
      this.renderer.three.setClearColor(0x9fd8f5, 1);
    } else {
      this.terrain?.setVisible(false);
      this.renderer.three.setClearColor(COLORS.background, 1);
    }
  }

  // ---- 프레임 ----

  tick(): void {
    const test = this.test;
    if (!test || this.testError) return;
    const k = this.keys;
    const down = k.has("ArrowDown");
    let input = {
      horizontal: Number(k.has("ArrowRight")) - Number(k.has("ArrowLeft")),
      vertical: Number(down) - Number(k.has("ArrowUp")),
      jump: (k.has("Space") || k.has("KeyC")) && !down,
      dropThrough: (k.has("Space") || k.has("KeyC")) && down
    };
    if (this.testRun) input = { horizontal: 1, vertical: 0, jump: this.testTicks % 16 === 0, dropThrough: false };
    this.testTicks += 1;
    try {
      test.tick(input);
    } catch (error) {
      this.testError = error instanceof Error ? error.message : String(error);
    }
  }

  frame(info: FrameInfo): void {
    const dt = Math.min(100, info.dtMs) / 1000;
    const k = this.keys;
    if (this.test) {
      const target = this.test.interpolated(info.alpha);
      const t = 1 - Math.exp(-dt / 0.15);
      if (this.drag?.type !== "pan") {
        this.view.cx += (target.x + this.panelLogicalWidth() / 2 / this.view.zoom - this.view.cx) * t;
        this.view.cy += (target.y - 60 - this.view.cy) * t;
      }
    } else {
      const speed = PAN_SPEED * dt / this.view.zoom;
      this.view.cx += (Number(k.has("ArrowRight")) - Number(k.has("ArrowLeft"))) * speed;
      this.view.cy += (Number(k.has("ArrowDown")) - Number(k.has("ArrowUp"))) * speed;
    }
    this.applyView();
    const zoom = this.view.zoom;
    const view = this.viewRect();
    const label: LabelFn = (text: string, x: number, y: number, style: TextStyle) => {
      const frame = this.renderer.text.get(text, style);
      if (!frame) return;
      this.renderer.sprites.push({ frame, x, y, z: LABEL_Z, scaleX: 1 / zoom, scaleY: 1 / zoom, pivot: [frame.origin[0], frame.height] });
    };
    const state: DrawState = {
      doc: this.doc, zoom, view, selection: this.selection, hover: this.hover, problems: this.problemLevels,
      showJumpBand: this.toggles.jumpBand, jumpApex: this.jump.apex, showLabels: this.toggles.labels
    };
    this.under.begin();
    this.over.begin();
    drawUnder(this.under, state, true);
    drawGeometry(this.over, label, state);
    this.drawToolPreview(label, zoom);
    if (this.test) drawTestCharacter(this.over, label, this.test, info.alpha, zoom, this.testError);
    this.under.end();
    this.over.end();
  }

  private drawToolPreview(label: LabelFn, zoom: number): void {
    const px = 1 / zoom;
    const over = this.over;
    const drag = this.drag;
    if (drag?.type === "create-ladder") {
      const color = drag.kind === "rope" ? COLORS.rope : COLORS.ladder;
      over.rect(drag.x - LADDER_GRAB.halfWidth, Math.min(drag.y1, drag.y2), LADDER_GRAB.halfWidth * 2, Math.abs(drag.y2 - drag.y1), color, 0.25);
      over.line(drag.x, drag.y1, drag.x, drag.y2, 3 * px, color, 1);
      label(`${Math.abs(drag.y2 - drag.y1)}px`, drag.x, Math.min(drag.y1, drag.y2) - 4 * px, LABEL_STYLES.info);
    }
    if (!this.mouse.inside || this.tool === "select" || drag?.type === "pan") return;
    const w = this.toWorld(this.mouse.sx, this.mouse.sy);
    const p = this.tool === "foothold" ? this.snapPoint(w) : { x: this.snapValue(w.x), y: this.snapValue(w.y) };
    if (this.tool === "foothold" && this.chain) {
      const c = this.chain;
      const deg = c.x === p.x ? 90 : Math.atan2(Math.abs(p.y - c.y), Math.abs(p.x - c.x)) * 180 / Math.PI;
      const bad = deg > SLOPE_LIMIT_DEG;
      over.dashed(c.x, c.y, p.x, p.y, 3 * px, 8 * px, 5 * px, bad ? COLORS.invalid : COLORS.selected, 1);
      label(`${Math.abs(p.x - c.x)}px · ${deg.toFixed(1)}°`, (c.x + p.x) / 2, (c.y + p.y) / 2 - 6 * px, bad ? LABEL_STYLES.error : LABEL_STYLES.info);
    }
    over.line(p.x - 8 * px, p.y, p.x + 8 * px, p.y, px, COLORS.selected, 1);
    over.line(p.x, p.y - 8 * px, p.x, p.y + 8 * px, px, COLORS.selected, 1);
    if (this.tool === "spawn" || this.tool === "portal") {
      const f = footholdBelow(this.doc.geometry.footholds, p.x, w.y);
      if (f) over.dashed(p.x, w.y, p.x, surfaceY(f, p.x), px, 4 * px, 3 * px, COLORS.selected, 0.8);
    }
    label(`${p.x}, ${p.y}`, p.x + 30 * px, p.y - 10 * px, LABEL_STYLES.info);
  }

  private overlayLines(): Record<string, string | number> {
    const w = this.mouse.inside ? this.toWorld(this.mouse.sx, this.mouse.sy) : null;
    const errors = this.problems.filter(p => p.level === "error").length;
    return {
      editor: `${this.doc.mapId} ${this.doc.name} · 도구 ${this.tool} · 확대 ${this.view.zoom.toFixed(2)} · 격자 ${this.toggles.snap ? GRID : "끔"}`,
      cursor: w ? `${Math.round(w.x)}, ${Math.round(w.y)}` : "-",
      selection: this.selection ? selectionKey(this.selection) : "-",
      check: `오류 ${errors} · 경고 ${this.problems.length - errors}`,
      test: this.test ? `${this.test.current.action} (${Math.round(this.test.x)}, ${Math.round(this.test.y)})${this.testError ? ` 정지 ${this.testError}` : ""}` : "꺼짐(T)"
    };
  }

  dispose(): void {
    for (const dispose of this.disposers.splice(0)) dispose();
    this.terrain?.dispose();
    this.under.dispose();
    this.over.dispose();
    this.panel.element.remove();
  }
}

const scene: DevSceneModule = {
  title: "map-editor",
  async setup(context) {
    const editor = new MapEditor(context);
    await editor.init();
    return editor;
  }
};

export default scene;
