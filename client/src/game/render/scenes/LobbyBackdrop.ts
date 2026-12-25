// 로그인 전 장면의 공용 배경(CL14 2번): 마을 맵(섬 지형·배경 parallax·오브젝트)을 한 번 만들고 장면마다 카메라 위치만 바꿔
// 천천히 움직인다. 캐릭터 선택·생성 장면에서는 발판 위 받침대 자리에 아바타 리그(CL09)를 서 있는 자세로 그린다.
// 그림: 맵(숲 지역 정식 그림) 위에 정식 로비 원경 그림(`lobby/backdrop`: 하늘 섬·숲·성, Codex)을 언덕 층과 가까운 층 사이에 깐다.
// 원경은 화면을 덮게 키워 위쪽(하늘 섬·성)에 맞추고 카메라 이동의 5%만 따라 움직인다(먼 층 parallax). 아래쪽은 맵 가까운 층·지형이 가린다.
// 서버를 모르고 store를 바꾸지 않는다.
import type { MapContent } from "../../../content";
import type { FieldAssets } from "../../app/FieldScene";
import type { SceneId } from "../../app/SceneRouter";
import { AvatarView } from "../avatar/AvatarRig";
import type { AvatarLook } from "../avatar/AvatarParts";
import { loadRegionAndVisual, MapVisual } from "../field/MapVisual";
import { LayerGroup, mapZ, sortKey, ZKind } from "../Layers";
import type { Renderer } from "../Renderer";
import type { FrameInfo } from "../RenderLoop";
import { pushSprite, type ActorDrawContext } from "../actors/viewCommon";
import type { AtlasFrame } from "../Atlas";
import { NAME_TAG_STYLE } from "../text/BitmapText";

export const LOBBY_MAP_ID = 100000000;
const PEDESTAL_GAP = 120;
const FOLLOW_TAU_MS = 900;
const SELECTED_TAG = { ...NAME_TAG_STYLE, color: "#ffe14a" };
/** 로비 원경: 배경 층 순서(하늘 10·구름 12·산 14·언덕 16·가까운 층 18) 중 언덕과 가까운 층 사이 */
const PANORAMA_Z = sortKey(LayerGroup.BACKGROUND, 17);
const PANORAMA_PARALLAX = 0.05;

export interface LobbyCharacter { key: string; look: AvatarLook; name: string; selected: boolean }

interface Pedestal { key: string; view: AvatarView; name: string; selected: boolean; x: number; y: number; lookKey: string }

export class LobbyBackdrop {
  private readonly pedestals = new Map<string, Pedestal>();
  private target = { x: 0, y: 0 };
  private camera = { x: 0, y: 0 };
  private ground: { x: number; y: number };
  private view: SceneId = "title";
  private readonly scratch = { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: 0 };

  private constructor(private readonly renderer: Renderer, private readonly assets: FieldAssets, private readonly visual: MapVisual, private readonly map: MapContent) {
    // 받침대는 맵에서 가장 긴 수평 발판의 가운데에 놓는다.
    const longest = [...map.footholds].filter(f => Math.abs(f.y2 - f.y1) < 4).sort((a, b) => (b.x2 - b.x1) - (a.x2 - a.x1))[0] ?? map.footholds[0];
    this.ground = { x: Math.round((longest.x1 + longest.x2) / 2), y: Math.min(longest.y1, longest.y2) };
    renderer.camera.setBounds(visual.cameraBounds);
    this.setView("title", true);
  }

  static async create(renderer: Renderer, assets: FieldAssets, map: MapContent): Promise<LobbyBackdrop> {
    const sources = await loadRegionAndVisual(assets.meta, assets.index, map.mapId);
    const visual = await MapVisual.create({ renderer, loader: assets.loader, index: assets.index }, map, sources);
    return new LobbyBackdrop(renderer, assets, visual, map);
  }

  /** 필드에서 돌아왔다: 카메라 한계를 로비 맵으로 되돌리고 즉시 옮긴다. */
  activate(scene: SceneId): void {
    this.renderer.camera.setBounds(this.visual.cameraBounds);
    this.setView(scene, true);
  }

  /** 장면마다 카메라 목표 */
  setView(scene: SceneId, snap = false): void {
    this.view = scene;
    const bounds = this.visual.cameraBounds;
    const width = bounds.right - bounds.left;
    const { x, y } = this.ground;
    const at: Record<SceneId, { x: number; y: number }> = {
      title: { x: bounds.left + width * 0.5, y: y - 330 },
      login: { x: bounds.left + width * 0.42, y: y - 250 },
      world: { x: bounds.left + width * 0.3, y: y - 220 },
      channel: { x: bounds.left + width * 0.62, y: y - 220 },
      character: { x, y: y - 150 },
      create: { x: x + 180, y: y - 150 },
      loading: { x, y: y - 260 },
      field: { x, y },
      cashShop: { x, y }
    };
    this.target = at[scene];
    if (snap) this.camera = { ...this.target };
  }

  /** 캐릭터 선택·생성 장면의 아바타. 같은 key는 view를 다시 쓴다. */
  setCharacters(list: readonly LobbyCharacter[]): void {
    const seen = new Set<string>();
    const start = this.ground.x - ((list.length - 1) * PEDESTAL_GAP) / 2;
    list.forEach((character, index) => {
      seen.add(character.key);
      const lookKey = JSON.stringify(character.look);
      let pedestal = this.pedestals.get(character.key);
      if (!pedestal) {
        const view = new AvatarView(this.assets.avatar, this.assets.parts, this.assets.meta.index.items, { seed: index + 1, nowMs: performance.now() });
        view.setAction("idle", performance.now());
        pedestal = { key: character.key, view, name: character.name, selected: character.selected, x: 0, y: 0, lookKey: "" };
        this.pedestals.set(character.key, pedestal);
      }
      if (pedestal.lookKey !== lookKey) { pedestal.view.setLook(character.look); pedestal.lookKey = lookKey; }
      pedestal.name = character.name;
      pedestal.selected = character.selected;
      pedestal.x = Math.round(start + index * PEDESTAL_GAP);
      pedestal.y = this.ground.y;
    });
    for (const key of [...this.pedestals.keys()]) if (!seen.has(key)) this.pedestals.delete(key);
  }

  /** 논리 화면 좌표의 캐릭터 key(받침대 위 아바타 클릭) */
  pick(screenX: number, screenY: number): string | undefined {
    const world = this.renderer.camera.screenToWorld(screenX, screenY);
    for (const pedestal of this.pedestals.values()) {
      if (Math.abs(world.x - pedestal.x) <= 30 && world.y <= pedestal.y + 6 && world.y >= pedestal.y - 80) return pedestal.key;
    }
    return undefined;
  }

  frame(info: FrameInfo): void {
    const now = info.nowMs;
    const t = 1 - Math.exp(-info.dtMs / FOLLOW_TAU_MS);
    this.camera.x += (this.target.x - this.camera.x) * t;
    this.camera.y += (this.target.y - this.camera.y) * t;
    // 천천히 흔들리는 카메라로 parallax 배경이 움직인다.
    const drift = this.view === "character" || this.view === "create" ? 0 : 40;
    this.renderer.camera.lookAt(this.camera.x + Math.sin(now / 7000) * drift, this.camera.y + Math.sin(now / 9000) * drift * 0.25);
    this.visual.draw(now);
    const ctx: ActorDrawContext = { batch: this.renderer.sprites, rigs: this.renderer.rigs, text: this.renderer.text, nowMs: now, sprite: this.scratch };
    const panorama = this.assets.actorAssets.namedFrame("lobby/backdrop");
    if (panorama) {
      const cam = this.renderer.camera;
      const bounds = this.visual.cameraBounds;
      const scale = Math.max((cam.viewWidth * (1 + PANORAMA_PARALLAX * 2)) / panorama.width, cam.viewHeight / panorama.height);
      const pan = (cam.viewLeft + cam.viewWidth / 2 - (bounds.left + bounds.right) / 2) * PANORAMA_PARALLAX;
      pushSprite(ctx, panorama, cam.viewLeft - (panorama.width * scale - cam.viewWidth) / 2 - pan, cam.viewTop, PANORAMA_Z, { scaleX: scale, scaleY: scale });
    }
    const shadow = this.assets.actorAssets.namedFrame("fx/particle/soft");
    let index = 0;
    for (const pedestal of this.pedestals.values()) {
      if (shadow) pushSprite(ctx, shadow, pedestal.x, pedestal.y - 2, mapZ(7, ZKind.OBJECT, 0), { scaleX: 4.2, scaleY: 1.1, tint: pedestal.selected ? 0xffe27a : 0x203040, alpha: pedestal.selected ? 0.9 : 0.45 });
      pedestal.view.setFacing(-1);
      pedestal.view.draw(this.renderer, pedestal.x, pedestal.y, mapZ(7, ZKind.OTHER_PLAYER, index * 64), now, { alpha: pedestal.selected ? 1 : 0.8 });
      const tag = this.renderer.text.get(pedestal.name, pedestal.selected ? SELECTED_TAG : NAME_TAG_STYLE);
      if (tag) pushSprite(ctx, tag, pedestal.x, pedestal.y + 4, mapZ(7, ZKind.EFFECT, 0));
      index += 1;
    }
  }

  get mapId(): number { return this.map.mapId; }

  dispose(): void {
    this.visual.dispose();
    this.pedestals.clear();
  }
}
