// 미니맵(CL08, 4.1절). 지역·맵 이름 2줄 + 지형 축소도 + 점.
//
// - 섬 윤곽(체인 윗면~몸통 아래 끝)·사다리·로프를 맵 진입 때 한 번 OffscreenCanvas(없으면 canvas)에 그려 캐시한다.
// - 점은 update(dots)마다 캐시 그림 위에 다시 그린다. 호출자는 프레임마다 불러도 되며 100ms보다 자주 오면 건너뛴다.
//   색: 자신 노랑, 파티 주황, 타인 빨강, NPC 초록, 포탈 파랑(4.1절).
// - 크기: 최대 260×190(이름 2줄 포함). 맵 카메라 한계 비율을 유지해 줄인다. HUD 배치(왼쪽 위·접기 M 키)는 CL15가 정한다.
// - 출력은 DOM element다. HUD(CL15)가 UI 루트에 붙인다. 개발 장면은 왼쪽 위에 둔다.
import type { TerrainChain } from "./terrainLayout";
import type { CameraRect } from "./mapVisualData";

export type MinimapDotKind = "me" | "party" | "other" | "npc" | "portal";
export interface MinimapDot { x: number; y: number; kind: MinimapDotKind }

export const MINIMAP_MAX_WIDTH = 260;
export const MINIMAP_MAX_HEIGHT = 190;
const HEADER_HEIGHT = 34;
const PAD = 6;

const DOT_STYLE: Record<MinimapDotKind, { color: string; radius: number }> = {
  portal: { color: "#3a8cff", radius: 2.5 },
  npc: { color: "#3ccf4e", radius: 2.5 },
  other: { color: "#ff4a4a", radius: 2.5 },
  party: { color: "#ff9a2a", radius: 3 },
  me: { color: "#ffe23a", radius: 3.5 }
};
const DOT_ORDER: MinimapDotKind[] = ["portal", "npc", "other", "party", "me"];

export interface MinimapGeometry {
  limits: CameraRect;
  chains: readonly TerrainChain[];
  ladders: readonly { x: number; y1: number; y2: number; kind: string }[];
}

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export class Minimap {
  readonly element: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly title: HTMLDivElement;
  private readonly subtitle: HTMLDivElement;
  private cache: OffscreenCanvas | HTMLCanvasElement | null = null;
  private scale = 1;
  private limits: CameraRect = { left: 0, right: 1, top: 0, bottom: 1 };
  private lastDraw = -Infinity;

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "minimap";
    Object.assign(this.element.style, {
      position: "absolute", left: "6px", top: "6px", padding: "4px 6px 6px", background: "rgba(20, 28, 40, 0.72)",
      border: "1px solid rgba(255,255,255,0.35)", borderRadius: "8px", color: "#fff", pointerEvents: "none",
      font: "12px/1.3 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif", boxSizing: "border-box",
      maxWidth: `${MINIMAP_MAX_WIDTH}px`
    });
    this.title = document.createElement("div");
    this.title.style.cssText = "font-size:11px;opacity:0.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    this.subtitle = document.createElement("div");
    this.subtitle.style.cssText = "font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:3px";
    this.canvas = document.createElement("canvas");
    this.canvas.style.display = "block";
    this.context = this.canvas.getContext("2d")!;
    this.element.append(this.title, this.subtitle, this.canvas);
  }

  /** 맵 진입 때 한 번 부른다. 지형 축소도를 그려 캐시한다. */
  setMap(areaName: string, mapName: string, geometry: MinimapGeometry): void {
    this.title.textContent = areaName || " ";
    this.subtitle.textContent = mapName;
    const { limits } = geometry;
    this.limits = limits;
    const mapW = Math.max(1, limits.right - limits.left);
    const mapH = Math.max(1, limits.bottom - limits.top);
    const maxW = MINIMAP_MAX_WIDTH - PAD * 2;
    const maxH = MINIMAP_MAX_HEIGHT - HEADER_HEIGHT - PAD * 2;
    this.scale = Math.min(maxW / mapW, maxH / mapH);
    const width = Math.max(40, Math.round(mapW * this.scale));
    const height = Math.max(24, Math.round(mapH * this.scale));
    this.element.style.width = `${Math.max(width + PAD * 2, 120)}px`;
    const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;

    const cache = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(this.canvas.width, this.canvas.height) : document.createElement("canvas");
    cache.width = this.canvas.width;
    cache.height = this.canvas.height;
    const g = cache.getContext("2d") as Canvas2D;
    g.scale(dpr, dpr);
    g.fillStyle = "rgba(120, 180, 220, 0.35)";
    g.fillRect(0, 0, width, height);
    const sx = (x: number) => (x - limits.left) * this.scale;
    const sy = (y: number) => (y - limits.top) * this.scale;
    for (const chain of geometry.chains) {
      const pts = chain.points;
      const bottom = Math.min(chain.bottom, limits.bottom);
      g.beginPath();
      g.moveTo(sx(pts[0].x), sy(pts[0].y));
      for (const p of pts) g.lineTo(sx(p.x), sy(p.y));
      if (chain.kind === "plank") {
        for (let i = pts.length - 1; i >= 0; i -= 1) g.lineTo(sx(pts[i].x), sy(pts[i].y + 8));
      } else if (chain.kind === "ground") {
        g.lineTo(sx(pts[pts.length - 1].x), sy(bottom));
        g.lineTo(sx(pts[0].x), sy(bottom));
      } else {
        for (let i = pts.length - 1; i >= 0; i -= 1) g.lineTo(sx(pts[i].x), sy(pts[i].y + chain.thickness));
      }
      g.closePath();
      g.fillStyle = chain.kind === "plank" ? "#b98a55" : "#8a6038";
      g.fill();
      g.beginPath();
      g.moveTo(sx(pts[0].x), sy(pts[0].y));
      for (const p of pts) g.lineTo(sx(p.x), sy(p.y));
      g.strokeStyle = chain.kind === "plank" ? "#e0c090" : "#8fe070";
      g.lineWidth = 2;
      g.stroke();
    }
    for (const ladder of geometry.ladders) {
      g.beginPath();
      g.moveTo(sx(ladder.x), sy(ladder.y1));
      g.lineTo(sx(ladder.x), sy(ladder.y2));
      g.strokeStyle = ladder.kind === "rope" ? "#e6cf9a" : "#f0d080";
      g.lineWidth = ladder.kind === "rope" ? 1 : 2;
      g.stroke();
    }
    this.cache = cache;
    this.lastDraw = -Infinity;
    this.update([], 0);
  }

  /** 점을 다시 그린다. nowMs가 지난 그리기보다 100ms 안이면 건너뛴다(force면 항상). */
  update(dots: readonly MinimapDot[], nowMs: number, force = false): void {
    if (!this.cache) return;
    if (!force && nowMs - this.lastDraw < 100) return;
    this.lastDraw = nowMs;
    const g = this.context;
    const dpr = this.canvas.width / Math.max(1, parseFloat(this.canvas.style.width) || this.canvas.width);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.cache, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const kind of DOT_ORDER) {
      const style = DOT_STYLE[kind];
      g.fillStyle = style.color;
      g.strokeStyle = "rgba(0,0,0,0.65)";
      g.lineWidth = 1;
      for (const dot of dots) {
        if (dot.kind !== kind) continue;
        const x = (dot.x - this.limits.left) * this.scale;
        const y = (dot.y - this.limits.top) * this.scale - style.radius;
        g.beginPath();
        g.arc(x, y, style.radius, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }
  }

  dispose(): void {
    this.element.remove();
    this.cache = null;
  }
}
