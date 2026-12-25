// 생성 그림 후처리(계획 6.4.4). 순수 계산 + sharp 이미지 변환만 한다. 네트워크를 쓰지 않는다.
// 이미지 객체는 { width, height, data: Uint8Array(RGBA) }다.
import sharp from 'sharp';
import { postprocessEditSheet } from './editsheet.mjs';

// ---------- 입출력 ----------

export async function decodePng(buffer) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}

export function encodePng(img) {
  return sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length), { raw: { width: img.width, height: img.height, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Lanczos 축소 후 약한 unsharp. sharp는 알파가 있으면 premultiplied로 resize하므로 투명 픽셀 색이 섞이지 않는다. */
export async function resizeImage(img, width, height, unsharpSigma) {
  let pipeline = sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length), { raw: { width: img.width, height: img.height, channels: 4 } })
    .resize(width, height, { kernel: 'lanczos3', fit: 'fill' });
  if (unsharpSigma > 0) pipeline = pipeline.sharpen({ sigma: unsharpSigma });
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}

// ---------- 색 공간 ----------

const LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const labF = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function rgbToLab(r, g, b) {
  const R = LINEAR[r], G = LINEAR[g], B = LINEAR[b];
  const fx = labF((R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047);
  const fy = labF(R * 0.2126729 + G * 0.7151522 + B * 0.072175);
  const fz = labF((R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(lab1, lab2) {
  return Math.hypot(lab1[0] - lab2[0], lab1[1] - lab2[1], lab1[2] - lab2[2]);
}

export function hexToRgb(hex) {
  const v = Number.parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function keyDistances(img, keyRgb) {
  const keyLab = rgbToLab(...keyRgb);
  const n = img.width * img.height;
  const out = new Float32Array(n);
  const d = img.data;
  for (let i = 0; i < n; i++) out[i] = deltaE(rgbToLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), keyLab);
  return out;
}

/** 조건을 만족하는 가장 가까운 사각 고리(반경 1..maxR)의 픽셀 평균 색. 없으면 null. */
function nearestRingAverage(img, x, y, maxR, accept) {
  const { width: w, height: h, data } = img;
  for (let r = 1; r <= maxR; r++) {
    let sr = 0, sg = 0, sb = 0, count = 0;
    for (let yy = y - r; yy <= y + r; yy++) {
      if (yy < 0 || yy >= h) continue;
      const edgeRow = yy === y - r || yy === y + r;
      for (let xx = x - r; xx <= x + r; xx += edgeRow ? 1 : 2 * r) {
        if (xx < 0 || xx >= w) continue;
        const j = yy * w + xx;
        if (!accept(j)) continue;
        sr += data[j * 4]; sg += data[j * 4 + 1]; sb += data[j * 4 + 2]; count++;
      }
    }
    if (count > 0) return [sr / count, sg / count, sb / count];
  }
  return null;
}

/** 투명(mask=true) 픽셀까지의 체스판 거리. limit을 넘으면 limit+1. */
function distanceToMask(isMask, w, h, limit) {
  const n = w * h;
  const dist = new Uint8Array(n).fill(Math.min(255, limit + 1));
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = 0; i < n; i++) if (isMask(i)) { dist[i] = 0; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++];
    const nd = dist[i] + 1;
    if (nd > limit) continue;
    const x = i % w, y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const j = yy * w + xx;
        if (dist[j] > nd) { dist[j] = nd; queue[tail++] = j; }
      }
    }
  }
  return dist;
}

// ---------- 키 색 제거 ----------

/**
 * Lab ΔE 기반 키 색 제거.
 * - ΔE < keyTransparentDeltaE: 투명, ΔE >= keyOpaqueDeltaE: 불투명, 사이는 경사.
 * - 투명 픽셀에서 softEdgePx보다 먼 픽셀은 불투명으로 채운다(내부에 키와 비슷한 색이 있어도 구멍이 나지 않게).
 * - 경계의 반투명 픽셀은 가장 가까운 불투명 색으로 despill하고, 알파는 키-불투명색 직선 위 투영으로 다시 구한다.
 */
export function applyChromaKey(img, keyHex, cfg) {
  const { width: w, height: h, data: src } = img;
  const n = w * h;
  const key = hexToRgb(keyHex);
  const keyLab = rgbToLab(...key);
  const t0 = cfg.keyTransparentDeltaE, t1 = cfg.keyOpaqueDeltaE;
  const dK = keyDistances(img, key);
  const ramp = new Float32Array(n);
  for (let i = 0; i < n; i++) ramp[i] = src[i * 4 + 3] === 0 ? 0 : Math.min(1, Math.max(0, (dK[i] - t0) / (t1 - t0)));
  const dist = distanceToMask((i) => ramp[i] === 0, w, h, cfg.softEdgePx);
  const out = new Uint8Array(src);
  const isClean = (j) => ramp[j] >= 1;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (ramp[i] === 0) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
    if (dist[i] > cfg.softEdgePx || ramp[i] >= 1) { out[o + 3] = 255; continue; }
    const x = i % w, y = (i - x) / w;
    const clean = nearestRingAverage(img, x, y, cfg.despillSearchPx, isClean);
    let alpha, color;
    if (clean) {
      const cx = clean[0] - key[0], cy = clean[1] - key[1], cz = clean[2] - key[2];
      const len2 = cx * cx + cy * cy + cz * cz;
      const proj = len2 > 0 ? ((src[o] - key[0]) * cx + (src[o + 1] - key[1]) * cy + (src[o + 2] - key[2]) * cz) / len2 : ramp[i];
      alpha = Math.min(1, Math.max(0, proj));
      color = clean;
    } else {
      alpha = ramp[i];
      color = [0, 1, 2].map((c) => Math.min(255, Math.max(0, (src[o + c] - (1 - alpha) * key[c]) / alpha)));
      if (deltaE(rgbToLab(...color.map(Math.round)), keyLab) < cfg.residueDeltaE) alpha = 0;
    }
    const a = Math.round(alpha * 255);
    if (a === 0) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
    out[o] = Math.round(color[0]); out[o + 1] = Math.round(color[1]); out[o + 2] = Math.round(color[2]); out[o + 3] = a;
  }
  return { width: w, height: h, data: out };
}

/** 불투명 연결 영역(8방향) 중 minPx보다 작은 것을 지운다. */
export function removeSmallIslands(img, minPx) {
  const { width: w, height: h } = img;
  const data = new Uint8Array(img.data);
  const n = w * h;
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  const members = new Int32Array(n);
  let removed = 0;
  let next = 1;
  for (let s = 0; s < n; s++) {
    if (label[s] !== 0 || data[s * 4 + 3] === 0) continue;
    let sp = 0, count = 0;
    stack[sp++] = s; label[s] = next;
    while (sp > 0) {
      const i = stack[--sp];
      members[count++] = i;
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (label[j] === 0 && data[j * 4 + 3] !== 0) { label[j] = next; stack[sp++] = j; }
        }
      }
    }
    if (count < minPx) {
      for (let k = 0; k < count; k++) { const o = members[k] * 4; data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 0; }
      removed += count;
    }
    next++;
  }
  return { img: { width: w, height: h, data }, removedPx: removed };
}

/** 알파 침식(4방향 최소값) px회. 이미지 바깥은 침식 원인으로 보지 않는다(반복 재료의 가장자리 보존). */
export function erodeAlpha(img, px) {
  const { width: w, height: h } = img;
  let data = new Uint8Array(img.data);
  for (let it = 0; it < px; it++) {
    const next = new Uint8Array(data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        let a = data[i * 4 + 3];
        if (a === 0) continue;
        if (x > 0) a = Math.min(a, data[(i - 1) * 4 + 3]);
        if (x < w - 1) a = Math.min(a, data[(i + 1) * 4 + 3]);
        if (y > 0) a = Math.min(a, data[(i - w) * 4 + 3]);
        if (y < h - 1) a = Math.min(a, data[(i + w) * 4 + 3]);
        next[i * 4 + 3] = a;
        if (a === 0) next[i * 4] = next[i * 4 + 1] = next[i * 4 + 2] = 0;
      }
    }
    data = next;
  }
  return { width: w, height: h, data };
}

/**
 * 실제 배경 키 색과 노이즈 폭을 테두리에서 추정한다. 생성 모델은 지시한 #FF00FF 대신 (255,60,250) 근처의
 * 얼룩·그라데이션 배경을 그리는 경우가 많다(2026-10-05 실측). 테두리 4px 띠에서 설정 키 색과 가까운 픽셀만 표본으로 쓰고
 * (대상이 테두리에 닿는 재료 시트 대비), 채널별 중앙값을 키 색으로, 표본 ΔE 상위 1% + 여유를 투명 임계값으로 삼는다.
 * 표본이 띠의 25% 미만이면 설정 값을 그대로 쓴다.
 */
export function estimateKey(img, keyHex, cfg) {
  const { width: w, height: h, data } = img;
  const configured = rgbToLab(...hexToRgb(keyHex));
  const band = cfg.keySampleBandPx ?? 4;
  const samples = [];
  let ring = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      ring++;
      const o = (y * w + x) * 4;
      const rgb = [data[o], data[o + 1], data[o + 2]];
      if (deltaE(rgbToLab(...rgb), configured) < (cfg.keySampleMaxDeltaE ?? 45)) samples.push(rgb);
    }
  }
  const fallback = { hex: keyHex, t0: cfg.keyTransparentDeltaE, t1: cfg.keyOpaqueDeltaE, samples: samples.length, ring };
  if (samples.length < ring * 0.25) return fallback;
  const median = (c) => { const v = samples.map((s) => s[c]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const key = [median(0), median(1), median(2)];
  const keyLab = rgbToLab(...key);
  const spread = samples.map((s) => deltaE(rgbToLab(...s), keyLab)).sort((a, b) => a - b);
  const p99 = spread[Math.min(spread.length - 1, Math.floor(spread.length * 0.99))];
  const t0 = Math.max(cfg.keyTransparentDeltaE, p99 + (cfg.keyNoiseMarginDeltaE ?? 4));
  const t1 = Math.max(cfg.keyOpaqueDeltaE, t0 + (cfg.keyOpaqueGapDeltaE ?? 30));
  const hex = `#${key.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  return { hex, t0: +t0.toFixed(2), t1: +t1.toFixed(2), samples: samples.length, ring };
}

/** 키 제거 → 잡티 제거 → 알파 침식. minIslandPx는 1024×1024 기준이며 면적에 비례해 조정한다. */
export function cleanKeyed(img, keyHex, cfg) {
  const keyed = applyChromaKey(img, keyHex, cfg);
  const minPx = Math.max(4, Math.round(cfg.minIslandPx * (img.width * img.height) / (1024 * 1024)));
  const { img: noIslands, removedPx } = removeSmallIslands(keyed, minPx);
  return { img: erodeAlpha(noIslands, cfg.erodePx), removedPx };
}

/**
 * 가장자리 키 색 잔여 픽셀 수. 투명 픽셀에서 softEdgePx+2 이내의 보이는(alpha >= residueMinAlpha) 픽셀 중
 * (축소 시 Lanczos 링잉으로 생기는 alpha 1~15의 사실상 보이지 않는 픽셀은 세지 않는다)
 * (1) 키 색과 ΔE < residueDeltaE 이거나
 * (2) 불투명 색이 아닌 픽셀이 가장 가까운 불투명 색보다 키 색에 더 가까운 것(분홍·초록 테두리)을 센다.
 * 가장자리에서 먼 내부의 키 비슷한 색은 대상 고유 색이므로 세지 않는다.
 */
export function countKeyResidue(img, keyHex, cfg) {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const key = hexToRgb(keyHex);
  const dK = keyDistances(img, key);
  const band = cfg.softEdgePx + 2;
  const dist = distanceToMask((i) => data[i * 4 + 3] === 0, w, h, band);
  const isClean = (j) => data[j * 4 + 3] === 255 && dK[j] >= cfg.keyOpaqueDeltaE;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3];
    if (a < cfg.residueMinAlpha || dist[i] > band) continue;
    if (dK[i] < cfg.residueDeltaE) { count++; continue; }
    if (isClean(i)) continue;
    const x = i % w, y = (i - x) / w;
    const clean = nearestRingAverage(img, x, y, cfg.despillSearchPx, isClean);
    if (!clean) continue;
    const pLab = rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    if (dK[i] < deltaE(pLab, rgbToLab(...clean.map(Math.round)))) count++;
  }
  return count;
}

/**
 * countKeyResidue가 세는 가장자리 픽셀을 고친다(CL16). 키 색에 가까운 픽셀은 투명하게, 가장 가까운 불투명 색보다 키 색에 가까운
 * 반투명 테두리는 그 불투명 색으로 바꾼다. 편집 시트 결과는 정렬·축소 뒤 가장자리에 1px 잔여(분홍 빛 번짐)가 남는 일이 있다.
 */
export function removeKeyResidue(img, keyHex, cfg) {
  const { width: w, height: h } = img;
  const data = new Uint8Array(img.data);
  const out = { width: w, height: h, data };
  const key = hexToRgb(keyHex);
  const dK = keyDistances(img, key);
  const band = cfg.softEdgePx + 2;
  const dist = distanceToMask((i) => img.data[i * 4 + 3] === 0, w, h, band);
  const isClean = (j) => img.data[j * 4 + 3] === 255 && dK[j] >= cfg.keyOpaqueDeltaE;
  let fixed = 0;
  for (let i = 0; i < w * h; i++) {
    const a = img.data[i * 4 + 3];
    if (a < cfg.residueMinAlpha || dist[i] > band) continue;
    if (dK[i] < cfg.residueDeltaE) { data[i * 4 + 3] = 0; fixed++; continue; }
    if (isClean(i)) continue;
    const x = i % w, y = (i - x) / w;
    const clean = nearestRingAverage(img, x, y, cfg.despillSearchPx, isClean);
    if (!clean) continue;
    const pLab = rgbToLab(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
    if (dK[i] < deltaE(pLab, rgbToLab(...clean.map(Math.round)))) {
      for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(clean[c]);
      fixed++;
    }
  }
  return { img: out, fixed };
}

// ---------- 자르기·기준점 ----------

export function cropImage(img, x, y, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let yy = 0; yy < h; yy++) {
    const sy = y + yy;
    if (sy < 0 || sy >= img.height) continue;
    for (let xx = 0; xx < w; xx++) {
      const sx = x + xx;
      if (sx < 0 || sx >= img.width) continue;
      const s = (sy * img.width + sx) * 4, d = (yy * w + xx) * 4;
      data[d] = img.data[s]; data[d + 1] = img.data[s + 1]; data[d + 2] = img.data[s + 2]; data[d + 3] = img.data[s + 3];
    }
  }
  return { width: w, height: h, data };
}

export function alphaBounds(img) {
  let minX = img.width, minY = img.height, maxX = -1, maxY = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { minX, minY, maxX, maxY };
}

/** 불투명 경계로 자른다. 반환 offset은 원본에서 잘린 시작 좌표다. 비어 있으면 null. */
export function trimAlpha(img, pad) {
  const b = alphaBounds(img);
  if (!b) return null;
  const x = Math.max(0, b.minX - pad), y = Math.max(0, b.minY - pad);
  const x2 = Math.min(img.width, b.maxX + 1 + pad), y2 = Math.min(img.height, b.maxY + 1 + pad);
  return { img: cropImage(img, x, y, x2 - x, y2 - y), offset: { x, y } };
}

/** 단일 대상의 발 기준점: 불투명 영역 아래 가운데. 좌표는 픽셀 경계 기준 연속값이다. */
export function footPoint(img) {
  const b = alphaBounds(img);
  return b ? { x: (b.minX + b.maxX + 1) / 2, y: b.maxY + 1 } : null;
}

/**
 * 템플릿 칸으로 자른다. 템플릿 좌표 × (출력 폭 / 템플릿 폭)으로 비례 변환하고
 * 칸 테두리를 피하려고 sliceInsetPx만큼 안쪽을 쓴다. pivot·joint는 자른 이미지 좌표로 돌려준다.
 */
export function sliceTemplate(img, template, cfg, { trim = true } = {}) {
  const f = img.width / template.width;
  const fy = img.height / template.height;
  if (Math.abs(f - fy) / f > 0.02) throw new Error(`템플릿 ${template.id} 비율과 출력 비율이 다르다: ${img.width}x${img.height}`);
  const inset = Math.round(template.sliceInsetPx * f);
  return template.cells.map((cell) => {
    const x0 = Math.round(cell.rect.x * f) + inset;
    const y0 = Math.round(cell.rect.y * f) + inset;
    const x1 = Math.round((cell.rect.x + cell.rect.w) * f) - inset;
    const y1 = Math.round((cell.rect.y + cell.rect.h) * f) - inset;
    let part = cropImage(img, x0, y0, x1 - x0, y1 - y0);
    let off = { x: 0, y: 0 };
    let empty = false;
    if (trim) {
      const t = trimAlpha(part, cfg.trimPaddingPx);
      if (t) { part = t.img; off = t.offset; } else empty = true;
    }
    const map = (p) => ({ x: p.x * f - x0 - off.x, y: p.y * f - y0 - off.y });
    const joints = Object.fromEntries(Object.entries(cell.joints ?? {}).map(([k, p]) => [k, map(p)]));
    return { name: cell.name, bone: cell.bone, img: part, pivot: map(cell.pivot), joints, empty, sourceRect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
  });
}

// ---------- 반복 재료 ----------

/** 좌우 끝 열의 평균 RGBA 차이(0~255). 가로 반복 시 이음매가 얼마나 보이는지의 값이다. */
export function seamDiff(img) {
  const { width: w, height: h, data } = img;
  let sum = 0;
  for (let y = 0; y < h; y++) {
    const a = (y * w) * 4, b = (y * w + w - 1) * 4;
    for (let c = 0; c < 4; c++) sum += Math.abs(data[a + c] - data[b + c]);
  }
  return sum / (h * 4);
}

/**
 * 가로 절반 이동 후 가운데(원래 이음매) 띠를 원본과 교차 혼합한다.
 * 결과의 좌우 끝은 원본에서 이웃한 두 열이 되므로 반복해도 이어진다.
 */
export function makeSeamlessX(img, fraction) {
  const { width: w, height: h, data } = img;
  const half = Math.floor(w / 2);
  const center = w - half;
  const band = Math.max(2, Math.round(w * fraction));
  const out = new Uint8Array(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + ((x + half) % w)) * 4;
      const o = (y * w + x) * 4;
      const t = Math.max(0, 1 - Math.abs(x + 0.5 - center) / (band / 2));
      for (let c = 0; c < 4; c++) out[o + c] = Math.round(data[s + c] * (1 - t) + data[o + c] * t);
    }
  }
  const result = { width: w, height: h, data: out };
  return { img: result, seamBefore: seamDiff(img), seamAfter: seamDiff(result) };
}

// ---------- 작업 단위 후처리 ----------

async function scaleOutputs(name, img, factor2x, cfg, points) {
  const w2 = Math.max(1, Math.round(img.width * factor2x));
  const h2 = Math.max(1, Math.round(img.height * factor2x));
  const img2 = await resizeImage(img, w2, h2, cfg.unsharpSigma);
  const w1 = Math.max(1, Math.round(w2 / 2));
  const h1 = Math.max(1, Math.round(h2 / 2));
  const img1 = await resizeImage(img2, w1, h1, cfg.unsharpSigma);
  const scale = (p, sx, sy) => (p ? { x: +(p.x * sx).toFixed(2), y: +(p.y * sy).toFixed(2) } : null);
  const sx2 = w2 / img.width, sy2 = h2 / img.height;
  const sx1 = w1 / img.width, sy1 = h1 / img.height;
  const pts2 = Object.fromEntries(Object.entries(points).map(([k, p]) => [k, scale(p, sx2, sy2)]));
  const pts1 = Object.fromEntries(Object.entries(points).map(([k, p]) => [k, scale(p, sx1, sy1)]));
  return { name, img2, img1, info: { name, size2x: [w2, h2], size1x: [w1, h1], points2x: pts2, points1x: pts1 } };
}

/**
 * 후보 원본 PNG 하나를 작업 정의대로 후처리한다.
 * 반환: { outputs: [{ name, img2, img1, info }], report }
 */
export async function postprocessCandidate(originalPng, job, config, loadTemplate) {
  const cfg = config.postprocess;
  const post = job.post ?? {};
  const source = await decodePng(originalPng);
  const report = { kind: job.kind, sourceSize: [source.width, source.height] };
  const outputs = [];

  if (job.kind === 'key-art') {
    outputs.push(await scaleOutputs('result', source, 1, { ...cfg, unsharpSigma: 0 }, {}));
    return { outputs, report };
  }

  const key = estimateKey(source, job.keyColor, cfg);
  const keyCfg = { ...cfg, keyTransparentDeltaE: key.t0, keyOpaqueDeltaE: key.t1 };
  report.keyEstimate = key;
  const { img: keyed, removedPx } = cleanKeyed(source, key.hex, keyCfg);
  report.islandRemovedPx = removedPx;
  report.keyResidue = countKeyResidue(keyed, key.hex, keyCfg);

  if (job.kind === 'part-sheet') {
    const template = loadTemplate(job.template);
    const f = source.width / template.width;
    const factor2x = post.unitPx2x / (f * template.unitPx);
    report.template = template.id;
    report.emptyCells = [];
    for (const part of sliceTemplate(keyed, template, cfg)) {
      if (part.empty) { report.emptyCells.push(part.name); continue; }
      const out = await scaleOutputs(part.name, part.img, factor2x, cfg, { pivot: part.pivot, ...part.joints });
      out.info.bone = part.bone;
      outputs.push(out);
    }
  } else if (job.kind === 'single') {
    const trimmed = trimAlpha(keyed, cfg.trimPaddingPx);
    if (!trimmed) throw new Error('키 제거 후 남은 대상이 없다');
    const factor2x = (post.targetHeight * 2) / trimmed.img.height;
    outputs.push(await scaleOutputs('result', trimmed.img, factor2x, keyCfg, { foot: footPoint(trimmed.img) }));
  } else if (job.kind === 'edit-sheet') {
    // CL09: 편집 기준 시트와 정렬해 부위를 자른다(editsheet.mjs). pivot은 기준 부위에서 옮긴다.
    const edit = await postprocessEditSheet(keyed, job, config);
    // 정렬·축소 뒤 가장자리 키 잔여를 고친다(CL16 실측: 오브젝트 5개에 1px 남음)
    for (const o of edit.outputs) {
      o.img2 = removeKeyResidue(o.img2, key.hex, keyCfg).img;
      o.img1 = removeKeyResidue(o.img1, key.hex, keyCfg).img;
    }
    Object.assign(report, edit.report);
    outputs.push(...edit.outputs);
  } else if (job.kind === 'material-sheet') {
    let img = keyed;
    if (post.tileX) {
      const seamless = makeSeamlessX(img, cfg.seamBlendFraction);
      img = seamless.img;
      report.seamBefore = +seamless.seamBefore.toFixed(2);
      report.seamAfter = +seamless.seamAfter.toFixed(2);
    }
    outputs.push(await scaleOutputs('result', img, post.scale2x ?? 0.5, cfg, {}));
  }

  report.outputResidue = Math.max(0, ...outputs.map((o) => countKeyResidue(o.img2, key.hex, keyCfg)));
  if (post.tileX) report.seamAfterResize = +seamDiff(outputs[0].img2).toFixed(2);
  return { outputs, report };
}
