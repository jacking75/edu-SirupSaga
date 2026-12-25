// cutout 리그(`*.rig.json`)와 클립(`*.clip.json`)의 형식, 자세 계산, slot별 SpriteInstance 출력이다(6.5절, CL06).
// CL09(아바타)·CL10(몹 리그)이 이 위에 자세 선택·장비·표정을 붙인다.
//
// 좌표: 리그 루트(0,0)가 발 기준점이고 x 오른쪽·y 아래(콘텐츠 좌표와 같음)다. 회전은 JSON에서 도(°),
//   양수는 화면에서 시계 방향이다. 뼈 local 변환 = 이동(x+tx, y+ty) · 회전(rotation+r) · 크기(scaleX·sx, scaleY·sy).
//   world = parent.world × local. flipX(오른쪽을 봄)는 루트 바깥에 x 반전을 곱한다.
// 부위(attachment): slot에 붙는 frame. 부위의 pivot(기본 frame.origin)이 뼈 원점에 놓이고, 부위 자체 오프셋·회전·크기를
//   뼈 공간에서 더 곱한다. 같은 템플릿 pivot으로 만든 부위는 어떤 헤어·의상도 같은 클립으로 움직인다(6.5절).
//
// rig.json  { "name": "humanoid-v1", "bones": [ { "name": "root" }, { "name": "pelvis", "parent": "root", "y": -20 } ],
//             "slots": [ { "name": "body", "bone": "torso", "z": 3 } ] }
// clip.json { "name": "walk1", "duration": 720, "loop": true, "interp": "linear",
//             "bones": { "legFront": { "rotate": [ { "t": 0, "v": 20 }, { "t": 360, "v": -20, "interp": "easeInOut" }, { "t": 720, "v": 20 } ],
//                                       "translate": [ { "t": 0, "v": [0, 0] } ], "scale": [ { "t": 0, "v": [1, 1] } ] } },
//             "events": [ { "t": 300, "name": "hit" } ] }
// - 키의 interp는 그 키에서 다음 키까지의 보간이다(linear·step·easeInOut). 없으면 클립 interp, 그것도 없으면 linear.
// - 첫 키 전은 첫 키 값, 마지막 키 뒤는 마지막 키 값이다. loop 클립은 시각을 duration으로 나눈 나머지로 본다.
// - 공격 판정 시점 같은 연출 시점은 events(예: name "hit")로 둔다. 판정 자체는 서버가 한다.
import type { AtlasFrame } from "./Atlas";
import type { SpriteBatch, SpriteInstance } from "./SpriteBatch";

export type Interpolation = "linear" | "step" | "easeInOut";

export interface RigBoneDef {
  name: string;
  parent?: string;
  x?: number;
  y?: number;
  /** 도 */
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
}

export interface RigSlotDef {
  name: string;
  bone: string;
  /** 리그 안 그리기 순서(작을수록 뒤). 0 이상 정수 */
  z: number;
}

export interface RigDef {
  name?: string;
  bones: RigBoneDef[];
  slots: RigSlotDef[];
}

export interface ScalarKey { t: number; v: number; interp?: Interpolation }
export interface VectorKey { t: number; v: [number, number]; interp?: Interpolation }

export interface BoneTrackDef {
  /** 도, setup 회전에 더한다 */
  rotate?: ScalarKey[];
  /** px, setup 위치에 더한다 */
  translate?: VectorKey[];
  /** setup 크기에 곱한다 */
  scale?: VectorKey[];
}

export interface ClipEventDef { t: number; name: string }

export interface ClipDef {
  name?: string;
  /** ms */
  duration: number;
  loop: boolean;
  interp?: Interpolation;
  bones: Record<string, BoneTrackDef>;
  events?: ClipEventDef[];
}

export interface RigBone {
  name: string;
  index: number;
  /** 부모 뼈 번호, 루트는 −1. 부모는 항상 자식보다 앞에 있다. */
  parent: number;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export interface RigSlot { name: string; bone: number; z: number }

export interface Rig {
  readonly id: number;
  readonly name: string;
  /** 부모가 앞에 오도록 정렬한 뼈 */
  readonly bones: readonly RigBone[];
  /** z 순서(같으면 정의 순서)로 정렬한 slot */
  readonly slots: readonly RigSlot[];
  readonly boneIndex: ReadonlyMap<string, number>;
  /** actor 하나가 쓰는 세부 z 폭(최대 slot z + 1). actor 순번마다 이만큼 띄운다. */
  readonly zSpan: number;
}

interface Track<V> { times: Float64Array; values: V[]; interps: Interpolation[] }

export interface BoundClip {
  readonly id: number;
  readonly name: string;
  readonly rig: Rig;
  readonly duration: number;
  readonly loop: boolean;
  /** 뼈 번호별 트랙. 없는 뼈는 undefined */
  readonly tracks: readonly ({ rotate?: Track<number>; translate?: Track<[number, number]>; scale?: Track<[number, number]> } | undefined)[];
  readonly events: readonly ClipEventDef[];
}

let nextRigId = 1;
let nextClipId = 1;
const DEG = Math.PI / 180;

/** rig JSON을 검사하고 뼈를 부모 순서로 정렬한다. */
export function parseRig(json: unknown, source = "rig"): Rig {
  const def = json as Partial<RigDef> | null;
  if (!def || !Array.isArray(def.bones) || def.bones.length === 0 || !Array.isArray(def.slots)) throw new Error(`${source}: bones·slots가 필요하다`);
  const byName = new Map<string, RigBoneDef>();
  for (const bone of def.bones) {
    if (typeof bone?.name !== "string" || bone.name === "") throw new Error(`${source}: 이름 없는 뼈가 있다`);
    if (byName.has(bone.name)) throw new Error(`${source}: 뼈 이름 '${bone.name}'가 중복된다`);
    for (const key of ["x", "y", "rotation", "scaleX", "scaleY"] as const) {
      if (bone[key] !== undefined && !Number.isFinite(bone[key])) throw new Error(`${source}: 뼈 '${bone.name}'의 ${key}가 숫자가 아니다`);
    }
    byName.set(bone.name, bone);
  }
  const bones: RigBone[] = [];
  const boneIndex = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (bone: RigBoneDef): number => {
    const known = boneIndex.get(bone.name);
    if (known !== undefined) return known;
    if (visiting.has(bone.name)) throw new Error(`${source}: 뼈 '${bone.name}'의 부모 관계가 순환한다`);
    visiting.add(bone.name);
    let parent = -1;
    if (bone.parent !== undefined) {
      const parentDef = byName.get(bone.parent);
      if (!parentDef) throw new Error(`${source}: 뼈 '${bone.name}'의 부모 '${bone.parent}'가 없다`);
      parent = visit(parentDef);
    }
    const index = bones.length;
    bones.push({
      name: bone.name, index, parent, x: bone.x ?? 0, y: bone.y ?? 0, rotation: (bone.rotation ?? 0) * DEG,
      scaleX: bone.scaleX ?? 1, scaleY: bone.scaleY ?? 1
    });
    boneIndex.set(bone.name, index);
    return index;
  };
  for (const bone of def.bones) visit(bone);
  const slotNames = new Set<string>();
  const slots = def.slots.map((slot, order) => {
    if (typeof slot?.name !== "string" || slotNames.has(slot.name)) throw new Error(`${source}: slot 이름이 없거나 중복된다: ${String(slot?.name)}`);
    slotNames.add(slot.name);
    const bone = boneIndex.get(slot.bone);
    if (bone === undefined) throw new Error(`${source}: slot '${slot.name}'의 뼈 '${slot.bone}'가 없다`);
    if (!Number.isInteger(slot.z) || slot.z < 0) throw new Error(`${source}: slot '${slot.name}'의 z는 0 이상 정수여야 한다`);
    return { name: slot.name, bone, z: slot.z, order };
  }).sort((a, b) => a.z - b.z || a.order - b.order).map(({ name, bone, z }) => ({ name, bone, z }));
  const zSpan = slots.reduce((max, slot) => Math.max(max, slot.z + 1), 1);
  return { id: nextRigId++, name: def.name ?? source, bones, slots, boneIndex, zSpan };
}

/** clip JSON을 검사하고 리그의 뼈 번호에 묶는다. 리그에 없는 뼈를 가리키면 오류다. */
export function bindClip(rig: Rig, json: unknown, source = "clip"): BoundClip {
  const def = json as Partial<ClipDef> | null;
  if (!def || !(Number.isFinite(def.duration) && def.duration! > 0) || typeof def.loop !== "boolean" || !def.bones || typeof def.bones !== "object") {
    throw new Error(`${source}: duration(양수)·loop·bones가 필요하다`);
  }
  const duration = def.duration!;
  const fallbackInterp = checkInterp(def.interp ?? "linear", source);
  const tracks: BoundClip["tracks"][number][] = rig.bones.map(() => undefined);
  for (const [boneName, trackDef] of Object.entries(def.bones)) {
    const index = rig.boneIndex.get(boneName);
    if (index === undefined) throw new Error(`${source}: 리그 '${rig.name}'에 없는 뼈 '${boneName}'다`);
    const where = `${source}: 뼈 '${boneName}'`;
    tracks[index] = {
      rotate: trackDef.rotate ? buildTrack(trackDef.rotate, duration, fallbackInterp, `${where} rotate`, v => {
        if (!Number.isFinite(v)) throw new Error(`${where} rotate 값이 숫자가 아니다`);
        return (v as number) * DEG;
      }) : undefined,
      translate: trackDef.translate ? buildTrack(trackDef.translate, duration, fallbackInterp, `${where} translate`, vector(where)) : undefined,
      scale: trackDef.scale ? buildTrack(trackDef.scale, duration, fallbackInterp, `${where} scale`, vector(where)) : undefined
    };
  }
  const events = [...(def.events ?? [])].sort((a, b) => a.t - b.t);
  for (const event of events) {
    if (typeof event.name !== "string" || !(event.t >= 0 && event.t <= duration)) throw new Error(`${source}: event 시각이 0~duration 밖이다`);
  }
  return { id: nextClipId++, name: def.name ?? source, rig, duration, loop: def.loop, tracks, events };
}

function vector(where: string) {
  return (v: unknown): [number, number] => {
    if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)) throw new Error(`${where} 값은 [x, y]여야 한다`);
    return [v[0], v[1]];
  };
}

function checkInterp(value: unknown, source: string): Interpolation {
  if (value !== "linear" && value !== "step" && value !== "easeInOut") throw new Error(`${source}: 보간은 linear·step·easeInOut 중 하나다: ${String(value)}`);
  return value;
}

function buildTrack<V>(keys: { t: number; v: unknown; interp?: Interpolation }[], duration: number, fallback: Interpolation, where: string, convert: (v: unknown) => V): Track<V> {
  if (!Array.isArray(keys) || keys.length === 0) throw new Error(`${where}: 키가 없다`);
  const times = new Float64Array(keys.length);
  const values: V[] = [];
  const interps: Interpolation[] = [];
  keys.forEach((key, i) => {
    if (!(Number.isFinite(key.t) && key.t >= 0 && key.t <= duration)) throw new Error(`${where}: 키 ${i}의 t가 0~duration 밖이다`);
    if (i > 0 && key.t <= times[i - 1]) throw new Error(`${where}: 키 시각은 증가해야 한다`);
    times[i] = key.t;
    values.push(convert(key.v));
    interps.push(key.interp === undefined ? fallback : checkInterp(key.interp, where));
  });
  return { times, values, interps };
}

/** 키 사이 진행률을 보간 방식으로 바꾼다. */
function ease(u: number, interp: Interpolation): number {
  if (interp === "step") return 0;
  if (interp === "easeInOut") return u * u * (3 - 2 * u);
  return u;
}

/** 트랙에서 시각 t의 키 구간과 보간 진행률. 구간 밖이면 끝 키에 고정한다. */
function locate(track: Track<unknown>, t: number): [number, number, number] {
  const times = track.times;
  const last = times.length - 1;
  if (t <= times[0]) return [0, 0, 0];
  if (t >= times[last]) return [last, last, 0];
  let i = 0;
  while (t >= times[i + 1]) i += 1;
  const u = (t - times[i]) / (times[i + 1] - times[i]);
  return [i, i + 1, ease(u, track.interps[i])];
}

function sampleScalar(track: Track<number>, t: number): number {
  const [a, b, u] = locate(track, t);
  return track.values[a] + (track.values[b] - track.values[a]) * u;
}

function sampleVector(track: Track<[number, number]>, t: number, out: [number, number]): [number, number] {
  const [a, b, u] = locate(track, t);
  const va = track.values[a];
  const vb = track.values[b];
  out[0] = va[0] + (vb[0] - va[0]) * u;
  out[1] = va[1] + (vb[1] - va[1]) * u;
  return out;
}

/** 클립 안 시각(ms). loop는 나머지, 아니면 0~duration으로 자른다. */
export function clipTime(clip: BoundClip, elapsedMs: number): number {
  if (clip.loop) return ((elapsedMs % clip.duration) + clip.duration) % clip.duration;
  return Math.min(clip.duration, Math.max(0, elapsedMs));
}

/** world 행렬 하나의 float 수: [a, b, c, d, tx, ty] (x' = a·x + c·y + tx, y' = b·x + d·y + ty) */
export const MATRIX_STRIDE = 6;

/**
 * 뼈마다 world 행렬을 계산해 out(뼈 수 × 6)에 쓴다. clip이 null이면 setup 자세다.
 * flipX이면 루트 바깥에서 x를 반전한다(오른쪽을 봄).
 */
export function evaluatePose(rig: Rig, clip: BoundClip | null, elapsedMs: number, flipX: boolean, out?: Float64Array): Float64Array {
  if (clip && clip.rig !== rig) throw new Error(`클립 '${clip.name}'은 리그 '${rig.name}'에 묶이지 않았다`);
  const result = out ?? new Float64Array(rig.bones.length * MATRIX_STRIDE);
  const t = clip ? clipTime(clip, elapsedMs) : 0;
  const v: [number, number] = [0, 0];
  for (const bone of rig.bones) {
    let x = bone.x;
    let y = bone.y;
    let rotation = bone.rotation;
    let sx = bone.scaleX;
    let sy = bone.scaleY;
    const track = clip?.tracks[bone.index];
    if (track) {
      if (track.rotate) rotation += sampleScalar(track.rotate, t);
      if (track.translate) { sampleVector(track.translate, t, v); x += v[0]; y += v[1]; }
      if (track.scale) { sampleVector(track.scale, t, v); sx *= v[0]; sy *= v[1]; }
    }
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    // local = T · R · S
    const la = cos * sx, lb = sin * sx, lc = -sin * sy, ld = cos * sy;
    const o = bone.index * MATRIX_STRIDE;
    if (bone.parent < 0) {
      const f = flipX ? -1 : 1;
      result[o] = la * f; result[o + 1] = lb; result[o + 2] = lc * f; result[o + 3] = ld;
      result[o + 4] = x * f; result[o + 5] = y;
    } else {
      multiplyInto(result, bone.parent * MATRIX_STRIDE, la, lb, lc, ld, x, y, result, o);
    }
  }
  return result;
}

/** out[o..] = parent(m[p..]) × local */
function multiplyInto(m: Float64Array, p: number, la: number, lb: number, lc: number, ld: number, lx: number, ly: number, out: Float64Array, o: number): void {
  const a = m[p], b = m[p + 1], c = m[p + 2], d = m[p + 3], tx = m[p + 4], ty = m[p + 5];
  out[o] = a * la + c * lb;
  out[o + 1] = b * la + d * lb;
  out[o + 2] = a * lc + c * ld;
  out[o + 3] = b * lc + d * ld;
  out[o + 4] = a * lx + c * ly + tx;
  out[o + 5] = b * lx + d * ly + ty;
}

/** (prevMs, nowMs] 사이에 지난 클립 이벤트. loop 클립은 경계를 넘어간 경우를 처리한다. */
export function clipEventsBetween(clip: BoundClip, prevMs: number, nowMs: number): ClipEventDef[] {
  if (nowMs <= prevMs || clip.events.length === 0) return [];
  if (!clip.loop) return clip.events.filter(event => event.t > prevMs && event.t <= nowMs);
  const result: ClipEventDef[] = [];
  const startCycle = Math.floor(prevMs / clip.duration);
  const endCycle = Math.floor(nowMs / clip.duration);
  for (let cycle = startCycle; cycle <= endCycle; cycle += 1) {
    const base = cycle * clip.duration;
    for (const event of clip.events) {
      const at = base + event.t;
      if (at > prevMs && at <= nowMs) result.push(event);
    }
  }
  return result;
}

/** slot에 붙이는 부위 그림 */
export interface RigAttachment {
  frame: AtlasFrame;
  /** 뼈 원점에 놓을 frame 안의 점(세계 px, frame 왼쪽 위 기준). 기본 frame.origin */
  pivot?: readonly [number, number];
  /** 뼈 공간 오프셋(px)·회전(도)·크기 */
  x?: number;
  y?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
}

/** slot 이름 → 부위. 없거나 undefined인 slot은 그리지 않는다(모자가 헤어를 가리는 규칙 등은 CL09가 이 맵을 바꿔 처리). */
export type RigAttachments = Readonly<Record<string, RigAttachment | undefined>>;

export interface RigDrawParams {
  rig: Rig;
  /** null이면 setup 자세 */
  clip: BoundClip | null;
  /** 클립 재생 시작 후 경과 ms */
  timeMs: number;
  attachments: RigAttachments;
  /**
   * 부위 조합 식별자(장비 hash 등). 같은 프레임에서 (리그, 클립, 양자화 시각, 방향, 이 값)이 같으면 slot 출력을 재사용한다.
   * 생략하면 attachments 객체가 같을 때만 재사용한다.
   */
  attachmentsKey?: string;
  /** 리그 루트(발)의 세계 좌표 */
  x: number;
  y: number;
  /** 리그의 바닥 정렬 키. slot z를 더한다(zSpan만큼 비워 둔다). */
  z: number;
  flipX?: boolean;
  alpha?: number;
  tint?: number;
  flash?: number;
}

interface PartOut {
  frame: AtlasFrame;
  pivot: readonly [number, number];
  matrix: Float64Array;
  tx: number;
  ty: number;
  z: number;
}

/**
 * 리그를 SpriteBatch에 그린다. 프레임마다 beginFrame()을 부르면 그 프레임 안에서 같은 자세·부위 조합의 계산을 재사용한다.
 * 시각은 timeQuantumMs(기본 1/60초) 단위로 내려 같은 동작을 하는 actor들이 계산을 공유한다.
 */
export class RigRenderer {
  readonly timeQuantumMs: number;
  private poses = new Map<string, Float64Array>();
  private parts = new Map<string, PartOut[]>();
  private readonly objectKeys = new WeakMap<object, number>();
  private nextObjectKey = 1;
  private readonly scratch: SpriteInstance & { matrix: Float64Array } = {
    frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: 0, matrix: new Float64Array(4)
  };
  /** 이번 프레임의 자세 계산 수·재사용 수(개발 overlay) */
  poseEvaluations = 0;
  cacheHits = 0;

  constructor(options: { timeQuantumMs?: number } = {}) {
    this.timeQuantumMs = options.timeQuantumMs ?? 1000 / 60;
  }

  beginFrame(): void {
    this.poses.clear();
    this.parts.clear();
    this.poseEvaluations = 0;
    this.cacheHits = 0;
  }

  /** 캐시된 뼈 world 행렬(루트 원점 기준). 이름표·무기 이펙트 위치 계산에 쓴다. */
  pose(rig: Rig, clip: BoundClip | null, timeMs: number, flipX: boolean): Float64Array {
    return this.poseAt(rig, clip, this.quantize(clip, timeMs), flipX);
  }

  draw(batch: SpriteBatch, params: RigDrawParams): void {
    const flipX = params.flipX === true;
    const step = this.quantize(params.clip, params.timeMs);
    const setKey = params.attachmentsKey ?? `#${this.objectKey(params.attachments)}`;
    const key = `${params.rig.id}:${params.clip?.id ?? 0}:${step}:${flipX ? 1 : 0}:${setKey}`;
    let parts = this.parts.get(key);
    if (parts) this.cacheHits += 1;
    else {
      parts = this.buildParts(params.rig, this.poseAt(params.rig, params.clip, step, flipX), params.attachments);
      this.parts.set(key, parts);
    }
    const s = this.scratch;
    s.alpha = params.alpha;
    s.tint = params.tint;
    s.flash = params.flash;
    for (const part of parts) {
      s.frame = part.frame;
      s.pivot = part.pivot;
      s.matrix.set(part.matrix);
      s.x = params.x + part.tx;
      s.y = params.y + part.ty;
      s.z = params.z + part.z;
      batch.push(s);
    }
  }

  private buildParts(rig: Rig, pose: Float64Array, attachments: RigAttachments): PartOut[] {
    const parts: PartOut[] = [];
    const m = new Float64Array(MATRIX_STRIDE);
    for (const slot of rig.slots) {
      const attachment = attachments[slot.name];
      if (!attachment) continue;
      const r = (attachment.rotation ?? 0) * DEG;
      const cos = Math.cos(r);
      const sin = Math.sin(r);
      const sx = attachment.scaleX ?? 1;
      const sy = attachment.scaleY ?? 1;
      multiplyInto(pose, slot.bone * MATRIX_STRIDE, cos * sx, sin * sx, -sin * sy, cos * sy, attachment.x ?? 0, attachment.y ?? 0, m, 0);
      parts.push({
        frame: attachment.frame, pivot: attachment.pivot ?? attachment.frame.origin,
        matrix: m.slice(0, 4), tx: m[4], ty: m[5], z: slot.z
      });
    }
    return parts;
  }

  /** 양자화한 시각의 단계 번호. 시각 = 단계 × timeQuantumMs */
  private quantize(clip: BoundClip | null, timeMs: number): number {
    if (!clip) return 0;
    return Math.floor(clipTime(clip, timeMs) / this.timeQuantumMs);
  }

  private poseAt(rig: Rig, clip: BoundClip | null, step: number, flipX: boolean): Float64Array {
    const key = `${rig.id}:${clip?.id ?? 0}:${step}:${flipX ? 1 : 0}`;
    let pose = this.poses.get(key);
    if (!pose) {
      pose = evaluatePose(rig, clip, step * this.timeQuantumMs, flipX);
      this.poses.set(key, pose);
      this.poseEvaluations += 1;
    }
    return pose;
  }

  private objectKey(value: object): number {
    let key = this.objectKeys.get(value);
    if (key === undefined) {
      key = this.nextObjectKey++;
      this.objectKeys.set(value, key);
    }
    return key;
  }
}

async function fetchJson(url: string, fetchImpl: (input: string) => Promise<Response>): Promise<unknown> {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`리그 자산을 받지 못했다: ${url} (${response.status})`);
  return await response.json();
}

/** `*.rig.json`을 받아 검사한다. */
export async function loadRig(url: string, fetchImpl: (input: string) => Promise<Response> = input => fetch(input)): Promise<Rig> {
  return parseRig(await fetchJson(url, fetchImpl), url);
}

/** `*.clip.json`을 받아 리그에 묶는다. */
export async function loadClip(rig: Rig, url: string, fetchImpl: (input: string) => Promise<Response> = input => fetch(input)): Promise<BoundClip> {
  return bindClip(rig, await fetchJson(url, fetchImpl), url);
}
