// DOM 창 안의 아바타 미리보기(CL17 장비 창·캐릭터 정보, CL20 메신저). 필드와 같은 cutout 리그(CL09)를 서 있는 자세로 계산해
// 기록용 batch로 받은 sprite를 2D canvas에 그린다. WebGL을 새로 만들지 않고 이미 읽힌 atlas page(ImageBitmap)를 그대로 쓴다.
// 부위 atlas가 아직 없으면(로비 등) 빈 칸이다. 판정과 무관한 표시 전용이다.
import { useEffect, useRef } from "preact/hooks";
import type { FieldAssets } from "../../app/FieldScene";
import { AvatarView } from "../../render/avatar/AvatarRig";
import type { AvatarLook } from "../../render/avatar/AvatarParts";
import { RigRenderer } from "../../render/Rig";
import type { SpriteBatch, SpriteInstance } from "../../render/SpriteBatch";

interface Recorded { image: CanvasImageSource & { width: number; height: number }; u0: number; v0: number; u1: number; v1: number; width: number; height: number; pivot: readonly [number, number]; m: number[]; x: number; y: number; z: number; flip: number }

/** 아바타를 서 있는 자세로 계산해 그릴 sprite 목록(발 = 0,0 기준 세계 px) */
export function recordAvatar(assets: FieldAssets, look: AvatarLook, action = "stand"): Recorded[] {
  const view = new AvatarView(assets.avatar, assets.parts, assets.meta.index.items, { seed: 1, nowMs: 0 });
  view.setLook(look);
  view.setAction(action, 0);
  view.setFacing(-1);
  const out: Recorded[] = [];
  const batch = {
    push(s: SpriteInstance & { matrix?: Float64Array }) {
      const image = s.frame.texture.image as Recorded["image"] | undefined;
      if (!image) return;
      const sx = s.scaleX ?? 1, sy = s.scaleY ?? 1, r = s.rotation ?? 0;
      const m = s.matrix ? [s.matrix[0], s.matrix[1], s.matrix[2], s.matrix[3]] : [Math.cos(r) * sx, Math.sin(r) * sx, -Math.sin(r) * sy, Math.cos(r) * sy];
      out.push({ image, u0: s.frame.u0, v0: s.frame.v0, u1: s.frame.u1, v1: s.frame.v1, width: s.frame.width, height: s.frame.height,
        pivot: s.pivot ?? s.frame.origin, m, x: s.x, y: s.y, z: s.z, flip: s.flipX ? -1 : 1 });
    }
  } as unknown as SpriteBatch;
  view.drawWith(batch, new RigRenderer(), 0, 0, 0, 0);
  return out.sort((a, b) => a.z - b.z);
}

/** 기록한 sprite를 canvas에 그린다. 발(0,0)을 (footX, footY)에, 세계 1px = scale canvas px로 놓는다. */
export function paintRecorded(ctx: CanvasRenderingContext2D, sprites: readonly Recorded[], footX: number, footY: number, scale: number): void {
  ctx.imageSmoothingEnabled = true;
  for (const s of sprites) {
    const [a, b, c, d] = s.m;
    // SpriteBatch 정점 변형과 같다: (점 − pivot) → x 반전 → 행렬 → (x, y)
    ctx.setTransform(a * s.flip * scale, b * s.flip * scale, c * scale, d * scale, footX + s.x * scale, footY + s.y * scale);
    const iw = s.image.width, ih = s.image.height;
    ctx.drawImage(s.image, s.u0 * iw, s.v0 * ih, (s.u1 - s.u0) * iw, (s.v1 - s.v0) * ih, -s.pivot[0], -s.pivot[1], s.width, s.height);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function AvatarPortrait({ assets, look, width, height, scale = 2 }: { assets: FieldAssets | undefined; look: AvatarLook | undefined; width: number; height: number; scale?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key = look ? JSON.stringify(look) : "";
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.current!.width = width * ratio;
    canvas.current!.height = height * ratio;
    ctx.clearRect(0, 0, width * ratio, height * ratio);
    if (!assets || !look) return;
    const sprites = recordAvatar(assets, look);
    paintRecorded(ctx, sprites, (width / 2) * ratio, (height - 10) * ratio, scale * ratio);
  }, [assets, key, width, height, scale]);
  return <canvas ref={canvas} class="avatar-portrait" style={{ width: `${width}px`, height: `${height}px` }} aria-hidden="true" />;
}
