// 그리기 순서(정렬 키)와 sprite가 아닌 큰 mesh(CL08 지형 등)를 sprite 사이에 끼우는 층이다(CL06).
//
// 정렬 키 = layerGroup × 1e6 + 세부 z
//   layerGroup: 원경(0) < 맵 layer 0~7(1~8) < 전경(9) < 월드 UI(10: 이름표·HP 바·피해 숫자)
//   맵 layer 안의 세부 z: 지형 < 오브젝트 < NPC < 몹 < 타 플레이어 < 나 < 드롭 < 이펙트, 종류마다 100,000칸
// 키가 작은 것부터 그린다. 같은 키 안의 순서는 정하지 않으며 같은 atlas끼리 묶인다(SpriteBatch).
import type { Object3D, Scene } from "three";

export const LAYER_GROUP_SPAN = 1_000_000;
export const MAP_LAYER_COUNT = 8;

export const LayerGroup = {
  BACKGROUND: 0,
  /** 맵 layer n은 MAP_LAYER_BASE + n */
  MAP_LAYER_BASE: 1,
  FOREGROUND: 1 + MAP_LAYER_COUNT,
  /** 이름표·말풍선·HP 바·피해 숫자. 전경보다 위다(계획의 세 층에 더한 자체 결정). */
  WORLD_UI: 2 + MAP_LAYER_COUNT
} as const;

/** 맵 layer 안의 종류 순서 */
export const ZKind = {
  TERRAIN: 0,
  OBJECT: 1,
  NPC: 2,
  MOB: 3,
  OTHER_PLAYER: 4,
  ME: 5,
  DROP: 6,
  EFFECT: 7
} as const;
export type ZKindValue = (typeof ZKind)[keyof typeof ZKind];

/** 종류 하나가 쓰는 세부 z 폭. actor 순번 × rig.zSpan + slot z가 이 안에 들어가야 한다. */
export const Z_KIND_SPAN = 100_000;

export function mapLayerGroup(layer: number): number {
  if (!Number.isInteger(layer) || layer < 0 || layer >= MAP_LAYER_COUNT) throw new Error(`맵 layer는 0~${MAP_LAYER_COUNT - 1}이다: ${layer}`);
  return LayerGroup.MAP_LAYER_BASE + layer;
}

/** layerGroup과 세부 z(0 이상 1e6 미만)로 정렬 키를 만든다. */
export function sortKey(group: number, detail = 0): number {
  return group * LAYER_GROUP_SPAN + detail;
}

/** 맵 layer·종류·종류 안 순서(0 이상 Z_KIND_SPAN 미만)로 정렬 키를 만든다. */
export function mapZ(layer: number, kind: ZKindValue, sub = 0): number {
  return sortKey(mapLayerGroup(layer), kind * Z_KIND_SPAN + sub);
}

export interface LayerObject {
  object: Object3D;
  key: number;
}

/**
 * sprite가 아닌 Object3D(지형 mesh, 배경 판 등)를 정렬 키와 함께 scene에 둔다.
 * SpriteBatch.end()가 sprite 묶음과 이 객체들의 renderOrder를 키 순서로 다시 매긴다.
 * three.js는 불투명 객체를 투명 객체보다 먼저 그리므로 여기에 넣는 mesh의 material은 transparent=true여야 한다.
 * depthTest/depthWrite도 꺼야 sprite와 순서가 섞이지 않는다.
 */
export class Layers {
  private readonly entries: LayerObject[] = [];
  private dirty = false;

  constructor(private readonly scene: Scene) {}

  add(object: Object3D, key: number): () => void {
    const entry = { object, key };
    this.entries.push(entry);
    this.dirty = true;
    object.frustumCulled = false;
    this.scene.add(object);
    return () => {
      const index = this.entries.indexOf(entry);
      if (index < 0) return;
      this.entries.splice(index, 1);
      this.scene.remove(object);
    };
  }

  setKey(object: Object3D, key: number): void {
    const entry = this.entries.find(item => item.object === object);
    if (entry && entry.key !== key) {
      entry.key = key;
      this.dirty = true;
    }
  }

  /** 키 순서로 정렬된 보이는 객체 목록 */
  sorted(): readonly LayerObject[] {
    if (this.dirty) {
      this.entries.sort((a, b) => a.key - b.key);
      this.dirty = false;
    }
    return this.entries;
  }
}
