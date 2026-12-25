// WebGLRenderer·scene·카메라·sprite batch·층·글자 atlas·리그 캐시를 묶는 렌더러다(CL06).
// 프레임마다: beginFrame() → (장면이 sprites.push / rigs.draw / text.get) → render().
// 저장소(state)를 import하지 않는다. 장면·actor 표현(CL08~CL10)이 저장소를 읽어 push한다.
import { Color, Scene, SRGBColorSpace, WebGLRenderer } from "three";
import type { ViewportFit } from "../app/resolution";
import { Camera } from "./Camera";
import { Layers } from "./Layers";
import { RigRenderer } from "./Rig";
import { SpriteBatch } from "./SpriteBatch";
import { BitmapText } from "./text/BitmapText";

export interface RenderStats {
  /** WebGL draw call 수(sprite run + 층 객체) */
  drawCalls: number;
  triangles: number;
  sprites: number;
  spriteRuns: number;
  /** 정렬을 건너뛰었는지 */
  presorted: boolean;
  /** three.js가 GPU에 둔 texture·geometry·program 수 */
  textures: number;
  geometries: number;
  programs: number;
  rigPoseEvaluations: number;
  rigCacheHits: number;
}

export interface RendererOptions {
  /** 배경색(맵 visual이 없을 때 하늘색) */
  clearColor?: number;
  /** 시작 sprite 용량 */
  spriteCapacity?: number;
}

export class Renderer {
  readonly three: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: Camera;
  readonly sprites: SpriteBatch;
  readonly layers: Layers;
  readonly text: BitmapText;
  readonly rigs = new RigRenderer();
  private fit: ViewportFit;
  private last: RenderStats = emptyStats();

  constructor(canvas: HTMLCanvasElement, fit: ViewportFit, options: RendererOptions = {}) {
    this.three = new WebGLRenderer({ canvas, antialias: false, alpha: false, premultipliedAlpha: true, powerPreference: "high-performance" });
    this.three.outputColorSpace = SRGBColorSpace;
    this.three.setClearColor(new Color(options.clearColor ?? 0x9fd8f5), 1);
    this.three.sortObjects = true;
    this.scene.matrixWorldAutoUpdate = true;
    this.fit = fit;
    this.camera = new Camera(fit.width, fit.height);
    this.sprites = new SpriteBatch(this.scene, options.spriteCapacity);
    this.layers = new Layers(this.scene);
    // 글자 atlas 해상도는 sprite atlas와 같은 기준(k·DPR > 1.25 → 2배)이다.
    this.text = new BitmapText(this.three, { resolution: fit.atlasScale });
    this.applyFit(fit);
  }

  get viewportFit(): ViewportFit { return this.fit; }
  get stats(): RenderStats { return this.last; }

  /** 창 맞춤이 바뀌면 부른다. 논리 해상도는 그대로 두고 물리 해상도만 바꾼다. */
  applyFit(fit: ViewportFit): void {
    this.fit = fit;
    this.three.setPixelRatio(fit.pixelRatio);
    this.three.setSize(fit.width, fit.height, false);
    if (this.camera.viewWidth !== fit.width || this.camera.viewHeight !== fit.height) this.camera.setViewSize(fit.width, fit.height);
    this.camera.setPixelScale(fit.pixelRatio);
    this.sprites.pixelSnap.value = fit.pixelRatio;
  }

  beginFrame(): void {
    this.sprites.begin();
    this.text.beginFrame();
    this.rigs.beginFrame();
  }

  render(): RenderStats {
    this.text.flush();
    this.sprites.end(this.layers.sorted());
    this.three.render(this.scene, this.camera.three);
    const info = this.three.info;
    const batch = this.sprites.stats;
    this.last = {
      drawCalls: info.render.calls, triangles: info.render.triangles,
      sprites: batch.sprites, spriteRuns: batch.runs, presorted: batch.presorted,
      textures: info.memory.textures, geometries: info.memory.geometries, programs: info.programs?.length ?? 0,
      rigPoseEvaluations: this.rigs.poseEvaluations, rigCacheHits: this.rigs.cacheHits
    };
    return this.last;
  }

  dispose(): void {
    this.sprites.dispose();
    this.text.dispose();
    this.three.dispose();
  }
}

function emptyStats(): RenderStats {
  return { drawCalls: 0, triangles: 0, sprites: 0, spriteRuns: 0, presorted: true, textures: 0, geometries: 0, programs: 0, rigPoseEvaluations: 0, rigCacheHits: 0 };
}
