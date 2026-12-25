// CL16 수직 단면 편집 기준 시트(edit-sheet)를 만든다. 네트워크를 쓰지 않는다.
//
// CL09에서 확인한 방식(편집 기준 시트)을 몹·NPC·오브젝트·지형 재료·배경 층으로 넓힌다. procart 임시 그림(CL31)을 칸에 놓은
// 시트를 주고 "같은 자리·크기·실루엣으로 다시 그려라"로 요청한다. 후처리(editsheet.mjs)는 결과를 시트와 정렬해 칸마다 자르고
// origin을 procart frame에서 옮긴다. 그래서 정식 그림이 같은 set 이름으로 들어와도 리그 뼈 위치·발 기준점·발판 선이 그대로다.
//
// 사용: node tools/artgen/slice-sheets.mjs            모든 시트
//       node tools/artgen/slice-sheets.mjs npc-blink   승인된 NPC 전신으로 눈 감기 시트(NPC 전신 승인 뒤)
// 출력: assets-src/art/templates/slice-edit/<name>.png(모델 참조 이미지)와 <name>.layout.json(칸·pivot·출력 규칙)
//
// 좌표: 시트 px. 부위 그림은 1x 1px = scale 시트 px로 키운다. pivot은 부위 frame origin이 놓인 점이다.
// 반복 재료(repeat)는 같은 그림을 이어 붙여 모델이 이어지는 띠로 그리게 하고, 첫 반복 칸을 정확한 frame으로 잘라 이음매를 섞는다.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ART_ROOT, REPO_ROOT, readJson } from './common.mjs';

const OUT_DIR = join(ART_ROOT, 'templates', 'slice-edit');
const PROCART = join(REPO_ROOT, '.runtime', 'procart');
const CATALOG = readJson(join(ART_ROOT, 'procart', 'catalog.json')).sets;
const KEY = { r: 255, g: 0, b: 255 };
const BACK_DARKEN = 0.84;

function procartPart(set) {
  const entry = CATALOG[set];
  if (!entry) throw new Error(`procart catalog에 ${set}가 없다`);
  const file = join(PROCART, entry.atlas, `${set}@2x.png`);
  if (!existsSync(file)) throw new Error(`${file}가 없다. node tools/procart/render.mjs를 먼저 실행한다`);
  return { file, size: entry.size, origin: entry.origin.map((v) => Math.round(v * 100) / 100) };
}

function approvedPart(jobId, name) {
  const dir = join(ART_ROOT, 'approved', ...jobId.split('/'));
  const prov = readJson(join(dir, 'provenance.json'));
  const info = prov.post.outputs.find((o) => o.name === name);
  if (!info) throw new Error(`${jobId}에 ${name} 출력이 없다`);
  return { file: join(dir, 'post', `${name}@2x.png`), size: info.size1x, origin: info.origin1x };
}

/** 2x 그림을 repeat [nx, ny]번 이어 붙인 PNG 버퍼와 1x 크기 */
async function repeated(part, repeat) {
  const [nx, ny] = repeat;
  const w2 = part.size[0] * 2, h2 = part.size[1] * 2;
  const tile = await sharp(part.file).resize(w2, h2, { fit: 'fill' }).png().toBuffer();
  const composites = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) composites.push({ input: tile, left: x * w2, top: y * h2 });
  const png = await sharp({ create: { width: w2 * nx, height: h2 * ny, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(composites).png().toBuffer();
  return { png, size: [part.size[0] * nx, part.size[1] * ny] };
}

/**
 * 칸을 줄 단위로 배치한다. cell: { name, part, repeat?, mode, outputs, margin?, searchPx? }
 * rows: 칸 이름 배열의 배열(줄 순서). 줄 안에서 왼쪽부터, 칸 사이 gap, 줄은 가장 높은 칸 높이 + gap.
 */
async function buildSheet(name, { width = 1024, height = 1024, scale, gap = 56, pad = 40, top: firstTop, rows, cells, editTarget, extra = {} }) {
  const byName = new Map(cells.map((c) => [c.name, c]));
  const composites = [];
  const layoutCells = [];
  let y = firstTop ?? pad;
  for (const row of rows) {
    let x = pad;
    let rowH = 0;
    const placed = [];
    for (const cellName of row) {
      const cell = byName.get(cellName);
      if (!cell) throw new Error(`${name}: 칸 ${cellName}이 없다`);
      const s = scale;
      const rep = cell.repeat ? await repeated(cell.part, cell.repeat) : null;
      const size = rep ? rep.size : cell.part.size;
      const w = Math.round(size[0] * s), h = Math.round(size[1] * s);
      placed.push({ cell, s, rep, w, h, left: x, top: y });
      x += w + gap;
      rowH = Math.max(rowH, h);
    }
    if (x - gap + pad > width) throw new Error(`${name}: 줄 [${row.join(', ')}]의 폭 ${x - gap + pad}가 시트 폭 ${width}를 넘는다`);
    for (const p of placed) {
      // 줄 안에서 아래 맞춤(발 기준점이 같은 높이에 오게)
      const top = p.top + (rowH - p.h);
      const input = await sharp(p.rep ? p.rep.png : p.cell.part.file).resize(p.w, p.h, { kernel: 'lanczos3', fit: 'fill' }).png().toBuffer();
      composites.push({ input, left: p.left, top });
      const margin = p.cell.margin ?? 32;
      const rx = Math.max(0, p.left - margin), ry = Math.max(0, top - margin);
      layoutCells.push({
        name: p.cell.name,
        mode: p.cell.mode ?? 'replace',
        // pivot = 첫 반복 칸의 frame origin
        pivot: [p.left + p.cell.part.origin[0] * p.s, top + p.cell.part.origin[1] * p.s],
        baseFrame: { size: p.cell.part.size, origin: p.cell.part.origin },
        region: { x: rx, y: ry, w: Math.min(width, p.left + p.w + margin) - rx, h: Math.min(height, top + p.h + margin) - ry },
        ...(p.cell.searchPx ? { searchPx: p.cell.searchPx } : {}),
        outputs: p.cell.outputs,
      });
    }
    y += rowH + gap;
  }
  if (y - gap + pad > height) throw new Error(`${name}: 높이 ${y - gap + pad}가 시트 높이 ${height}를 넘는다`);
  const png = await sharp({ create: { width, height, channels: 4, background: { ...KEY, alpha: 1 } } })
    .composite(composites).flatten({ background: KEY }).png().toBuffer();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${name}.png`), png);
  const layout = {
    comment: 'slice-sheets.mjs가 만든 CL16 편집 기준 시트의 칸 정의. pivot은 시트 px, baseFrame은 1x px다. editsheet.mjs가 읽는다.',
    sheet: `templates/slice-edit/${name}.png`, width, height, scale, pad, keyColor: '#FF00FF', template: null, editTarget, ...extra, cells: layoutCells,
  };
  writeFileSync(join(OUT_DIR, `${name}.layout.json`), `${JSON.stringify(layout, null, 2)}\n`);
  console.log(`기준 시트: templates/slice-edit/${name}.png (${width}×${height}, 칸 ${cells.length}개, 1x 1px = ${scale}px)`);
}

// ---------- 몹 3종 ----------

const MOB_PARTS = {
  100100: ['full', 'body', 'decorTop', 'decorBack', 'eyes', 'eyesBlink', 'mouth'],
  120100: ['full', 'body', 'head', 'decorTop', 'decorBack', 'eyes', 'eyesBlink', 'mouth', 'legFrontNear'],
  130100: ['full', 'body', 'decorTop', 'decorBack', 'wingFront', 'eyes', 'eyesBlink', 'mouth'],
};
const MOB_ROWS = {
  100100: [['full', 'body', 'decorTop'], ['decorBack', 'eyes', 'eyesBlink', 'mouth']],
  120100: [['full', 'body', 'head'], ['decorTop', 'decorBack', 'legFrontNear', 'eyes', 'eyesBlink', 'mouth']],
  130100: [['full', 'body', 'decorBack'], ['decorTop', 'wingFront', 'eyes', 'eyesBlink', 'mouth']],
};
const MOB_SCALE = { 100100: 6, 120100: 5, 130100: 6 };

async function mobSheet(id) {
  const cells = MOB_PARTS[id].map((part) => {
    const outputs = part === 'legFrontNear'
      ? [{ name: 'legFrontNear' }, { name: 'legHindNear', copyOf: 'legFrontNear' },
        { name: 'legFrontFar', copyOf: 'legFrontNear', darken: BACK_DARKEN }, { name: 'legHindFar', copyOf: 'legFrontNear', darken: BACK_DARKEN }]
      : [{ name: part, ...(part === 'full' ? { footAtBottom: true } : {}) }];
    return { name: part, part: procartPart(`mob/${id}/${part}`), outputs };
  });
  await buildSheet(`mob-${id}`, { scale: MOB_SCALE[id], rows: MOB_ROWS[id], cells, editTarget: 'creature' });
}

// ---------- NPC 2명 ----------

async function npcSheet(id) {
  await buildSheet(`npc-${id}`, {
    scale: 9, rows: [['full']], cells: [{ name: 'full', part: procartPart(`npc/${id}/full`), outputs: [{ name: 'full' }], margin: 48 }],
    editTarget: 'character',
  });
}

/** 승인된 NPC 전신으로 눈 감기 시트. 바뀐 픽셀 중 머리 상자 안만 승인 전신 위에 얹는다(overBase). */
async function npcBlinkSheet(id) {
  const full = approvedPart(`slice/npc-${id}`, 'full');
  const head = [-26, -95, 26, -55]; // pivot(발) 기준 1x 상자. 두 NPC의 머리는 발 위 약 55~92px다.
  await buildSheet(`npc-${id}-blink`, {
    scale: 9, rows: [['full']], cells: [{ name: 'full', part: full, mode: 'overlay', margin: 48, outputs: [{ name: 'blink', overBase: true, keepBox: head }] }],
    editTarget: 'eyes',
  });
}

// ---------- 오브젝트(3장) ----------

const obj = (kind) => ({ name: kind, part: procartPart(`obj/forest/${kind}`), outputs: [{ name: kind }] });

async function objectSheets() {
  await buildSheet('obj-trees', {
    scale: 2.4, gap: 40, rows: [['tree-large', 'tree-medium', 'tree-dark']], editTarget: 'props',
    cells: ['tree-large', 'tree-medium', 'tree-dark'].map(obj),
    extra: { note: '나무 3종. tree-pine은 obj-town 시트에 있다' },
  });
  await buildSheet('obj-town', {
    scale: 3, gap: 44, editTarget: 'props',
    rows: [['house-small', 'tree-pine'], ['well', 'lantern-post', 'sign-board', 'sign-arrow'], ['fence', 'barrel', 'crate', 'stump']],
    cells: ['house-small', 'tree-pine', 'well', 'lantern-post', 'sign-board', 'sign-arrow', 'fence', 'barrel', 'crate', 'stump'].map(obj),
  });
  await buildSheet('obj-nature', {
    scale: 4, gap: 40, editTarget: 'props',
    rows: [['bush-large', 'bush-small', 'rock-large'], ['bush-flower-pink', 'bush-flower-yellow', 'rock-mossy'], ['log', 'mushroom-cluster', 'rock-small', 'grass-tuft'], ['flower-blue', 'flower-pink', 'flower-white', 'flower-yellow']],
    cells: ['bush-large', 'bush-small', 'rock-large', 'bush-flower-pink', 'bush-flower-yellow', 'rock-mossy', 'log', 'mushroom-cluster', 'rock-small', 'grass-tuft', 'flower-blue', 'flower-pink', 'flower-white', 'flower-yellow'].map(obj),
  });
}

// ---------- 지형 재료 ----------

const ter = (name, extra = {}) => ({ name, part: procartPart(`terrain/forest/${name}`), outputs: [{ name, ...(extra.rule ?? {}) }], ...(extra.cell ?? {}) });

async function terrainSheet() {
  await buildSheet('terrain-forest', {
    scale: 3, gap: 36, editTarget: 'props',
    rows: [
      ['grass-top'],
      ['underside'],
      ['dirt', 'edge-left', 'edge-right'],
      ['plank', 'plank-end-left', 'plank-end-right', 'ladder', 'rope', 'roots-1', 'roots-2'],
    ],
    cells: [
      ter('grass-top', { cell: { repeat: [2, 1] }, rule: { exact: true, seamX: true } }),
      ter('underside', { cell: { repeat: [2, 1] }, rule: { exact: true, seamX: true } }),
      ter('dirt', { cell: { repeat: [1, 1] }, rule: { exact: true, opaque: true, seamX: true, seamY: true } }),
      ter('edge-left'), ter('edge-right'),
      ter('plank', { cell: { repeat: [2, 1] }, rule: { exact: true, seamX: true } }),
      ter('plank-end-left'), ter('plank-end-right'),
      ter('ladder', { cell: { repeat: [1, 2] }, rule: { exact: true, seamY: true } }),
      ter('rope', { cell: { repeat: [1, 2] }, rule: { exact: true, seamY: true } }),
      ter('roots-1'), ter('roots-2'),
    ],
  });
}

// ---------- 배경 층(4장, 21:9) ----------

// 21:9 1K 출력 크기(gemini-3.1-flash-image 1K 21:9). 실제 출력이 조금 달라도 같은 비율이면 후처리가 맞춘다.
const STRIP_W = 1584, STRIP_H = 672;

async function bgSheet(layer) {
  const part = procartPart(`bg/forest/${layer}`);
  const scale = +((STRIP_W - 2 * 8) / part.size[0]).toFixed(4);
  const fill = layer !== 'clouds';
  await buildSheet(`bg-${layer}`, {
    // 층은 시트 아래 끝에 붙인다(아래로 이어지는 산·언덕). 구름은 위쪽에 둔다.
    width: STRIP_W, height: STRIP_H, scale, pad: 8, top: fill ? STRIP_H - 8 - Math.round(part.size[1] * scale) : 40, editTarget: 'strip',
    rows: [[layer]],
    cells: [{ name: layer, part, margin: 8, searchPx: 24, outputs: [{ name: layer, exact: true, seamX: true, ...(fill ? { fillDown: true } : {}) }] }],
  });
}

const mode = process.argv[2];
if (mode === 'npc-blink') {
  for (const id of ['1001000', '1002005']) await npcBlinkSheet(id);
} else {
  for (const id of Object.keys(MOB_PARTS)) await mobSheet(id);
  for (const id of ['1001000', '1002005']) await npcSheet(id);
  await objectSheets();
  await terrainSheet();
  for (const layer of ['clouds', 'mountains', 'hills', 'treeline']) await bgSheet(layer);
}
