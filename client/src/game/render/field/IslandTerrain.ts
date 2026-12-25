// 섬 지형 mesh(CL08). terrainLayout의 조각 목록을 맵 진입 때 한 번 정점 buffer로 만들고 texture(atlas)별 mesh 하나로 합친다.
//
// 반복 방식: atlas frame 둘레에 투명 여백이 있어 texture wrap을 쓸 수 없다. 정점마다 frame UV 사각형(rect)과 재료 칸 단위
// tile 좌표를 넣고, fragment shader가 반복 축만 fract(tile)로 접어 rect 안을 다시 읽는다. 반복 축은 rect를 반 texel 안으로
// 줄여 여백을 읽지 않게 한다. atlas는 mipmap이 없으므로(CL04) fract 경계에서 mip 단계가 튀는 문제도 없다.
// 색: SpriteBatch와 같은 premultiplied texture + `premultipliedAlpha: true` ShaderMaterial(ONE/ONE_MINUS_SRC_ALPHA)이고,
// sRGB texture를 shader에서 다시 sRGB로 감아 합성한다. MeshBasicMaterial처럼 rgb에 alpha를 한 번 더 곱하지 않는다(CL31 발견).
// 그리기 순서는 조각 순서(index 순서)이며 층 키는 mapZ(0, TERRAIN)이다(actor·오브젝트보다 먼저).
import {
  BufferAttribute, BufferGeometry, DoubleSide, Mesh, NormalBlending, ShaderMaterial, SRGBColorSpace, type Texture
} from "three";
import { AssetLoader } from "../../assets/AssetLoader";
import { loadAssetMeta, type AssetMeta } from "../../assets/AssetManifest";
import { VisualIndex } from "../../assets/VisualIndex";
import type { AtlasFrame } from "../Atlas";
import { mapZ, ZKind } from "../Layers";
import type { Renderer } from "../Renderer";
import { loadRegionAndVisual, type MapGeometry } from "./MapVisual";
import { resolveMapVisual, terrainSetName } from "./mapVisualData";
import { layoutTerrain, terrainPieces, type PieceMetrics, type TerrainLayout, type TerrainStyle } from "./terrainLayout";

const VERTEX_SHADER = /* glsl */ `
attribute vec2 tile;
attribute vec4 rect;
attribute vec2 wrap;
varying vec2 vTile;
varying vec4 vRect;
varying vec2 vWrap;
void main() {
  vTile = tile;
  vRect = rect;
  vWrap = wrap;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D map;
varying vec2 vTile;
varying vec4 vRect;
varying vec2 vWrap;
void main() {
  vec2 t = mix(vTile, fract(vTile), vWrap);
  vec4 texel = texture2D(map, mix(vRect.xy, vRect.zw, t));
#ifdef SRGB_TEXTURE
  texel = sRGBTransferOETF(texel);
#endif
  gl_FragColor = texel;
}
`;

export function createTerrainMaterial(texture: Texture): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: { map: { value: texture } },
    defines: texture.colorSpace === SRGBColorSpace ? { SRGB_TEXTURE: "" } : {},
    transparent: true,
    premultipliedAlpha: true,
    blending: NormalBlending,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide
  });
}

export const TERRAIN_Z = mapZ(0, ZKind.TERRAIN);

/** 조각 이름 → frame. 없으면 undefined(그 조각을 건너뛴다). */
export type PieceFrames = (piece: string) => AtlasFrame | undefined;

export function pieceMetrics(frames: PieceFrames): (piece: string) => PieceMetrics | undefined {
  return piece => {
    const frame = frames(piece);
    return frame ? { width: frame.width, height: frame.height, origin: frame.origin } : undefined;
  };
}

/** visual index·loader에서 지형 재료 frame을 찾는 함수 */
export function terrainFrames(index: VisualIndex, loader: AssetLoader, style: TerrainStyle): PieceFrames {
  const cache = new Map<string, AtlasFrame | undefined>();
  return piece => {
    if (!cache.has(piece)) {
      const set = index.set(terrainSetName(style, piece));
      cache.set(piece, set ? loader.resolveSet(set) : undefined);
    }
    return cache.get(piece);
  };
}

/** 지형 재료가 들어 있는 atlas 이름 */
export function terrainAtlases(index: VisualIndex, style: TerrainStyle): string[] {
  const names = new Set<string>();
  for (const piece of terrainPieces(style)) {
    const set = index.set(terrainSetName(style, piece));
    if (set) names.add(set.atlas);
  }
  return [...names];
}

interface TextureGroup { texture: Texture; positions: number[]; tiles: number[]; rects: number[]; wraps: number[]; indices: number[] }

/** 지형 조각 → texture별 mesh. 맵 진입(또는 편집기 갱신) 때 한 번 만든다. */
export class IslandTerrain {
  readonly meshes: Mesh<BufferGeometry, ShaderMaterial>[] = [];
  private readonly removers: (() => void)[] = [];
  /** 그린 조각 수·삼각형 수(개발 overlay) */
  readonly quadCount: number;

  constructor(private readonly renderer: Renderer, readonly layout: TerrainLayout, frames: PieceFrames, z = TERRAIN_Z) {
    const groups = new Map<Texture, TextureGroup>();
    let quads = 0;
    for (const quad of layout.quads) {
      const frame = frames(quad.piece);
      if (!frame) continue;
      let group = groups.get(frame.texture);
      if (!group) {
        group = { texture: frame.texture, positions: [], tiles: [], rects: [], wraps: [], indices: [] };
        groups.set(frame.texture, group);
      }
      const image = frame.texture.image as { width: number; height: number };
      const du = (frame.u1 - frame.u0) / frame.width;
      const dv = (frame.v1 - frame.v0) / frame.height;
      const insetU = quad.wrapU ? 0.5 / image.width : 0;
      const insetV = quad.wrapV ? 0.5 / image.height : 0;
      const [rx0, ry0, rx1, ry1] = quad.rect;
      const rect = [frame.u0 + rx0 * du + insetU, frame.v0 + ry0 * dv + insetV, frame.u0 + rx1 * du - insetU, frame.v0 + ry1 * dv - insetV];
      const base = group.positions.length / 3;
      for (let i = 0; i < 4; i += 1) {
        group.positions.push(quad.p[i * 2], -quad.p[i * 2 + 1], 0);
        group.tiles.push(quad.t[i * 2], quad.t[i * 2 + 1]);
        group.rects.push(...rect);
        group.wraps.push(quad.wrapU ? 1 : 0, quad.wrapV ? 1 : 0);
      }
      group.indices.push(base, base + 3, base + 1, base + 1, base + 3, base + 2);
      quads += 1;
    }
    this.quadCount = quads;
    for (const group of groups.values()) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(group.positions), 3));
      geometry.setAttribute("tile", new BufferAttribute(new Float32Array(group.tiles), 2));
      geometry.setAttribute("rect", new BufferAttribute(new Float32Array(group.rects), 4));
      geometry.setAttribute("wrap", new BufferAttribute(new Float32Array(group.wraps), 2));
      const count = group.positions.length / 3;
      geometry.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(group.indices) : new Uint16Array(group.indices), 1));
      const mesh = new Mesh(geometry, createTerrainMaterial(group.texture));
      mesh.matrixAutoUpdate = false;
      this.meshes.push(mesh);
      this.removers.push(renderer.layers.add(mesh, z));
    }
  }

  setVisible(visible: boolean): void {
    for (const mesh of this.meshes) mesh.visible = visible;
  }

  dispose(): void {
    for (const remove of this.removers) remove();
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.meshes.length = 0;
  }
}

// ---- CL07 편집기 미리보기 계약(client/src/game/debug/editor/terrainPreview.ts) ----

/** 편집기 TerrainPreviewMap과 같은 모양이다(MapGeometry). */
export interface TerrainPreview {
  update(map: MapGeometry): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

/**
 * 편집 중인 지형을 섬 지형 재료로 그린다. 자산 메타·atlas는 안에서 비동기로 읽고, 읽기 전의 update는 마지막 값만 반영한다.
 * 맵 visual 파일의 terrain·camera 절을 쓰며, 없으면 지역 기본 세트로 그린다. 서버 판정은 바꾸지 않는다.
 */
export function createTerrainPreview(renderer: Renderer, map: MapGeometry, metaPromise: Promise<AssetMeta> = loadAssetMeta()): TerrainPreview {
  let current = map;
  let visible = true;
  let disposed = false;
  let terrain: IslandTerrain | null = null;
  let ready: { index: VisualIndex; loader: AssetLoader; style: TerrainStyle; meta: AssetMeta; camera?: { left: number; right: number; top: number; bottom: number } } | null = null;
  const bundle = `terrain-preview:${map.mapId}`;

  const rebuild = () => {
    if (!ready || disposed) return;
    terrain?.dispose();
    const { index, loader, style } = ready;
    const b = current.bounds;
    const camera = ready.camera ?? { left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height };
    const frames = terrainFrames(index, loader, style);
    const layout = layoutTerrain({ footholds: current.footholds, ladders: current.ladders, camera }, style, pieceMetrics(frames), current.mapId);
    terrain = new IslandTerrain(renderer, layout, frames);
    terrain.setVisible(visible);
  };

  void (async () => {
    const meta = await metaPromise;
    const index = new VisualIndex(meta.index);
    const loader = new AssetLoader({ meta, scale: renderer.viewportFit.atlasScale });
    const { region, visual } = await loadRegionAndVisual(meta, index, map.mapId);
    const resolved = resolveMapVisual(map, region, visual);
    await loader.acquire(bundle, terrainAtlases(index, resolved.terrain));
    if (disposed) {
      loader.dispose();
      return;
    }
    ready = { index, loader, style: resolved.terrain, meta, camera: visual?.camera };
    rebuild();
  })().catch(error => console.error("[terrain-preview] 섬 지형 미리보기를 준비하지 못했다", error));

  return {
    update(next) {
      current = next;
      rebuild();
    },
    setVisible(value) {
      visible = value;
      terrain?.setVisible(value);
    },
    dispose() {
      disposed = true;
      terrain?.dispose();
      terrain = null;
      ready?.loader.dispose();
    }
  };
}
