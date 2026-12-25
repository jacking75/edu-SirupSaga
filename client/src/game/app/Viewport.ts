// 게임 루트 DOM: 검은 띠 위에 field canvas와 DOM UI 루트를 같은 자리에 겹친다(4.1절, CL06).
// - canvas: CSS 크기 = 물리 크기 / DPR이고 renderer는 논리 W×H에 setPixelRatio(k·DPR)로 그린다.
// - UI 루트: 논리 W×H 고정 크기 요소에 transform: scale(k)를 걸어 canvas와 같은 좌표계를 쓴다.
// 창 크기·DPR이 바뀌면 다시 계산해 구독자에게 알린다. three.js를 import하지 않는다.
import { computeViewportFit, DEFAULT_RESOLUTION, type Resolution, type ViewportFit } from "./resolution";

export class Viewport {
  readonly element: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  /** 논리 좌표계의 DOM UI 루트(W×H, scale(k)) */
  readonly uiRoot: HTMLDivElement;
  private resolution: Resolution;
  private current: ViewportFit;
  private readonly listeners = new Set<(fit: ViewportFit) => void>();
  private dprQuery?: MediaQueryList;
  private readonly onResize = () => this.refresh();

  constructor(host: HTMLElement, resolution: Resolution = DEFAULT_RESOLUTION) {
    this.resolution = resolution;
    this.element = document.createElement("div");
    this.element.className = "game-viewport";
    this.canvas = document.createElement("canvas");
    this.canvas.className = "game-canvas";
    this.uiRoot = document.createElement("div");
    this.uiRoot.className = "game-ui";
    this.element.append(this.canvas, this.uiRoot);
    host.replaceChildren(this.element);
    this.current = this.measure();
    this.apply();
    window.addEventListener("resize", this.onResize);
    this.watchDpr();
  }

  get fit(): ViewportFit {
    return this.current;
  }

  /** 맞춤이 바뀔 때마다 호출된다. 반환 함수로 해제한다. */
  onChange(listener: (fit: ViewportFit) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** client px → 논리 화면 px. 게임 화면(검은 띠 제외) 밖이면 undefined다(allowOutside면 밖도 돌려준다). */
  toLogical(clientX: number, clientY: number, allowOutside = false): { x: number; y: number } | undefined {
    const fit = this.current;
    const x = (clientX - fit.left) * fit.width / fit.cssWidth;
    const y = (clientY - fit.top) * fit.height / fit.cssHeight;
    return allowOutside || x >= 0 && y >= 0 && x <= fit.width && y <= fit.height ? { x, y } : undefined;
  }

  /** UI 서비스가 쓰는 논리 좌표 공간 */
  get space(): { width: number; height: number; toLogical: (clientX: number, clientY: number, allowOutside?: boolean) => { x: number; y: number } | undefined } {
    return { width: this.current.width, height: this.current.height, toLogical: (x, y, outside) => this.toLogical(x, y, outside) };
  }

  setResolution(resolution: Resolution): void {
    this.resolution = resolution;
    this.refresh();
  }

  refresh(): void {
    this.current = this.measure();
    this.apply();
    for (const listener of this.listeners) listener(this.current);
  }

  dispose(): void {
    window.removeEventListener("resize", this.onResize);
    this.dprQuery?.removeEventListener("change", this.onDprChange);
    this.listeners.clear();
    this.element.remove();
  }

  private measure(): ViewportFit {
    return computeViewportFit(this.resolution, window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  }

  private apply(): void {
    const fit = this.current;
    const box = (element: HTMLElement) => {
      element.style.left = `${fit.left}px`;
      element.style.top = `${fit.top}px`;
    };
    box(this.canvas);
    this.canvas.style.width = `${fit.cssWidth}px`;
    this.canvas.style.height = `${fit.cssHeight}px`;
    box(this.uiRoot);
    this.uiRoot.style.width = `${fit.width}px`;
    this.uiRoot.style.height = `${fit.height}px`;
    // canvas CSS 폭과 정확히 같은 배율을 쓴다(k와 물리 px 내림 차이 1px 미만).
    this.uiRoot.style.transform = `scale(${fit.cssWidth / fit.width}, ${fit.cssHeight / fit.height})`;
  }

  // 브라우저 확대/모니터 이동으로 DPR만 바뀌면 resize가 오지 않을 수 있다.
  private readonly onDprChange = () => {
    this.watchDpr();
    this.refresh();
  };

  private watchDpr(): void {
    this.dprQuery?.removeEventListener("change", this.onDprChange);
    if (typeof window.matchMedia !== "function") return;
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this.dprQuery.addEventListener("change", this.onDprChange);
  }
}
