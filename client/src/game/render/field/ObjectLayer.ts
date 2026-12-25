// 장식 오브젝트(CL08). 나무·덤불·꽃·바위·표지판·집 등 판정 없는 그림을 발 기준점(origin)에 놓는다.
//
// - 맵 layer 0~7의 ZKind.OBJECT 키(지형 뒤, actor 앞)에 그리고, front 오브젝트는 전경(FOREGROUND) 키에 그려 캐릭터를 가린다.
// - sway: 리그 없이 2×2 기울임 행렬로 흔든다. 발(origin)은 고정되고 위쪽일수록 많이 움직인다.
//   x' = x + c·y(y는 발 기준 위가 음수), c = sway × 0.05 × sin(1.7t + 위상). 위상은 x 좌표로 정해 같은 줄이 함께 흔들리지 않는다.
// - 화면 밖 오브젝트는 넣지 않는다. 한 지역 오브젝트는 한 atlas라 키(layer·front)마다 draw call 하나다.
import type { AtlasFrame } from "../Atlas";
import type { Camera } from "../Camera";
import { LayerGroup, mapZ, sortKey, ZKind } from "../Layers";
import type { SpriteBatch, SpriteInstance } from "../SpriteBatch";
import type { MapObject } from "./mapVisualData";

export interface PlacedObject { def: MapObject; frame: AtlasFrame; z: number; phase: number }

export class ObjectLayer {
  private readonly objects: PlacedObject[];
  private readonly sprite: SpriteInstance = { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: 0 };
  private readonly matrix: [number, number, number, number] = [1, 0, 0, 1];

  /** objects는 맵 layer, front는 전경. frame을 못 찾은 항목은 missing으로 센다. */
  constructor(objects: readonly MapObject[], front: readonly MapObject[], frameOf: (sprite: string) => AtlasFrame | undefined) {
    const placed: PlacedObject[] = [];
    let missing = 0;
    const add = (def: MapObject, isFront: boolean) => {
      const frame = frameOf(def.sprite);
      if (!frame) { missing += 1; return; }
      const layer = Math.max(0, Math.min(7, def.layer ?? 0));
      const z = isFront || def.front ? sortKey(LayerGroup.FOREGROUND, 100) : mapZ(layer, ZKind.OBJECT);
      placed.push({ def, frame, z, phase: (def.x * 0.013) % (Math.PI * 2) });
    };
    for (const def of objects) add(def, false);
    for (const def of front) add(def, true);
    // 키 순서로 넣어 SpriteBatch 정렬을 건너뛰게 한다.
    this.objects = placed.sort((a, b) => a.z - b.z);
    this.missing = missing;
  }

  readonly missing: number;
  get count(): number { return this.objects.length; }

  draw(batch: SpriteBatch, camera: Camera, nowMs: number): number {
    const left = camera.viewLeft - 16;
    const right = camera.viewLeft + camera.viewWidth + 16;
    const top = camera.viewTop - 16;
    const bottom = camera.viewTop + camera.viewHeight + 16;
    const t = nowMs / 1000;
    const s = this.sprite;
    let drawn = 0;
    for (const object of this.objects) {
      const { def, frame } = object;
      const scale = def.scale ?? 1;
      const x0 = def.x - frame.origin[0] * scale;
      const y0 = def.y - frame.origin[1] * scale;
      if (x0 > right || x0 + frame.width * scale < left || y0 > bottom || y0 + frame.height * scale < top) continue;
      s.frame = frame;
      s.x = def.x;
      s.y = def.y;
      s.z = object.z;
      s.flipX = def.flipX ?? false;
      if (def.sway) {
        const c = def.sway * 0.05 * Math.sin(t * 1.7 + object.phase);
        this.matrix[0] = scale; this.matrix[1] = 0; this.matrix[2] = c * scale; this.matrix[3] = scale;
        s.matrix = this.matrix;
      } else {
        s.matrix = undefined;
        s.scaleX = scale;
        s.scaleY = scale;
      }
      batch.push(s);
      drawn += 1;
    }
    return drawn;
  }
}
