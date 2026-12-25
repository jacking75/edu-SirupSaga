// 이름표·말풍선·피해 숫자 글자를 WebGL에서 그리기 위한 문자열 동적 atlas다(CL06).
//
// - 문자열 하나(글자 하나가 아님)를 (text, style) 단위로 2D canvas에 그려 2048² atlas에 shelf packing으로 넣는다.
//   한글 조합·자간·외곽선을 브라우저 글꼴 엔진에 맡기기 위해서다.
// - 새로 그린 사각형만 copyTextureToTexture로 GPU에 올린다. 전체 업로드(16MB)는 처음과 재배치 때만 한다.
// - 자리가 없으면 이번 프레임에 쓰지 않은 문자열을 오래된 순(LRU)으로 버리고 남은 문자열을 다시 배치한다.
//   그래서 frame(UV)은 프레임마다 get()으로 다시 받아야 하고 프레임을 넘겨 보관하면 안 된다.
// - 글꼴은 웹 안전 한글 고딕 글꼴 목록을 쓴다. 라이선스를 확인한 웹폰트는 6.6절에 따라 CL13에서 바꾼다.
// - 숫자 피해 표시는 빌드된 숫자 sprite를 쓰는 것이 계획이다(CL12). 이 atlas는 그 전의 대체와 한글 문자열용이다.
import { Box2, LinearFilter, SRGBColorSpace, Texture, Vector2, type WebGLRenderer } from "three";
import type { AtlasFrame } from "../Atlas";

export const TEXT_ATLAS_SIZE = 2048;
export const KOREAN_GOTHIC_FONT_STACK = `"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", "Nanum Gothic", "나눔고딕", sans-serif`;

export interface TextStyle {
  /** 글자 크기(세계 px) */
  size: number;
  weight?: number | "normal" | "bold";
  color: string;
  fontFamily?: string;
  /** 짙은 외곽선(피해 숫자 등) */
  outline?: { color: string; width: number };
  /** 둥근 사각형 바탕(이름표) */
  background?: { color: string; radius: number; padX: number; padY: number };
  /** 아래 → 위 세로 그라데이션 글자색(피해 숫자). color 대신 쓴다. */
  gradient?: [string, string];
}

/** 4.4절 이름표: 검은 반투명 둥근 사각형 + 흰 글자 */
export const NAME_TAG_STYLE: TextStyle = {
  size: 12, weight: "normal", color: "#ffffff",
  background: { color: "rgba(0, 0, 0, 0.55)", radius: 4, padX: 5, padY: 2 }
};
/** NPC 이름표: 노란 글자 */
export const NPC_NAME_TAG_STYLE: TextStyle = { ...NAME_TAG_STYLE, color: "#ffe14a" };
/** 피해 숫자 대체: 주황 그라데이션 + 짙은 외곽선(4.4절) */
export const DAMAGE_TEXT_STYLE: TextStyle = {
  size: 24, weight: "bold", color: "#ffb030", gradient: ["#ff7a00", "#ffd84a"], outline: { color: "#3a1600", width: 3 }
};

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
type AnyContext = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

interface Entry {
  key: string;
  text: string;
  style: TextStyle;
  /** atlas px */
  x: number;
  y: number;
  w: number;
  h: number;
  lastUsed: number;
  frame: AtlasFrame;
}

interface Shelf { y: number; height: number; x: number }

export interface BitmapTextStats {
  strings: number;
  shelves: number;
  usedHeight: number;
  /** GPU 메모리 추정(2048²×4) */
  bytes: number;
  uploads: number;
  repacks: number;
  dropped: number;
}

export class BitmapText {
  readonly texture: Texture;
  /** 세계 px당 atlas px(1x atlas면 1, 2x면 2) */
  readonly resolution: number;
  private readonly canvas: AnyCanvas;
  private readonly ctx: AnyContext;
  private readonly measureCtx: AnyContext;
  private readonly entries = new Map<string, Entry>();
  private shelves: Shelf[] = [];
  private frameNo = 0;
  private dirty: Box2 | null = null;
  private fullUpload = true;
  private readonly source: Texture;
  private counters = { uploads: 0, repacks: 0, dropped: 0 };

  constructor(private readonly renderer: WebGLRenderer, options: { resolution?: number } = {}) {
    this.resolution = options.resolution ?? 1;
    this.canvas = createCanvas(TEXT_ATLAS_SIZE, TEXT_ATLAS_SIZE);
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: false }) as AnyContext;
    this.measureCtx = createCanvas(4, 4).getContext("2d") as AnyContext;
    this.texture = new Texture(this.canvas as unknown as HTMLCanvasElement);
    this.texture.name = "bitmap-text";
    this.texture.flipY = false;
    this.texture.premultiplyAlpha = true;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.colorSpace = SRGBColorSpace;
    // 부분 업로드의 원본. GPU에 올리지 않고 canvas를 가리키는 용도로만 쓴다.
    this.source = new Texture(this.canvas as unknown as HTMLCanvasElement);
  }

  /** 프레임 시작에 부른다. 이번 프레임에 get()한 문자열은 버리지 않는다. */
  beginFrame(): void {
    this.frameNo += 1;
  }

  /**
   * 문자열 frame. origin은 위 가운데(이름표를 발 아래에 놓기 좋게)다.
   * atlas가 가득 차 이번 프레임에 쓴 문자열만으로도 자리가 없으면 undefined다.
   */
  get(text: string, style: TextStyle): AtlasFrame | undefined {
    const key = `${styleKey(style)}\u0000${text}`;
    let entry = this.entries.get(key);
    if (!entry) {
      entry = this.add(key, text, style);
      if (!entry) return undefined;
    }
    entry.lastUsed = this.frameNo;
    return entry.frame;
  }

  /** 그리기 전에 부른다. 새로 그린 영역을 GPU에 올린다. */
  flush(): void {
    if (this.fullUpload) {
      this.texture.needsUpdate = true;
      this.fullUpload = false;
      this.dirty = null;
      this.counters.uploads += 1;
      return;
    }
    if (!this.dirty) return;
    // texture가 아직 GPU에 없으면 initTexture가 canvas 전체를 올린다.
    this.renderer.initTexture(this.texture);
    const box = this.dirty;
    this.renderer.copyTextureToTexture(this.source, this.texture, box, new Vector2(box.min.x, box.min.y));
    this.dirty = null;
    this.counters.uploads += 1;
  }

  stats(): BitmapTextStats {
    const usedHeight = this.shelves.reduce((max, shelf) => Math.max(max, shelf.y + shelf.height), 0);
    return {
      strings: this.entries.size, shelves: this.shelves.length, usedHeight,
      bytes: TEXT_ATLAS_SIZE * TEXT_ATLAS_SIZE * 4, ...this.counters
    };
  }

  dispose(): void {
    this.texture.dispose();
    this.entries.clear();
  }

  private add(key: string, text: string, style: TextStyle): Entry | undefined {
    const size = this.measure(text, style);
    let place = this.allocate(size.w, size.h);
    if (!place) {
      this.evictAndRepack();
      place = this.allocate(size.w, size.h);
      if (!place) {
        this.counters.dropped += 1;
        return undefined;
      }
    }
    const entry: Entry = { key, text, style, x: place.x, y: place.y, w: size.w, h: size.h, lastUsed: this.frameNo, frame: undefined as unknown as AtlasFrame };
    this.draw(entry);
    this.entries.set(key, entry);
    return entry;
  }

  private measure(text: string, style: TextStyle): { w: number; h: number; textWidth: number } {
    const r = this.resolution;
    this.measureCtx.font = fontOf(style, r);
    const textWidth = Math.ceil(this.measureCtx.measureText(text).width);
    const pad = padOf(style, r);
    // 둘레에 투명 1px를 남겨 이웃 문자열이 선형 필터로 번지지 않게 한다.
    const w = Math.min(TEXT_ATLAS_SIZE, textWidth + pad.x * 2 + 2);
    const h = Math.ceil(style.size * r * 1.3) + pad.y * 2 + 2;
    return { w, h, textWidth };
  }

  private allocate(w: number, h: number): { x: number; y: number } | undefined {
    // 높이가 맞는(1.5배 이하) shelf 중 자리가 있는 첫 shelf
    for (const shelf of this.shelves) {
      if (h <= shelf.height && shelf.height <= h * 1.5 + 4 && shelf.x + w <= TEXT_ATLAS_SIZE) {
        const place = { x: shelf.x, y: shelf.y };
        shelf.x += w;
        return place;
      }
    }
    const top = this.shelves.reduce((max, shelf) => Math.max(max, shelf.y + shelf.height), 0);
    const height = Math.ceil(h / 4) * 4;
    if (top + height > TEXT_ATLAS_SIZE || w > TEXT_ATLAS_SIZE) return undefined;
    this.shelves.push({ y: top, height, x: w });
    return { x: 0, y: top };
  }

  /** 이번 프레임에 쓰지 않은 문자열을 오래된 순으로 절반까지 버리고 남은 문자열을 처음부터 다시 배치한다. */
  private evictAndRepack(): void {
    const all = [...this.entries.values()].sort((a, b) => a.lastUsed - b.lastUsed);
    const removable = all.filter(entry => entry.lastUsed < this.frameNo);
    const removeCount = Math.max(removable.length > 0 ? 1 : 0, Math.min(removable.length, Math.ceil(all.length / 2)));
    for (const entry of removable.slice(0, removeCount)) this.entries.delete(entry.key);
    const keep = [...this.entries.values()].sort((a, b) => b.h - a.h);
    this.shelves = [];
    this.ctx.clearRect(0, 0, TEXT_ATLAS_SIZE, TEXT_ATLAS_SIZE);
    this.entries.clear();
    for (const entry of keep) {
      const place = this.allocate(entry.w, entry.h);
      if (!place) continue;
      entry.x = place.x;
      entry.y = place.y;
      this.draw(entry);
      this.entries.set(entry.key, entry);
    }
    this.fullUpload = true;
    this.counters.repacks += 1;
  }

  private draw(entry: Entry): void {
    const ctx = this.ctx;
    const r = this.resolution;
    const style = entry.style;
    const pad = padOf(style, r);
    const x = entry.x + 1;
    const y = entry.y + 1;
    const w = entry.w - 2;
    const h = entry.h - 2;
    ctx.clearRect(entry.x, entry.y, entry.w, entry.h);
    if (style.background) {
      ctx.fillStyle = style.background.color;
      roundRect(ctx, x, y, w, h, style.background.radius * r);
      ctx.fill();
    }
    ctx.font = fontOf(style, r);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cx = x + w / 2;
    const cy = y + h / 2 + style.size * r * 0.05;
    if (style.outline) {
      ctx.lineJoin = "round";
      ctx.lineWidth = style.outline.width * 2 * r;
      ctx.strokeStyle = style.outline.color;
      ctx.strokeText(entry.text, cx, cy);
    }
    if (style.gradient) {
      const gradient = ctx.createLinearGradient(0, y + h - pad.y, 0, y + pad.y);
      gradient.addColorStop(0, style.gradient[0]);
      gradient.addColorStop(1, style.gradient[1]);
      ctx.fillStyle = gradient;
    } else {
      ctx.fillStyle = style.color;
    }
    ctx.fillText(entry.text, cx, cy);
    // origin을 atlas px 정수로 두어 배율 1에서 글자가 반 px에 걸려 흐려지지 않게 한다.
    entry.frame = {
      texture: this.texture,
      u0: x / TEXT_ATLAS_SIZE, v0: y / TEXT_ATLAS_SIZE, u1: (x + w) / TEXT_ATLAS_SIZE, v1: (y + h) / TEXT_ATLAS_SIZE,
      width: w / r, height: h / r, origin: [Math.floor(w / 2) / r, 0]
    };
    if (!this.fullUpload) {
      const box = this.dirty ?? new Box2(new Vector2(entry.x, entry.y), new Vector2(entry.x, entry.y));
      box.expandByPoint(new Vector2(entry.x, entry.y));
      box.expandByPoint(new Vector2(entry.x + entry.w, entry.y + entry.h));
      this.dirty = box;
    }
  }
}

function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function fontOf(style: TextStyle, resolution: number): string {
  return `${style.weight ?? "normal"} ${style.size * resolution}px ${style.fontFamily ?? KOREAN_GOTHIC_FONT_STACK}`;
}

function padOf(style: TextStyle, resolution: number): { x: number; y: number } {
  const outline = style.outline ? Math.ceil(style.outline.width * resolution) : 0;
  const bg = style.background;
  return {
    x: Math.ceil((bg ? bg.padX : 0) * resolution) + outline,
    y: Math.ceil((bg ? bg.padY : 0) * resolution) + outline
  };
}

const styleKeys = new WeakMap<TextStyle, string>();

/** 같은 style 객체는 한 번만 직렬화한다. style 객체는 만든 뒤 고치지 않는다. */
function styleKey(style: TextStyle): string {
  let key = styleKeys.get(style);
  if (key === undefined) {
    key = JSON.stringify(style);
    styleKeys.set(style, key);
  }
  return key;
}

function roundRect(ctx: AnyContext, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
