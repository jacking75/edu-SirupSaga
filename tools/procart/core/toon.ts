// 공통 화풍(계획 6.7 "화풍 맞춤"): 3단계 toon 재질, inverted hull 외곽선, 왼쪽 위 광원, 팔레트.
//
// - 재질은 MeshToonMaterial + 3단계 gradient map이다. 단순 곱셈 명암은 승인 팔레트의 색조가 바뀐 그림자색
//   (예: 풀 #77B848 → #599A45)을 만들지 못하므로, gradient 단계(그림자·기본·밝음)를 팔레트의 세 색으로 바꿔 칠한다.
// - 외곽선은 뒷면만 그리는 hull을 화면(view) 평면에서 법선 방향으로 width만큼 민다. 직교 카메라의 1 단위가 게임 1x 1px이므로
//   굵기는 1x px로 일정하다. 모서리가 갈라지지 않게 hull은 위치가 같은 정점을 합쳐 부드러운 법선을 쓴다.
// - 광원은 왼쪽 위 앞쪽(-1, 1, 0.8)의 방향광 하나다. 주변광은 쓰지 않는다(단계 판정을 흐리지 않게).
import {
  BackSide, Color, DataTexture, DirectionalLight, DoubleSide, FrontSide, Group, Mesh, MeshBasicMaterial, MeshToonMaterial,
  NearestFilter, Object3D, RGBAFormat, ShaderMaterial, Vector3, type BufferGeometry, type Material, type Side
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import procartPalette from "../palette.json";
import stylePalette from "../../../assets-src/art/style/palette.json";

export type Ramp = readonly [light: string, base: string, shadow: string];
export type RampName = keyof typeof procartPalette.ramps;

export const OUTLINE_COLOR: string = stylePalette.outline;
export const OUTLINE_WIDTH: number = procartPalette.outline.width1x;
export const BACKGROUND_OUTLINE_WIDTH: number = procartPalette.outline.backgroundWidth1x;
export const INNER_LINE_COLOR: string = procartPalette.outline.inner;

/** 작업 하나를 그리는 동안의 색 묶음 치환(지역 팔레트, CL26). 값은 다른 색 묶음 이름이나 3색이다. 한 단계만 따라간다. */
export type RampRemap = Readonly<Record<string, string | readonly string[]>>;
let activeRemap: RampRemap | undefined;

/** fn 안의 ramp() 조회에 remap을 적용한다. 레시피 plan과 shot layers 생성을 모두 감싸야 한다. */
export function withRampRemap<T>(remap: RampRemap | undefined, fn: () => T): T {
  const previous = activeRemap;
  activeRemap = remap;
  try { return fn(); } finally { activeRemap = previous; }
}

export function ramp(name: RampName | Ramp): Ramp {
  if (typeof name !== "string") return name;
  const mapped = activeRemap?.[name];
  if (mapped !== undefined && typeof mapped !== "string") {
    if (mapped.length !== 3) throw new Error(`색 치환 ${name}은 3색이어야 한다`);
    return mapped as unknown as Ramp;
  }
  if (typeof mapped === "string") name = mapped as RampName;
  const value = procartPalette.ramps[name] as unknown as Ramp | undefined;
  if (!value) throw new Error(`팔레트에 없는 색 묶음이다: ${name}`);
  return value;
}

/** 팔레트 원본 값(입력 hash에 들어간다) */
export function paletteSnapshot(): unknown {
  return { procart: procartPalette, outline: stylePalette.outline };
}

// ---------- 광원 ----------

export const LIGHT_DIRECTION = new Vector3(-1, 1, 0.8).normalize();

export function createKeyLight(): DirectionalLight {
  // intensity π: toon BRDF가 1/π를 곱하므로 gradient 값이 그대로 조도가 된다.
  const light = new DirectionalLight(0xffffff, Math.PI);
  light.position.copy(LIGHT_DIRECTION).multiplyScalar(100);
  light.target.position.set(0, 0, 0);
  return light;
}

// ---------- gradient map ----------

/**
 * u = dot(N, L) * 0.5 + 0.5를 10칸으로 나눈 3단계 gradient map이다.
 * u < 0.4 그림자(77), 0.4 ≤ u < 0.8 기본(179), u ≥ 0.8 밝음(255). 정면(N=(0,0,1))은 기본 단계다.
 */
const GRADIENT_STEPS = [77, 77, 77, 77, 179, 179, 179, 179, 255, 255];
let gradientTexture: DataTexture | undefined;

export function gradientMap(): DataTexture {
  if (gradientTexture) return gradientTexture;
  const data = new Uint8Array(GRADIENT_STEPS.length * 4);
  GRADIENT_STEPS.forEach((value, i) => data.set([value, value, value, 255], i * 4));
  gradientTexture = new DataTexture(data, GRADIENT_STEPS.length, 1, RGBAFormat);
  gradientTexture.minFilter = NearestFilter;
  gradientTexture.magFilter = NearestFilter;
  gradientTexture.generateMipmaps = false;
  gradientTexture.needsUpdate = true;
  return gradientTexture;
}

// ---------- 재질 ----------

const materialCache = new Map<string, Material>();

/** 팔레트 3색 toon 재질. 단계는 gradient 값(0.30/0.70/1.0)으로 고른다. */
export function toonMaterial(rampName: RampName | Ramp, side: Side = FrontSide): Material {
  const r = ramp(rampName);
  const key = `toon|${r.join(",")}|${side}`;
  const cached = materialCache.get(key);
  if (cached) return cached;
  const material = new MeshToonMaterial({ color: new Color(r[1]), gradientMap: gradientMap(), side });
  const light = new Color(r[0]);
  const shadow = new Color(r[2]);
  material.onBeforeCompile = shader => {
    shader.uniforms.pcRampLight = { value: light };
    shader.uniforms.pcRampShadow = { value: shadow };
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "uniform vec3 pcRampLight;\nuniform vec3 pcRampShadow;\nvoid main() {")
      .replace("#include <opaque_fragment>", [
        "float pcLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );",
        "float pcG = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) ) / max( pcLum, 1e-5 );",
        "outgoingLight = pcG < 0.5 ? pcRampShadow : ( pcG < 0.85 ? diffuseColor.rgb : pcRampLight );",
        "#include <opaque_fragment>"
      ].join("\n"));
  };
  material.customProgramCacheKey = () => "pc-toon-ramp";
  materialCache.set(key, material);
  return material;
}

/** 빛을 받지 않는 단색(눈동자·반사광·입 안 등) */
export function flatMaterial(color: string, side: Side = FrontSide): Material {
  const key = `flat|${color}|${side}`;
  const cached = materialCache.get(key);
  if (cached) return cached;
  const material = new MeshBasicMaterial({ color: new Color(color), side });
  materialCache.set(key, material);
  return material;
}

/**
 * 반투명 단색(이펙트·빛). premultiplied alpha로 섞어 프레임버퍼가 premultiplied 값을 갖게 한다.
 * 읽은 뒤 실행기가 straight alpha로 되돌린다.
 */
export function glowMaterial(color: string, opacity: number): Material {
  const key = `glow|${color}|${opacity}`;
  const cached = materialCache.get(key);
  if (cached) return cached;
  const material = new MeshBasicMaterial({
    color: new Color(color), transparent: true, opacity, premultipliedAlpha: true, depthWrite: false, side: DoubleSide
  });
  materialCache.set(key, material);
  return material;
}

// ---------- 외곽선 ----------

const hullMaterials = new Map<string, ShaderMaterial>();

function srgbVector(hex: string): Vector3 {
  const c = new Color();
  c.setHex(Number.parseInt(hex.slice(1), 16), "srgb-linear"); // 변환 없이 sRGB 숫자 그대로 쓴다
  return new Vector3(c.r, c.g, c.b);
}

export function hullMaterial(width: number, color = OUTLINE_COLOR): ShaderMaterial {
  const key = `${width}|${color}`;
  const cached = hullMaterials.get(key);
  if (cached) return cached;
  const material = new ShaderMaterial({
    uniforms: { pcWidth: { value: width }, pcColor: { value: srgbVector(color) } },
    vertexShader: [
      "uniform float pcWidth;",
      "void main() {",
      "  vec4 mv = modelViewMatrix * vec4( position, 1.0 );",
      "  vec3 n = normalize( normalMatrix * normal );",
      "  vec2 d = n.xy;",
      "  float l = length( d );",
      "  d = l > 1e-4 ? d / l : vec2( 0.0 );",
      "  mv.xy += d * pcWidth;",
      "  mv.z -= pcWidth * 0.5;",
      "  gl_Position = projectionMatrix * mv;",
      "}"
    ].join("\n"),
    // 캔버스에 sRGB 숫자를 그대로 쓴다(색 공간 변환 chunk를 넣지 않는다).
    fragmentShader: "uniform vec3 pcColor;\nvoid main() { gl_FragColor = vec4( pcColor, 1.0 ); }",
    side: BackSide
  });
  hullMaterials.set(key, material);
  return material;
}

const hullGeometries = new WeakMap<BufferGeometry, BufferGeometry>();

/** 위치가 같은 정점을 합치고 법선을 다시 구한다. 각진 모서리에서 hull이 갈라지지 않게 한다. */
export function hullGeometry(geometry: BufferGeometry): BufferGeometry {
  const cached = hullGeometries.get(geometry);
  if (cached) return cached;
  const copy = geometry.clone();
  for (const name of Object.keys(copy.attributes)) {
    if (name !== "position") copy.deleteAttribute(name);
  }
  const merged = mergeVertices(copy, 1e-3);
  merged.computeVertexNormals();
  copy.dispose();
  hullGeometries.set(geometry, merged);
  return merged;
}

// ---------- 조립 도우미 ----------

export interface MeshOptions {
  /** 외곽선 굵기(1x px). false면 외곽선이 없다. 기본은 팔레트 width1x */
  outline?: number | false;
  outlineColor?: string;
  /** 열린 껍질(머리카락 덮개 등)은 양면으로 칠한다 */
  doubleSide?: boolean;
  /** 빛을 받지 않는 단색으로 칠한다(ramp 기본색) */
  flat?: boolean;
}

/** toon mesh + 외곽선 hull. 반환한 Group의 위치·회전·크기를 바꾸면 둘이 함께 움직인다. */
export function toonMesh(geometry: BufferGeometry, rampName: RampName | Ramp, options: MeshOptions = {}): Group {
  const group = new Group();
  const side = options.doubleSide ? DoubleSide : FrontSide;
  const material = options.flat ? flatMaterial(ramp(rampName)[1], side) : toonMaterial(rampName, side);
  group.add(new Mesh(geometry, material));
  const width = options.outline === undefined ? OUTLINE_WIDTH : options.outline;
  if (width !== false && width > 0) {
    const hull = new Mesh(hullGeometry(geometry), hullMaterial(width, options.outlineColor));
    hull.renderOrder = -1;
    group.add(hull);
  }
  return group;
}

/** 외곽선 없는 단색 mesh */
export function flatMesh(geometry: BufferGeometry, color: string): Mesh {
  return new Mesh(geometry, flatMaterial(color));
}

export function place<T extends Object3D>(object: T, x: number, y: number, z = 0, options: {
  scale?: number | [number, number, number]; rotZ?: number; rotX?: number; rotY?: number;
} = {}): T {
  object.position.set(x, y, z);
  if (options.scale !== undefined) {
    if (typeof options.scale === "number") object.scale.setScalar(options.scale);
    else object.scale.set(...options.scale);
  }
  if (options.rotX) object.rotation.x = options.rotX;
  if (options.rotY) object.rotation.y = options.rotY;
  if (options.rotZ) object.rotation.z = options.rotZ;
  return object;
}

export function group(...children: Object3D[]): Group {
  const g = new Group();
  for (const child of children) g.add(child);
  return g;
}
