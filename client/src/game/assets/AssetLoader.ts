// atlas frame JSON과 page PNG를 읽어 three.js texture로 만들고, 묶음 단위 참조 횟수와 LRU 상한으로 해제한다(CL04).
//
// - 디코드: fetch → createImageBitmap(blob, { premultiplyAlpha: "premultiply" }) → THREE.Texture.
//   ImageBitmap은 업로드 때 UNPACK_FLIP_Y·UNPACK_PREMULTIPLY_ALPHA가 적용되지 않으므로 decode 단계에서 premultiply하고
//   texture.flipY = false로 둔다. 그래서 frame UV의 v는 이미지 위쪽이 0이다.
//   이 texture를 그리는 material은 `premultipliedAlpha: true`로 만들어야 가장자리에 검은 테두리가 생기지 않는다(CL06).
// - 필터: LinearFilter, mipmap 없음(4.4절).
// - 배율: 생성할 때 1x 또는 2x를 고른다. 배율 k와 devicePixelRatio의 곱이 1.25를 넘으면 2x다(chooseAtlasScale).
// - 해제: acquire(bundleId, atlases)/release(bundleId)로 atlas 참조 수를 센다. 참조가 0이 된 atlas는 바로 버리지 않고
//   idle 목록에 두었다가, 추정 texture 메모리(가로×세로×4)가 상한(기본 384MB)을 넘을 때 오래 쉰 것부터 dispose한다.
// - 파일명에 내용 hash가 있으므로 HTTP 캐시는 서버에서 immutable로 둔다. 여기서는 기본 fetch 캐시를 쓴다.
// DOM UI·features/** controller를 import하지 않는다.
import { LinearFilter, SRGBColorSpace, Texture } from "three";
import type { AssetMeta, AssetStatus, AtlasDefinition, FetchLike, VisualSet } from "./AssetManifest";
import { resolveAssetUrl } from "./AssetManifest";

export type AtlasScale = 1 | 2;

/** k·devicePixelRatio가 이 값을 넘으면 2x atlas를 쓴다(4.4절, CL06). */
export const HIGH_DPI_THRESHOLD = 1.25;
/** 해제된 atlas를 남겨 둘 texture 메모리 추정 상한 */
export const DEFAULT_TEXTURE_BUDGET_BYTES = 384 * 1024 * 1024;

export function chooseAtlasScale(k: number, devicePixelRatio: number): AtlasScale {
  return k * devicePixelRatio > HIGH_DPI_THRESHOLD ? 2 : 1;
}

export type ImageDecoder = (blob: Blob) => Promise<ImageBitmap>;

export const decodePremultiplied: ImageDecoder = blob =>
  createImageBitmap(blob, { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" });

export interface AssetLoaderOptions {
  meta: AssetMeta;
  scale: AtlasScale;
  budgetBytes?: number;
  fetch?: FetchLike;
  decode?: ImageDecoder;
}

export interface LoadedAtlas {
  name: string;
  scale: AtlasScale;
  definition: AtlasDefinition;
  /** page 번호 순서의 texture */
  textures: readonly Texture[];
  /** 추정 GPU 메모리(가로×세로×4 합) */
  bytes: number;
}

export interface ResolvedFrame {
  atlas: string;
  frame: string;
  texture: Texture;
  scale: AtlasScale;
  /** texture px 단위 사각형(선택한 배율 page 기준) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** UV. flipY=false이므로 v0이 이미지 위쪽이다. */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** 세계 좌표 크기(1x px). 세계 1px = 1x 자산 1px이다. */
  width: number;
  height: number;
  /** 발 기준점(1x px, frame 왼쪽 위 기준) */
  origin: readonly [number, number];
  status: AssetStatus;
  provenance: string;
}

export interface AssetLoaderStats {
  scale: AtlasScale;
  budgetBytes: number;
  loadedBytes: number;
  inUseBytes: number;
  idleBytes: number;
  loadedAtlases: number;
  idleAtlases: number;
  bundles: number;
  disposedAtlases: number;
}

interface AtlasRecord {
  name: string;
  refs: number;
  idleSince: number;
  promise: Promise<LoadedAtlas>;
  loaded?: LoadedAtlas;
}

interface BundleRecord {
  atlases: readonly string[];
  count: number;
  promise: Promise<void>;
}

export class AssetLoader {
  readonly scale: AtlasScale;
  readonly budgetBytes: number;
  private readonly meta: AssetMeta;
  private readonly fetchImpl: FetchLike;
  private readonly decode: ImageDecoder;
  private readonly atlases = new Map<string, AtlasRecord>();
  private readonly bundles = new Map<string, BundleRecord>();
  private releaseClock = 0;
  private disposedAtlases = 0;

  constructor(options: AssetLoaderOptions) {
    this.meta = options.meta;
    this.scale = options.scale;
    this.budgetBytes = options.budgetBytes ?? DEFAULT_TEXTURE_BUDGET_BYTES;
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.decode = options.decode ?? decodePremultiplied;
  }

  /**
   * 묶음(예: 맵 하나)에 필요한 atlas를 읽는다. 같은 bundleId를 다시 acquire하면 참조 수만 늘리며 atlas 목록이 같아야 한다.
   * 읽기에 실패하면 이 묶음의 참조를 되돌리고 reject한다. 이때 release는 부르지 않아도 된다.
   */
  acquire(bundleId: string, atlases: readonly string[]): Promise<void> {
    const existing = this.bundles.get(bundleId);
    if (existing) {
      if (!sameMembers(existing.atlases, atlases)) throw new Error(`묶음 '${bundleId}'를 다른 atlas 목록으로 다시 acquire했다`);
      existing.count += 1;
      return existing.promise;
    }
    const members = [...new Set(atlases)];
    for (const name of members) this.retain(name);
    const promise = Promise.all(members.map(name => this.atlases.get(name)!.promise)).then(
      () => undefined,
      (error: unknown) => {
        if (this.bundles.get(bundleId)?.promise === promise) {
          this.bundles.delete(bundleId);
          for (const name of members) this.unretain(name);
          this.enforceBudget();
        }
        throw error;
      }
    );
    this.bundles.set(bundleId, { atlases: members, count: 1, promise });
    return promise;
  }

  /** acquire 한 번에 release 한 번이다. 모르는 bundleId는 무시한다. */
  release(bundleId: string): void {
    const bundle = this.bundles.get(bundleId);
    if (!bundle) return;
    bundle.count -= 1;
    if (bundle.count > 0) return;
    this.bundles.delete(bundleId);
    for (const name of bundle.atlases) this.unretain(name);
    this.enforceBudget();
  }

  /** visual index에 등록된 atlas 이름인지 */
  knows(name: string): boolean {
    return this.meta.index.atlases[name] !== undefined;
  }

  getAtlas(name: string): LoadedAtlas | undefined {
    return this.atlases.get(name)?.loaded;
  }

  /** 읽힌 atlas의 frame을 그릴 수 있는 형태로 돌려준다. 아직 읽히지 않았거나 없는 frame이면 undefined다. */
  resolveFrame(atlasName: string, frameName: string): ResolvedFrame | undefined {
    const atlas = this.getAtlas(atlasName);
    const frame = atlas?.definition.frames[frameName];
    const texture = frame ? atlas?.textures[frame.page] : undefined;
    if (!atlas || !frame || !texture) return undefined;
    const page = atlas.definition.pages[frame.page][this.scale === 2 ? "2x" : "1x"];
    const s = this.scale;
    const x = frame.x * s;
    const y = frame.y * s;
    const w = frame.w * s;
    const h = frame.h * s;
    return {
      atlas: atlasName, frame: frameName, texture, scale: s, x, y, w, h,
      u0: x / page.width, v0: y / page.height, u1: (x + w) / page.width, v1: (y + h) / page.height,
      width: frame.w, height: frame.h, origin: frame.origin, status: frame.status, provenance: frame.provenance
    };
  }

  /** VisualIndex가 돌려준 set의 기본 frame */
  resolveSet(set: VisualSet): ResolvedFrame | undefined {
    return this.resolveFrame(set.atlas, set.frame);
  }

  stats(): AssetLoaderStats {
    let loadedBytes = 0;
    let inUseBytes = 0;
    let loadedAtlases = 0;
    let idleAtlases = 0;
    for (const record of this.atlases.values()) {
      if (!record.loaded) continue;
      loadedAtlases += 1;
      loadedBytes += record.loaded.bytes;
      if (record.refs > 0) inUseBytes += record.loaded.bytes;
      else idleAtlases += 1;
    }
    return {
      scale: this.scale, budgetBytes: this.budgetBytes, loadedBytes, inUseBytes, idleBytes: loadedBytes - inUseBytes,
      loadedAtlases, idleAtlases, bundles: this.bundles.size, disposedAtlases: this.disposedAtlases
    };
  }

  /** 모든 texture를 해제한다. 이후 이 loader는 쓰지 않는다. */
  dispose(): void {
    for (const record of this.atlases.values()) if (record.loaded) disposeAtlas(record.loaded);
    this.atlases.clear();
    this.bundles.clear();
  }

  private retain(name: string): void {
    let record = this.atlases.get(name);
    if (!record) {
      const created: AtlasRecord = { name, refs: 0, idleSince: 0, promise: Promise.resolve(undefined as never) };
      created.promise = this.load(name).then(
        loaded => {
          if (this.atlases.get(name) !== created) {
            // 읽는 동안 dispose()되었다.
            disposeAtlas(loaded);
            return loaded;
          }
          created.loaded = loaded;
          if (created.refs === 0) this.enforceBudget();
          return loaded;
        },
        (error: unknown) => {
          if (this.atlases.get(name) === created) this.atlases.delete(name);
          throw error;
        }
      );
      // 실패는 acquire가 받은 promise로 전달한다. 여기서 잡지 않으면 unhandled rejection이 두 번 보고된다.
      created.promise.catch(() => undefined);
      this.atlases.set(name, created);
      record = created;
    }
    record.refs += 1;
  }

  private unretain(name: string): void {
    const record = this.atlases.get(name);
    if (!record || record.refs === 0) return;
    record.refs -= 1;
    if (record.refs === 0) {
      this.releaseClock += 1;
      record.idleSince = this.releaseClock;
    }
  }

  private enforceBudget(): void {
    let total = 0;
    for (const record of this.atlases.values()) total += record.loaded?.bytes ?? 0;
    if (total <= this.budgetBytes) return;
    const idle = [...this.atlases.values()]
      .filter(record => record.refs === 0 && record.loaded)
      .sort((a, b) => a.idleSince - b.idleSince);
    for (const record of idle) {
      if (total <= this.budgetBytes) break;
      total -= record.loaded!.bytes;
      disposeAtlas(record.loaded!);
      this.atlases.delete(record.name);
      this.disposedAtlases += 1;
    }
  }

  private requireListed(path: string): string {
    if (!this.meta.manifest.files[path]) throw new Error(`asset manifest에 없는 파일이다: ${path}`);
    return resolveAssetUrl(this.meta.baseUrl, path);
  }

  private async load(name: string): Promise<LoadedAtlas> {
    const jsonPath = this.meta.index.atlases[name];
    if (!jsonPath) throw new Error(`visual index에 없는 atlas다: ${name}`);
    const response = await this.fetchImpl(this.requireListed(jsonPath));
    if (!response.ok) throw new Error(`atlas JSON을 받지 못했다: ${jsonPath} (${response.status})`);
    const definition = await response.json() as AtlasDefinition;
    if (definition.schemaVersion !== 1 || definition.atlas !== name) throw new Error(`atlas JSON 형식이 맞지 않다: ${jsonPath}`);
    const key = this.scale === 2 ? "2x" : "1x";
    const textures = await Promise.all(definition.pages.map(async page => {
      const file = page[key];
      const pageResponse = await this.fetchImpl(this.requireListed(file.file));
      if (!pageResponse.ok) throw new Error(`atlas page를 받지 못했다: ${file.file} (${pageResponse.status})`);
      const bitmap = await this.decode(await pageResponse.blob());
      if (bitmap.width !== file.width || bitmap.height !== file.height) {
        bitmap.close();
        throw new Error(`atlas page 크기가 frame JSON과 다르다: ${file.file}`);
      }
      return createAtlasTexture(bitmap, `${name}#${file.file}`);
    }));
    const bytes = definition.pages.reduce((sum, page) => sum + page[key].width * page[key].height * 4, 0);
    return { name, scale: this.scale, definition, textures, bytes };
  }
}

function createAtlasTexture(bitmap: ImageBitmap, label: string): Texture {
  const texture = new Texture(bitmap);
  texture.name = label;
  texture.flipY = false;
  texture.premultiplyAlpha = true;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function disposeAtlas(atlas: LoadedAtlas): void {
  for (const texture of atlas.textures) {
    texture.dispose();
    const image: unknown = texture.image;
    if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) image.close();
  }
}

function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every(name => right.has(name));
}
