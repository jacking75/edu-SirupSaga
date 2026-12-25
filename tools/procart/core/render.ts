// shot 하나를 투명 배경으로 그려 2x premultiplied RGBA를 돌려준다.
//
// - 2x 크기의 ss배(초표본)로 그린 뒤 ss×ss 상자 평균으로 줄인다. MSAA를 쓰지 않아 GPU·드라이버 차이가 줄고,
//   상자 평균은 정수 연산이라 같은 입력이면 같은 바이트다.
// - 프레임버퍼 값은 premultiplied다(불투명 mesh는 alpha 1, 반투명 이펙트는 premultiplied 혼합).
//   straight alpha 변환과 PNG 인코딩은 실행기(render.mjs)가 Node에서 한다.
import { Mesh, Object3D, OrthographicCamera, SRGBColorSpace, Scene, WebGLRenderer } from "three";
import { createKeyLight } from "./toon.ts";
import type { Shot, ShotResult } from "./types.ts";

let renderer: WebGLRenderer | undefined;

function getRenderer(): WebGLRenderer {
  if (renderer) return renderer;
  const canvas = document.getElementById("render-canvas") as HTMLCanvasElement;
  renderer = new WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.autoClear = false;
  return renderer;
}

/** 초표본 배율. 큰 그림(배경)은 캔버스 상한 안에서 줄인다. */
export function superSample(width2x: number, height2x: number): number {
  const longest = Math.max(width2x, height2x);
  return longest <= 512 ? 4 : longest <= 1024 ? 3 : 2;
}

function disposeTree(root: Object3D): void {
  // 재질은 toon.ts가 캐시하므로 geometry(hull geometry 포함)만 GPU에서 내린다.
  root.traverse(object => {
    if (object instanceof Mesh) object.geometry.dispose();
  });
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** shot을 그려 2x premultiplied RGBA(위→아래)를 돌려준다. */
export function renderShotPixels(shot: Shot): { width: number; height: number; data: Uint8Array } {
  const [w1, h1] = shot.size;
  const [ox, oy] = shot.origin;
  if (!(w1 > 0 && h1 > 0)) throw new Error(`${shot.name}: 크기가 0이다`);
  const width = w1 * 2;
  const height = h1 * 2;
  const ss = superSample(width, height);
  const r = getRenderer();
  r.setSize(width * ss, height * ss, false);
  // 세계 1 단위 = 1x 1px. origin이 세계 원점이고 y는 위가 +다.
  const camera = new OrthographicCamera(-ox, w1 - ox, oy, oy - h1, -2000, 2000);
  camera.position.set(0, 0, 1000);
  camera.lookAt(0, 0, 0);
  r.setRenderTarget(null);
  r.clear(true, true, true);
  const light = createKeyLight();
  const layers = shot.layers();
  for (const layer of layers) {
    const scene = new Scene();
    scene.add(light, light.target, layer);
    r.clearDepth();
    r.render(scene, camera);
    scene.remove(light, light.target, layer);
  }
  const gl = r.getContext();
  const fullW = width * ss;
  const fullH = height * ss;
  const raw = new Uint8Array(fullW * fullH * 4);
  gl.readPixels(0, 0, fullW, fullH, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  for (const layer of layers) disposeTree(layer);

  // 상자 평균 축소 + 위아래 뒤집기(readPixels는 아래 행부터다)
  const out = new Uint8Array(width * height * 4);
  const n = ss * ss;
  for (let y = 0; y < height; y += 1) {
    const srcY0 = (height - 1 - y) * ss;
    for (let x = 0; x < width; x += 1) {
      let r0 = 0, g0 = 0, b0 = 0, a0 = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        let offset = ((srcY0 + sy) * fullW + x * ss) * 4;
        for (let sx = 0; sx < ss; sx += 1) {
          r0 += raw[offset]; g0 += raw[offset + 1]; b0 += raw[offset + 2]; a0 += raw[offset + 3];
          offset += 4;
        }
      }
      const o = (y * width + x) * 4;
      out[o] = Math.floor((r0 + (n >> 1)) / n);
      out[o + 1] = Math.floor((g0 + (n >> 1)) / n);
      out[o + 2] = Math.floor((b0 + (n >> 1)) / n);
      out[o + 3] = Math.floor((a0 + (n >> 1)) / n);
    }
  }
  return { width, height, data: out };
}

export function renderShot(shot: Shot): ShotResult {
  const { width, height, data } = renderShotPixels(shot);
  return { name: shot.name, size: shot.size, origin: shot.origin, meta: shot.meta, width, height, rgba: toBase64(data) };
}
