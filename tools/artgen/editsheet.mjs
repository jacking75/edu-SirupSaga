// 편집 기준 시트(edit-sheet) 후처리(CL09). 순수 계산 + sharp 축소만 한다. 네트워크를 쓰지 않는다.
//
// 입력: 키 제거한 생성 결과(keyed), 기준 시트(layout.sheet, 키 배경), layout 칸 정의(avatar-sheets.mjs).
// 칸마다:
//   1) 정렬: 결과를 기준 부위에 맞추는 변환 q = pivot + s·(p − pivot) + t 를 찾는다(거친 탐색 1/4 해상도 → 세밀 탐색).
//      - replace(다시 그리기): 기준 실루엣과 결과 실루엣의 양방향 겹침(대칭 Dice)을 최대화한다. 색이 바뀌므로 모양만 본다.
//      - overlay(덧그리기): 기준 부위 픽셀 중 결과와 색이 같은(ΔE < 18) 픽셀 수를 최대화한다. 바뀌지 않은 피부·외곽선이 기준이다.
//   2) 추출
//      - replace: 정렬된 결과 중 기준 실루엣(16px 확장)에 닿는 연결 영역 전체.
//      - overlay: 기준과 달라진 픽셀(주변 3px 기준 색과 ΔE ≥ 16)을 핵심으로 잡고 작은 조각을 버린 뒤 3px 넓혀 외곽선을 포함한다.
//   3) 출력: 기준 부위 frame(1x 크기·origin)을 내용이 들어가게 넓힌 frame으로 자르고, 2x·1x로 줄인다. origin은 기준 부위의 pivot이다.
//      그래서 결과 그림이 기준과 조금 어긋나 그려져도 pivot·관절 위치는 기준 부위(= 템플릿 pivot)와 같다.
// 출력 규칙: componentsAbove/componentsBelow(연결 영역 중심의 pivot 기준 1x 높이로 눈·입 나누기), splitBelow + keep(헤어 앞/뒤를
//   높이로 나누기), copyOf + darken(뒤쪽 팔·손·다리를 앞 부위를 어둡게 한 사본으로).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ART_ROOT, readJson } from './common.mjs';
import { cleanKeyed, decodePng, rgbToLab, resizeImage } from './postprocess.mjs';

const ALPHA_ON = 128;

/** RGBA → Lab(Float32, 픽셀당 3) */
function labImage(img) {
  const n = img.width * img.height;
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [L, a, b] = rgbToLab(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
    lab[i * 3] = L; lab[i * 3 + 1] = a; lab[i * 3 + 2] = b;
  }
  return lab;
}

const dLab = (A, i, B, j) => Math.hypot(A[i * 3] - B[j * 3], A[i * 3 + 1] - B[j * 3 + 1], A[i * 3 + 2] - B[j * 3 + 2]);

/** 1/f 축소: 알파 평균과 불투명 픽셀 Lab 평균 */
function downsample(img, lab, f) {
  const w = Math.floor(img.width / f), h = Math.floor(img.height / f);
  const alpha = new Float32Array(w * h);
  const L = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0, c = 0, l0 = 0, l1 = 0, l2 = 0;
      for (let dy = 0; dy < f; dy++) {
        for (let dx = 0; dx < f; dx++) {
          const i = (y * f + dy) * img.width + x * f + dx;
          const av = img.data[i * 4 + 3];
          a += av;
          if (av >= ALPHA_ON) { c++; l0 += lab[i * 3]; l1 += lab[i * 3 + 1]; l2 += lab[i * 3 + 2]; }
        }
      }
      const j = y * w + x;
      alpha[j] = a / (f * f * 255);
      if (c > 0) { L[j * 3] = l0 / c; L[j * 3 + 1] = l1 / c; L[j * 3 + 2] = l2 / c; }
    }
  }
  return { width: w, height: h, alpha, lab: L };
}

/**
 * 변환 (s, tx, ty)의 점수. base·out은 같은 해상도의 { width, height, alpha, lab } 이다. 좌표는 그 해상도 px.
 * replace: (기준 픽셀이 결과 안에 놓인 수 + 결과 픽셀이 기준 안으로 돌아오는 수) / (기준 수 + 결과 수)
 * overlay: 기준 픽셀 중 결과에서 색이 같은 픽셀 비율
 */
function score(mode, base, out, region, pivot, s, tx, ty) {
  const { x: rx, y: ry, w: rw, h: rh } = region;
  let hit = 0, total = 0;
  for (let y = ry; y < ry + rh; y++) {
    for (let x = rx; x < rx + rw; x++) {
      const i = y * base.width + x;
      if (base.alpha[i] < 0.5) continue;
      total++;
      const qx = Math.round(pivot[0] + s * (x - pivot[0]) + tx);
      const qy = Math.round(pivot[1] + s * (y - pivot[1]) + ty);
      if (qx < 0 || qy < 0 || qx >= out.width || qy >= out.height) continue;
      const j = qy * out.width + qx;
      if (out.alpha[j] < 0.5) continue;
      if (mode === 'replace') hit++;
      else if (dLab(base.lab, i, out.lab, j) < 18) hit++;
      // (replace 점수는 아래 반대 방향 겹침과 합친다)
    }
  }
  if (mode !== 'replace') {
    // 덧그리기는 같은 색 비율과 실루엣 겹침을 반씩 쓴다. 바지처럼 기준 부위를 거의 다 덮으면 같은 색이 적어 실루엣으로 맞춘다.
    const colour = total > 0 ? hit / total : 0;
    return 0.5 * colour + 0.5 * score('replace', base, out, region, pivot, s, tx, ty);
  }
  // 반대 방향: 결과 영역(기준 영역을 변환한 사각형)의 결과 픽셀이 기준 안으로 돌아오는 수
  let back = 0, outTotal = 0;
  const qx0 = Math.max(0, Math.floor(pivot[0] + s * (rx - pivot[0]) + tx));
  const qy0 = Math.max(0, Math.floor(pivot[1] + s * (ry - pivot[1]) + ty));
  const qx1 = Math.min(out.width, Math.ceil(pivot[0] + s * (rx + rw - pivot[0]) + tx));
  const qy1 = Math.min(out.height, Math.ceil(pivot[1] + s * (ry + rh - pivot[1]) + ty));
  for (let qy = qy0; qy < qy1; qy++) {
    for (let qx = qx0; qx < qx1; qx++) {
      if (out.alpha[qy * out.width + qx] < 0.5) continue;
      outTotal++;
      const x = Math.round(pivot[0] + (qx - tx - pivot[0]) / s);
      const y = Math.round(pivot[1] + (qy - ty - pivot[1]) / s);
      if (x < 0 || y < 0 || x >= base.width || y >= base.height) continue;
      if (base.alpha[y * base.width + x] >= 0.5) back++;
    }
  }
  return total + outTotal > 0 ? (hit + back) / (total + outTotal) : 0;
}

/** 거친 탐색(1/4) → 세밀 탐색(원 해상도). 반환 { s, tx, ty, score } (원 해상도 px) */
function register(mode, baseFull, outFull, small, cell) {
  const f = 4;
  const [bs, os] = small;
  const region = { x: Math.floor(cell.region.x / f), y: Math.floor(cell.region.y / f), w: Math.floor(cell.region.w / f), h: Math.floor(cell.region.h / f) };
  const pivotS = [cell.pivot[0] / f, cell.pivot[1] / f];
  const scales = mode === 'replace' ? range(0.8, 1.2, 0.025) : range(0.92, 1.08, 0.02);
  const maxShift = Math.round((cell.searchPx ?? 56) / f);
  let best = { s: 1, tx: 0, ty: 0, score: -1 };
  for (const s of scales) {
    for (let ty = -maxShift; ty <= maxShift; ty++) {
      for (let tx = -maxShift; tx <= maxShift; tx++) {
        const v = score(mode, bs, os, region, pivotS, s, tx, ty);
        if (v > best.score) best = { s, tx: tx * f, ty: ty * f, score: v };
      }
    }
  }
  const coarse = best;
  const full = { width: baseFull.img.width, height: baseFull.img.height, alpha: alphaFloat(baseFull.img), lab: baseFull.lab };
  const outF = { width: outFull.img.width, height: outFull.img.height, alpha: alphaFloat(outFull.img), lab: outFull.lab };
  for (const s of range(coarse.s - 0.02, coarse.s + 0.02, 0.005)) {
    for (let ty = coarse.ty - 4; ty <= coarse.ty + 4; ty++) {
      for (let tx = coarse.tx - 4; tx <= coarse.tx + 4; tx++) {
        const v = score(mode, full, outF, cell.region, cell.pivot, s, tx, ty);
        if (v > best.score || best === coarse) best = { s, tx, ty, score: v };
      }
    }
  }
  // 편집 결과는 대부분 제자리에 그려진다(CL09 실측: 쓸 만한 후보는 모두 s≈1, t≈0). 모양이 바뀐 옷(긴 상의·긴 소매)은
  // 탐색이 엉뚱한 위치로 끌려가므로, 제자리 점수보다 확실히(0.03 이상) 좋을 때만 옮긴다.
  const identity = score(mode, full, outF, cell.region, cell.pivot, 1, 0, 0);
  if (best.score - identity < 0.03) return { s: 1, tx: 0, ty: 0, score: +identity.toFixed(4), searched: { s: best.s, tx: best.tx, ty: best.ty, score: +best.score.toFixed(4) } };
  return { s: +best.s.toFixed(4), tx: best.tx, ty: best.ty, score: +best.score.toFixed(4) };
}

function range(a, b, step) {
  const out = [];
  for (let v = a; v <= b + 1e-9; v += step) out.push(+v.toFixed(4));
  return out;
}

const alphaCache = new WeakMap();
function alphaFloat(img) {
  let a = alphaCache.get(img);
  if (!a) {
    a = new Float32Array(img.width * img.height);
    for (let i = 0; i < a.length; i++) a[i] = img.data[i * 4 + 3] / 255;
    alphaCache.set(img, a);
  }
  return a;
}

/** 결과를 기준 좌표로 옮긴다(겹선형, premultiplied 보간). rect는 기준 시트 좌표, 반환은 rect 크기 RGBA */
function warp(out, T, pivot, rect) {
  const data = new Uint8Array(rect.w * rect.h * 4);
  const W = out.width, H = out.height, src = out.data;
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const bx = rect.x + x + 0.5, by = rect.y + y + 0.5;
      const qx = pivot[0] + T.s * (bx - pivot[0]) + T.tx - 0.5;
      const qy = pivot[1] + T.s * (by - pivot[1]) + T.ty - 0.5;
      const x0 = Math.floor(qx), y0 = Math.floor(qy), fx = qx - x0, fy = qy - y0;
      let r = 0, g = 0, b = 0, a = 0;
      for (const [dx, dy, wgt] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
        const sx = x0 + dx, sy = y0 + dy;
        if (sx < 0 || sy < 0 || sx >= W || sy >= H || wgt === 0) continue;
        const o = (sy * W + sx) * 4;
        const al = src[o + 3] / 255;
        r += src[o] * al * wgt; g += src[o + 1] * al * wgt; b += src[o + 2] * al * wgt; a += al * wgt;
      }
      const o = (y * rect.w + x) * 4;
      if (a > 1e-4) {
        data[o] = Math.round(r / a); data[o + 1] = Math.round(g / a); data[o + 2] = Math.round(b / a); data[o + 3] = Math.round(a * 255);
      }
    }
  }
  return { width: rect.w, height: rect.h, data };
}

/** 마스크(Uint8Array 0/1)의 8방향 연결 영역 목록 */
function components(mask, w, h) {
  const label = new Int32Array(w * h);
  const list = [];
  const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s]) continue;
    const id = list.length + 1;
    const pixels = [];
    label[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop();
      pixels.push(i);
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (mask[j] && !label[j]) { label[j] = id; stack.push(j); }
      }
    }
    let sx = 0, sy = 0;
    for (const i of pixels) { sx += i % w; sy += Math.floor(i / w); }
    list.push({ id, pixels, cx: sx / pixels.length, cy: sy / pixels.length });
  }
  return list;
}

function dilate(mask, w, h, r) {
  let cur = mask;
  for (let k = 0; k < r; k++) {
    const next = new Uint8Array(cur);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (cur[y * w + x]) continue;
      if ((x > 0 && cur[y * w + x - 1]) || (x < w - 1 && cur[y * w + x + 1]) || (y > 0 && cur[(y - 1) * w + x]) || (y < h - 1 && cur[(y + 1) * w + x])) next[y * w + x] = 1;
    }
    cur = next;
  }
  return cur;
}

/** 칸 하나의 추출 마스크(기준 좌표 rect 안). 반환 { mask, reg, core, comps } */
function extract(cell, base, baseLab, out, T, cfg) {
  const rect = cell.region;
  const reg = warp(out, T, cell.pivot, rect);
  const w = rect.w, h = rect.h, n = w * h;
  const regLab = labImage(reg);
  const baseOn = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    baseOn[y * w + x] = base.data[((rect.y + y) * base.width + rect.x + x) * 4 + 3] >= ALPHA_ON ? 1 : 0;
  }
  const regOn = new Uint8Array(n);
  for (let i = 0; i < n; i++) regOn[i] = reg.data[i * 4 + 3] >= 24 ? 1 : 0;
  if (cell.mode === 'replace' || cell.mode === 'grip') {
    const near = dilate(baseOn, w, h, 16);
    const mask = new Uint8Array(n);
    for (const c of components(regOn, w, h)) {
      if (c.pixels.some((i) => near[i])) for (const i of c.pixels) mask[i] = 1;
    }
    return { mask, reg, baseOn };
  }
  // overlay: 주변 3px 안에 같은 색(ΔE < 16)의 기준 픽셀이 있으면 바뀌지 않은 픽셀이다.
  const core = new Uint8Array(n);
  const skinPalette = [];
  if (cell.dropSkin) {
    for (let i = 0; i < n && skinPalette.length < 4000; i += 7) {
      const j = (rect.y + Math.floor(i / w)) * base.width + rect.x + (i % w);
      if (base.data[j * 4 + 3] >= 250 && baseLab[j * 3] > 55) skinPalette.push(j);
    }
  }
  const skinLike = (lab, i) => skinPalette.some((j) => dLab(lab, i, baseLab, j) < (cell.skinDeltaE ?? 8));
  const R = 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (reg.data[i * 4 + 3] < ALPHA_ON) continue;
    let unchanged = false;
    for (let dy = -R; dy <= R && !unchanged; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = (rect.y + yy) * base.width + rect.x + xx;
      if (base.data[j * 4 + 3] < ALPHA_ON) continue;
      if (dLab(regLab, i, baseLab, j) < 16) { unchanged = true; break; }
    }
    // dropSkin: 기준 피부 색(밝은 기준 색)과 같은 새 픽셀도 옷이 아니다(모델이 팔을 길게 늘려 그린 맨살 등)
    if (!unchanged && cell.dropSkin && skinLike(regLab, i)) unchanged = true;
    if (!unchanged) core[i] = 1;
  }
  // dropSkin 칸: 가는 선(늘어난 맨살의 외곽선 등)은 옷이 아니다. 핵심을 반경 2 열림 연산해 5px보다 가는 선을 지운다.
  // 옷 자체의 외곽선은 아래에서 3px 넓힐 때 다시 들어온다.
  if (cell.dropSkin || cell.thinOpen) {
    const solid = new Uint8Array(n);
    const r = cell.thinRadius ?? 2;
    for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
      let all = true;
      for (let dy = -r; dy <= r && all; dy++) for (let dx = -r; dx <= r; dx++) if (!core[(y + dy) * w + x + dx]) { all = false; break; }
      if (all) solid[y * w + x] = 1;
    }
    const opened = dilate(solid, w, h, r);
    for (let i = 0; i < n; i++) core[i] = core[i] && opened[i] ? 1 : 0;
  }
  // 작은 조각(잡티·재채색 얼룩)은 버린다: 칸 기준 부위 면적의 0.2% 또는 S² × 0.6(1x 반 px²) 미만
  const baseArea = baseOn.reduce((s, v) => s + v, 0);
  const minArea = Math.max(cfg.scale * cfg.scale * 0.6, baseArea * 0.002);
  const kept = new Uint8Array(n);
  for (const c of components(core, w, h)) {
    if (c.pixels.length < minArea) continue;
    for (const i of c.pixels) kept[i] = 1;
  }
  const grown = dilate(kept, w, h, 3);
  const mask = new Uint8Array(n);
  let closed = grown;
  if (cell.closeGaps) {
    // 헤어: 기준 머리 외곽선과 같은 색이라 빠진 가는 틈(머리카락 속 점선)을 닫힘 연산으로 메운다
    const shrink = (m) => { const inv = new Uint8Array(n); for (let i = 0; i < n; i++) inv[i] = m[i] ? 0 : 1; const d = dilate(inv, w, h, cell.closeGaps); for (let i = 0; i < n; i++) inv[i] = d[i] ? 0 : 1; return inv; };
    closed = shrink(dilate(grown, w, h, cell.closeGaps));
    for (let i = 0; i < n; i++) if (grown[i]) closed[i] = 1;
  }
  for (let i = 0; i < n; i++) mask[i] = closed[i] && regOn[i] ? 1 : 0;
  return { mask, reg, baseOn };
}

/** 출력 규칙에 따라 마스크 일부를 고른다. y는 pivot 기준 1x px(위가 음수) */
function selectMask(rule, mask, baseOn, cell, scale) {
  const { w, h } = cell.region;
  const yRel = (py) => (cell.region.y + py + 0.5 - cell.pivot[1]) / scale;
  if (rule.keepBox) {
    // CL16 NPC 눈 감기: pivot 기준 1x 상자 [x0, y0, x1, y1] 안의 바뀐 픽셀만 쓴다(몸의 재채색 잡음을 버림)
    const [x0, y0, x1, y1] = rule.keepBox;
    const xRel = (px) => (cell.region.x + px + 0.5 - cell.pivot[0]) / scale;
    const sel = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      const x = xRel(i % w), y = yRel(Math.floor(i / w));
      if (x >= x0 && x < x1 && y >= y0 && y < y1) sel[i] = 1;
    }
    return sel;
  }
  if (rule.componentsAbove !== undefined || rule.componentsBelow !== undefined) {
    const sel = new Uint8Array(w * h);
    for (const c of components(mask, w, h)) {
      const y = yRel(c.cy);
      const ok = rule.componentsAbove !== undefined ? y < rule.componentsAbove : y >= rule.componentsBelow;
      if (ok) for (const i of c.pixels) sel[i] = 1;
    }
    return sel;
  }
  if (rule.keepBelow !== undefined) {
    // 신발: 다리 위쪽(기준과 모양이 달라진 맨살·외곽선)을 버리고 발목 아래만 남긴다
    const sel = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (mask[i] && yRel(Math.floor(i / w)) >= rule.keepBelow) sel[i] = 1;
    return sel;
  }
  if (rule.splitBelow !== undefined) {
    // 헤어: 기준 머리 실루엣 위의 머리카락은 항상 앞(머리 위에 그림)이고, 실루엣 밖에서 목 높이보다 내려온 부분만 뒤다.
    const sel = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      // 뒤 조각은 경계보다 2 1x px 위까지 겹치게 남긴다(앞 조각이 덮어 잘린 경계의 반투명 줄이 보이지 않게)
      const y = yRel(Math.floor(i / w));
      const below = rule.keep === "below" ? !baseOn[i] && y >= rule.splitBelow - 2 : !baseOn[i] && y >= rule.splitBelow;
      if ((rule.keep === 'below') === below) sel[i] = 1;
    }
    return sel;
  }
  return mask;
}

/**
 * 마스크 영역을 frame으로 자르고 2x·1x로 줄인다. frame은 기준 frame을 내용이 들어가게 1x 정수 px로 넓힌 것이다.
 * CL16 규칙(반복 재료·배경 띠·덧그림 합성):
 *   exact     frame을 기준 frame 그대로 쓴다(넓히지 않음). 반복 재료는 period가 frame 크기이므로 바뀌면 안 된다.
 *   seamX/Y   자른 뒤 가로/세로 절반 이동·교차 혼합으로 이음매를 없앤다(postprocess.makeSeamlessX).
 *   fillDown  열마다 처음 불투명 픽셀 아래를 위 색으로 채운다(배경 층 아래 끝 행을 fillBelow로 늘려 쓰기 때문).
 *   opaque    투명 픽셀을 가장 가까운 불투명 색으로 채운다(흙 몸통처럼 불투명 반복 재료).
 *   overBase  기준 부위 위에 바뀐 픽셀만 얹는다(NPC 눈 감은 전신: 몸은 승인 그림 그대로, 눈만 바뀜).
 */
async function emitPart(name, rule, cell, maskSel, reg, scale, cfg, baseCrop) {
  const { w, h } = cell.region;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
  for (let i = 0; i < w * h; i++) {
    if (!maskSel[i]) continue;
    const x = i % w, y = (i - x) / w;
    count++;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (count === 0) return null;
  // 1x frame: pivot 기준 상대 좌표
  const px = cell.pivot[0] - cell.region.x, py = cell.pivot[1] - cell.region.y;
  const [bw, bh] = cell.baseFrame.size;
  const [bx, by] = cell.baseFrame.origin;
  const exact = rule.exact || rule.overBase;
  // procart 몹 부위는 origin이 소수(unitScale 배)다. frame 경계는 정수 px로 넓히고 origin은 그만큼 늘어난다(pivot 자체는 그대로).
  const left = exact ? Math.floor(-bx) : Math.min(Math.floor(-bx), Math.floor((minX - px) / scale) - 1);
  const top = exact ? Math.floor(-by) : Math.min(Math.floor(-by), Math.floor((minY - py) / scale) - 1);
  const right = exact ? Math.ceil(bw - bx) : Math.max(Math.ceil(bw - bx), Math.ceil((maxX + 1 - px) / scale) + 1);
  const bottom = exact ? Math.ceil(bh - by) : Math.max(Math.ceil(bh - by), Math.ceil((maxY + 1 - py) / scale) + 1);
  const W1 = right - left, H1 = bottom - top;
  const origin1x = [-left, -top];
  // 시트 해상도 crop: frame 왼쪽 위 = pivot + left·scale
  const sw = Math.round(W1 * scale), sh = Math.round(H1 * scale);
  const data = new Uint8Array(sw * sh * 4);
  const ox = Math.round(px + left * scale), oy = Math.round(py + top * scale);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const sx = ox + x, sy = oy + y;
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
    const i = sy * w + sx;
    const o = (y * sw + x) * 4;
    if (rule.overBase && baseCrop.data[i * 4 + 3] > 0) {
      for (let c = 0; c < 4; c++) data[o + c] = baseCrop.data[i * 4 + c];
    }
    if (!maskSel[i]) continue;
    if (rule.overBase) {
      // 바뀐 픽셀을 기준 위에 겹친다(straight alpha over)
      const a = reg.data[i * 4 + 3] / 255, b = data[o + 3] / 255, outA = a + b * (1 - a);
      for (let c = 0; c < 3; c++) data[o + c] = outA > 0 ? Math.round((reg.data[i * 4 + c] * a + data[o + c] * b * (1 - a)) / outA) : 0;
      data[o + 3] = Math.round(outA * 255);
      continue;
    }
    data[o] = reg.data[i * 4]; data[o + 1] = reg.data[i * 4 + 1]; data[o + 2] = reg.data[i * 4 + 2]; data[o + 3] = reg.data[i * 4 + 3];
  }
  let img = { width: sw, height: sh, data };
  if (rule.opaque) img = fillOpaque(img);
  if (rule.fillDown) img = fillDown(img);
  const seams = {};
  // 알파가 있는 반복 재료(풀잎 띠·사다리)는 알파 평균이 반투명 유령 풀잎을 만들므로 합집합 혼합을 쓴다(불투명이면 교차 혼합과 같다)
  if (rule.seamX) { const s = seamlessUnionX(img, cfg.seamBlendFraction); img = s.img; seams.seamX = [+s.seamBefore.toFixed(2), +s.seamAfter.toFixed(2)]; }
  if (rule.seamY) { const s = seamlessUnionX(transpose(img), cfg.seamBlendFraction); img = transpose(s.img); seams.seamY = [+s.seamBefore.toFixed(2), +s.seamAfter.toFixed(2)]; }
  const img2 = await resizeImage(img, W1 * 2, H1 * 2, cfg.unsharpSigma);
  const img1 = await resizeImage(img2, W1, H1, cfg.unsharpSigma);
  if (rule.footAtBottom) {
    // 몹 전신(full): 정렬로 그림이 옮겨져 발이 기준점 위에 뜰 수 있다. 발 기준점 y를 그림 아래 끝으로 맞춘다(전신은 리그가 없을 때의 대체 그림).
    let bottom = -1;
    for (let y = 0; y < img1.height; y++) for (let x = 0; x < img1.width; x++) if (img1.data[(y * img1.width + x) * 4 + 3] >= 64) bottom = y;
    if (bottom >= 0) origin1x[1] = bottom + 1;
  }
  return { name, img2, img1, origin1x, size1x: [W1, H1], pixels: count, ...seams };
}

function cropRect(img, rect) {
  const data = new Uint8Array(rect.w * rect.h * 4);
  for (let y = 0; y < rect.h; y++) {
    const s = ((rect.y + y) * img.width + rect.x) * 4;
    data.set(img.data.subarray(s, s + rect.w * 4), y * rect.w * 4);
  }
  return { width: rect.w, height: rect.h, data };
}

function transpose(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * w + x) * 4, o = (x * h + y) * 4;
    for (let c = 0; c < 4; c++) out[o + c] = data[s + c];
  }
  return { width: h, height: w, data: out };
}

/** 투명·반투명 픽셀을 가장 가까운 불투명 픽셀 색으로 채워 완전 불투명하게 만든다(BFS) */
function fillOpaque(img) {
  const { width: w, height: h } = img;
  const data = new Uint8Array(img.data);
  const done = new Uint8Array(w * h);
  let queue = [];
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] >= 250) { done[i] = 1; queue.push(i); }
  if (queue.length === 0) return img;
  while (queue.length) {
    const next = [];
    for (const i of queue) {
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (done[j]) continue;
        done[j] = 1;
        for (let c = 0; c < 3; c++) data[j * 4 + c] = data[i * 4 + c];
        next.push(j);
      }
    }
    queue = next;
  }
  for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 255;
  return { width: w, height: h, data };
}

/** 열마다 처음 불투명(알파 ≥ 128) 픽셀 아래를 바로 위 불투명 색으로 채운다 */
function fillDown(img) {
  const { width: w, height: h } = img;
  const data = new Uint8Array(img.data);
  for (let x = 0; x < w; x++) {
    let last = -1;
    for (let y = 0; y < h; y++) {
      const o = (y * w + x) * 4;
      if (last < 0) { if (data[o + 3] >= 128) last = o; continue; }
      if (data[o + 3] >= 250) { last = o; continue; }
      const a = data[o + 3] / 255;
      for (let c = 0; c < 3; c++) data[o + c] = Math.round(data[o + c] * a + data[last + c] * (1 - a));
      data[o + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function darken(img, factor) {
  const data = new Uint8Array(img.data);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.round(data[i] * factor); data[i + 1] = Math.round(data[i + 1] * factor); data[i + 2] = Math.round(data[i + 2] * factor);
  }
  return { width: img.width, height: img.height, data };
}

/**
 * edit-sheet 후보 하나를 후처리한다. keyed는 키 제거한 결과, layoutPath는 assets-src/art 기준 경로.
 * 반환 { outputs: [{ name, img2, img1, info }], report }
 */
export async function postprocessEditSheet(keyed, job, config) {
  const cfg = config.postprocess;
  const layout = readJson(join(ART_ROOT, job.layout));
  if (layout.editTarget === 'strip') return postprocessStrip(keyed, layout, cfg);
  if (keyed.width !== layout.width || keyed.height !== layout.height) {
    // 21:9 같은 와이드 시트는 모델 출력 크기가 기준 시트와 조금 다를 수 있다. 비율이 같으면(2% 안) 기준 크기로 맞춘다.
    const ratio = (keyed.width / keyed.height) / (layout.width / layout.height);
    if (Math.abs(ratio - 1) > 0.02) {
      throw new Error(`결과 크기 ${keyed.width}×${keyed.height}가 기준 시트 ${layout.width}×${layout.height}와 다르다`);
    }
    keyed = await resizeImage(keyed, layout.width, layout.height, 0);
  }
  const baseRaw = await decodePng(readFileSync(join(ART_ROOT, layout.sheet)));
  const { img: base } = cleanKeyed(baseRaw, layout.keyColor, cfg);
  const baseLab = labImage(base);
  const outLab = labImage(keyed);
  const small = [downsample(base, baseLab, 4), downsample(keyed, outLab, 4)];
  const report = { layout: job.layout, cells: [] };
  const outputs = [];
  for (const cell of layout.cells) {
    if (cell.mode === 'figure') {
      const fig = await postprocessFigure(cell, layout, base, baseLab, keyed, outLab, small, cfg);
      report.cells.push(fig.report);
      outputs.push(...fig.outputs);
      continue;
    }
    const T = cell.mode === 'grip' ? gripTransform(cell, keyed, layout.scale)
      : cell.anchor ? edgeAnchor(cell, base, keyed)
        : register(cell.mode, { img: base, lab: baseLab }, { img: keyed, lab: outLab }, small, cell);
    const { mask, reg, baseOn } = extract(cell, base, baseLab, keyed, T, { scale: layout.scale });
    const cellReport = { name: cell.name, mode: cell.mode, register: T, outputs: [] };
    const made = new Map();
    for (const rule of cell.outputs) {
      let part;
      if (rule.copyOf) {
        const src = made.get(rule.copyOf);
        if (!src) continue;
        part = { ...src, name: rule.name, img2: darken(src.img2, rule.darken ?? 1), img1: darken(src.img1, rule.darken ?? 1) };
      } else {
        part = await emitPart(rule.name, rule, cell, selectMask(rule, mask, baseOn, cell, layout.scale), reg, layout.scale, cfg,
          rule.overBase ? cropRect(base, cell.region) : null);
      }
      if (!part) { cellReport.outputs.push({ name: rule.name, empty: true }); continue; }
      made.set(rule.name, part);
      const attach = rule.attach ?? cell.attach ?? null;
      const info = {
        name: rule.name, cell: cell.name, attach, size2x: [part.img2.width, part.img2.height], size1x: part.size1x,
        origin1x: part.origin1x, points2x: { pivot: { x: part.origin1x[0] * 2, y: part.origin1x[1] * 2 } },
        points1x: { pivot: { x: part.origin1x[0], y: part.origin1x[1] } }, pixels: part.pixels,
      };
      if (part.seamX) info.seamX = part.seamX;
      if (part.seamY) info.seamY = part.seamY;
      outputs.push({ name: rule.name, img2: part.img2, img1: part.img1, info });
      cellReport.outputs.push({ name: rule.name, size1x: part.size1x, origin1x: part.origin1x, ...(part.seamX ? { seamX: part.seamX } : {}), ...(part.seamY ? { seamY: part.seamY } : {}) });
    }
    report.cells.push(cellReport);
  }
  report.emptyCells = report.cells.flatMap((c) => c.outputs.filter((o) => o.empty).map((o) => o.name));
  report.minRegisterScore = Math.min(...report.cells.map((c) => c.register.score));
  return { outputs, report };
}

// ---------- 끝 맞추기(anchor: top | bottom) ----------

/**
 * 소매·신발처럼 모델이 부위를 늘리거나 키워 그리는 칸은 실루엣·색 탐색이 늘어난 쪽으로 끌려간다(CL09 실측).
 * 관절이 있는 끝을 맞춘다: top은 어깨(위 끝과 위쪽 띠의 가로 중심), bottom은 발바닥(아래 끝과 뒤꿈치). 크기 1, 이동만.
 */
function edgeAnchor(cell, base, keyed) {
  const bottom = cell.anchor === 'bottom';
  const top = (img) => {
    const { x: rx, y: ry, w, h } = cell.region;
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (img.data[((ry + y) * img.width + rx + x) * 4 + 3] >= ALPHA_ON) mask[y * w + x] = 1;
    const main = components(mask, w, h).sort((a, b) => b.pixels.length - a.pixels.length)[0];
    if (!main) throw new Error(`${cell.name}: 대상이 없다`);
    let minY = Infinity, maxY = -Infinity;
    for (const i of main.pixels) { const y = Math.floor(i / w); if (y < minY) minY = y; if (y > maxY) maxY = y; }
    const band = bottom ? maxY - (maxY - minY) * 0.15 : minY + (maxY - minY) * 0.15;
    // 위 끝: 위쪽 15% 띠의 가로 중심. 아래 끝(신발): 아래쪽 15% 띠의 뒤꿈치(오른쪽 끝, 왼쪽을 보므로)
    let sx = 0, n = 0, heel = -Infinity;
    for (const i of main.pixels) {
      const y = Math.floor(i / w);
      if (bottom ? y >= band : y <= band) { sx += i % w; n++; heel = Math.max(heel, i % w); }
    }
    // 크기 추정용: 위쪽 15% 띠의 평균 폭(다리 윗부분)
    const rows = new Map();
    for (const i of main.pixels) { const y = Math.floor(i / w); if (y <= minY + (maxY - minY) * 0.15) rows.set(y, (rows.get(y) ?? 0) + 1); }
    const topWidth = [...rows.values()].reduce((a, b) => a + b, 0) / Math.max(1, rows.size);
    return [rx + (bottom ? heel : sx / n), ry + (bottom ? maxY : minY), topWidth];
  };
  const [bx, by, bw] = top(base);
  const [ox, oy, ow] = top(keyed);
  // anchorScale: 'topWidth'이면 위쪽 폭의 비로 크기를 정한다(신발 칸에서 모델이 다리를 1.6배로 키워 그림, CL09 실측).
  const s = cell.anchorScale === 'topWidth' ? Math.min(2, Math.max(0.5, ow / bw)) : 1;
  // 기준 끝점 B가 결과 끝점 O로 가게: O = pivot + s(B − pivot) + t
  const tx = ox - cell.pivot[0] - s * (bx - cell.pivot[0]);
  const ty = oy - cell.pivot[1] - s * (by - cell.pivot[1]);
  return { s: +s.toFixed(4), tx: +tx.toFixed(2), ty: +ty.toFixed(2), score: 1, anchor: cell.anchor };
}

// ---------- 무기: 손잡이 찾기(grip) ----------

/**
 * 무기는 모델이 날 길이·손잡이 위치를 바꿔 그리므로 실루엣 정렬로는 쥐는 점이 어긋난다(CL09 실측).
 * 결과에서 가장 큰 대상을 찾아 코등이(아래 절반에서 가장 넓은 행 묶음)와 아래 끝 사이 45% 지점을 쥐는 점으로,
 * 맨 위 행을 날 끝으로 잡는다. 크기는 쥐는 점 → 날 끝 거리가 기준 무기(cell.tip, 1x px)와 같게 맞춘다.
 */
function gripTransform(cell, keyed, scale) {
  const { x: rx, y: ry, w: rw, h: rh } = cell.region;
  const mask = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const sx = rx + x, sy = ry + y;
    if (sx < keyed.width && sy < keyed.height && keyed.data[(sy * keyed.width + sx) * 4 + 3] >= ALPHA_ON) mask[y * rw + x] = 1;
  }
  const comps = components(mask, rw, rh).sort((a, b) => b.pixels.length - a.pixels.length);
  if (comps.length === 0) throw new Error(`${cell.name}: 무기 대상이 없다`);
  const main = new Uint8Array(rw * rh);
  for (const i of comps[0].pixels) main[i] = 1;
  const widths = [], centers = [];
  let top = -1, bottom = -1;
  for (let y = 0; y < rh; y++) {
    let n = 0, sum = 0;
    for (let x = 0; x < rw; x++) if (main[y * rw + x]) { n++; sum += x; }
    widths.push(n); centers.push(n ? sum / n : 0);
    if (n) { if (top < 0) top = y; bottom = y; }
  }
  const mid = Math.floor((top + bottom) / 2);
  let guard = mid;
  for (let y = mid; y <= bottom; y++) if (widths[y] > widths[guard]) guard = y;
  let guardBottom = guard;
  while (guardBottom + 1 <= bottom && widths[guardBottom + 1] >= widths[guard] * 0.7) guardBottom++;
  const gripY = guardBottom + 0.45 * (bottom - guardBottom);
  const gripX = centers[Math.round(gripY)];
  const tipLen = Math.abs(cell.tip[1]) * scale;
  const s = (gripY - top) / tipLen;
  return {
    s: +s.toFixed(4), tx: +(rx + gripX - cell.pivot[0]).toFixed(2), ty: +(ry + gripY - cell.pivot[1]).toFixed(2), score: 1,
    grip: [+(rx + gripX).toFixed(1), +(ry + gripY).toFixed(1)], tipY: ry + top,
  };
}

// ---------- 조립 마네킹에 옷 입히기(figure) ----------

/** HSV(0~360, 0~1, 0~1) */
function hsv(r, g, b) {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r / 255) h = 60 * (((g - b) / 255 / d) % 6);
    else if (mx === g / 255) h = 60 * ((b - r) / 255 / d + 2);
    else h = 60 * ((r - g) / 255 / d + 4);
  }
  return [(h + 360) % 360, mx > 0 ? d / mx : 0, mx];
}

const inHue = (h, [a, b]) => (a <= b ? h >= a && h <= b : h >= a || h <= b);

/** 다중 출발 BFS 체스판 거리(limit 초과는 limit+1) */
function distanceFrom(mask, w, h, limit) {
  const dist = new Uint16Array(w * h).fill(limit + 1);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  for (let i = 0; i < w * h; i++) if (mask[i]) { dist[i] = 0; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++];
    const nd = dist[i] + 1;
    if (nd > limit) continue;
    const x = i % w, y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (dist[j] > nd) { dist[j] = nd; queue[tail++] = j; }
    }
  }
  return dist;
}

/**
 * 조립 마네킹(cell.parts: 부위별 1x local → 시트 행렬)에 모델이 입힌 옷을 부위별로 나눈다.
 * 1) 마네킹 전체로 정렬하고(overlay) 바뀐 픽셀을 추출한다.
 * 2) 옷 종류: 채도 있는 핵심 픽셀을 색상 범위(garments[].hue)로 나누고, 외곽선 등 나머지는 가까운 분류를 따른다.
 * 3) 부위: 그 옷의 후보 부위 중 실루엣 안에 든 가장 앞(z) 부위, 없으면 가장 가까운 부위(실루엣 밖으로 나온 옷자락).
 * 4) 부위 local frame으로 되돌려(회전 해제) 자르고, 다른 부위에 가려 비었던 실루엣 안쪽은 가까운 옷 색으로 채운다.
 */
async function postprocessFigure(cell, layout, base, baseLab, keyed, outLab, small, cfg) {
  const S = layout.scale;
  const T = register('overlay', { img: base, lab: baseLab }, { img: keyed, lab: outLab }, small, cell);
  const { mask, reg } = extract({ ...cell, mode: 'overlay' }, base, baseLab, keyed, T, { scale: S });
  const { x: rx, y: ry, w, h } = cell.region;
  const n = w * h;
  // 부위 실루엣(시트 좌표): parts PNG의 비트(R: 0~7, G: 8~15)
  const bits = await decodePng(readFileSync(join(ART_ROOT, layout.partsMap)));
  const silhouettes = cell.parts.map((_, k) => {
    const m = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = ((ry + y) * bits.width + rx + x) * 4;
      const v = bits.data[o] | (bits.data[o + 1] << 8);
      if (v & (1 << k)) m[y * w + x] = 1;
    }
    return m;
  });
  const topPart = new Int8Array(n).fill(-1);
  cell.parts.forEach((p, k) => { for (let i = 0; i < n; i++) if (silhouettes[k][i] && (topPart[i] < 0 || cell.parts[topPart[i]].z < p.z)) topPart[i] = k; });
  // 옷 분류
  const garmentOf = new Int8Array(n).fill(-1);
  const queue = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || reg.data[i * 4 + 3] < ALPHA_ON) continue;
    const [hh, ss, vv] = hsv(reg.data[i * 4], reg.data[i * 4 + 1], reg.data[i * 4 + 2]);
    const g = cell.garments.findIndex((gm) => ss >= (gm.minSat ?? 0.2) && vv >= (gm.minValue ?? 0.12) && vv <= (gm.maxValue ?? 1) && inHue(hh, gm.hue));
    if (g >= 0) { garmentOf[i] = g; queue.push(i); }
  }
  // 분류 안 된 마스크 픽셀(외곽선 등)은 가까운 분류를 따른다(BFS, 마스크 안에서만)
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const x = i % w, y = (i - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (mask[j] && garmentOf[j] < 0) { garmentOf[j] = garmentOf[i]; queue.push(j); }
    }
  }
  // 부위 배정
  const limit = 24 * S;
  const dists = cell.parts.map((_, k) => distanceFrom(silhouettes[k], w, h, limit));
  const owner = new Int16Array(n).fill(-1); // garment*32 + part
  for (let i = 0; i < n; i++) {
    const g = garmentOf[i];
    if (g < 0) continue;
    const allowed = Object.keys(cell.garments[g].parts).map((name) => cell.parts.findIndex((p) => p.name === name));
    let best = -1;
    for (const k of allowed) if (dists[k][i] === 0 && (best < 0 || cell.parts[k].z > cell.parts[best].z)) best = k;
    if (best < 0) {
      for (const k of allowed) {
        if (dists[k][i] > limit) continue;
        if (best < 0 || dists[k][i] < dists[best][i] || (dists[k][i] === dists[best][i] && cell.parts[k].z > cell.parts[best].z)) best = k;
      }
    }
    if (best >= 0) owner[i] = g * 32 + best;
  }
  const outputs = [];
  const report = { name: cell.name, mode: 'figure', register: T, outputs: [] };
  for (const [g, garment] of cell.garments.entries()) {
    const made = new Map();
    for (const [partName, outName] of Object.entries(garment.parts)) {
      if (outName === null) continue; // 가려진 부위: 픽셀을 흡수해 버린다
      const k = cell.parts.findIndex((p) => p.name === partName);
      const part = cell.parts[k];
      const item = await emitFigurePart(part, g * 32 + k, silhouettes[k], k, owner, topPart, reg, cell.region, S, cfg);
      if (!item) { report.outputs.push({ name: outName, empty: true }); continue; }
      made.set(outName, { ...item, attach: part.attach });
    }
    for (const copy of garment.copies ?? []) {
      const src = made.get(copy.copyOf);
      if (src) made.set(copy.name, { ...src, attach: copy.attach, img2: darken(src.img2, copy.darken), img1: darken(src.img1, copy.darken) });
    }
    for (const [outName, made1] of made) {
      const part = { attach: made1.attach };
      const made2 = made1;
      outputs.push({
        name: outName, img2: made2.img2, img1: made2.img1,
        info: {
          name: outName, cell: cell.name, attach: part.attach, size2x: [made2.img2.width, made2.img2.height], size1x: made2.size1x,
          origin1x: made2.origin1x, points2x: { pivot: { x: made2.origin1x[0] * 2, y: made2.origin1x[1] * 2 } },
          points1x: { pivot: { x: made2.origin1x[0], y: made2.origin1x[1] } }, pixels: made2.pixels, filledPx: made2.filled,
        },
      });
      report.outputs.push({ name: outName, size1x: made2.size1x, origin1x: made2.origin1x, pixels: made2.pixels, filledPx: made2.filled });
    }
  }
  return { outputs, report };
}

/** 부위 local frame(1x, pivot 원점)으로 되돌려 자른다. 이 부위 실루엣 안인데 앞 부위에 가려 비었던 곳은 가까운 옷 색으로 채운다. */
async function emitFigurePart(part, ownerId, silhouette, k, owner, topPart, reg, region, S, cfg) {
  const [a, b, c, d, tx, ty] = part.matrix; // local 1x → 시트
  const det = a * d - b * c;
  const toLocal = (sx, sy) => { const x = sx - tx, y = sy - ty; return [(d * x - c * y) / det, (-b * x + a * y) / det]; };
  const toSheet = (u, v) => [a * u + c * v + tx, b * u + d * v + ty];
  const { x: rx, y: ry, w, h } = region;
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity, count = 0;
  for (let i = 0; i < w * h; i++) {
    if (owner[i] !== ownerId) continue;
    const x = i % w, y = (i - x) / w;
    const [u, v] = toLocal(rx + x + 0.5, ry + y + 0.5);
    count++;
    if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
  }
  if (count < S * S * 2) return null;
  const [bw, bh] = part.baseFrame.size;
  const [bx, by] = part.baseFrame.origin;
  const left = Math.min(-bx, Math.floor(minU) - 1), top = Math.min(-by, Math.floor(minV) - 1);
  const right = Math.max(bw - bx, Math.ceil(maxU) + 1), bottom = Math.max(bh - by, Math.ceil(maxV) + 1);
  const W1 = right - left, H1 = bottom - top, sw = W1 * S, sh = H1 * S;
  const data = new Uint8Array(sw * sh * 4);
  const have = new Uint8Array(sw * sh);
  const hole = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const [qx, qy] = toSheet(left + (x + 0.5) / S, top + (y + 0.5) / S);
    const ix = Math.floor(qx) - rx, iy = Math.floor(qy) - ry;
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
    const i = iy * w + ix;
    if (owner[i] === ownerId) {
      const o = (y * sw + x) * 4;
      data[o] = reg.data[i * 4]; data[o + 1] = reg.data[i * 4 + 1]; data[o + 2] = reg.data[i * 4 + 2]; data[o + 3] = reg.data[i * 4 + 3];
      have[y * sw + x] = 1;
    } else if (silhouette[i] && topPart[i] !== k) {
      hole[y * sw + x] = 1;
    }
  }
  let filled = 0;
  const reach = 6 * S;
  const dist = new Uint16Array(sw * sh).fill(65535);
  const queue = [];
  for (let i = 0; i < sw * sh; i++) if (have[i] && data[i * 4 + 3] >= ALPHA_ON) { dist[i] = 0; queue.push(i); }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    if (dist[i] >= reach) continue;
    const x = i % sw, y = (i - x) / sw;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= sw || yy >= sh) continue;
      const j = yy * sw + xx;
      if (!hole[j] || have[j] || dist[j] !== 65535) continue;
      dist[j] = dist[i] + 1;
      data[j * 4] = data[i * 4]; data[j * 4 + 1] = data[i * 4 + 1]; data[j * 4 + 2] = data[i * 4 + 2]; data[j * 4 + 3] = 255;
      filled++;
      queue.push(j);
    }
  }
  const img = { width: sw, height: sh, data };
  const img2 = await resizeImage(img, W1 * 2, H1 * 2, cfg.unsharpSigma);
  const img1 = await resizeImage(img2, W1, H1, cfg.unsharpSigma);
  return { img2, img1, origin1x: [-left, -top], size1x: [W1, H1], pixels: count, filled };
}

// ---------- 배경 띠(CL16) ----------

/**
 * 배경 층 편집 결과는 procart 실루엣과 높이·모양이 크게 달라진다(산을 더 높게, 앞에 언덕을 더 그림). 실루엣 정렬 대신
 * 결과 전체 폭을 frame 폭(기준 frame 폭, 1x)으로 쓰고, 아래 끝(fillDown 층) 또는 내용 아래 끝(구름)까지, 위는 내용 위 끝까지 자른다.
 * frame 높이는 내용에 따라 바뀌고 origin은 왼쪽 아래다(Background.ts는 층 아래 끝으로 배치한다). 모델이 요청 비율(21:9)이 아닌
 * 16:9로 돌려줘도 쓸 수 있다. 시트의 좌우·아래 여백(pad)은 버린다.
 */
async function postprocessStrip(keyed, layout, cfg) {
  const cell = layout.cells[0];
  const rule = cell.outputs[0];
  const { width: w, height: h, data } = keyed;
  const padX = Math.round((layout.pad ?? 8) * w / layout.width), padY = Math.round((layout.pad ?? 8) * h / layout.height);
  const x0 = padX, x1 = w - padX;
  let top = h, bottom = -1;
  for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) {
    if (data[(y * w + x) * 4 + 3] >= 128) { if (y < top) top = y; if (y > bottom) bottom = y; }
  }
  if (bottom < 0) throw new Error('배경 층 내용이 없다');
  // fullHeight: 화면 전체에 늘리는 불투명 하늘. 시트 여백 안쪽 전체를 쓰고 투명 픽셀을 이웃 색으로 채운다(가장자리 키 색 줄이 늘어나 보이지 않게).
  const y0 = rule.fullHeight ? padY + 2 : Math.max(0, top - 2);
  const y1 = rule.fullHeight ? h - padY - 2 : rule.fillDown ? h - padY : Math.min(h, bottom + 3);
  let img = { width: x1 - x0, height: y1 - y0, data: new Uint8Array((x1 - x0) * (y1 - y0) * 4) };
  for (let y = 0; y < img.height; y++) img.data.set(data.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1) * 4), y * img.width * 4);
  if (rule.fullHeight) img = fillOpaque(img);
  if (rule.fillDown) img = fillDown(img);
  const seam = seamlessUnionX(img, cfg.seamBlendFraction);
  img = seam.img;
  // rule.width: 기준 frame과 다른 폭(하늘 fill 층은 16px 띠를 넓힌 그림으로 바꾼다)
  const W1 = rule.width ?? cell.baseFrame.size[0];
  const H1 = Math.round(img.height * (W1 / img.width));
  const img2 = await resizeImage(img, W1 * 2, H1 * 2, cfg.unsharpSigma);
  const img1 = await resizeImage(img2, W1, H1, cfg.unsharpSigma);
  const info = { name: rule.name, cell: cell.name, attach: null, size2x: [W1 * 2, H1 * 2], size1x: [W1, H1], origin1x: [0, H1],
    points2x: { pivot: { x: 0, y: H1 * 2 } }, points1x: { pivot: { x: 0, y: H1 } }, seamX: [+seam.seamBefore.toFixed(2), +seam.seamAfter.toFixed(2)] };
  return {
    outputs: [{ name: rule.name, img2, img1, info }],
    report: { layout: layout.sheet, strip: { sourceSize: [w, h], crop: [x0, y0, x1, y1], size1x: [W1, H1] }, cells: [{ name: cell.name, register: { s: 1, tx: 0, ty: 0, score: 1 }, outputs: [{ name: rule.name, size1x: [W1, H1] }] }], emptyCells: [], minRegisterScore: 1 },
  };
}

/**
 * makeSeamlessX와 같은 절반 이동·교차 혼합이지만 알파는 두 쪽의 최댓값을 쓴다. 이음매 양쪽 실루엣(구름·산 윤곽)이 다르면
 * 알파 평균은 반투명 유령 모양을 만든다(CL16 배경 띠 실측). 최댓값이면 두 실루엣의 합집합이 불투명하게 남는다.
 */
function seamlessUnionX(img, fraction) {
  const { width: w, height: h, data } = img;
  const half = Math.floor(w / 2);
  const center = w - half;
  const band = Math.max(2, Math.round(w * fraction));
  const out = new Uint8Array(data.length);
  const diff = (d) => { let sum = 0; for (let y = 0; y < h; y++) for (let c = 0; c < 4; c++) sum += Math.abs(d[(y * w) * 4 + c] - d[(y * w + w - 1) * 4 + c]); return sum / (h * 4); };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (y * w + ((x + half) % w)) * 4; // 이동한 쪽
      const b = (y * w + x) * 4; // 원래 쪽(가운데 띠에서만 섞임)
      const o = (y * w + x) * 4;
      const t = Math.max(0, 1 - Math.abs(x + 0.5 - center) / (band / 2));
      // 유효 알파: 띠 가장자리(t=0/1)에서는 한쪽만, 가운데(t=0.5)에서는 두 쪽 최댓값. t에 대해 연속이라 세로 경계선이 없다.
      const ea = (data[a + 3] / 255) * Math.min(1, 2 * (1 - t)), eb = (data[b + 3] / 255) * Math.min(1, 2 * t);
      const wa = ea * (1 - t), wb = eb * t, sum = wa + wb;
      for (let c = 0; c < 3; c++) out[o + c] = sum > 0 ? Math.round((data[a + c] * wa + data[b + c] * wb) / sum) : (ea >= eb ? data[a + c] : data[b + c]);
      out[o + 3] = Math.round(Math.max(ea, eb) * 255);
    }
  }
  return { img: { width: w, height: h, data: out }, seamBefore: diff(data), seamAfter: diff(out) };
}
