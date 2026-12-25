// 개발 overlay: fps, 프레임 간격·CPU 시간(평균/p95/p99), draw call, sprite 수, texture 메모리, JS heap·GC 추정, visual index 누락 수(CL06·CL27).
// 개발 장면에서만 쓴다. 측정값은 headless 측정을 위해 window.__sirupRenderStats와
// document.documentElement.dataset.renderStats(JSON)에도 쓴다.
// CL27: 0.25초마다 한 줄씩(최대 4800줄 = 20분) 기록하고 window.__sirupPerfCsv()로 CSV를 돌려준다. `?csv=1`이면 내려받기 단추를 둔다.
// GC 횟수는 브라우저 API로 직접 얻을 수 없어(Chrome performance.memory만 있음) 기록 사이 JS heap이 1MB 넘게 줄어든 횟수로 추정한다.
import type { AssetLoader } from "../assets/AssetLoader";
import type { VisualIndex } from "../assets/VisualIndex";
import type { Renderer } from "../render/Renderer";

const WINDOW = 240;

/** 최근 WINDOW 프레임의 간격·CPU 시간 */
export class FrameTimer {
  private readonly intervals = new Float64Array(WINDOW);
  private readonly cpu = new Float64Array(WINDOW);
  private count = 0;
  private cursor = 0;
  total = 0;

  record(intervalMs: number, cpuMs: number): void {
    this.intervals[this.cursor] = intervalMs;
    this.cpu[this.cursor] = cpuMs;
    this.cursor = (this.cursor + 1) % WINDOW;
    this.count = Math.min(WINDOW, this.count + 1);
    this.total += 1;
  }

  summary(): FrameSummary {
    const n = this.count;
    if (n === 0) return { frames: 0, fps: 0, intervalAvg: 0, intervalP95: 0, intervalP99: 0, cpuAvg: 0, cpuP95: 0, cpuP99: 0 };
    const intervals = Array.from(this.intervals.subarray(0, n));
    const cpu = Array.from(this.cpu.subarray(0, n));
    const intervalAvg = average(intervals);
    return {
      frames: this.total, fps: intervalAvg > 0 ? 1000 / intervalAvg : 0,
      intervalAvg, intervalP95: percentile(intervals, 0.95), intervalP99: percentile(intervals, 0.99),
      cpuAvg: average(cpu), cpuP95: percentile(cpu, 0.95), cpuP99: percentile(cpu, 0.99)
    };
  }
}

export interface FrameSummary {
  frames: number;
  fps: number;
  /** rAF 간격(ms) */
  intervalAvg: number;
  intervalP95: number;
  intervalP99: number;
  /** 장면 갱신 + render() 호출의 CPU 시간(ms). GPU 완료 시간은 포함하지 않는다. */
  cpuAvg: number;
  cpuP95: number;
  cpuP99: number;
}

export interface OverlaySources {
  renderer?: Renderer;
  loader?: AssetLoader;
  index?: VisualIndex;
  /** 장면별 추가 줄 */
  extra?: () => Record<string, string | number>;
}

export interface DebugSnapshot {
  scene: string;
  frame: FrameSummary;
  render?: Renderer["stats"];
  fit?: { width: number; height: number; k: number; dpr: number; atlasScale: number; canvas: string };
  textureBytes: { atlases: number; text: number };
  missing?: ReturnType<VisualIndex["missingCounts"]>;
  /** JS heap 사용량(byte, Chrome만) */
  heapBytes?: number;
  /** heap이 1MB 넘게 줄어든 횟수(GC 추정) */
  gcEstimate: number;
  extra: Record<string, string | number>;
}

const CSV_COLUMNS = ["t_ms", "fps", "interval_avg", "interval_p95", "interval_p99", "cpu_avg", "cpu_p95", "cpu_p99", "draw_calls", "sprites", "triangles", "atlas_mb", "text_mb", "gpu_textures", "heap_mb", "gc_estimate"] as const;
const CSV_MAX_ROWS = 4800;

export class DebugOverlay {
  readonly element: HTMLPreElement;
  readonly timer = new FrameTimer();
  private sources: OverlaySources = {};
  private lastUpdate = 0;
  private readonly rows: string[] = [];
  private readonly startedAt = performance.now();
  private lastHeap = 0;
  private gcEstimate = 0;

  constructor(parent: HTMLElement, private readonly sceneName: string) {
    this.element = document.createElement("pre");
    this.element.className = "debug-overlay";
    this.element.setAttribute("aria-hidden", "true");
    parent.append(this.element);
    (window as unknown as { __sirupPerfCsv?: () => string }).__sirupPerfCsv = () => this.csv();
    if (new URLSearchParams(location.search).get("csv") === "1") {
      const button = document.createElement("button");
      button.textContent = "성능 CSV 내려받기";
      button.style.cssText = "position:absolute;right:8px;top:8px;z-index:9999";
      button.addEventListener("click", () => {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([this.csv()], { type: "text/csv" }));
        link.download = `sirup-perf-${this.sceneName}-${Date.now()}.csv`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      });
      parent.append(button);
    }
  }

  /** 기록한 측정값 CSV(머리줄 포함) */
  csv(): string {
    return `${[CSV_COLUMNS.join(","), ...this.rows].join("\n")}\n`;
  }

  attach(sources: OverlaySources): void {
    this.sources = { ...this.sources, ...sources };
  }

  /** 프레임마다 부른다. 표시는 0.25초마다 갱신한다. */
  sample(intervalMs: number, cpuMs: number, nowMs: number): void {
    this.timer.record(intervalMs, cpuMs);
    if (nowMs - this.lastUpdate < 250) return;
    this.lastUpdate = nowMs;
    this.publish();
  }

  /** 오류·안내 문구를 표시한다. */
  message(text: string): void {
    this.element.textContent = `[${this.sceneName}] ${text}`;
    document.documentElement.dataset.renderError = text;
  }

  snapshot(): DebugSnapshot {
    const { renderer, loader, index, extra } = this.sources;
    const fit = renderer?.viewportFit;
    return {
      scene: this.sceneName,
      frame: this.timer.summary(),
      render: renderer?.stats,
      fit: fit && {
        width: fit.width, height: fit.height, k: round(fit.k, 4), dpr: fit.devicePixelRatio, atlasScale: fit.atlasScale,
        canvas: `${fit.canvasWidth}x${fit.canvasHeight}`
      },
      textureBytes: { atlases: loader?.stats().loadedBytes ?? 0, text: renderer?.text.stats().bytes ?? 0 },
      missing: index?.missingCounts(),
      heapBytes: heapBytes(),
      gcEstimate: this.gcEstimate,
      extra: extra?.() ?? {}
    };
  }

  publish(): void {
    const heap = heapBytes();
    if (heap !== undefined) {
      if (this.lastHeap - heap > 1024 * 1024) this.gcEstimate += 1;
      this.lastHeap = heap;
    }
    const s = this.snapshot();
    const r = s.render;
    const f = s.frame;
    const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)}MB`;
    const lines = [
      `[${s.scene}] ${s.fit ? `${s.fit.width}×${s.fit.height} k=${s.fit.k} DPR=${s.fit.dpr} atlas@${s.fit.atlasScale}x canvas ${s.fit.canvas}` : ""}`,
      `fps ${f.fps.toFixed(1)}  frame ${f.intervalAvg.toFixed(2)}ms (p95 ${f.intervalP95.toFixed(2)} p99 ${f.intervalP99.toFixed(2)})  cpu ${f.cpuAvg.toFixed(2)}ms (p95 ${f.cpuP95.toFixed(2)} p99 ${f.cpuP99.toFixed(2)})`,
      r ? `draw calls ${r.drawCalls}  sprites ${r.sprites}  runs ${r.spriteRuns}  tris ${r.triangles}  rig pose ${r.rigPoseEvaluations}/hit ${r.rigCacheHits}` : "",
      `texture ${mb(s.textureBytes.atlases)} atlas + ${mb(s.textureBytes.text)} text${r ? `  gpu tex ${r.textures} geo ${r.geometries} prog ${r.programs}` : ""}${s.heapBytes !== undefined ? `  heap ${mb(s.heapBytes)} gc~${s.gcEstimate}` : ""}`,
      s.missing ? `visual 누락 ${Object.entries(s.missing).map(([kind, count]) => `${kind} ${count}`).join(" · ")}` : "",
      ...Object.entries(s.extra).map(([key, value]) => `${key}: ${value}`)
    ].filter(Boolean);
    this.element.textContent = lines.join("\n");
    const num = (value: number, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : "");
    this.rows.push([
      num(performance.now() - this.startedAt, 0), num(f.fps, 1), num(f.intervalAvg), num(f.intervalP95), num(f.intervalP99), num(f.cpuAvg), num(f.cpuP95), num(f.cpuP99),
      r ? String(r.drawCalls) : "", r ? String(r.sprites) : "", r ? String(r.triangles) : "",
      num(s.textureBytes.atlases / 1048576), num(s.textureBytes.text / 1048576), r ? String(r.textures) : "",
      s.heapBytes !== undefined ? num(s.heapBytes / 1048576) : "", String(s.gcEstimate)
    ].join(","));
    if (this.rows.length > CSV_MAX_ROWS) this.rows.shift();
    const json = JSON.stringify(s);
    (window as unknown as { __sirupRenderStats?: DebugSnapshot }).__sirupRenderStats = s;
    document.documentElement.dataset.renderStats = json;
  }

  dispose(): void {
    this.element.remove();
  }
}

function heapBytes(): number | undefined {
  return (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function round(value: number, digits: number): number {
  const m = 10 ** digits;
  return Math.round(value * m) / m;
}
