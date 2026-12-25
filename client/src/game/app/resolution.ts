// 논리 해상도 옵션과 창 맞춤(배율 k·검은 띠·canvas 물리 크기) 계산이다(4.1절, CL06).
// DOM·three.js에 의존하지 않는 순수 계산이다. 적용은 app/Viewport.ts가 한다.
import { chooseAtlasScale, type AtlasScale } from "../assets/AssetLoader";

export interface Resolution {
  width: number;
  height: number;
}

/** 4.1절 해상도 옵션. 해상도가 크면 맵을 더 넓게 보여주고 UI의 논리 크기는 바꾸지 않는다. */
export const RESOLUTION_OPTIONS: readonly Resolution[] = [
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 }
];

export const DEFAULT_RESOLUTION: Resolution = { width: 1366, height: 768 };
/** 기본 논리 해상도(기존 호출자 호환) */
export const LOGICAL_WIDTH = DEFAULT_RESOLUTION.width;
export const LOGICAL_HEIGHT = DEFAULT_RESOLUTION.height;

/** "1920x1080" 형식을 옵션 중 하나로 바꾼다. 옵션에 없으면 undefined다. */
export function parseResolution(text: string | null | undefined): Resolution | undefined {
  const match = /^(\d{3,4})x(\d{3,4})$/.exec(text?.trim() ?? "");
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return RESOLUTION_OPTIONS.find(option => option.width === width && option.height === height);
}

export interface ViewportFit {
  /** 논리 해상도 */
  width: number;
  height: number;
  /** 논리 px → CSS px 배율 k = min(창 폭/W, 창 높이/H). 소수를 허용한다. */
  k: number;
  devicePixelRatio: number;
  /** renderer.setPixelRatio 값(k·DPR). 논리 좌표를 그대로 쓰고 canvas만 물리 해상도로 만든다. */
  pixelRatio: number;
  /** canvas backing store 크기(물리 px) */
  canvasWidth: number;
  canvasHeight: number;
  /** canvas·UI 루트의 화면 표시 크기와 위치(CSS px). 위치는 물리 px 경계에 맞춘다. */
  cssWidth: number;
  cssHeight: number;
  left: number;
  top: number;
  /** k·DPR > 1.25이면 2x atlas */
  atlasScale: AtlasScale;
}

/**
 * 창 크기에 논리 해상도를 비율 유지로 맞춘다. 남는 영역은 검은 띠다.
 * canvas 물리 크기는 floor(W·k·DPR)이고 CSS 크기는 그 값을 DPR로 나눈 값이라 물리 px와 1:1로 맞는다.
 */
export function computeViewportFit(resolution: Resolution, innerWidth: number, innerHeight: number, devicePixelRatio: number): ViewportFit {
  const dpr = devicePixelRatio > 0 && Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1;
  const k = Math.max(0.05, Math.min(innerWidth / resolution.width, innerHeight / resolution.height));
  const pixelRatio = k * dpr;
  // three.js setSize(W, H)는 canvas.width = floor(W · pixelRatio)로 정한다.
  const canvasWidth = Math.floor(resolution.width * pixelRatio);
  const canvasHeight = Math.floor(resolution.height * pixelRatio);
  const cssWidth = canvasWidth / dpr;
  const cssHeight = canvasHeight / dpr;
  const left = Math.round(((innerWidth - cssWidth) / 2) * dpr) / dpr;
  const top = Math.round(((innerHeight - cssHeight) / 2) * dpr) / dpr;
  return {
    width: resolution.width, height: resolution.height, k, devicePixelRatio: dpr, pixelRatio,
    canvasWidth, canvasHeight, cssWidth, cssHeight, left, top, atlasScale: chooseAtlasScale(k, dpr)
  };
}
