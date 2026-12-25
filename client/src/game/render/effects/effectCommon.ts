// 전투 연출(CL12)이 함께 쓰는 그리기 도구다: 흰 1px frame(막대·사각형), frame 애니메이션 한 장 고르기, 정렬 키.
import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace } from "three";
import { frameFromRect, type AtlasFrame } from "../Atlas";
import { LayerGroup, mapZ, sortKey, ZKind } from "../Layers";

/** 맵 위 이펙트 층(맨 위 맵 layer의 이펙트 칸). 드롭·actor보다 위다. */
export const EFFECT_Z = mapZ(7, ZKind.EFFECT, 0);
/** 더하기 합성 이펙트(빛) */
export const EFFECT_GLOW_Z = mapZ(7, ZKind.EFFECT, 50_000);
/** 월드 UI 층: 이름표(0) 위의 HP 바·피해 숫자 */
export const HP_BAR_Z = sortKey(LayerGroup.WORLD_UI, 100);
export const DAMAGE_Z = sortKey(LayerGroup.WORLD_UI, 200);

let pixel: AtlasFrame | undefined;

/** 흰 1×1 frame. tint·scale로 막대·사각형을 그린다. pivot은 왼쪽 위다. */
export function whitePixel(): AtlasFrame {
  if (!pixel) {
    const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    pixel = frameFromRect(texture, 1, 1, { x: 0, y: 0, w: 1, h: 1 }, 1, [0, 0]);
  }
  return pixel;
}

/** 프레임 n장을 delay ms마다 넘기는 한 번 재생. 끝나면 undefined */
export function frameIndexAt(elapsedMs: number, count: number, delayMs: number): number | undefined {
  if (elapsedMs < 0) return 0;
  const index = Math.floor(elapsedMs / delayMs);
  return index < count ? index : undefined;
}

export const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
export const clamp01 = (value: number): number => value < 0 ? 0 : value > 1 ? 1 : value;

/** 문자열 seed 난수(같은 공격은 같은 흩어짐) */
export function seeded(key: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
