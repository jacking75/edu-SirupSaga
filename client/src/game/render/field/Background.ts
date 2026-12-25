// 배경 parallax 층(CL08). 프레임마다 카메라 위치로 층 sprite를 계산해 SpriteBatch에 넣는다.
//
// 위치 규칙(mapVisualData.ts 형식 주석과 같다)
// - 기준 카메라: 맵 카메라 한계의 맨 아래(맵이 화면보다 낮으면 가운데). 이때 화면 아래 끝 세계 y = refBottom.
// - 층 아래 끝 세계 y = refBottom + y + (cy − refCy)·(1 − ry). 카메라가 d만큼 올라가면 층은 화면에서 d·ry만큼 내려간다.
// - 무늬 x 시작 = x + cx·(1 − rx) (+ scroll이면 vx·t). 세계 x 0에서 카메라가 있을 때 x에 놓인다.
// - fill: 화면 전체에 늘린다(하늘). htile/scroll: 가로 반복, vtile: 세로 반복, tile: 양방향 반복.
// - htile·scroll의 fillBelow(기본 켬): frame 아래 끝 1px 행을 늘려 층 아래를 화면 끝까지 채운다.
// 한 지역의 배경 층은 한 atlas에 있으므로 정렬 키만 층마다 다르고 draw call은 대개 하나다.
import type { AtlasFrame } from "../Atlas";
import type { Camera } from "../Camera";
import { LayerGroup, sortKey } from "../Layers";
import type { SpriteBatch, SpriteInstance } from "../SpriteBatch";
import type { BackgroundLayer, CameraRect } from "./mapVisualData";

export interface ResolvedLayer { def: BackgroundLayer; frame: AtlasFrame; stretched: AtlasFrame; bottomRow: AtlasFrame }

/**
 * 늘려 그리는 frame은 가장자리에서 atlas 투명 여백을 섞어 읽지 않게 UV를 반 texel 안으로 줄인다
 * (16px 하늘을 화면 폭으로 늘리면 좌우 끝이 반투명해지는 결함).
 */
function insetFrame(frame: AtlasFrame): AtlasFrame {
  const image = frame.texture.image as { width: number; height: number };
  const du = 0.5 / image.width;
  const dv = 0.5 / image.height;
  return { ...frame, u0: frame.u0 + du, u1: frame.u1 - du, v0: frame.v0 + dv, v1: frame.v1 - dv };
}

/** frame 아래 끝 1px 행만 읽는 frame(fillBelow용) */
function bottomRowFrame(frame: AtlasFrame): AtlasFrame {
  const image = frame.texture.image as { width: number; height: number };
  const du = 0.5 / image.width;
  return { ...frame, u0: frame.u0 + du, u1: frame.u1 - du, v0: frame.v1 - 1.5 / image.height, v1: frame.v1 - 0.5 / image.height, height: 1, origin: [0, 0] };
}

export class Background {
  private readonly layers: ResolvedLayer[];
  private readonly sprite: SpriteInstance;
  /** 전체 층을 가로로 흘리는 속도(px/s, 배 항해 CL21). 먼 층(rx가 큰 층)일수록 느리게 흐른다. */
  drift = 0;
  /** false면 모든 층을 화면에 고정하고(rx·ry 0) 흐름(scroll·drift)을 멈춘다(CL27 저사양·멀미 방지 옵션) */
  parallax = true;

  constructor(layers: readonly { def: BackgroundLayer; frame: AtlasFrame }[], private readonly limits: CameraRect) {
    this.layers = layers.map(layer => ({ ...layer, stretched: insetFrame(layer.frame), bottomRow: bottomRowFrame(layer.frame) }));
    this.sprite = { frame: layers[0]?.frame as AtlasFrame, x: 0, y: 0, z: 0, pivot: [0, 0] };
  }

  get layerCount(): number { return this.layers.length; }

  /** 기준 카메라 가운데 y(맵 카메라 한계 맨 아래) */
  referenceCenterY(viewHeight: number): number {
    const { top, bottom } = this.limits;
    return bottom - top <= viewHeight ? (top + bottom) / 2 : bottom - viewHeight / 2;
  }

  draw(batch: SpriteBatch, camera: Camera, nowMs: number): void {
    const W = camera.viewWidth;
    const H = camera.viewHeight;
    const left = camera.viewLeft;
    const top = camera.viewTop;
    const cx = left + W / 2;
    const cy = top + H / 2;
    const refCy = this.referenceCenterY(H);
    const refBottom = refCy + H / 2;
    const t = nowMs / 1000;
    const s = this.sprite;
    this.layers.forEach((layer, i) => {
      const { def, frame } = layer;
      const z = sortKey(def.front ? LayerGroup.FOREGROUND : LayerGroup.BACKGROUND, 10 + i * 2);
      s.alpha = def.alpha ?? 1;
      s.rotation = 0;
      s.flipX = false;
      s.pivot = [0, 0];
      if (def.type === "fill") {
        s.frame = layer.stretched; s.x = left; s.y = top; s.z = z; s.scaleX = W / frame.width; s.scaleY = H / frame.height;
        batch.push(s);
        return;
      }
      const rx = this.parallax ? def.rx ?? 0 : 0;
      const ry = this.parallax ? def.ry ?? 0 : 0;
      const scroll = this.parallax && def.type === "scroll";
      const drift = this.parallax ? this.drift : 0;
      const startX = (def.x ?? 0) + cx * (1 - rx) + (scroll ? (def.vx ?? 0) * t : 0) + drift * t * (1 - 0.7 * rx);
      const bottom = refBottom + (def.y ?? 0) + (cy - refCy) * (1 - ry) + (scroll ? (def.vy ?? 0) * t : 0);
      const layerTop = bottom - frame.height;
      const repeatX = def.type !== "vtile";
      const repeatY = def.type === "vtile" || def.type === "tile";
      const xs = repeatX ? tileStarts(startX, frame.width, left, left + W) : [startX];
      const ys = repeatY ? tileStarts(layerTop, frame.height, top, top + H) : [layerTop];
      s.scaleX = 1; s.scaleY = 1; s.z = z; s.frame = frame;
      for (const y of ys) {
        if (y > top + H || y + frame.height < top) continue;
        for (const x of xs) {
          if (x > left + W || x + frame.width < left) continue;
          s.x = x; s.y = y;
          batch.push(s);
        }
      }
      if (!repeatY && (def.fillBelow ?? true) && bottom < top + H) {
        s.frame = layer.bottomRow;
        s.scaleY = top + H - bottom + 1;
        for (const x of xs) {
          if (x > left + W || x + frame.width < left) continue;
          s.x = x; s.y = bottom - 0.5;
          batch.push(s);
        }
      }
    });
  }
}

/** [from, to] 화면을 덮는 반복 시작 위치 목록 */
function tileStarts(start: number, period: number, from: number, to: number): number[] {
  const first = start + Math.floor((from - start) / period) * period;
  const out: number[] = [];
  for (let x = first; x < to; x += period) out.push(x);
  return out;
}
