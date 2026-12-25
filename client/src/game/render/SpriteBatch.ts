// 손그림 sprite·cutout 부위·글자를 instanced quad로 그린다(CL06).
//
// 사용: begin() → push(SpriteInstance) 반복 → end(layers).
// - end()는 모든 instance를 정렬 키(z)로 전역 정렬하고, 정렬된 순서에서 (texture, blend)가 같은 연속 구간(run)마다
//   draw call 하나를 낸다. 그래서 atlas가 달라도 z 순서가 지켜진다. 같은 z 안에서는 texture·blend 순으로 묶으므로
//   한 z 구간에 atlas 하나만 쓰면 draw call은 (z 구간 × atlas × blend) 수로 줄어든다.
//   actor마다 다른 세부 z를 주면서 atlas를 섞으면 섞인 만큼 run이 늘어난다(CL06.md 참고).
// - Layers의 Object3D(지형 mesh 등)는 같은 키의 sprite보다 먼저, 더 작은 키 sprite보다 나중에 그린다.
// - 좌표는 콘텐츠 좌표(x 오른쪽, y 아래, 1x px)다. y는 vertex shader에서만 뒤집는다.
// - texture는 premultiplied alpha(CL04)이고 blend는 ONE/ONE_MINUS_SRC_ALPHA(normal), ONE/ONE(additive)이다.
//   sRGB texture는 GPU가 선형으로 풀어 주므로 shader에서 다시 sRGB로 감아 sRGB 공간에서 합성한다.
//   알파·tint를 곱한 뒤 감으면 반투명 가장자리가 밝게 뜨기 때문이다.
// - depthTest/depthWrite를 끄고 renderOrder 순서대로 그린다.
import {
  AdditiveBlending, BufferAttribute, DoubleSide, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InterleavedBufferAttribute, Mesh, NormalBlending, ShaderMaterial, SRGBColorSpace, type IUniform, type Scene, type Texture
} from "three";
import { textureId, type AtlasFrame } from "./Atlas";
import type { LayerObject } from "./Layers";

export type BlendMode = "normal" | "additive";

/**
 * 한 sprite. push는 값을 복사하므로 같은 객체를 고쳐 가며 재사용해도 된다.
 * 변형 순서: frame 안의 점 − pivot → x 반전 → (matrix 또는 회전·크기) → (x, y)로 이동.
 */
export interface SpriteInstance {
  frame: AtlasFrame;
  /** pivot이 놓일 세계 좌표 */
  x: number;
  y: number;
  /** 정렬 키(Layers.sortKey·mapZ) */
  z: number;
  /** sprite는 왼쪽을 보도록 그린다. 오른쪽을 볼 때 true(4.4절) */
  flipX?: boolean;
  alpha?: number;
  /** 라디안. y가 아래인 좌표라 양수는 화면에서 시계 방향이다. */
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  /** frame 왼쪽 위 기준 세계 px. 기본은 frame.origin(발) */
  pivot?: readonly [number, number];
  /** 0xRRGGBB 곱하기 */
  tint?: number;
  /** 0~1, 흰색으로 섞는 양(피격 깜박임 등) */
  flash?: number;
  blend?: BlendMode;
  /** 회전·크기 대신 쓸 2×2 행렬 [a, b, c, d](x' = a·x + c·y, y' = b·x + d·y). 리그가 쓴다. */
  matrix?: readonly [number, number, number, number] | Float64Array;
}

/** instance 하나의 float 수와 배치 */
const STRIDE = 20;
const O_OFFSET = 0;
const O_SIZE = 2;
const O_UV = 4;
const O_PIVOT = 8;
const O_ROTSCALE = 10;
const O_FLIPALPHA = 14;
const O_TINT = 16;

const VERTEX_SHADER = /* glsl */ `
attribute vec2 offset;
attribute vec2 size;
attribute vec4 uvRect;
attribute vec2 pivot;
attribute vec4 rotScale;
attribute vec2 flipAlpha;
attribute vec4 tint;
uniform float pixelSnap;
varying vec2 vUv;
varying float vAlpha;
varying vec4 vTint;
void main() {
  vec2 corner = position.xy;
  vec2 p = corner * size - pivot;
  p.x *= flipAlpha.x;
  p = vec2(rotScale.x * p.x + rotScale.z * p.y, rotScale.y * p.x + rotScale.w * p.y);
  vec2 base = pixelSnap > 0.0 ? floor(offset * pixelSnap + 0.5) / pixelSnap : offset;
  vec2 world = base + p;
  vUv = mix(uvRect.xy, uvRect.zw, corner);
  vAlpha = flipAlpha.y;
  vTint = tint;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world.x, -world.y, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying float vAlpha;
varying vec4 vTint;
void main() {
  vec4 texel = texture2D(map, vUv);
#ifdef SRGB_TEXTURE
  texel = sRGBTransferOETF(texel);
#endif
  vec3 rgb = mix(texel.rgb, vec3(texel.a), vTint.w) * vTint.rgb;
  gl_FragColor = vec4(rgb, texel.a) * vAlpha;
}
`;

interface RunSlot {
  mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  buffer: InstancedInterleavedBuffer;
  capacity: number;
}

export interface SpriteBatchStats {
  /** 지난 end()의 sprite 수 */
  sprites: number;
  /** 지난 end()의 sprite draw call 수(run 수) */
  runs: number;
  /** 정렬을 건너뛰었는지(이미 정렬된 순서로 push됨) */
  presorted: boolean;
}

export class SpriteBatch {
  /** 세계 좌표 → 물리 px 배율(k·DPR). instance 위치를 이 격자로 반올림한다. 0이면 반올림하지 않는다. */
  readonly pixelSnap: IUniform<number> = { value: 0 };
  private data: Float32Array;
  private keys: Float64Array;
  private groups: Float64Array;
  private textures: Texture[] = [];
  private order: Uint32Array;
  private capacity: number;
  private count = 0;
  private open = false;
  private readonly slots: RunSlot[] = [];
  private readonly materials = new Map<number, ShaderMaterial[]>();
  private readonly quadPosition: BufferAttribute;
  private readonly quadIndex: BufferAttribute;
  private last: SpriteBatchStats = { sprites: 0, runs: 0, presorted: true };

  constructor(private readonly scene: Scene, initialCapacity = 1024) {
    this.capacity = Math.max(16, initialCapacity);
    this.data = new Float32Array(this.capacity * STRIDE);
    this.keys = new Float64Array(this.capacity);
    this.groups = new Float64Array(this.capacity);
    this.order = new Uint32Array(this.capacity);
    // 단위 사각형. (0,0)이 frame 왼쪽 위, y는 아래다.
    this.quadPosition = new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3);
    this.quadIndex = new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1);
  }

  get stats(): SpriteBatchStats {
    return this.last;
  }

  begin(): void {
    this.count = 0;
    this.textures.length = 0;
    this.open = true;
  }

  push(sprite: SpriteInstance): void {
    if (!this.open) throw new Error("SpriteBatch.begin() 전에 push했다");
    if (this.count === this.capacity) this.grow();
    const i = this.count++;
    const frame = sprite.frame;
    const d = this.data;
    const o = i * STRIDE;
    d[o + O_OFFSET] = sprite.x;
    d[o + O_OFFSET + 1] = sprite.y;
    d[o + O_SIZE] = frame.width;
    d[o + O_SIZE + 1] = frame.height;
    d[o + O_UV] = frame.u0;
    d[o + O_UV + 1] = frame.v0;
    d[o + O_UV + 2] = frame.u1;
    d[o + O_UV + 3] = frame.v1;
    const pivot = sprite.pivot ?? frame.origin;
    d[o + O_PIVOT] = pivot[0];
    d[o + O_PIVOT + 1] = pivot[1];
    const m = sprite.matrix;
    if (m) {
      d[o + O_ROTSCALE] = m[0];
      d[o + O_ROTSCALE + 1] = m[1];
      d[o + O_ROTSCALE + 2] = m[2];
      d[o + O_ROTSCALE + 3] = m[3];
    } else {
      const sx = sprite.scaleX ?? 1;
      const sy = sprite.scaleY ?? 1;
      const r = sprite.rotation ?? 0;
      const cos = r === 0 ? 1 : Math.cos(r);
      const sin = r === 0 ? 0 : Math.sin(r);
      d[o + O_ROTSCALE] = cos * sx;
      d[o + O_ROTSCALE + 1] = sin * sx;
      d[o + O_ROTSCALE + 2] = -sin * sy;
      d[o + O_ROTSCALE + 3] = cos * sy;
    }
    d[o + O_FLIPALPHA] = sprite.flipX ? -1 : 1;
    d[o + O_FLIPALPHA + 1] = sprite.alpha ?? 1;
    const tint = sprite.tint ?? 0xffffff;
    d[o + O_TINT] = ((tint >> 16) & 0xff) / 255;
    d[o + O_TINT + 1] = ((tint >> 8) & 0xff) / 255;
    d[o + O_TINT + 2] = (tint & 0xff) / 255;
    d[o + O_TINT + 3] = sprite.flash ?? 0;
    this.keys[i] = sprite.z;
    this.groups[i] = textureId(frame.texture) * 2 + (sprite.blend === "additive" ? 1 : 0);
    this.textures[i] = frame.texture;
  }

  /**
   * 정렬하고 run마다 instance buffer를 채운다. layers의 객체와 run에 renderOrder를 키 순서로 매긴다.
   * 이 호출 뒤 WebGLRenderer.render(scene, camera)를 부른다.
   */
  end(layers: readonly LayerObject[] = []): void {
    if (!this.open) throw new Error("SpriteBatch.begin() 없이 end()를 불렀다");
    this.open = false;
    const n = this.count;
    const keys = this.keys;
    const groups = this.groups;
    const order = this.order;
    for (let i = 0; i < n; i += 1) order[i] = i;
    const compare = (a: number, b: number) => keys[a] - keys[b] || groups[a] - groups[b] || a - b;
    let presorted = true;
    for (let i = 1; i < n; i += 1) {
      if (compare(i - 1, i) > 0) { presorted = false; break; }
    }
    if (!presorted) order.subarray(0, n).sort(compare);

    let renderOrder = 0;
    let runs = 0;
    let layerIndex = 0;
    let runStart = 0;
    const flushRun = (end: number) => {
      if (end > runStart) this.fillRun(runs++, runStart, end, renderOrder++);
      runStart = end;
    };
    for (let s = 0; s < n; s += 1) {
      const index = order[s];
      // 이 sprite보다 키가 작거나 같은 층 객체를 먼저 그린다.
      while (layerIndex < layers.length && layers[layerIndex].key <= keys[index]) {
        flushRun(s);
        layers[layerIndex++].object.renderOrder = renderOrder++;
      }
      if (s > runStart && groups[order[s - 1]] !== groups[index]) flushRun(s);
    }
    flushRun(n);
    while (layerIndex < layers.length) layers[layerIndex++].object.renderOrder = renderOrder++;
    for (let r = runs; r < this.slots.length; r += 1) this.slots[r].mesh.visible = false;
    this.last = { sprites: n, runs, presorted };
  }

  dispose(): void {
    // 마지막 slot 하나만 공유 사각형 buffer째 해제하고 나머지는 공유 buffer를 떼고 해제한다.
    this.slots.forEach((slot, index) => {
      this.scene.remove(slot.mesh);
      if (index === this.slots.length - 1) slot.mesh.geometry.dispose();
      else disposeRunGeometry(slot.mesh.geometry);
    });
    this.slots.length = 0;
    for (const list of this.materials.values()) for (const material of list) material?.dispose();
    this.materials.clear();
  }

  private fillRun(runIndex: number, start: number, end: number, renderOrder: number): void {
    const count = end - start;
    const first = this.order[start];
    const slot = this.slotFor(runIndex, count);
    const target = slot.buffer.array as Float32Array;
    const source = this.data;
    for (let s = start, t = 0; s < end; s += 1, t += STRIDE) {
      const o = this.order[s] * STRIDE;
      for (let k = 0; k < STRIDE; k += 1) target[t + k] = source[o + k];
    }
    slot.buffer.clearUpdateRanges();
    slot.buffer.addUpdateRange(0, count * STRIDE);
    slot.buffer.needsUpdate = true;
    slot.mesh.geometry.instanceCount = count;
    slot.mesh.material = this.materialFor(this.textures[first], this.groups[first] % 2 === 1 ? "additive" : "normal");
    slot.mesh.renderOrder = renderOrder;
    slot.mesh.visible = true;
  }

  private slotFor(runIndex: number, count: number): RunSlot {
    let slot = this.slots[runIndex];
    if (slot && slot.capacity >= count) return slot;
    let capacity = slot ? slot.capacity : 64;
    while (capacity < count) capacity *= 2;
    const buffer = new InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE, 1);
    buffer.setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(this.quadIndex);
    geometry.setAttribute("position", this.quadPosition);
    geometry.setAttribute("offset", new InterleavedBufferAttribute(buffer, 2, O_OFFSET));
    geometry.setAttribute("size", new InterleavedBufferAttribute(buffer, 2, O_SIZE));
    geometry.setAttribute("uvRect", new InterleavedBufferAttribute(buffer, 4, O_UV));
    geometry.setAttribute("pivot", new InterleavedBufferAttribute(buffer, 2, O_PIVOT));
    geometry.setAttribute("rotScale", new InterleavedBufferAttribute(buffer, 4, O_ROTSCALE));
    geometry.setAttribute("flipAlpha", new InterleavedBufferAttribute(buffer, 2, O_FLIPALPHA));
    geometry.setAttribute("tint", new InterleavedBufferAttribute(buffer, 4, O_TINT));
    if (slot) {
      disposeRunGeometry(slot.mesh.geometry);
      slot.mesh.geometry = geometry;
      slot.buffer = buffer;
      slot.capacity = capacity;
      return slot;
    }
    const mesh = new Mesh(geometry, this.materialFor(null, "normal"));
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    slot = { mesh, buffer, capacity };
    this.slots[runIndex] = slot;
    return slot;
  }

  private materialFor(texture: Texture | null, blend: BlendMode): ShaderMaterial {
    const id = texture ? textureId(texture) : 0;
    let list = this.materials.get(id);
    if (!list) {
      list = [];
      this.materials.set(id, list);
      texture?.addEventListener("dispose", () => {
        for (const material of this.materials.get(id) ?? []) material?.dispose();
        this.materials.delete(id);
      });
    }
    const slot = blend === "additive" ? 1 : 0;
    let material = list[slot];
    if (!material) {
      material = new ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        uniforms: { map: { value: texture }, pixelSnap: this.pixelSnap },
        defines: texture?.colorSpace === SRGBColorSpace ? { SRGB_TEXTURE: "" } : {},
        transparent: true,
        premultipliedAlpha: true,
        blending: blend === "additive" ? AdditiveBlending : NormalBlending,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide
      });
      list[slot] = material;
    }
    return material;
  }

  private grow(): void {
    const capacity = this.capacity * 2;
    const data = new Float32Array(capacity * STRIDE);
    data.set(this.data);
    const keys = new Float64Array(capacity);
    keys.set(this.keys);
    const groups = new Float64Array(capacity);
    groups.set(this.groups);
    this.data = data;
    this.keys = keys;
    this.groups = groups;
    this.order = new Uint32Array(capacity);
    this.capacity = capacity;
  }
}

/**
 * run geometry를 해제한다. 단위 사각형 position·index는 모든 run이 공유하므로 떼고 해제한다.
 * 그대로 dispose하면 three.js가 공유 GL buffer까지 지워 다른 run의 VAO가 지워진 buffer를 가리킨다.
 */
function disposeRunGeometry(geometry: InstancedBufferGeometry): void {
  geometry.setIndex(null);
  geometry.deleteAttribute("position");
  geometry.dispose();
}
