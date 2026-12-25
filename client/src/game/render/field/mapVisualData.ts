// map visual 형식(CL08, 계획 6.1·CL08)과 지역 기본 세트 병합·자동 장식 배치다. three.js·DOM을 쓰지 않는 순수 계산이다.
//
// 파일
//   assets-src/maps/regions/<region>.json → public/assets/maps/region-<region>.<hash6>.json, index `regions[region].visual`
//   assets-src/maps/visual/<mapId>.json   → public/assets/maps/<mapId>.<hash6>.json,         index `maps[mapId].visual`
//   (tools/assets/lib/mapVisuals.mjs가 검사·복사하고 build-visual-index.mjs가 index·manifest에 등록한다)
//
// 형식(지역 파일과 맵 파일이 같은 형식이다. 맵 파일에 없는 절은 지역 기본값을 쓴다)
// {
//   "mapId": 100010000,                     // 맵 파일만
//   "region": "forest",                     // 기본 세트 이름. 없으면 forest
//   "bgm": "bgm/field-forest-1",            // CL24가 쓴다. 지금은 전달만 한다
//   "areaName": "숲 마을",                  // 미니맵 첫 줄(지역 이름). 없으면 지역 파일 값
//   "minimapName": "숲 마을 근교 사냥터",    // 미니맵 둘째 줄. 없으면 content 맵 이름
//   "camera": { "left", "right", "top", "bottom" },   // 없으면 content bounds
//   "terrain": { "material": "terrain/forest", "thickness": 90, "underside": true, "roots": [...], "rootSpacing": [70,130],
//                "plankMaxWidth": 140, "cap": { "top", "bottom", "align" }, "ladderTop": 14, "ropeBottomGap": 8 },
//   "backgrounds": [ { "sprite": "bg/forest/sky", "type": "fill" },
//                    { "sprite": "bg/forest/hills", "type": "htile", "rx": 0.35, "ry": 0.15, "y": -110 },
//                    { "sprite": "bg/forest/clouds", "type": "scroll", "rx": 0.08, "ry": 0.05, "y": -420, "vx": -6 } ],
//   "objects": [ { "sprite": "obj/forest/tree-large", "x": -900, "y": 300, "layer": 0, "front": false, "sway": 0.3, "flipX": false } ],
//   "front":   [ { "sprite": "obj/forest/grass-tuft", "x": 120, "y": 300 } ],   // 캐릭터 앞(전경) 장식
//   "decor": { "spacing": [70, 160], "clearance": 36, "items": [ { "sprite": "...", "weight": 3, "front": false, "sway": 0.2, "on": ["ground"], "minWidth": 200 } ] } | false | "region",
//   "portal": { "frames": ["fx/portal/0", ...], "delay": 100, "blend": "additive" }
// }
// - 배경 `type`: fill(화면에 고정해 늘림), htile/vtile/tile(가로·세로·양방향 반복), scroll(htile + 초당 vx·vy 이동).
//   rx/ry는 카메라 이동 대비 이동 비율(0 = 화면 고정, 1 = 세계 고정)이다.
//   x는 세계 x 0 기준 무늬 시작, y는 "카메라가 맨 아래에 있을 때 화면 아래 끝" 기준으로 층 아래 끝이 놓이는 높이(위가 음수)다.
//   htile 층은 아래 끝 1px 행을 화면 아래까지 늘려(fillBelow, 기본 켬) 층 아래가 비지 않게 한다.
// - objects의 y는 발판 선(그림 발 기준점)이다. layer는 맵 layer 0~7이고 front면 전경 층에 그린다. sway는 흔들림 세기(0~1)다.
// - decor: objects가 없는 맵(지역 기본 세트로 자동 구성하는 맵)은 체인 윗면을 따라 seed 난수로 장식을 흩뿌린다.
//   포탈·사다리·spawn 주변 clearance 안에는 놓지 않는다. 맵 파일이 objects를 적으면 decor를 명시해야만 섞는다("region"이면 지역 규칙).
import type { TerrainChain, TerrainStyle } from "./terrainLayout.ts";
import { chainYAt, DEFAULT_TERRAIN_STYLE, seededRandom } from "./terrainLayout.ts";

export type BackgroundType = "fill" | "htile" | "vtile" | "tile" | "scroll";

export interface BackgroundLayer {
  sprite: string;
  type: BackgroundType;
  rx?: number;
  ry?: number;
  x?: number;
  y?: number;
  /** scroll 속도(px/s) */
  vx?: number;
  vy?: number;
  alpha?: number;
  /** htile: 아래 끝 행을 화면 아래까지 늘린다(기본 true) */
  fillBelow?: boolean;
  /** 전경(캐릭터 앞)에 그린다 */
  front?: boolean;
}

export interface MapObject {
  sprite: string;
  x: number;
  y: number;
  layer?: number;
  front?: boolean;
  sway?: number;
  flipX?: boolean;
  scale?: number;
}

export interface DecorItem {
  sprite: string;
  weight: number;
  front?: boolean;
  sway?: number;
  /** 놓을 수 있는 체인 종류(기본 ground·island) */
  on?: ("ground" | "island" | "plank")[];
  /** 이보다 좁은 체인에는 놓지 않는다 */
  minWidth?: number;
}

export interface DecorRules {
  spacing: [number, number];
  clearance: number;
  items: DecorItem[];
}

export interface PortalStyle {
  frames: string[];
  delay: number;
  blend: "normal" | "additive";
}

export interface CameraRect { left: number; right: number; top: number; bottom: number }

export interface MapVisualSource {
  mapId?: number;
  region?: string;
  bgm?: string;
  areaName?: string;
  minimapName?: string;
  camera?: CameraRect;
  terrain?: Partial<TerrainStyle>;
  backgrounds?: BackgroundLayer[];
  objects?: MapObject[];
  front?: MapObject[];
  /** "region"이면 지역 세트의 decor 규칙을 쓴다 */
  decor?: DecorRules | false | "region";
  portal?: PortalStyle;
}

export interface ResolvedMapVisual {
  mapId: number;
  region: string;
  /** 맵 visual 파일이 있었는지(없으면 지역 기본 세트로 자동 구성) */
  authored: boolean;
  bgm?: string;
  areaName: string;
  minimapName: string;
  camera: CameraRect;
  terrain: TerrainStyle;
  backgrounds: BackgroundLayer[];
  objects: MapObject[];
  front: MapObject[];
  decor: DecorRules | false;
  portal?: PortalStyle;
}

export const DEFAULT_REGION = "forest";

export interface MapBasics {
  mapId: number;
  name: string;
  bounds: { x: number; y: number; width: number; height: number };
}

/** 지역 기본 세트와 맵 파일(없을 수 있음)을 합친다. */
export function resolveMapVisual(map: MapBasics, region: MapVisualSource, visual?: MapVisualSource): ResolvedMapVisual {
  const authored = visual !== undefined;
  const v = visual ?? {};
  const b = map.bounds;
  return {
    mapId: map.mapId,
    region: v.region ?? region.region ?? DEFAULT_REGION,
    authored,
    bgm: v.bgm ?? region.bgm,
    areaName: v.areaName ?? region.areaName ?? "",
    minimapName: v.minimapName ?? map.name,
    camera: v.camera ?? { left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height },
    terrain: {
      ...DEFAULT_TERRAIN_STYLE, ...region.terrain, ...v.terrain,
      cap: { ...DEFAULT_TERRAIN_STYLE.cap, ...region.terrain?.cap, ...v.terrain?.cap }
    },
    backgrounds: v.backgrounds ?? region.backgrounds ?? [],
    objects: v.objects ?? [],
    front: v.front ?? [],
    decor: v.decor === "region" ? (region.decor === "region" ? false : region.decor ?? false)
      : v.decor !== undefined ? v.decor : authored && v.objects ? false : region.decor === "region" ? false : region.decor ?? false,
    portal: v.portal ?? region.portal
  };
}

/** 지형에 쓰는 모든 set 이름 */
export function terrainSetName(style: TerrainStyle, piece: string): string {
  return `${style.material}/${piece}`;
}

/**
 * 체인 윗면을 따라 장식을 놓는다. 같은 맵·같은 지형이면 같은 결과다(seed = mapId).
 * avoid는 포탈·사다리·spawn x 좌표와 그 y다. 같은 체인 높이 근처(±40px)만 피한다.
 * sizeOf가 있으면 그림 사각형이 다른 체인의 몸통(발판 선 − 10 ~ 몸통 아래 끝)에 걸치는 장식은 놓지 않는다
 * (아래 섬의 나무가 위 섬 몸통 앞을 뚫고 올라가 보이는 결함).
 */
export function scatterDecor(
  chains: readonly TerrainChain[], rules: DecorRules, seed: number, avoid: readonly { x: number; y: number }[],
  sizeOf?: (sprite: string) => { width: number; height: number; origin: readonly [number, number] } | undefined
): { objects: MapObject[]; front: MapObject[] } {
  const overlapsOther = (chain: TerrainChain, sprite: string, x: number, y: number): boolean => {
    const size = sizeOf?.(sprite);
    if (!size) return false;
    const left = x - size.origin[0];
    const top = y - size.origin[1];
    for (const other of chains) {
      if (other === chain) continue;
      for (const px of [left, left + size.width / 2, left + size.width]) {
        const oy = chainYAt(other.points, px);
        if (oy === undefined) continue;
        const bodyBottom = other.kind === "ground" ? other.bottom : oy + Math.max(other.thickness, 20);
        for (const py of [top, top + size.height / 2]) if (py >= oy - 10 && py <= bodyBottom) return true;
      }
    }
    return false;
  };
  const random = seededRandom(seed * 2654435761);
  const objects: MapObject[] = [];
  const front: MapObject[] = [];
  const totalWeight = (items: DecorItem[]) => items.reduce((sum, item) => sum + item.weight, 0);
  for (const chain of chains) {
    const pts = chain.points;
    const x0 = pts[0].x;
    const xn = pts[pts.length - 1].x;
    const width = xn - x0;
    const items = rules.items.filter(item => (item.on ?? ["ground", "island"]).includes(chain.kind) && width >= (item.minWidth ?? 0));
    if (items.length === 0) continue;
    const sum = totalWeight(items);
    let x = x0 + 20 + random() * rules.spacing[0] * 0.5;
    while (x < xn - 20) {
      const y = chainYAt(pts, x)!;
      const blocked = avoid.some(a => Math.abs(a.x - x) < rules.clearance && Math.abs(a.y - y) < 40);
      let pick = random() * sum;
      const item = items.find(candidate => (pick -= candidate.weight) < 0) ?? items[items.length - 1];
      const flipX = random() < 0.5;
      if (!blocked && !overlapsOther(chain, item.sprite, x, y)) {
        const object: MapObject = { sprite: item.sprite, x: Math.round(x), y: Math.round(y) + 2, flipX, sway: item.sway };
        (item.front ? front : objects).push(object);
      }
      x += rules.spacing[0] + random() * (rules.spacing[1] - rules.spacing[0]);
    }
  }
  return { objects, front };
}

/** 이 visual이 쓰는 set 이름(지형 제외): 배경·오브젝트·포탈 frame */
export function visualSetNames(visual: ResolvedMapVisual, objects: readonly MapObject[], front: readonly MapObject[]): string[] {
  const names = new Set<string>();
  for (const layer of visual.backgrounds) names.add(layer.sprite);
  for (const object of [...objects, ...front]) names.add(object.sprite);
  for (const frame of visual.portal?.frames ?? []) names.add(frame);
  if (visual.decor) for (const item of visual.decor.items) names.add(item.sprite);
  return [...names];
}
