// CL09 아바타 기술 검증용 편집 기준 시트(edit-sheet)를 만든다. 네트워크를 쓰지 않는다.
//
// 배경: CL05 API 확인에서 Flash가 humanoid 템플릿의 칸 위치를 지키지 않았다(다리·손을 다른 곳에 그림). 고정 칸 자르기는
// 부위를 잘못 배정한다. 그래서 "빈 칸 배치 안내"를 주지 않고, 실제 부위 그림을 칸에 놓은 시트를 주고 "이 그림을 고쳐 그려라"
// (편집)로 요청한다. 후처리(editsheet.mjs)는 결과를 기준 시트와 정렬(이동·크기 탐색)한 뒤 부위마다 잘라 pivot을 기준 부위에서 옮긴다.
//
// 사용: node tools/artgen/avatar-sheets.mjs skin   procart 피부 1(남) 부위로 피부 재채색 기준 시트
//       node tools/artgen/avatar-sheets.mjs poe    승인된 Poe 피부 부위로 얼굴·헤어·의상·신발 기준 시트, procart 한손검으로 무기 기준 시트
// 출력: assets-src/art/templates/avatar-edit/<name>.png(모델 참조 이미지)와 <name>.layout.json(칸·pivot·출력 규칙)
//
// 좌표: 시트 px. 부위 그림은 1x 1px = S 시트 px로 키운다(2x 그림을 S/2배). pivot은 부위 frame origin(템플릿 pivot)이 놓인 점이다.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ART_ROOT, REPO_ROOT, readJson } from './common.mjs';

const OUT_DIR = join(ART_ROOT, 'templates', 'avatar-edit');
const PROCART = join(REPO_ROOT, '.runtime', 'procart');
const CATALOG = readJson(join(ART_ROOT, 'procart', 'catalog.json')).sets;
const SHEET = 1024;
const KEY = { r: 255, g: 0, b: 255 };

/** procart 부위: 2x PNG 경로와 1x frame 크기·origin */
function procartPart(set) {
  const entry = CATALOG[set];
  if (!entry) throw new Error(`procart catalog에 ${set}가 없다`);
  const file = join(PROCART, entry.atlas, `${set}@2x.png`);
  if (!existsSync(file)) throw new Error(`${file}가 없다. node tools/procart/render.mjs를 먼저 실행한다`);
  return { file, size: entry.size, origin: entry.origin };
}

/** 승인된 Poe 부위: approved/<jobId>/post/<name>@2x.png와 provenance의 post 출력 정보 */
function approvedPart(jobId, name) {
  const dir = join(ART_ROOT, 'approved', ...jobId.split('/'));
  const prov = readJson(join(dir, 'provenance.json'));
  const info = prov.post.outputs.find((o) => o.name === name);
  if (!info) throw new Error(`${jobId}에 ${name} 출력이 없다`);
  return { file: join(dir, 'post', `${name}@2x.png`), size: info.size1x, origin: info.origin1x };
}

/**
 * 칸 정의 → 시트 PNG + layout JSON.
 * cell: { name, part: { file, size, origin }, pivot: [x, y](시트 px), mode, attach?, outputs, margin? }
 */
async function buildSheet(name, scale, cells, extra = {}, cellExtra = {}) {
  const composites = [];
  const layoutCells = [];
  for (const cell of cells) {
    const { part } = cell;
    const w = Math.round(part.size[0] * scale);
    const h = Math.round(part.size[1] * scale);
    const left = Math.round(cell.pivot[0] - part.origin[0] * scale);
    const top = Math.round(cell.pivot[1] - part.origin[1] * scale);
    const input = await sharp(part.file).resize(w, h, { kernel: 'lanczos3', fit: 'fill' }).png().toBuffer();
    composites.push({ input, left, top });
    const margin = cell.margin ?? 48;
    layoutCells.push({
      name: cell.name,
      mode: cell.mode,
      pivot: [left + part.origin[0] * scale, top + part.origin[1] * scale],
      baseFrame: { size: part.size, origin: part.origin },
      region: { x: Math.max(0, left - margin), y: Math.max(0, top - margin), w: Math.min(SHEET, left + w + margin) - Math.max(0, left - margin), h: Math.min(SHEET, top + h + margin) - Math.max(0, top - margin) },
      ...(cell.attach ? { attach: cell.attach } : {}),
      ...(cell.dropSkin ? { dropSkin: true } : {}),
      ...Object.fromEntries(['thinOpen', 'skinDeltaE', 'thinRadius', 'anchorScale', 'closeGaps'].filter((k) => cell[k] !== undefined).map((k) => [k, cell[k]])),
      ...(cell.anchor ? { anchor: cell.anchor } : {}),
      ...(cellExtra[cell.name] ?? {}),
      outputs: cell.outputs,
    });
  }
  const png = await sharp({ create: { width: SHEET, height: SHEET, channels: 4, background: { ...KEY, alpha: 1 } } })
    .composite(composites).flatten({ background: KEY }).png().toBuffer();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${name}.png`), png);
  const layout = {
    comment: 'avatar-sheets.mjs가 만든 편집 기준 시트의 칸 정의. pivot은 시트 px, baseFrame은 1x px다. editsheet.mjs가 읽는다.',
    sheet: `templates/avatar-edit/${name}.png`, width: SHEET, height: SHEET, scale, keyColor: '#FF00FF', template: 'humanoid-parts-v1',
    ...extra, cells: layoutCells,
  };
  writeFileSync(join(OUT_DIR, `${name}.layout.json`), `${JSON.stringify(layout, null, 2)}\n`);
  console.log(`기준 시트: templates/avatar-edit/${name}.png (칸 ${cells.length}개, 1x 1px = ${scale}px)`);
}

// 팔·손·다리의 뒤쪽 부위는 같은 그림을 어둡게 한 사본으로 만든다(생성 부위 수를 줄여 칸 배치 오류 위험을 낮춘다).
const BACK_DARKEN = 0.84;

async function skinSheet() {
  const p = (part) => procartPart(`avatar/skin/1/male/${part}`);
  await buildSheet('skin-base', 8, [
    { name: 'head', part: procartPart('avatar/skin/1/head'), pivot: [230, 380], mode: 'replace', attach: 'head', outputs: [{ name: 'head' }] },
    { name: 'torso', part: p('torso'), pivot: [600, 220], mode: 'replace', attach: 'torso', outputs: [{ name: 'torso' }] },
    { name: 'pelvis', part: p('pelvis'), pivot: [860, 200], mode: 'replace', attach: 'pelvis', outputs: [{ name: 'pelvis' }] },
    { name: 'arm', part: p('armFront'), pivot: [150, 600], mode: 'replace', attach: 'armFront', outputs: [{ name: 'armFront' }, { name: 'armBack', copyOf: 'armFront', darken: BACK_DARKEN, attach: 'armBack' }] },
    { name: 'hand', part: p('handFront'), pivot: [380, 620], mode: 'replace', attach: 'handFront', outputs: [{ name: 'handFront' }, { name: 'handBack', copyOf: 'handFront', darken: BACK_DARKEN, attach: 'handBack' }] },
    { name: 'leg', part: p('legFront'), pivot: [620, 600], mode: 'replace', attach: 'legFront', outputs: [{ name: 'legFront' }, { name: 'legBack', copyOf: 'legFront', darken: BACK_DARKEN, attach: 'legBack' }] },
  ]);
}

const SKIN_JOB = 'avatar/skin-poe1';

async function poeSheets() {
  const skin = (name) => approvedPart(SKIN_JOB, name);
  // 얼굴: 같은 머리 둘. 왼쪽은 뜬 눈과 입, 오른쪽은 감은 눈. 눈(위)과 입(아래)은 pivot 기준 높이로 나눈다(머리 pivot 위 12px).
  await buildSheet('face-base', 8, [
    { name: 'faceOpen', part: skin('head'), pivot: [280, 700], mode: 'overlay', attach: 'head', outputs: [
      { name: 'eyes', componentsAbove: -12 }, { name: 'mouth', componentsBelow: -12 }] },
    { name: 'faceBlink', part: skin('head'), pivot: [744, 700], mode: 'overlay', attach: 'head', outputs: [{ name: 'eyesBlink', componentsAbove: -12 }] },
  ]);
  // 헤어: 머리 하나. 목 높이(pivot 위 10px)보다 아래로 내려온 머리카락은 몸 뒤(hairBack)로 보낸다.
  await buildSheet('hair-base', 8, [
    { name: 'hair', part: skin('head'), pivot: [512, 600], mode: 'overlay', closeGaps: 5, attach: 'head', margin: 200, outputs: [
      { name: 'front', splitBelow: -10, keep: 'above' }, { name: 'back', splitBelow: -10, keep: 'below' }] },
  ]);
  // 상의·하의: 몸통·팔(상의), 골반·다리(하의). 신발은 따로 만든다(다리 칸에서 바지와 신발을 나누지 않기 위해서다).
  await buildSheet('outfit-base', 8, [
    { name: 'torso', part: skin('torso'), pivot: [260, 260], mode: 'overlay', dropSkin: true, attach: 'torso', outputs: [{ name: 'coatTorso' }] },
    { name: 'arm', part: skin('armFront'), pivot: [600, 140], mode: 'overlay', dropSkin: true, anchor: 'top', attach: 'armFront', outputs: [
      { name: 'coatArmFront' }, { name: 'coatArmBack', copyOf: 'coatArmFront', darken: BACK_DARKEN, attach: 'armBack' }] },
    { name: 'pelvis', part: skin('pelvis'), pivot: [260, 760], mode: 'overlay', dropSkin: true, attach: 'pelvis', outputs: [{ name: 'pantsPelvis' }] },
    { name: 'leg', part: skin('legFront'), pivot: [640, 600], mode: 'overlay', dropSkin: true, attach: 'legFront', outputs: [
      { name: 'pantsLegFront' }, { name: 'pantsLegBack', copyOf: 'pantsLegFront', darken: BACK_DARKEN, attach: 'legBack' }] },
  ]);
  await buildSheet('shoes-base', 10, [
    { name: 'leg', part: skin('legFront'), pivot: [512, 300], mode: 'overlay', anchor: 'bottom', anchorScale: 'topWidth', dropSkin: true, skinDeltaE: 5, thinRadius: 3, margin: 120, attach: 'legFront', outputs: [
      { name: 'shoesLegFront', keepBelow: 8 }, { name: 'shoesLegBack', copyOf: 'shoesLegFront', darken: BACK_DARKEN, attach: 'legBack' }] },
  ]);
  // 한손검: procart 그림을 기준 실루엣으로 다시 그린다. origin = 손잡이(쥐는 점). 모델이 날 길이를 바꾸므로 grip 모드로 쥐는 점을 찾는다.
  await buildSheet('sword-base', 16, [
    { name: 'sword', part: procartPart('weapon/oneHandedSword/1302000'), pivot: [512, 830], mode: 'grip', margin: 64, outputs: [{ name: 'weapon' }] },
  ], {}, { sword: { tip: CATALOG['weapon/oneHandedSword/1302000'].tip } });
  await figureSheet(skin);
}

// ---------- 조립 마네킹(옷 입히기) ----------

const DEG = Math.PI / 180;

/**
 * 옷은 부위를 따로 놓은 시트에 입히면 모델이 옷 모양대로 크게 다시 그린다(CL09 1차 실측: 상의·반바지를 통째로 그림).
 * 그래서 Poe 피부 부위를 리그 뼈 위치에 조립한 마네킹(팔·다리를 조금 벌린 자연스러운 자세)을 주고 옷을 입히게 한 뒤,
 * 후처리가 부위 실루엣으로 다시 나눈다. 자세는 humanoid-v1 뼈 오프셋 + 아래 회전(도, 화면 시계 방향)이다.
 * 뒤 팔·뒤 다리는 몸통·앞 다리에 대부분 가려 모양을 알 수 없으므로 그 픽셀은 버리고(null) 앞 부위를 어둡게 한 사본을 쓴다.
 */
async function figureSheet(skin) {
  const S = 8;
  const feet = [512, 960];
  const pose = { armFront: 30, armBack: -30, legFront: 14, legBack: -14 };
  const rot = (deg, [x, y]) => { const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG); return [c * x - s * y, s * x + c * y]; };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const armF = [4, -42], armB = [-4, -42];
  const parts = [
    { name: 'armBack', src: 'armBack', pos: armB, deg: pose.armBack, attach: 'armBack' },
    { name: 'handBack', src: 'handBack', pos: add(armB, rot(pose.armBack, [0, 12])), deg: pose.armBack, attach: 'handBack' },
    { name: 'legBack', src: 'legBack', pos: [-3, -20], deg: pose.legBack, attach: 'legBack' },
    { name: 'legFront', src: 'legFront', pos: [3, -20], deg: pose.legFront, attach: 'legFront' },
    { name: 'pelvis', src: 'pelvis', pos: [0, -20], deg: 0, attach: 'pelvis' },
    { name: 'torso', src: 'torso', pos: [0, -32], deg: 0, attach: 'torso' },
    { name: 'head', src: 'head', pos: [0, -46], deg: 0, attach: 'head' },
    { name: 'armFront', src: 'armFront', pos: armF, deg: pose.armFront, attach: 'armFront' },
    { name: 'handFront', src: 'handFront', pos: add(armF, rot(pose.armFront, [0, 12])), deg: pose.armFront, attach: 'handFront' },
  ];
  const W = SHEET, H = SHEET;
  const acc = new Float64Array(W * H * 4); // premultiplied RGBA 0~1
  const bits = new Uint16Array(W * H);
  const cellParts = [];
  for (const [z, p] of parts.entries()) {
    const part = skin(p.src);
    const { data, info } = await sharp(part.file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const c = Math.cos(p.deg * DEG), s = Math.sin(p.deg * DEG);
    // local 1x(pivot 원점) → 시트: q = feet + S·(pos + R·u)
    const matrix = [S * c, S * s, -S * s, S * c, feet[0] + S * p.pos[0], feet[1] + S * p.pos[1]];
    const [a, b, cc, d, tx, ty] = matrix;
    const corners = [[-part.origin[0], -part.origin[1]], [part.size[0] - part.origin[0], -part.origin[1]],
      [-part.origin[0], part.size[1] - part.origin[1]], [part.size[0] - part.origin[0], part.size[1] - part.origin[1]]]
      .map(([u, v]) => [a * u + cc * v + tx, b * u + d * v + ty]);
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[0])))), x1 = Math.min(W, Math.ceil(Math.max(...corners.map((q) => q[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[1])))), y1 = Math.min(H, Math.ceil(Math.max(...corners.map((q) => q[1]))));
    const det = a * d - b * cc;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const qx = x + 0.5 - tx, qy = y + 0.5 - ty;
      const u = (d * qx - cc * qy) / det, v = (-b * qx + a * qy) / det;
      // 2x 이미지 좌표(겹선형, premultiplied)
      const ix = (u + part.origin[0]) * 2 - 0.5, iy = (v + part.origin[1]) * 2 - 0.5;
      const ix0 = Math.floor(ix), iy0 = Math.floor(iy), fx = ix - ix0, fy = iy - iy0;
      let r = 0, g = 0, bl = 0, al = 0;
      for (const [dx, dy, wgt] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
        const sx = ix0 + dx, sy = iy0 + dy;
        if (sx < 0 || sy < 0 || sx >= info.width || sy >= info.height || wgt === 0) continue;
        const o = (sy * info.width + sx) * 4;
        const aa = data[o + 3] / 255;
        r += (data[o] / 255) * aa * wgt; g += (data[o + 1] / 255) * aa * wgt; bl += (data[o + 2] / 255) * aa * wgt; al += aa * wgt;
      }
      if (al <= 0) continue;
      const o = (y * W + x) * 4;
      acc[o] = r + acc[o] * (1 - al); acc[o + 1] = g + acc[o + 1] * (1 - al); acc[o + 2] = bl + acc[o + 2] * (1 - al); acc[o + 3] = al + acc[o + 3] * (1 - al);
      if (al >= 0.5) bits[y * W + x] |= 1 << z;
    }
    cellParts.push({ name: p.name, z, matrix: matrix.map((v) => +v.toFixed(5)), baseFrame: { size: part.size, origin: part.origin }, attach: p.attach });
  }
  const sheet = Buffer.alloc(W * H * 3);
  const map = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const al = acc[i * 4 + 3];
    sheet[i * 3] = Math.round((acc[i * 4] + (1 - al) * 1) * 255);
    sheet[i * 3 + 1] = Math.round((acc[i * 4 + 1] + (1 - al) * 0) * 255);
    sheet[i * 3 + 2] = Math.round((acc[i * 4 + 2] + (1 - al) * 1) * 255);
    map[i * 4] = bits[i] & 255; map[i * 4 + 1] = bits[i] >> 8; map[i * 4 + 3] = 255;
  }
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'figure-base.png'), await sharp(sheet, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer());
  writeFileSync(join(OUT_DIR, 'figure-base.parts.png'), await sharp(map, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer());
  const layout = {
    comment: 'avatar-sheets.mjs가 만든 조립 마네킹 기준 시트. parts[].matrix는 부위 local 1x(pivot 원점) → 시트 px 행렬 [a,b,c,d,tx,ty]다. partsMap은 부위별 실루엣 비트(R 0~7, G 8~15).',
    sheet: 'templates/avatar-edit/figure-base.png', partsMap: 'templates/avatar-edit/figure-base.parts.png',
    width: W, height: H, scale: S, keyColor: '#FF00FF', template: 'humanoid-parts-v1', pose,
    cells: [{
      name: 'figure', mode: 'figure', pivot: feet, region: { x: 192, y: 200, w: 640, h: 824 }, searchPx: 56, parts: cellParts,
      garments: [
        { name: 'coat', hue: [70, 160], minSat: 0.25, parts: { torso: 'coatTorso', armFront: 'coatArmFront', armBack: null, handFront: null, handBack: null },
          copies: [{ name: 'coatArmBack', copyOf: 'coatArmFront', darken: BACK_DARKEN, attach: 'armBack' }] },
        { name: 'pants', hue: [200, 265], minSat: 0.2, parts: { pelvis: 'pantsPelvis', legFront: 'pantsLegFront', legBack: null },
          copies: [{ name: 'pantsLegBack', copyOf: 'pantsLegFront', darken: BACK_DARKEN, attach: 'legBack' }] },
      ],
      outputs: [],
    }],
  };
  writeFileSync(join(OUT_DIR, 'figure-base.layout.json'), `${JSON.stringify(layout, null, 2)}\n`);
  console.log('기준 시트: templates/avatar-edit/figure-base.png (조립 마네킹, 부위 9개)');
}

const mode = process.argv[2];
if (mode === 'skin') await skinSheet();
else if (mode === 'poe') await poeSheets();
else {
  console.log('사용법: node tools/artgen/avatar-sheets.mjs skin|poe');
  process.exitCode = 1;
}
