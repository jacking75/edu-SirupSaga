// `/play/?scene=map&map=<mapId>`: 서버 없이 운영 content 지형으로 맵 표현(CL08)을 그리고, 공유 물리로 시험 캐릭터를 움직여
// 섬 그림과 판정(발판·사다리)을 비교한다(개발 전용).
//
// 데이터: Vite 개발 서버의 읽기 전용 경로(CL07 editor/devContent.ts, `/__sirup-dev/content/...`)로 content/rules/maps.json을 읽는다.
// MapVisual은 이 로더를 모르고 MapGeometry만 받는다(게임 장면은 MapEnter·WorldStore가 같은 모양을 준다).
//
// 조작: ←/→ 이동, ↑/↓ 사다리·로프, Alt/Space 점프, ↓+점프 아래 점프, R 처음 위치
//       F 자유 카메라 토글(자유일 때 화살표로 이동, Shift는 4배), 끌기(drag)도 자유 카메라
//       C 판정 선(발판·사다리·포탈) 토글, T 지형 그림 토글, P 조건부 포탈(script·event) 활성 토글, M 미니맵 토글
//       [ / ] 이전·다음 맵(주소를 바꿔 다시 연다)
// query: map(기본 100010000), px·py 캐릭터 시작(없으면 player-start spawn), cx·cy 카메라 가운데(주면 자유 카메라로 시작),
//        lines=1 판정 선, portals=all 조건부 포탈 활성, terrain=0, minimap=0, overlay=0(개발 overlay 숨김), dots=demo(미니맵 점 색 견본)
// 헤드리스 캡처는 rAF가 드물게 돌기 때문에 준비 단계에서 카메라를 snap하고 첫 프레임에 완성된 화면을 그린다.
import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace } from "three";
import type { MapContent } from "../../../content";
import { createState, stepTick, UNITS_PER_PIXEL, worldFromMap, type PhysicsInput, type PhysicsState, type PhysicsWorld } from "../../../features/world/physics";
import { AssetLoader } from "../../assets/AssetLoader";
import { loadAssetMeta } from "../../assets/AssetManifest";
import { VisualIndex } from "../../assets/VisualIndex";
import { frameFromRect, type AtlasFrame } from "../../render/Atlas";
import { LayerGroup, mapZ, sortKey, ZKind } from "../../render/Layers";
import type { SpriteInstance } from "../../render/SpriteBatch";
import { NAME_TAG_STYLE } from "../../render/text/BitmapText";
import { loadRegionAndVisual, MapVisual } from "../../render/field/MapVisual";
import type { MinimapDot } from "../../render/field/Minimap";
import { portalVisible } from "../../render/field/PortalView";
import type { DevSceneModule } from "../devScenes";
import { loadDevContent } from "../editor/devContent";

const KEY_CODES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "AltLeft", "AltRight", "Space", "KeyR", "KeyF", "KeyC", "KeyT", "KeyP", "KeyM", "BracketLeft", "BracketRight"]);
const LINE_Z = sortKey(LayerGroup.FOREGROUND, 900);
const FREE_SPEED = 600;

function whiteFrame(): AtlasFrame {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return frameFromRect(texture, 1, 1, { x: 0, y: 0, w: 1, h: 1 }, 1, [0, 0]);
}

function numberParam(params: URLSearchParams, name: string): number | undefined {
  const raw = params.get(name);
  if (raw === null || raw === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function startPoint(map: MapContent, params: URLSearchParams): { x: number; y: number } {
  const px = numberParam(params, "px");
  const py = numberParam(params, "py");
  if (px !== undefined && py !== undefined) return { x: Math.round(px), y: Math.round(py) };
  const spawn = map.spawns.find(s => s.id === "player-start") ?? map.spawns.find(s => s.contentId.startsWith("character:"));
  if (spawn) return { x: spawn.x, y: spawn.y };
  const portal = map.portals.find(p => p.kind === "spawn") ?? map.portals[0];
  if (portal) return { x: portal.x, y: portal.y };
  const f = map.footholds[0];
  return { x: Math.round((f.x1 + f.x2) / 2), y: Math.min(f.y1, f.y2) };
}

const scene: DevSceneModule = {
  title: "map",
  async setup({ viewport, renderer, overlay, params }) {
    const mapId = Number(params.get("map") ?? 100010000);
    const [content, meta] = await Promise.all([loadDevContent(), loadAssetMeta()]);
    const map = content.maps.find(m => m.mapId === mapId);
    if (!map) throw new Error(`content에 맵 ${mapId}가 없다`);
    const index = new VisualIndex(meta.index);
    const loader = new AssetLoader({ meta, scale: viewport.fit.atlasScale });
    const loadStart = performance.now();
    const sources = await loadRegionAndVisual(meta, index, mapId);
    const visual = await MapVisual.create({ renderer, loader, index }, map, sources);
    const loadMs = performance.now() - loadStart;
    const camera = renderer.camera;
    camera.setBounds(visual.cameraBounds);

    let showLines = params.get("lines") === "1";
    let showTerrain = params.get("terrain") !== "0";
    let portalsOn = params.get("portals") === "all";
    const conditional = map.portals.filter(p => !portalVisible(p, new Set()) && p.kind !== "spawn" && p.kind !== "hidden").map(p => p.id);
    const applyPortals = () => visual.portals.setActiveSet(portalsOn ? conditional : []);
    applyPortals();
    visual.setTerrainVisible(showTerrain);
    const minimapEl = visual.minimap.element;
    if (params.get("minimap") !== "0") viewport.uiRoot.append(minimapEl);
    // 개발 overlay는 미니맵 아래로 내린다(미니맵이 왼쪽 위 HUD 자리다).
    overlay.element.style.top = `${200}px`;
    if (params.get("overlay") === "0") overlay.element.style.display = "none";

    // ---- 시험 캐릭터(공유 물리) ----
    let world: PhysicsWorld | null = null;
    let worldError = "";
    try { world = worldFromMap(map); } catch (error) { worldError = error instanceof Error ? error.message : String(error); }
    const start = startPoint(map, params);
    let previous: PhysicsState | null = world ? createState(world, start.x, start.y) : null;
    let current = previous;
    const cx = numberParam(params, "cx");
    const cy = numberParam(params, "cy");
    let free = cx !== undefined || cy !== undefined || !world;
    if (free) camera.lookAt(cx ?? start.x, cy ?? start.y);
    else camera.snap(start.x, start.y);

    const held = new Set<string>();
    const go = (delta: number) => {
      const ids = content.maps.map(m => m.mapId).sort((a, b) => a - b);
      const next = ids[(ids.indexOf(mapId) + delta + ids.length) % ids.length];
      const url = new URL(location.href);
      url.searchParams.set("map", String(next));
      for (const key of ["px", "py", "cx", "cy"]) url.searchParams.delete(key);
      location.href = url.toString();
    };
    const keydown = (event: KeyboardEvent) => {
      if (!KEY_CODES.has(event.code)) return;
      event.preventDefault();
      if (!event.repeat) {
        if (event.code === "KeyR" && world) { current = previous = createState(world, start.x, start.y); free = false; }
        if (event.code === "KeyF") free = !free || !world;
        if (event.code === "KeyC") showLines = !showLines;
        if (event.code === "KeyT") { showTerrain = !showTerrain; visual.setTerrainVisible(showTerrain); }
        if (event.code === "KeyP") { portalsOn = !portalsOn; applyPortals(); }
        if (event.code === "KeyM") minimapEl.style.display = minimapEl.style.display === "none" ? "" : "none";
        if (event.code === "BracketLeft") go(-1);
        if (event.code === "BracketRight") go(1);
      }
      held.add(event.code);
    };
    const keyup = (event: KeyboardEvent) => { held.delete(event.code); };
    const blur = () => held.clear();
    let drag: { x: number; y: number } | null = null;
    const pointerdown = (event: PointerEvent) => { drag = { x: event.clientX, y: event.clientY }; free = true; };
    const pointermove = (event: PointerEvent) => {
      if (!drag) return;
      const k = viewport.fit.k;
      camera.lookAt(camera.x - (event.clientX - drag.x) / k, camera.y - (event.clientY - drag.y) / k);
      drag = { x: event.clientX, y: event.clientY };
    };
    const pointerup = () => { drag = null; };
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur);
    viewport.canvas.addEventListener("pointerdown", pointerdown);
    window.addEventListener("pointermove", pointermove);
    window.addEventListener("pointerup", pointerup);

    function keyInput(): PhysicsInput {
      if (free) return { horizontal: 0, vertical: 0, jump: false, dropThrough: false };
      const horizontal = (held.has("ArrowRight") ? 1 : 0) - (held.has("ArrowLeft") ? 1 : 0);
      const vertical = (held.has("ArrowDown") ? 1 : 0) - (held.has("ArrowUp") ? 1 : 0);
      const jumpKey = held.has("AltLeft") || held.has("AltRight") || held.has("Space");
      return { horizontal, vertical, jump: jumpKey && vertical <= 0, dropThrough: jumpKey && vertical > 0 };
    }

    // ---- 판정 선·캐릭터 그리기 ----
    const pixel = whiteFrame();
    const s: SpriteInstance = { frame: pixel, x: 0, y: 0, z: 0, pivot: [0, 0] };
    function rect(x: number, y: number, w: number, h: number, tint: number, z: number, alpha = 1): void {
      s.x = x; s.y = y; s.scaleX = w; s.scaleY = h; s.rotation = 0; s.tint = tint; s.z = z; s.alpha = alpha; s.pivot = [0, 0];
      renderer.sprites.push(s);
    }
    function line(x1: number, y1: number, x2: number, y2: number, width: number, tint: number, z: number, alpha = 1): void {
      s.x = x1; s.y = y1; s.scaleX = Math.hypot(x2 - x1, y2 - y1); s.scaleY = width; s.rotation = Math.atan2(y2 - y1, x2 - x1);
      s.pivot = [0, 0.5]; s.tint = tint; s.z = z; s.alpha = alpha;
      renderer.sprites.push(s);
    }
    function label(text: string, x: number, y: number): void {
      const frame = renderer.text.get(text, NAME_TAG_STYLE);
      if (frame) renderer.sprites.push({ frame, x, y, z: sortKey(LayerGroup.WORLD_UI, 0) });
    }

    const demoDots: MinimapDot[] = params.get("dots") === "demo" && current
      ? [{ x: start.x + 160, y: start.y, kind: "party" }, { x: start.x + 320, y: start.y, kind: "other" }] : [];
    const npcDots: MinimapDot[] = map.spawns.filter(spawn => spawn.contentId.startsWith("npc:")).map(spawn => ({ x: spawn.x, y: spawn.y, kind: "npc" }));
    const conditionalCount = conditional.length;

    overlay.attach({
      loader, index,
      extra: () => {
        const st = visual.stats();
        return {
          map: `${map.mapId} ${map.name} · ${visual.visual.authored ? "visual 파일" : `지역 기본 세트(${visual.visual.region}) 자동 구성`} · 로딩 ${loadMs.toFixed(0)}ms`,
          terrain: `체인 ${st.chains} · 조각 ${st.terrainQuads} · mesh ${st.terrainMeshes} · 배경 층 ${st.backgroundLayers} · 오브젝트 ${st.objectsDrawn}/${st.objects} · 포탈 ${st.portalsDrawn}(조건부 ${conditionalCount}${portalsOn ? " 활성" : ""}) · 없는 set ${st.missingSets}`,
          camera: `${free ? "자유" : "추적"} (${camera.x.toFixed(0)}, ${camera.y.toFixed(0)})${current ? ` · 캐릭터 (${(current.x / UNITS_PER_PIXEL).toFixed(0)}, ${(current.y / UNITS_PER_PIXEL).toFixed(0)}) ${current.action} 발판 ${current.footholdId}${current.climbingId ? ` ${current.climbingId}` : ""}` : ` · 물리 없음 ${worldError}`}`,
          keys: "←/→/↑/↓ Alt 이동 · F 자유 카메라 · 끌기 이동 · C 판정 선 · T 지형 · P 조건부 포탈 · M 미니맵 · [ ] 맵 · R 처음"
        };
      }
    });
    Object.assign(window, { __sirupMapScene: { visual, get state() { return current; }, stats: () => visual.stats() } });

    return {
      tick() {
        if (!world || !current) return;
        previous = current;
        current = stepTick(world, current, keyInput());
      },
      frame(info) {
        const now = info.nowMs;
        let x = 0, y = 0;
        if (current && previous) {
          x = (previous.x + (current.x - previous.x) * info.alpha) / UNITS_PER_PIXEL;
          y = (previous.y + (current.y - previous.y) * info.alpha) / UNITS_PER_PIXEL;
        }
        if (free) {
          const speed = FREE_SPEED * (held.has("ShiftLeft") || held.has("ShiftRight") ? 4 : 1) * info.dtMs / 1000;
          const dx = (held.has("ArrowRight") ? 1 : 0) - (held.has("ArrowLeft") ? 1 : 0);
          const dy = (held.has("ArrowDown") ? 1 : 0) - (held.has("ArrowUp") ? 1 : 0);
          if (dx || dy) camera.lookAt(camera.x + dx * speed, camera.y + dy * speed);
        } else if (current) {
          camera.follow(x, y, info.dtMs);
        }
        visual.draw(now);
        if (current) {
          const prone = current.action === "prone";
          const w = prone ? 34 : 22, h = prone ? 20 : 46;
          rect(x - w / 2, y - h, w, h, current.climbingId ? 0x9060c0 : 0xf0b030, mapZ(0, ZKind.ME), 0.9);
          rect(x - w / 2, y - h, w, 3, 0x402010, mapZ(0, ZKind.ME, 1));
          label("시험 캐릭터", x, y + 4);
        }
        if (showLines) {
          for (const f of map.footholds) {
            line(f.x1, f.y1, f.x2, f.y2, 2, 0xff2050, LINE_Z);
            rect(f.x1 - 2, f.y1 - 2, 4, 4, 0xffffff, LINE_Z + 1);
            rect(f.x2 - 2, f.y2 - 2, 4, 4, 0xffffff, LINE_Z + 1);
          }
          for (const l of map.ladders) {
            line(l.x, l.y1, l.x, l.y2, 2, l.kind === "rope" ? 0x30c0ff : 0x2060ff, LINE_Z);
            rect(l.x - 12, l.y1 - 4, 24, l.y2 - l.y1 + 8, 0x2060ff, LINE_Z - 1, 0.12);
          }
          for (const p of map.portals) {
            rect(p.x - 3, p.y - 30, 6, 30, p.kind === "normal" ? 0x30ff60 : p.kind === "spawn" ? 0xffffff : 0xffc020, LINE_Z, 0.8);
            label(`${p.id}(${p.kind})`, p.x, p.y + 4);
          }
        }
        visual.updateMinimap([...npcDots, ...demoDots, ...(current ? [{ x, y, kind: "me" as const }] : [])], now);
      },
      dispose() {
        window.removeEventListener("keydown", keydown);
        window.removeEventListener("keyup", keyup);
        window.removeEventListener("blur", blur);
        viewport.canvas.removeEventListener("pointerdown", pointerdown);
        window.removeEventListener("pointermove", pointermove);
        window.removeEventListener("pointerup", pointerup);
        visual.dispose();
      }
    };
  }
};

export default scene;
