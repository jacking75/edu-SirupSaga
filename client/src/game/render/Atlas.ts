// 렌더러가 그리는 frame의 최소 계약과 frame 조회 캐시다(CL06).
// AssetLoader.ResolvedFrame·BitmapText 문자열·절차적 texture가 모두 이 형태를 만족한다.
import type { Texture } from "three";
import type { AssetLoader } from "../assets/AssetLoader";
import type { LoadedAtlas } from "../assets/AssetLoader";

/**
 * texture의 한 사각형과 발 기준점이다.
 * - UV는 flipY=false 기준이라 v0이 이미지 위쪽이다(CL04).
 * - width·height·origin은 세계 px(1x 자산 px)이다. 2x atlas도 세계 크기는 1x 값이다.
 * - texture는 premultiplied alpha여야 한다(AssetLoader·BitmapText가 보장한다).
 */
export interface AtlasFrame {
  texture: Texture;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  width: number;
  height: number;
  origin: readonly [number, number];
}

let nextTextureId = 1;
const textureIds = new WeakMap<Texture, number>();

/** 정렬·묶음용 texture 번호. 같은 texture는 항상 같은 번호다. */
export function textureId(texture: Texture): number {
  let id = textureIds.get(texture);
  if (id === undefined) {
    id = nextTextureId++;
    textureIds.set(texture, id);
  }
  return id;
}

/** texture px 사각형으로 frame을 만든다. scale은 texture px / 세계 px(2x atlas면 2)다. */
export function frameFromRect(
  texture: Texture, textureWidth: number, textureHeight: number,
  rect: { x: number; y: number; w: number; h: number }, scale: number, origin?: readonly [number, number]
): AtlasFrame {
  const width = rect.w / scale;
  const height = rect.h / scale;
  return {
    texture,
    u0: rect.x / textureWidth, v0: rect.y / textureHeight,
    u1: (rect.x + rect.w) / textureWidth, v1: (rect.y + rect.h) / textureHeight,
    width, height, origin: origin ?? [width / 2, height]
  };
}

/**
 * AssetLoader.resolveFrame 결과를 (atlas, frame) 이름으로 캐시한다. 매 프레임 수천 번 조회해도 객체를 만들지 않는다.
 * atlas가 해제 후 다시 읽히면(LoadedAtlas가 바뀌면) 캐시를 버린다.
 *
 * 읽히지 않은 atlas를 조회하면 그 atlas 하나만 담은 묶음(`lazy:<atlas>`)으로 읽기를 시작하고 이번에는 undefined를 돌려준다(CL26·CL27).
 * 전 지역 그림을 모두 미리 읽지 않고, 맵 묶음에 없던 actor(이벤트 몹·소환수)·다른 사람의 장비·아이콘을 처음 그릴 때 읽는다.
 * lazy 묶음은 놓지 않는다. 같은 atlas는 다시 요청하지 않고, 읽기에 실패하면 경고만 남긴다(호출자는 대체 그림이나 빈칸으로 그린다).
 */
export class FrameCache {
  private readonly atlases = new Map<string, { loaded: LoadedAtlas; frames: Map<string, AtlasFrame | null> }>();
  private readonly requested = new Set<string>();

  constructor(private readonly loader: AssetLoader) {}

  get(atlas: string, frame: string): AtlasFrame | undefined {
    const loaded = this.loader.getAtlas(atlas);
    if (!loaded) {
      this.request(atlas);
      return undefined;
    }
    let entry = this.atlases.get(atlas);
    if (!entry || entry.loaded !== loaded) {
      entry = { loaded, frames: new Map() };
      this.atlases.set(atlas, entry);
    }
    let resolved = entry.frames.get(frame);
    if (resolved === undefined) {
      resolved = this.loader.resolveFrame(atlas, frame) ?? null;
      entry.frames.set(frame, resolved);
    }
    return resolved ?? undefined;
  }

  private request(atlas: string): void {
    if (this.requested.has(atlas) || !this.loader.knows(atlas)) return;
    this.requested.add(atlas);
    this.loader.acquire(`lazy:${atlas}`, [atlas]).catch((error: unknown) => console.warn(`[atlas] ${atlas}를 읽지 못했다`, error));
  }

  /** 읽힌 atlas의 frame 이름 목록 */
  frameNames(atlas: string): string[] {
    return Object.keys(this.loader.getAtlas(atlas)?.definition.frames ?? {});
  }
}
