// 그림 경계로 frame 크기를 정한다. 템플릿 칸·발 기준점은 그대로 두고 그림이 넘치는 쪽만 여백을 늘린다.
import { Box3, Mesh, Object3D, Vector3 } from "three";
import { OUTLINE_WIDTH } from "./toon.ts";
import type { PartFrame, Pad } from "./templates.ts";
import type { Shot, ShotMeta } from "./types.ts";

export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }

/** 세계 좌표 경계(외곽선 굵기는 포함하지 않는다) */
export function boundsOf(objects: readonly Object3D[]): Bounds {
  const box = new Box3();
  const tmp = new Box3();
  for (const object of objects) {
    object.updateMatrixWorld(true);
    object.traverse(child => {
      if (!(child instanceof Mesh)) return;
      const geometry = child.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      tmp.copy(geometry.boundingBox!).applyMatrix4(child.matrixWorld);
      box.union(tmp);
    });
  }
  if (box.isEmpty()) return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  return { minX: box.min.x, maxX: box.max.x, minY: box.min.y, maxY: box.max.y };
}

const MARGIN = OUTLINE_WIDTH + 1;

/** 템플릿 부위 frame에 그림이 들어가도록 여백을 늘린 shot */
export function partShot(name: string, base: PartFrame, objects: Object3D[], meta: ShotMeta = {}): Shot {
  const b = boundsOf(objects);
  const [w, h] = base.size;
  const [ox, oy] = base.origin;
  const pad: Pad = [
    Math.max(0, Math.ceil(-b.minX + MARGIN - ox)),
    Math.max(0, Math.ceil(b.maxY + MARGIN - oy)),
    Math.max(0, Math.ceil(b.maxX + MARGIN - (w - ox))),
    Math.max(0, Math.ceil(-b.minY + MARGIN - (h - oy)))
  ];
  const attach = base.meta.attach!;
  return {
    name,
    size: [w + pad[0] + pad[2], h + pad[1] + pad[3]],
    origin: [ox + pad[0], oy + pad[1]],
    layers: () => objects,
    meta: { ...base.meta, ...meta, attach: { ...attach, pad: [attach.pad[0] + pad[0], attach.pad[1] + pad[1]] } }
  };
}

/**
 * 발 기준점 shot: origin.y가 frame 아래 끝이고 그림 아래 끝(외곽선 포함)이 그 선에 닿는다고 본다.
 * x는 그림 좌우 경계로 정한다.
 */
export function footShot(name: string, objects: Object3D[], meta: ShotMeta = {}): Shot {
  const b = boundsOf(objects);
  const left = Math.ceil(-b.minX + MARGIN);
  const right = Math.ceil(b.maxX + MARGIN);
  const top = Math.ceil(b.maxY + MARGIN);
  return { name, size: [left + right, top], origin: [left, top], layers: () => objects, meta };
}

/** 중심 기준 shot(아이콘·이펙트·입자). size는 고정이다. */
export function centerShot(name: string, size: [number, number], objects: Object3D[], meta: ShotMeta = {},
  origin: [number, number] = [size[0] / 2, size[1] / 2]): Shot {
  return { name, size, origin, layers: () => objects, meta };
}

/** 그림 경계에 맞춘 shot. origin은 (0,0) 세계점이고 anchor로 위치를 알린다. */
export function fitShot(name: string, objects: Object3D[], meta: ShotMeta = {}, margin = MARGIN): Shot {
  const b = boundsOf(objects);
  const left = Math.ceil(-b.minX + margin);
  const right = Math.ceil(b.maxX + margin);
  const top = Math.ceil(b.maxY + margin);
  const bottom = Math.ceil(-b.minY + margin);
  return { name, size: [Math.max(1, left + right), Math.max(1, top + bottom)], origin: [left, top], layers: () => objects, meta };
}

export const v3 = (x: number, y: number, z = 0) => new Vector3(x, y, z);
