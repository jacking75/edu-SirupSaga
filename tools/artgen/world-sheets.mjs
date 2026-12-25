// CL26 전 지역 적용의 Poe 우선 대상(2026-10-06 사용자 승인 추천안) 편집 기준 시트와 작업 파일을 만든다. 네트워크를 쓰지 않는다.
//
// 대상: 숲 마을 NPC 10명(전신, 승인 뒤 눈 감기) · 맵에 실제 나오는 나머지 몹 12종(부위) · 지역 5곳(woods·canyon·city·harbor·sky)의
//       지형 재료·배경 3층(산·언덕·가까운 층)·오브젝트 시트 2장. 구름·하늘 층은 지역 공통 procart를 쓴다.
// 방식은 CL16 slice-sheets.mjs와 같다: procart 임시 그림을 칸에 놓은 시트를 "같은 자리·크기로 다시 그려라"로 요청하고,
// editsheet.mjs가 칸마다 잘라 procart frame의 origin을 옮긴다. 그래서 같은 set 이름으로 들어와도 뼈·발 기준점·발판 선이 그대로다.
//
// 사용: node tools/artgen/world-sheets.mjs           시트 + 작업 파일(assets-src/art/jobs/world/*.json)
//       node tools/artgen/world-sheets.mjs npc-blink 승인된 NPC 전신으로 눈 감기 시트·작업(npc-blink.json)
// 출력: assets-src/art/templates/world-edit/<name>.webp·.layout.json
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ART_ROOT, REPO_ROOT, readJson } from './common.mjs';
import { REGIONS } from '../procart/jobs/regions.mjs';

const OUT_DIR = join(ART_ROOT, 'templates', 'world-edit');
const JOB_DIR = join(ART_ROOT, 'jobs', 'world');
const PROCART = join(REPO_ROOT, '.runtime', 'procart');
const CATALOG = readJson(join(ART_ROOT, 'procart', 'catalog.json'));
const KEY = { r: 255, g: 0, b: 255 };
const BACK_DARKEN = 0.84;
const SECTION = 'CL26';

export const POE_NPCS = [1022004, 2000, 1012103, 1012104, 1032000, 1002004, 1022000, 1032001, 1012100, 1052001];
export const POE_MOBS = [9300000, 9300001, 9300002, 9300005, 9300006, 9300007, 9300008, 9300010, 9901070, 9901071, 9901072, 9901073];
export const POE_REGIONS = ['woods', 'canyon', 'city', 'harbor', 'sky'];

function procartPart(set) {
  const entry = CATALOG.sets[set];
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

async function repeated(part, repeat) {
  const [nx, ny] = repeat;
  const w2 = part.size[0] * 2, h2 = part.size[1] * 2;
  const tile = await sharp(part.file).resize(w2, h2, { fit: 'fill' }).png().toBuffer();
  const composites = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) composites.push({ input: tile, left: x * w2, top: y * h2 });
  const png = await sharp({ create: { width: w2 * nx, height: h2 * ny, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(composites).png().toBuffer();
  return { png, size: [part.size[0] * nx, part.size[1] * ny] };
}

const cellSize = (cell) => (cell.repeat ? [cell.part.size[0] * cell.repeat[0], cell.part.size[1] * cell.repeat[1]] : cell.part.size);

/** 칸을 순서대로 줄에 채운다(줄 폭이 시트 폭을 넘으면 다음 줄). 들어가는 가장 큰 배율을 maxScale부터 0.25씩 줄여 찾는다. */
function autoRows(cells, { width, height, gap, pad, maxScale, breakAfter = [] }) {
  for (let scale = maxScale; scale >= 1; scale -= 0.25) {
    const rows = [];
    let row = [], x = pad;
    for (const cell of cells) {
      const w = Math.round(cellSize(cell)[0] * scale);
      if (row.length > 0 && x + w + pad > width) { rows.push(row); row = []; x = pad; }
      row.push(cell.name);
      x += w + gap;
      if (breakAfter.includes(cell.name)) { rows.push(row); row = []; x = pad; }
    }
    if (row.length) rows.push(row);
    const byName = new Map(cells.map((c) => [c.name, c]));
    const total = pad * 2 + rows.reduce((sum, r) => sum + Math.max(...r.map((n) => Math.round(cellSize(byName.get(n))[1] * scale))), 0) + gap * (rows.length - 1);
    const fitsWidth = rows.every((r) => r.reduce((sum, n) => sum + Math.round(cellSize(byName.get(n))[0] * scale) + gap, pad - gap) + pad <= width);
    if (total <= height && fitsWidth) return { rows, scale };
  }
  throw new Error(`칸 ${cells.length}개가 ${width}×${height} 시트에 들어가지 않는다`);
}

async function buildSheet(name, { width = 1024, height = 1024, scale, gap = 48, pad = 40, top: firstTop, rows, cells, editTarget, extra = {} }) {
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
      const rep = cell.repeat ? await repeated(cell.part, cell.repeat) : null;
      const size = rep ? rep.size : cell.part.size;
      const w = Math.round(size[0] * scale), h = Math.round(size[1] * scale);
      placed.push({ cell, rep, w, h, left: x, top: y });
      x += w + gap;
      rowH = Math.max(rowH, h);
    }
    for (const p of placed) {
      const top = p.top + (rowH - p.h);
      const input = await sharp(p.rep ? p.rep.png : p.cell.part.file).resize(p.w, p.h, { kernel: 'lanczos3', fit: 'fill' }).png().toBuffer();
      composites.push({ input, left: p.left, top });
      const margin = p.cell.margin ?? 28;
      const rx = Math.max(0, p.left - margin), ry = Math.max(0, top - margin);
      layoutCells.push({
        name: p.cell.name, mode: p.cell.mode ?? 'replace',
        pivot: [p.left + p.cell.part.origin[0] * scale, top + p.cell.part.origin[1] * scale],
        baseFrame: { size: p.cell.part.size, origin: p.cell.part.origin },
        region: { x: rx, y: ry, w: Math.min(width, p.left + p.w + margin) - rx, h: Math.min(height, top + p.h + margin) - ry },
        ...(p.cell.searchPx ? { searchPx: p.cell.searchPx } : {}),
        outputs: p.cell.outputs,
      });
    }
    y += rowH + gap;
  }
  const webp = await sharp({ create: { width, height, channels: 4, background: { ...KEY, alpha: 1 } } }).composite(composites).flatten({ background: KEY }).webp({ lossless: true }).toBuffer();
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${name}.webp`), webp);
  const layout = {
    comment: 'world-sheets.mjs가 만든 CL26 편집 기준 시트의 칸 정의. pivot은 시트 px, baseFrame은 1x px다. editsheet.mjs가 읽는다.',
    sheet: `templates/world-edit/${name}.webp`, width, height, scale, pad, keyColor: '#FF00FF', template: null, editTarget, ...extra, cells: layoutCells,
  };
  writeFileSync(join(OUT_DIR, `${name}.layout.json`), `${JSON.stringify(layout, null, 2)}\n`);
  console.log(`기준 시트: templates/world-edit/${name}.webp (${width}×${height}, 칸 ${cells.length}개, 1x 1px = ${scale}px)`);
  return `templates/world-edit/${name}`;
}

const job = (id, title, layout, editTarget, subject, refs, atlas, frames, aspectRatio = '1:1', over = {}) => ({
  section: SECTION, kind: 'edit-sheet', model: 'nano-banana-2', keyColor: '#FF00FF', imageSize: '1K', candidates: 2, ...over,
  id, title, layout: `${layout}.layout.json`, editTarget, subject, refs: [`${layout}.webp`, ...refs], aspectRatio, sprites: { atlas, frames },
});

// ---------- 몹 ----------

const FAMILY_TEXT = {
  blob: 'a round soft jelly-like blob creature with stubby feet and a bumpy cap of soft clumps on top',
  shell: 'a small slug-like creature with a soft body, short eye stalks and a big spiral shell on its back',
  beast: 'a chubby four-legged furry critter with a cream chest and muzzle, a round cap-like helmet with a short stalk on its head and a big fluffy curled tail',
  winged: 'a round fluffy flying creature with two thin antennae with little bulbs and soft petal-like wings',
  fungus: 'a mushroom creature with a stout cylindrical stem body, stubby feet and a wide spotted cap',
  doll: 'a little cloth doll creature with a cone-shaped dress, a round head with puffy hair clumps and a small bow',
};
const STYLE_REF = { blob: 'style/anchor-mob-moss-pebble.png', shell: 'style/anchor-mob-moss-pebble.png', beast: 'style/anchor-mob-acorn-critter.png', winged: 'style/anchor-mob-petal-flyer.png', fungus: 'style/anchor-mob-moss-pebble.png', doll: 'style/anchor-mob-petal-flyer.png' };
const COLOR_TEXT = {
  toyPink: 'pastel pink', toyYellow: 'pastel yellow', toyBlue: 'pastel sky-blue', toyGreen: 'pastel green', dollCloth: 'soft lavender', golem: 'warm stone grey',
  furGrey: 'light grey', metal: 'silvery', clothTan: 'sand beige', accentBlue: 'light blue', gem: 'aqua', accentYellow: 'golden yellow', clothRed: 'coral red', gold: 'gold',
  // 2026-10-10 procart 몹 묶음(Codex) 대상의 나머지 색 묶음
  pebble: 'pebble grey', slug: 'creamy tan', furAcorn: 'acorn brown', petalBody: 'petal pink', moss: 'moss green', fungusStem: 'cream', slimeGreen: 'lime green', furPink: 'peach pink',
  acornCap: 'leaf green', petal: 'rose pink', shellSpiral: 'caramel', fungusCap: 'red-orange', accentPink: 'pink',
  slimeBlue: 'sky blue', furWhite: 'snow white', hairChestnut: 'chestnut brown', slimePurple: 'grape purple',
  furBlack: 'charcoal', shadow: 'dusky indigo', boneWhite: 'bone ivory', metalDark: 'gunmetal', hairAuburn: 'auburn', flame: 'flame orange', crystal: 'ice crystal blue', clothPurple: 'royal purple', copper: 'copper',
};
const colorName = (ramp) => COLOR_TEXT[ramp] ?? 'soft pastel';

async function mobSheet(id, { atlas = 'poe-mob-world', title = `CL26 몹 ${id} 부위 다시 그리기`, over, key = `mob/${id}`, extra = '' } = {}) {
  const meta = CATALOG.jobs[key];
  // 소환수·펫은 catalog 작업에 family가 없어 레시피 이름(procart:mob.<family>@1)에서 읽는다
  const family = meta.family ?? /mob\.(\w+)@/.exec(meta.recipe)?.[1];
  const full = CATALOG.sets[`${key}/full`];
  const params = readJob(key).params;
  const parts = Object.keys(full.bones).filter((part) => CATALOG.sets[`${key}/${part}`]);
  const legs = parts.filter((p) => p.startsWith('leg'));
  const drawn = ['full', ...parts.filter((p) => !p.startsWith('leg') || p === 'legFrontNear')];
  const cells = drawn.map((part) => ({
    name: part,
    part: procartPart(`${key}/${part}`),
    outputs: part === 'legFrontNear'
      ? [{ name: 'legFrontNear' }, ...legs.filter((l) => l !== 'legFrontNear').map((l) => ({ name: l, copyOf: 'legFrontNear', ...(l.endsWith('Far') ? { darken: BACK_DARKEN } : {}) }))]
      : [{ name: part, ...(part === 'full' ? { footAtBottom: true } : {}) }],
  }));
  const { rows, scale } = autoRows(cells, { width: 1024, height: 1024, gap: 48, pad: 40, maxScale: meta.boss ? 3.5 : 6, breakAfter: ['full'] });
  const name = key.replace('/', '-');
  const layout = await buildSheet(name, { scale, rows, cells, editTarget: 'creature-new' });
  const frames = Object.fromEntries(cells.flatMap((c) => c.outputs.map((o) => [o.name, `${key}/${o.name}`])));
  return job(`world/${name}`, title, layout, 'creature-new',
    `Redraw every piece as hand-drawn parts of an original cute ${colorName(params.main)} ${extra || 'monster'}: ${FAMILY_TEXT[family]}, accents in ${colorName(params.accent)}, big glossy eyes with white highlights, the same eyes gently closed as short curved lines, and a small mouth. The large figure at the top left is the assembled ${extra || 'monster'}; the other pieces are its separate parts.`,
    [STYLE_REF[family]], atlas, frames, '1:1', over);
}

// ---------- NPC ----------

const ROLE_TEXT = {
  merchant: 'a friendly village merchant in a long-sleeved shirt with an apron', keeper: 'a calm village keeper in a long tunic', mentor: 'a confident village instructor in a sturdy tunic with gloves',
  traveler: 'a cheerful traveling guide in a short jacket and beret', stylist: 'a stylish village beautician in an elegant long tunic', festival: 'a lively festival host in a bright outfit with a bandana',
  resident: 'a friendly villager in casual clothes',
};

async function npcSheet(id, { atlas = 'poe-npc-world', title = `CL26 NPC ${id} 전신 다시 그리기`, over } = {}) {
  const meta = CATALOG.jobs[`npc/${id}`];
  const params = readJob(`npc/${id}`).params;
  const layout = await buildSheet(`npc-${id}`, { scale: 9, rows: [['full']], cells: [{ name: 'full', part: procartPart(`npc/${id}/full`), outputs: [{ name: 'full' }], margin: 48 }], editTarget: 'character' });
  const gender = params.gender === 'female' ? 'young woman' : 'young man';
  return job(`world/npc-${id}`, title, layout, 'character',
    `Redraw the character as a hand-drawn original ${gender}, ${ROLE_TEXT[meta.role] ?? ROLE_TEXT.resident}, keeping the same outfit colors, hairstyle and hair color, big round eyes, standing relaxed with the hands at the sides.`,
    [params.gender === 'female' ? 'style/anchor-character-female.png' : 'style/anchor-character-male.png'], atlas, { full: `npc/${id}/full` }, '1:1', over);
}

async function npcBlink(id, { atlas = 'poe-npc-world', title = `CL26 NPC ${id} 눈 감은 전신(승인 전신 위 덧그림)`, over } = {}) {
  const full = approvedPart(`world/npc-${id}`, 'full');
  const head = [-26, -95, 26, -55];
  const layout = await buildSheet(`npc-${id}-blink`, { scale: 9, rows: [['full']], cells: [{ name: 'full', part: full, mode: 'overlay', margin: 48, outputs: [{ name: 'blink', overBase: true, keepBox: head }] }], editTarget: 'eyes' });
  return job(`world/npc-${id}-blink`, title, layout, 'eyes', 'Close both eyes of the character. Everything else stays exactly the same.', [], atlas, { blink: `npc/${id}/blink` }, '1:1', over);
}

// procart NPC atlas(pc-npc-N)에 속한 NPC id. 정식 그림이 이미 있는 NPC는 visual index에서 다른 atlas를 가리키므로 빠진다.
function procartNpcIds(procartAtlas) {
  const index = readJson(join(REPO_ROOT, 'client', 'public', 'assets', 'visual-index.json'));
  return Object.values(index.npcs).map((n) => n.set).filter((set) => index.sets[`${set}/full`]?.atlas === procartAtlas).map((set) => Number(set.split('/')[1]));
}
const CODEX = { section: 'codex', model: 'codex-image', candidates: 1 };

// ---------- 지역 ----------

const REGION_TEXT = {
  woods: { terrain: 'deep enchanted woodland island terrain with teal-green grass, dark rich soil, small stones and roots', look: 'a deep teal-green enchanted woodland with tall trees, mushrooms and soft glowing crystals' },
  canyon: { terrain: 'dry rocky canyon island terrain with short golden-dry grass, orange-red layered rock soil and pebbles', look: 'a warm dry rocky canyon with orange mesas, cacti and wooden frontier props' },
  city: { terrain: 'harbor back-alley city terrain with smooth grey paving stones on top and red-brown brick soil below', look: 'a cozy back-alley harbor city with brick buildings, street lamps and wooden crates' },
  harbor: { terrain: 'seaside island terrain with fresh beach grass on top and warm pale sand soil with shells and pebbles', look: 'a sunny seaside harbor with palm trees, sea, barrels, crates and shells' },
  sky: { terrain: 'sky garden island terrain with soft white cloud-like top and pale lilac marble stone below', look: 'a bright garden above the clouds with white marble pillars, blue domes and white and blue flowers' },
  // 2026-10-10 Codex 지역 세트(G01~G05)와 하늘·구름 층(G07)
  forest: { terrain: 'sunny forest island terrain with fresh green grass and warm brown soil', look: 'a sunny green forest village with round trees and flowers' },
  cave: { terrain: 'underground cave island terrain with dark green moss on top and cool grey-violet rock soil with small pebbles', look: 'a dim underground cave with rock spires, glowing crystals, mushrooms and hanging lanterns' },
  snow: { terrain: 'snowy mountain island terrain with a thick soft snow layer on top and pale icy blue rock soil below', look: 'a snowy mountain land with snow-covered pine trees, icy rocks and cozy wooden cabins' },
  toy: { terrain: 'toy castle island terrain with a smooth pastel green toy-block top and pastel pink and yellow building-block soil below', look: 'a cheerful toy castle land made of pastel building blocks, toy towers and candy-colored trees' },
  aqua: { terrain: 'undersea island terrain with swaying green seagrass on top and soft sandy seabed soil with shells below', look: 'a calm undersea world with coral, seaweed, shells and soft light rays from above' },
  market: { terrain: 'market street terrain with a warm wooden plank floor on top and reddish-brown brick foundation below', look: 'a lively market street with awning stalls, crates, barrels, lanterns and shop houses' },
};
const BG_TEXT = {
  mountains: (r) => `Redraw the layer as far-away ${r.look} mountain ridges in soft pastel colors with gentle shading, very light thin outlines, low contrast, a distant background layer.`,
  hills: (r) => `Redraw the layer as soft rolling mid-distance hills of ${r.look}, gentle highlights, light thin outlines, a mid-distance background layer.`,
  treeline: (r) => `Redraw the layer as the near background silhouette row of ${r.look}, keeping the same shapes, soft three-tone shading and light thin outlines, a near background layer behind the play area.`,
};
const STRIP_W = 1584, STRIP_H = 672;
// 하늘(fill로 화면 전체에 늘리는 불투명 층)·구름 층 문장. 하늘은 procart 16px 세로 띠를 가로로 반복해 넓힌 기준으로 다시 그린다.
const SKY_TEXT = {
  sky: (r) => `Repaint the whole picture as a soft painted sky backdrop for ${r.look}, keeping the same top-to-bottom colors of the base image, with gentle painterly gradients and very faint distant haze, fully opaque, no objects, no clouds with hard outlines.`,
  clouds: (r) => `Redraw the layer as a row of soft fluffy hand-drawn clouds for the sky of ${r.look}, keeping the same positions and sizes, gentle shading and light thin outlines, a far background layer.`,
};

/**
 * 지역 세트 작업. opts.codex면 Codex CLI 작업(가로 시트 1536×1024 = 3:2, 후보 1)으로 쓰고, layers로 배경 층을 고른다.
 * Codex 이미지 도구는 21:9를 만들지 않으므로 배경 층 시트는 3:2로 만든다(층은 시트 아래쪽에 놓는다).
 */
async function regionJobs(name, opts = {}) {
  const codex = opts.codex ?? false;
  const stripW = codex ? 1536 : STRIP_W, stripH = codex ? 1024 : STRIP_H, stripAspect = codex ? '3:2' : '21:9';
  const over = codex ? CODEX : {};
  const parts = opts.parts ?? ['terrain', 'mountains', 'hills', 'treeline', 'objects'];
  const region = REGIONS.find((r) => r.name === name);
  const text = REGION_TEXT[name];
  const jobs = [];
  const tag = codex ? '(Codex)' : '';
  const prefix = codex ? '' : 'CL26 ';
  // 지형 재료
  if (parts.includes('terrain')) {
    const ter = (piece, extra = {}) => ({ name: piece, part: procartPart(`terrain/${name}/${piece}`), outputs: [{ name: piece, ...(extra.rule ?? {}) }], ...(extra.cell ?? {}) });
    const terrainCells = [
      ter('grass-top', { cell: { repeat: [2, 1] }, rule: { exact: true, seamX: true } }),
      ter('underside', { cell: { repeat: [2, 1] }, rule: { exact: true, seamX: true } }),
      ter('dirt', { cell: { repeat: [1, 1] }, rule: { exact: true, opaque: true, seamX: true, seamY: true } }),
      ter('edge-left'), ter('edge-right'),
      ter('plank', { cell: { repeat: [2, 1] }, rule: { exact: true, seamX: true } }),
      ter('plank-end-left'), ter('plank-end-right'),
      ter('ladder', { cell: { repeat: [1, 2] }, rule: { exact: true, seamY: true } }),
      ter('rope', { cell: { repeat: [1, 2] }, rule: { exact: true, seamY: true } }),
      ter('roots-1'), ter('roots-2'),
    ];
    const terLayout = await buildSheet(`terrain-${name}`, {
      scale: 3, gap: 36, editTarget: 'props', cells: terrainCells,
      rows: [['grass-top'], ['underside'], ['dirt', 'edge-left', 'edge-right'], ['plank', 'plank-end-left', 'plank-end-right', 'ladder', 'rope', 'roots-1', 'roots-2']],
    });
    jobs.push(job(`world/terrain-${name}`, `${prefix}${name} 지형 재료 다시 그리기${tag}`, terLayout, 'props',
      `Redraw each piece as hand-drawn ${text.terrain}: a continuous top edge strip, a continuous bumpy underside strip, a square block of soil that tiles seamlessly in both directions, a left and a right island end cap, a continuous wooden plank walkway strip, two short wooden posts, a continuous wooden ladder, a continuous braided rope, and two hanging root pieces. Keep the colors of the base sheet.`,
      ['style/anchor-terrain-forest.png'], `poe-terrain-${name}`, Object.fromEntries(terrainCells.map((c) => [c.name, `terrain/${name}/${c.name}`])), '1:1', over));
  }
  // 배경 층(산·언덕·가까운 층, Codex는 하늘·구름도)
  for (const layer of ['sky', 'clouds', 'mountains', 'hills', 'treeline'].filter((l) => parts.includes(l))) {
    const base = procartPart(`bg/${name}/${layer}`);
    // 하늘은 16px 세로 띠라 가로로 48번 반복해 768px 폭 기준으로 만든다(화면 전체에 늘려 그리는 fill 층이라 폭은 자유롭다).
    const isSky = layer === 'sky';
    const cell = isSky
      ? { name: layer, part: base, repeat: [48, 1], margin: 8, searchPx: 24, outputs: [{ name: layer, width: base.size[0] * 48, fullHeight: true }] }
      : { name: layer, part: base, margin: 8, searchPx: 24, outputs: [{ name: layer, exact: true, seamX: true, fillDown: layer !== 'clouds' }] };
    const w1 = isSky ? base.size[0] * 48 : base.size[0];
    const scale = +((stripW - 2 * 8) / w1).toFixed(4);
    const h = Math.round(base.size[1] * scale);
    // CL26 Poe 시트(21:9)와 이름이 겹치는 층(harbor treeline)은 Codex 시트 이름을 따로 쓴다
    const sheetName = codex && existsSync(join(OUT_DIR, `bg-${name}-${layer}.layout.json`)) && readJson(join(OUT_DIR, `bg-${name}-${layer}.layout.json`)).width !== stripW ? `bg-${name}-${layer}-codex` : `bg-${name}-${layer}`;
    const layout = await buildSheet(sheetName, {
      width: stripW, height: stripH, scale, pad: 8, top: isSky ? Math.max(8, Math.round((stripH - h) / 2)) : stripH - 8 - h, editTarget: 'strip', rows: [[layer]], cells: [cell],
    });
    const text2 = isSky || layer === 'clouds' ? SKY_TEXT[layer](text) : BG_TEXT[layer](text);
    jobs.push(job(`world/bg-${name}-${layer}`, `${prefix}${name} 배경 층 ${layer}${tag}`, layout, 'strip', text2, ['style/keyart-forest-town.png'], `poe-bg-${name}`, { [layer]: `bg/${name}/${layer}` }, stripAspect, over));
  }
  // 오브젝트 2장(큰 것 / 작은 것)
  if (parts.includes('objects')) {
    const objs = region.objects.map((kind) => ({ name: kind, part: procartPart(`obj/${name}/${kind}`), outputs: [{ name: kind }] }));
    // 한 장에 배율 2.5 이상으로 들어가면 한 장, 아니면 큰 것·작은 것 두 장
    let groups;
    try {
      const one = autoRows(objs, { width: 1024, height: 1024, gap: 40, pad: 40, maxScale: 4 });
      groups = one.scale >= 2.5 ? [['all', objs]] : undefined;
    } catch { groups = undefined; }
    groups ??= [['large', objs.filter((c) => c.part.size[1] >= 60)], ['small', objs.filter((c) => c.part.size[1] < 60)]];
    for (const [suffix, cells] of groups) {
      if (cells.length === 0) continue;
      const { rows, scale } = autoRows(cells, { width: 1024, height: 1024, gap: 40, pad: 40, maxScale: 4 });
      const layout = await buildSheet(`obj-${name}-${suffix}`, { scale, gap: 40, rows, cells, editTarget: 'props' });
      jobs.push(job(`world/obj-${name}-${suffix}`, `${prefix}${name} 오브젝트 시트 ${suffix}${tag}`, layout, 'props',
        `Redraw each piece as hand-drawn props for ${text.look}: ${cells.map((c) => c.name.replace(/-/g, ' ')).join(', ')}. Keep the colors and shapes of the base sheet; signs carry no writing.`,
        ['style/keyart-forest-town.png'], `poe-obj-${name}`, Object.fromEntries(cells.map((c) => [c.name, `obj/${name}/${c.name}`])), '1:1', over));
    }
  }
  return jobs;
}

// ---------- 아이콘·이펙트·리액터(2026-10-10 Codex) ----------

const safeName = (frame) => frame.replace(/\//g, '_');

/**
 * procart frame 여러 개를 칸으로 놓은 시트 작업들. items: [{ frame(출력 frame), source?(기준 procart set, 기본 frame), copies?(같은 그림을 쓰는 frame) }].
 * perSheet개씩 나눠 시트마다 작업 하나를 만든다. 칸 출력은 exact(기준 frame 크기·origin 그대로)다.
 */
async function pieceJobs(prefix, items, { perSheet, maxScale, gap = 36, editTarget, atlas, title, subject, refs = ['style/keyart-forest-town.png'], breakEvery }) {
  const jobs = [];
  for (let start = 0, sheet = 0; start < items.length; start += perSheet, sheet++) {
    const chunk = items.slice(start, start + perSheet);
    const cells = chunk.map((item) => {
      const name = safeName(item.frame);
      return {
        name, part: procartPart(item.source ?? item.frame), margin: Math.min(28, Math.round(gap / 2)),
        outputs: [{ name, exact: true }, ...(item.copies ?? []).map((frame) => ({ name: safeName(frame), copyOf: name }))],
      };
    });
    const breakAfter = breakEvery ? cells.filter((_, i) => (i + 1) % breakEvery === 0).map((c) => c.name) : [];
    const { rows, scale } = autoRows(cells, { width: 1024, height: 1024, gap, pad: 40, maxScale, breakAfter });
    const name = `${prefix}-${String(sheet).padStart(2, '0')}`;
    const layout = await buildSheet(name, { scale, gap, rows, cells, editTarget });
    const frames = {};
    for (const item of chunk) {
      frames[safeName(item.frame)] = item.frame;
      for (const frame of item.copies ?? []) frames[safeName(frame)] = frame;
    }
    jobs.push(job(`world/${name}`, `${title} ${sheet}(Codex)`, layout, editTarget, subject(chunk), refs, atlas, frames, '1:1', CODEX));
  }
  return jobs;
}

const ICON_KIND = {
  potion: 'a potion bottle', misc: 'a crafting material', armor: 'a piece of armor or clothing', cape: 'a cape', scroll: 'a rolled magic scroll', accessory: 'an accessory',
  longcoat: 'a long robe', shield: 'a shield', arrow: 'a bundle of arrows', weapon: 'a weapon', etc: 'a small item', ore: 'an ore chunk or gem', coin: 'a pile of gold coins',
};
const iconList = (chunk) => chunk.map((i) => ICON_KIND[CATALOG.sets[i.frame].kind] ?? 'an item').join('; ');
const byNum = (a, b) => Number(a.split('/').pop()) - Number(b.split('/').pop());

async function iconJobs() {
  const sets = Object.keys(CATALOG.sets);
  const group = sets.filter((n) => n.startsWith('icon/group/')).sort(byNum).map((frame) => ({ frame }));
  const items = [...sets.filter((n) => n.startsWith('icon/item/')).sort(byNum), ...sets.filter((n) => n.startsWith('icon/meso/')).sort(byNum)].map((frame) => ({ frame }));
  const skills = sets.filter((n) => n.startsWith('icon/skill/')).sort(byNum).map((frame) => ({ frame }));
  const itemSubject = (chunk) => `Redraw every icon as a polished hand-drawn inventory item icon with a soft outline and glossy highlight, the same object kind, silhouette and colors as the base icon. The icons in reading order are: ${iconList(chunk)}.`;
  return [
    ...await pieceJobs('icon-group', group, { perSheet: 25, maxScale: 5, editTarget: 'icons', atlas: 'poe-icon', title: '장비 그룹 아이콘', subject: itemSubject, breakEvery: 5 }),
    ...await pieceJobs('icon-item', items, { perSheet: 25, maxScale: 5, editTarget: 'icons', atlas: 'poe-icon', title: '아이템·메소 아이콘', subject: itemSubject, breakEvery: 5 }),
    ...await pieceJobs('icon-skill', skills, { perSheet: 25, maxScale: 5, editTarget: 'icons', atlas: 'poe-icon-skill', title: '스킬 아이콘',
      subject: (chunk) => `Redraw every icon as a polished hand-drawn square skill icon: a rounded square plate in the same main color as the base icon with a bold simple symbol in the middle that matches its type, soft bevel and glossy highlight. The icon types in reading order are: ${chunk.map((i) => CATALOG.sets[i.frame].effect).join(', ')}.`,
      breakEvery: 5 }),
  ];
}

const FX_FAMILY = {
  beginner: 'soft white and pale yellow', warrior: 'bright orange and red', bowman: 'fresh green and gold', thief: 'deep purple and silver', mage: 'bright blue and violet',
  'mage-fire': 'fiery red and orange', 'mage-ice': 'icy cyan and white', 'mage-holy': 'warm gold and white', gm: 'rainbow pastel',
};
const FX_KIND = {
  aura: 'a glowing ring of energy rising around the caster', burst: 'an explosive star-shaped impact burst', streak: 'a fast streak of energy flying sideways',
  swirl: 'a spinning swirl of energy', cloud: 'a puffing cloud of magical smoke',
};
const frameList = (key) => Object.keys(CATALOG.sets).filter((n) => n.startsWith(`${key}/`) && /^\d+$/.test(n.slice(key.length + 1))).sort(byNum).map((frame) => ({ frame }));
const FX_LOOK = 'Keep the glowing look with bright cores and soft edges drawn as flat color bands, no dark outline around the glow.';

async function fxJobs() {
  const jobs = [];
  const fx = (prefix, items, title, subject, maxScale, breakEvery) => pieceJobs(prefix, items, { perSheet: 99, maxScale, gap: 40, editTarget: 'effects', atlas: 'poe-fx', title, subject: () => `${subject} ${FX_LOOK}`, breakEvery });
  jobs.push(...await fx('fx-slash', frameList('fx/slash'), '베기 이펙트', 'Redraw the frames as a hand-drawn bright white and pale cyan sword slash arc effect that grows, sweeps and fades.', 4));
  jobs.push(...await fx('fx-hit', [...frameList('fx/hit'), { frame: 'fx/arrow' }], '피격·화살 이펙트', 'Redraw the first frames as a hand-drawn bright yellow and white hit spark impact star that pops and fades, and the last small piece as a wooden arrow with a steel tip and white feathers pointing left.', 6));
  jobs.push(...await fx('fx-levelup', frameList('fx/levelup'), '레벨업 이펙트', 'Redraw the frames as a hand-drawn golden level up pillar of light with rising sparkles and stars that grows and fades.', 3, 3));
  jobs.push(...await fx('fx-portal', frameList('fx/portal'), '포탈 이펙트', 'Redraw the frames as a hand-drawn swirling portal gate of light in soft blue and white with sparkles, looping.', 4, 3));
  jobs.push(...await fx('fx-particle', ['leaf', 'soft', 'sparkle', 'star'].map((n) => ({ frame: `fx/particle/${n}` })), '입자', 'Redraw the four small pieces as hand-drawn particles: a green leaf, a soft round glow dot, a four-point sparkle and a five-point star.', 8));
  for (const key of Object.keys(CATALOG.jobs).filter((k) => k.startsWith('fx/skill/'))) {
    const meta = CATALOG.jobs[key];
    jobs.push(...await pieceJobs(`fx-skill-${meta.family}-${meta.kind}`, frameList(key), { perSheet: 99, maxScale: 3, gap: 40, editTarget: 'effects', atlas: 'poe-fx-skill', title: `스킬 이펙트 ${meta.family}/${meta.kind}`,
      subject: () => `Redraw the frames as a hand-drawn skill effect in ${FX_FAMILY[meta.family]}: ${FX_KIND[meta.kind]}. ${FX_LOOK}`, breakEvery: 3 }));
  }
  return jobs;
}

const REACTORS = ['2112004', '2112005', '2112011', '2112012', '2202003', '9000001', '9000002', '9000003'];
async function reactorJobs() {
  // 상태 0(기본)·1(맞아서 열린·부서진 상태, Terminal) frame. 기본 frame(set 자체)은 상태 0과 같은 그림이다.
  const items = REACTORS.flatMap((id) => [
    { frame: `reactor/${id}/0`, source: `reactor/${id}`, copies: [`reactor/${id}`] },
    { frame: `reactor/${id}/1`, source: `reactor/${id}` },
  ]);
  const kinds = REACTORS.map((id) => CATALOG.sets[`reactor/${id}`].kind.replace(/-/g, ' '));
  return [
    ...await pieceJobs('reactor', items, { perSheet: 16, maxScale: 4, gap: 40, editTarget: 'props', atlas: 'poe-reactor', title: '리액터 상태별 그림',
      subject: () => `The pieces come in pairs in reading order, one pair per object: ${kinds.join(', ')}. Redraw the first piece of each pair as the hand-drawn object in its normal state, and the second piece as the same object after being hit: cracked open or knocked loose with a few small chips, keeping almost the same silhouette and colors.`, breakEvery: 4 }),
    ...await pieceJobs('mist', [{ frame: 'fx/mist' }], { perSheet: 1, maxScale: 6, gap: 40, editTarget: 'effects', atlas: 'poe-reactor', title: '안개 바닥',
      subject: () => 'Redraw the piece as a hand-drawn low cloud of soft purple-grey poison mist hugging the ground, with rounded puffs on top and a flat bottom edge.' }),
  ];
}

// ---------- 아바타 부위·장비·무기(2026-10-10 Codex) ----------

/**
 * 묶음(groups) 단위 시트 작업. group: { cells: [{ frame, exact?, copies?: [{ frame, darken? }] }] }.
 * 한 묶음은 한 줄에서 시작한다(묶음 끝 칸 뒤에서 줄을 바꾼다). perSheet 묶음씩 시트 하나.
 * 뒤쪽 부위(armBack·legBack·handBack)는 앞 부위를 0.84배 어둡게 한 사본이다(CL09 규칙과 같다).
 */
async function groupJobs(prefix, groups, { perSheet, maxScale, gap = 40, editTarget = 'sheet', atlas, title, subject, refs, rowPerGroup = true }) {
  const jobs = [];
  for (let start = 0, sheet = 0; start < groups.length; start += perSheet, sheet++) {
    const chunk = groups.slice(start, start + perSheet);
    const cells = [];
    const frames = {};
    const breakAfter = [];
    for (const group of chunk) {
      for (const c of group.cells) {
        const name = safeName(c.frame);
        cells.push({
          name, part: procartPart(c.frame), margin: Math.min(28, Math.round(gap / 2)),
          outputs: [{ name, ...(c.exact ? { exact: true } : {}) }, ...(c.copies ?? []).map((copy) => ({ name: safeName(copy.frame), copyOf: name, ...(copy.darken ? { darken: copy.darken } : {}) }))],
        });
        frames[name] = c.frame;
        for (const copy of c.copies ?? []) frames[safeName(copy.frame)] = copy.frame;
      }
      if (rowPerGroup) breakAfter.push(safeName(group.cells.at(-1).frame));
    }
    const { rows, scale } = autoRows(cells, { width: 1024, height: 1024, gap, pad: 40, maxScale, breakAfter });
    const name = `${prefix}-${String(sheet).padStart(2, '0')}`;
    const layout = await buildSheet(name, { scale, gap, rows, cells, editTarget });
    jobs.push(job(`world/${name}`, `${title} ${sheet}(Codex)`, layout, editTarget, subject(chunk), refs, atlas, frames, '1:1', CODEX));
  }
  return jobs;
}

const BACK_OF = { armFront: 'armBack', legFront: 'legBack', handFront: 'handBack' };
/** 세트 접두어의 부위 frame 목록 → 칸(뒤 부위는 앞 부위 사본) */
function partCells(prefix, order, { exact = false } = {}) {
  const have = new Set(Object.keys(CATALOG.sets).filter((n) => n.startsWith(`${prefix}/`)).map((n) => n.slice(prefix.length + 1)));
  const cells = [];
  for (const part of order) {
    if (!have.has(part)) continue;
    const back = BACK_OF[part];
    cells.push({ frame: `${prefix}/${part}`, exact, copies: back && have.has(back) ? [{ frame: `${prefix}/${back}`, darken: BACK_DARKEN }] : [] });
  }
  return cells;
}
const groupsOf = (slot) => [...new Set(Object.keys(CATALOG.sets).filter((n) => n.startsWith(`equip/${slot}/`)).map((n) => n.split('/')[2]))]
  .sort((a, b) => (a.startsWith('g') === b.startsWith('g') ? Number(a.replace(/^g/, '')) - Number(b.replace(/^g/, '')) : a.startsWith('g') ? 1 : -1));
const CHAR_REFS = ['style/anchor-character-male.png'];
const PIECES = 'The pieces are separate body-part pieces of a cute chibi side-view game character (facing left); each row holds the pieces of one item, and the pieces must keep their exact shapes so they still fit together on the body.';

async function avatarJobs() {
  const jobs = [];
  const body = ['head', 'torso', 'pelvis', 'armFront', 'handFront', 'legFront'];
  // 피부 4종: 머리 + 남·여 몸 부위
  const skinGroups = [];
  for (const n of ['1', '2', '3', '4']) {
    skinGroups.push({ cells: [{ frame: `avatar/skin/${n}/head` }, ...partCells(`avatar/skin/${n}/male`, body.slice(1))] });
    skinGroups.push({ cells: partCells(`avatar/skin/${n}/female`, body.slice(1)) });
  }
  jobs.push(...await groupJobs('avatar-skin', skinGroups, { perSheet: 4, maxScale: 6, atlas: 'poe-avatar-body', title: '피부 부위', refs: CHAR_REFS,
    subject: () => `${PIECES} Redraw every piece as hand-drawn bare skin body parts (round bald head, torso, hips, arm, hand, leg with a bare foot) with the same skin tone as the base piece, simple underwear shapes on torso and hips kept as in the base, soft three-tone shading.` }));
  // 얼굴 11종(눈·감은 눈·입)과 표정 7종: 머리 크기 frame 안의 작은 그림이라 frame을 그대로 둔다
  const faceGroups = [];
  for (let n = 1; n <= 11; n++) faceGroups.push({ cells: ['eyes', 'eyesBlink', 'mouth'].map((p) => ({ frame: `avatar/face/${n}/${p}`, exact: true })) });
  faceGroups.push({ cells: ['eyes-angry', 'eyes-happy'].map((p) => ({ frame: `avatar/expression/${p}`, exact: true })) });
  faceGroups.push({ cells: ['mouth-cat', 'mouth-frown', 'mouth-o', 'mouth-open', 'mouth-smile'].map((p) => ({ frame: `avatar/expression/${p}`, exact: true })) });
  jobs.push(...await groupJobs('avatar-face', faceGroups, { perSheet: 5, maxScale: 5, atlas: 'poe-avatar-body', title: '얼굴·표정', refs: CHAR_REFS,
    subject: () => 'Each piece is a facial feature of a cute chibi game character seen from the side (facing left), floating where it sits on the face. Redraw every piece in the same position and size: big round glossy eyes with white highlights, closed eyes as short curved lines, and small simple mouths, keeping each expression of the base piece.' }));
  // 헤어 24종(앞·뒤)
  const hairGroups = [];
  for (let n = 1; n <= 24; n++) hairGroups.push({ cells: [{ frame: `avatar/hair/${n}/front` }, { frame: `avatar/hair/${n}/back` }] });
  jobs.push(...await groupJobs('avatar-hair', hairGroups, { perSheet: 6, maxScale: 5, atlas: 'poe-avatar-body', title: '헤어', refs: CHAR_REFS,
    subject: () => 'Each row holds the front piece and the back piece of one hairstyle of a cute chibi side-view game character (facing left). Redraw every piece as hand-drawn glossy cartoon hair with soft strands and highlights, the same hair color, silhouette and position as the base piece; draw only hair, no face or head.' }));
  // 장비
  const SLOTS = [
    { slot: 'cap', order: ['front'], per: 9, scale: 4, text: 'hats and helmets worn on the head' },
    { slot: 'coat', order: ['torso', 'armFront'], per: 6, scale: 5, text: 'tops: a shirt or jacket body piece and its sleeve piece' },
    { slot: 'longcoat', order: ['torso', 'armFront', 'pelvis', 'legFront'], per: 4, scale: 5, text: 'long robes and overalls: the upper body piece, the sleeve, the skirt or hip piece and the leg piece' },
    { slot: 'pants', order: ['pelvis', 'legFront'], per: 6, scale: 5, text: 'bottoms: a hip piece and a trouser leg piece' },
    { slot: 'shoes', order: ['legFront'], per: 12, scale: 5, text: 'shoes and boots drawn on the lower leg piece' },
    { slot: 'gloves', order: ['handFront'], per: 16, scale: 6, text: 'gloves and gauntlets on the hand piece' },
    { slot: 'cape', order: ['back'], per: 7, scale: 4, text: 'capes hanging behind the back' },
  ];
  for (const s of SLOTS) {
    const groups = groupsOf(s.slot).map((g) => ({ cells: partCells(`equip/${s.slot}/${g}`, s.order) })).filter((g) => g.cells.length);
    jobs.push(...await groupJobs(`equip-${s.slot}`, groups, { perSheet: s.per, maxScale: s.scale, atlas: 'poe-avatar-equip', title: `장비 ${s.slot}`, refs: CHAR_REFS,
      subject: () => `${PIECES} Redraw every piece as hand-drawn fantasy adventurer ${s.text}, with the same main colors, trims and silhouette as the base piece, clean cloth or metal shading. Draw only the clothing piece itself, no skin, no body.` }));
  }
  // 무기 14종
  const weapons = Object.keys(CATALOG.sets).filter((n) => /^weapon\/\w+\/[^/]+$/.test(n)).sort();
  const wGroups = weapons.map((frame) => ({ cells: [{ frame }] }));
  jobs.push(...await groupJobs('weapon', wGroups, { perSheet: 14, maxScale: 5, editTarget: 'props', rowPerGroup: false, atlas: 'poe-avatar-equip', title: '무기', refs: CHAR_REFS,
    subject: (c) => `Each piece is one game weapon held at its grip, in reading order: ${c.map((g) => CATALOG.sets[g.cells[0].frame].weaponType.replace(/([A-Z])/g, ' $1').toLowerCase()).join(', ')}. Redraw every weapon as a hand-drawn fantasy weapon with the same shape, length, orientation and main colors as the base piece, clean metal and wood shading.` }));
  return jobs;
}

// ---------- 특수 오브젝트·UI(2026-10-10 Codex) ----------

/** 기준 그림이 없는 칸: 단순 도형 SVG를 1x 크기 기준 부위로 만든다(편집 시트의 자리·크기 안내용). */
async function shapePart(name, w, h, svgBody) {
  const dir = join(OUT_DIR, 'parts');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}@2x.png`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}">${svgBody}</svg>`;
  writeFileSync(file, await sharp(Buffer.from(svg)).png().toBuffer());
  return { file, size: [w, h], origin: [w / 2, h / 2] };
}

const CARD_FACES = ['a red apple', 'a red spotted mushroom', 'a yellow star', 'a pink flower', 'a pearly seashell', 'a green four-leaf clover', 'a yellow crescent moon',
  'a blue gem', 'a golden bell', 'a honey pot', 'a blue butterfly', 'a red balloon', 'a pair of cherries', 'a sunflower', 'a blue fish'];
const FACE_HUES = ['#e04040', '#d04848', '#f0c020', '#f080b0', '#f0e0d0', '#40b040', '#f0d040', '#4080f0', '#e0b030', '#e0a030', '#5090f0', '#e03030', '#c02030', '#f0c030', '#4090d0'];

async function minigameJob() {
  const cells = [];
  for (const [i] of CARD_FACES.entries()) {
    cells.push({ name: `card_${i}`, part: await shapePart(`card-${i}`, 32, 32, `<circle cx="16" cy="16" r="13" fill="${FACE_HUES[i]}" stroke="#4a2a1a" stroke-width="1.5"/>`), outputs: [{ name: `card_${i}`, exact: true }] });
  }
  cells.push({ name: 'card_back', part: await shapePart('card-back', 44, 56, '<rect x="1" y="1" width="42" height="54" rx="6" fill="#3e5793" stroke="#1d2a4a" stroke-width="2"/>'), outputs: [{ name: 'card_back', exact: true }] });
  cells.push({ name: 'omok_black', part: await shapePart('omok-black', 22, 22, '<circle cx="11" cy="11" r="10" fill="#222"/>'), outputs: [{ name: 'omok_black', exact: true }] });
  cells.push({ name: 'omok_white', part: await shapePart('omok-white', 22, 22, '<circle cx="11" cy="11" r="10" fill="#f4f4f4" stroke="#999" stroke-width="1"/>'), outputs: [{ name: 'omok_white', exact: true }] });
  cells.push({ name: 'omok_board', part: await shapePart('omok-board', 64, 64, '<rect width="64" height="64" fill="#d9b06a"/>'), outputs: [{ name: 'omok_board', exact: true, opaque: true, seamX: true, seamY: true }] });
  const { rows, scale } = autoRows(cells, { width: 1024, height: 1024, gap: 40, pad: 40, maxScale: 5, breakAfter: ['card_4', 'card_9', 'card_14'] });
  const layout = await buildSheet('ui-minigame', { scale, gap: 40, rows, cells, editTarget: 'icons' });
  const frames = Object.fromEntries(cells.map((c) => [c.name, `ui/${c.name.replace('_', '/')}`]));
  return job('world/ui-minigame', '미니게임 카드 앞면·뒷면·오목 돌·판(Codex)', layout, 'icons',
    `The first fifteen round pieces are memory card pictures, in reading order: ${CARD_FACES.join(', ')}; redraw each as that cute hand-drawn picture filling its circle area. The tall rounded rectangle is the back of a playing card: a navy blue card back with a light golden ornamental border and a small four-point star emblem in the middle. The two small circles are glossy round game stones, one black and one white. The last square is a seamless light wooden board texture with a soft wood grain, filling the whole square.`,
    ['style/keyart-forest-town.png'], 'poe-ui', frames, '1:1', CODEX);
}

async function doorJobs() {
  const items = frameList('fx/portal').map((it, i) => ({ frame: `fx/door/${i}`, source: it.frame }));
  return pieceJobs('fx-door', items, { perSheet: 99, maxScale: 4, gap: 40, editTarget: 'effects', atlas: 'poe-fx', title: '미스틱 도어 이펙트', breakEvery: 3,
    subject: () => `Redraw the frames as a hand-drawn magical door: a tall glowing arched doorway of swirling violet and sky-blue light with a thin golden rim and small rising sparkles, looping. ${FX_LOOK}` });
}

const single = (id, title, subject, frame, atlas, targetHeight, over = {}) => ({
  section: 'codex', kind: 'single', model: 'codex-image', keyColor: '#FF00FF', imageSize: '1K', candidates: 1, aspectRatio: '1:1',
  id, title, subject, refs: ['style/keyart-forest-town.png'], post: { targetHeight }, sprites: { atlas, frames: { result: frame } }, ...over,
});
const keyArt = (id, title, subject) => ({
  section: 'codex', kind: 'key-art', model: 'codex-image', imageSize: '1K', candidates: 1, aspectRatio: '3:2',
  id, title, subject, refs: ['style/keyart-forest-town.png'], post: {},
});
const LOADING_TEXT = {
  forest: 'a sunny green forest village with round trees, cottages and floating grassy islands',
  woods: 'a deep teal enchanted woodland with tall trees, glowing mushrooms and crystals',
  canyon: 'a warm rocky canyon with orange mesas, cacti and wooden frontier walkways',
  city: 'a cozy back-alley harbor city with brick buildings, street lamps and crates',
  harbor: 'a sunny seaside harbor with palm trees, wooden piers, barrels and a calm blue sea',
  cave: 'a dim underground cave with rock spires, glowing crystals and hanging lanterns',
  sky: 'a bright garden above the clouds with white marble pillars and blue domes',
  snow: 'a snowy mountain land with snow-covered pine trees and cozy wooden cabins',
  toy: 'a cheerful toy castle land made of pastel building blocks and toy towers',
  aqua: 'a calm undersea world with coral, seaweed, shells and light rays from above',
  market: 'a lively market street with awning stalls, lanterns and shop houses',
};

function specialSingles() {
  const jobs = [
    single('world/fx-tombstone', '묘비(Codex)', 'A small cute cartoon gravestone for a game character that has fallen: a rounded grey stone slab with a simple carved cross, a little moss at the base and a few tiny flowers, front view.', 'fx/tombstone', 'poe-fx', 52),
    single('world/chair-3010001', '의자 3010001(Codex)', 'A simple sturdy wooden stool chair with a short backrest, seen exactly from the side facing left, sized for a small chibi character to sit on.', 'chair/3010001', 'poe-reactor', 40),
    single('world/chair-3010011', '의자 3010011(Codex)', 'A cozy red cushioned armchair with golden wooden legs, seen exactly from the side facing left, sized for a small chibi character to sit on.', 'chair/3010011', 'poe-reactor', 44),
    single('world/chair-3010013', '의자 3010013(Codex)', 'A round mossy tree stump seat with a small leafy sprout and a soft green cushion on top, seen exactly from the side, sized for a small chibi character to sit on.', 'chair/3010013', 'poe-reactor', 26),
    single('world/boat-ship', '항해 장면 배(Codex)', 'A large friendly wooden sailing airship hull seen exactly from the side: a long flat wooden deck with a low railing on top, a curved warm brown hull with round portholes, a small cabin at the back and two masts with cream sails, a carved bow at the left end.', 'boat/ship', 'poe-reactor', 300, { aspectRatio: '3:2' }),
    { ...keyArt('world/lobby-backdrop', '로비 배경(Codex)', 'An original wide fantasy panorama for a game title and character select screen, side view like a 2D platformer stage background. Several floating grassy sky islands with brown soil undersides and hanging roots at different heights, a lush forest on the middle islands, a distant pastel castle with round towers on a far island, soft waterfalls falling from island edges into a sea of clouds. Pale blue sky with soft clouds, calm late-morning light, no characters, no text, no logo, no ground in the foreground.'), sprites: { atlas: 'poe-lobby', frames: { result: 'lobby/backdrop' } } },
    ...Object.entries(LOADING_TEXT).map(([region, look]) => keyArt(`world/loading-${region}`, `로딩 그림 ${region}(Codex)`, `An original wide scenic illustration of ${look}, seen from the side like a 2D platformer stage, layered depth with sky, distant scenery, mid-ground and foreground, gentle light, no characters, no text, no logo.`)),
    single('world/ui-title-ornament', 'UI 창 제목 장식(Codex)', 'A small horizontal golden ornamental flourish for a game window title bar: a symmetric curly gold filigree line with a tiny leaf and a small round gem in the center, flat front view, very wide and thin.', 'ui/title-ornament', 'poe-ui', 24, { aspectRatio: '3:2', sprites: undefined }),
    single('world/ui-button', 'UI 버튼 질감(Codex)', 'A wide rounded rectangle game button plate with no text: warm cream parchment-like surface with a soft top highlight, a thin golden-brown rim and a subtle inner bevel, flat front view, empty in the middle.', 'ui/button', 'poe-ui', 40, { aspectRatio: '3:2', sprites: undefined }),
  ];
  return jobs;
}

// 다른 플레이어의 대체 몸(character:test → avatar/preview/<성별>, A14). NPC 전신과 같은 방식(전신 → 승인 뒤 눈 감기)이다.
async function previewJob(gender) {
  const layout = await buildSheet(`preview-${gender}`, { scale: 9, rows: [['full']], cells: [{ name: 'full', part: procartPart(`avatar/preview/${gender}/full`), outputs: [{ name: 'full' }], margin: 48 }], editTarget: 'character' });
  return job(`world/preview-${gender}`, `캐릭터 미리보기 ${gender} 전신(Codex)`, layout, 'character',
    `Redraw the character as a hand-drawn original young ${gender === 'female' ? 'woman' : 'man'} beginner adventurer in a simple short-sleeved tunic, shorts and boots, keeping the same outfit colors, hairstyle and hair color, big round eyes, standing relaxed with the hands at the sides.`,
    [gender === 'female' ? 'style/anchor-character-female.png' : 'style/anchor-character-male.png'], 'poe-npc-preview', { full: `avatar/preview/${gender}/full` }, '1:1', CODEX);
}
async function previewBlink(gender) {
  const full = approvedPart(`world/preview-${gender}`, 'full');
  const layout = await buildSheet(`preview-${gender}-blink`, { scale: 9, rows: [['full']], cells: [{ name: 'full', part: full, mode: 'overlay', margin: 48, outputs: [{ name: 'blink', overBase: true, keepBox: [-26, -95, 26, -55] }] }], editTarget: 'eyes' });
  return job(`world/preview-${gender}-blink`, `캐릭터 미리보기 ${gender} 눈 감기(Codex)`, layout, 'eyes', 'Close both eyes of the character. Everything else stays exactly the same.', [], 'poe-npc-preview', { blink: `avatar/preview/${gender}/blink` }, '1:1', CODEX);
}

// ---------- 착용 그림 없는 장비(A13): 방패·얼굴 장신구·눈 장신구·귀고리(2026-10-10 Codex) ----------
// procart 작업(world.mjs)은 이 장비를 슬롯 안 ID 순서 6개씩 묶어 아이콘만 만들었다(같은 묶음 = 같은 아이콘). 같은 묶음을 착용 그림 묶음으로 쓴다.
// 결과 set: equip/<slot>/g<n>/front. 승인하면 sprite 원본 묶음의 binding이 아이템에 equip을 붙인다(final binding이 procart 아이콘 binding을 대신한다).
const ACC_SLOTS = [
  { prefix: 109, slot: 'shield', text: 'a small round adventurer shield held at its center grip' },
  { prefix: 103, slot: 'earrings', text: 'small earrings hanging from the ear' },
  { prefix: 102, slot: 'eyeAcc', text: 'eyeglasses or goggles over the eyes' },
  { prefix: 101, slot: 'faceAcc', text: 'a face accessory over the nose and cheeks such as a small mask or face paint' },
];

async function accessoryGroups() {
  const index = readJson(join(REPO_ROOT, 'client', 'public', 'assets', 'visual-index.json'));
  const out = [];
  for (const s of ACC_SLOTS) {
    const byIcon = new Map();
    for (const [id, entry] of Object.entries(index.items)) {
      if (Math.floor(Number(id) / 10000) !== s.prefix) continue;
      if (!byIcon.has(entry.icon)) byIcon.set(entry.icon, []);
      byIcon.get(entry.icon).push(Number(id));
    }
    const groups = [...byIcon].sort((a, b) => Math.min(...a[1]) - Math.min(...b[1]));
    groups.forEach(([icon, ids], i) => out.push({ ...s, icon, ids: ids.sort((a, b) => a - b), set: `equip/${s.slot}/g${i + 1}` }));
  }
  return out;
}

/** 머리(피부 1) + 얼굴 1 눈·입을 합친 기준 머리 그림(장신구를 덧그릴 자리 안내) */
async function headBase() {
  const dir = join(OUT_DIR, 'parts');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'head-face@2x.png');
  const head = procartPart('avatar/skin/1/head');
  const layers = ['avatar/face/1/eyes', 'avatar/face/1/mouth'].map((n) => procartPart(n));
  const png = await sharp(head.file).composite(layers.map((l) => ({ input: l.file, left: Math.round((head.origin[0] - l.origin[0]) * 2), top: Math.round((head.origin[1] - l.origin[1]) * 2) }))).png().toBuffer();
  writeFileSync(file, png);
  return { file, size: head.size, origin: head.origin };
}

async function accessoryJobs() {
  const groups = await accessoryGroups();
  const head = await headBase();
  const shieldPart = await shapePart('shield', 22, 26, '<path d="M2 3 Q11 -1 20 3 L19 15 Q11 26 3 15 Z" fill="#b0b8c4" stroke="#4a3a2a" stroke-width="1.2"/>');
  const cells = groups.map((g) => {
    const name = safeName(g.set);
    return g.slot === 'shield'
      ? { name, part: shieldPart, margin: 20, outputs: [{ name }] }
      : { name, part: head, mode: 'overlay', margin: 20, outputs: [{ name }] };
  });
  const { rows, scale } = autoRows(cells, { width: 1024, height: 1024, gap: 48, pad: 40, maxScale: 5 });
  const layout = await buildSheet('equip-accessory', { scale, gap: 48, rows, cells, editTarget: 'sheet' });
  const frames = Object.fromEntries(groups.map((g) => [safeName(g.set), `${g.set}/front`]));
  const bindings = groups.flatMap((g) => g.ids.map((id) => ({ section: 'items', id: String(id), icon: g.icon, equip: g.set, equipFrame: `${g.set}/front` })));
  const order = groups.map((g) => g.slot === 'shield' ? 'a shield' : `the same head wearing ${g.text}`);
  const j = job('world/equip-accessory', '방패·장신구 착용 그림(Codex)', layout, 'sheet',
    `The pieces in reading order are: ${order.join('; ')}. Redraw each shield piece as a hand-drawn fantasy shield with its own colors and emblem, the same size and shape. On each head piece keep the head, eyes and mouth exactly as they are and only add the named accessory, each one with a different design and color: ${ACC_SLOTS.slice(1).map((s) => s.text).join('; ')}. Do not add hair or hats.`,
    CHAR_REFS, 'poe-avatar-equip', frames, '1:1', CODEX);
  j.sprites.bindings = bindings;
  return [j];
}

// ---------- 펫 장비(A13, 2026-10-10 Codex) ----------
// 펫 장비는 주인이 장비 slot −18(메소 자석 1812000)·−19(아이템 주머니 1812001)에 착용하는 아이템이다(서버 펫 줍기 계약).
// 승인된 펫 전신 위에 장비만 덧그리고(overlay) 바뀐 픽셀만 frame으로 자른다. origin은 펫 전신 기준점을 옮긴 것이라 같은 자리에 겹쳐 그리면 맞는다.
const PET_EQUIPS = [
  { itemId: 1812000, text: 'a small red and silver horseshoe magnet hanging from a thin collar around its neck' },
  { itemId: 1812001, text: 'a small brown leather pouch bag strapped across its back' },
];
async function petEquipJob(petItemId) {
  const full = approvedPart(`world/pet-${petItemId}`, 'full');
  const cells = PET_EQUIPS.map((e) => ({ name: `equip_${e.itemId}`, part: full, mode: 'overlay', margin: 40, outputs: [{ name: `equip_${e.itemId}` }] }));
  const { rows, scale } = autoRows(cells, { width: 1024, height: 1024, gap: 80, pad: 60, maxScale: 12 });
  const layout = await buildSheet(`pet-${petItemId}-equip`, { scale, gap: 80, pad: 60, rows, cells, editTarget: 'sheet' });
  return job(`world/pet-${petItemId}-equip`, `펫 ${petItemId} 장비 착용 그림(Codex)`, layout, 'sheet',
    `Both pieces are the same small cute pet creature. Keep the creature exactly as it is and only add one item to each copy, in reading order: ${PET_EQUIPS.map((e) => e.text).join('; ')}. Do not change the creature's body, face, colors or outline.`,
    ['style/anchor-mob-acorn-critter.png'], 'poe-reactor', Object.fromEntries(PET_EQUIPS.map((e) => [`equip_${e.itemId}`, `pet/${petItemId}/equip/${e.itemId}`])), '1:1', CODEX);
}

// procart 작업 변수(world.mjs 작업 목록을 다시 만들어 읽는다)
let worldJobs;
function readJob(name) {
  return worldJobs.get(name);
}

const { buildJobs } = await import('../procart/jobs/vertical-slice.mjs');
const { buildWorldJobs } = await import('../procart/jobs/world.mjs');
worldJobs = new Map(buildWorldJobs(buildJobs()).map((entry) => [entry.job.name, entry.job]));
mkdirSync(JOB_DIR, { recursive: true });
const writeJobs = (file, jobs) => { writeFileSync(join(JOB_DIR, file), `${JSON.stringify({ jobs }, null, 2)}\n`); console.log(`작업 ${jobs.length}개 → assets-src/art/jobs/world/${file}`); };
if (process.argv[2] === 'mobs') {
  // 2026-10-10 사용자 결정: Poe 예산 밖 몹을 Codex CLI 이미지 생성(codex-run.mjs)으로 만든다. procart 몹 atlas 묶음 단위로 작업을 쓴다.
  // 사용: node tools/artgen/world-sheets.mjs mobs pc-mob-00 [pc-mob-01 ...] → jobs/world/mobs-<atlas>.json, 정식 atlas는 poe-mob-<묶음 번호>
  const index = readJson(join(REPO_ROOT, 'client', 'public', 'assets', 'visual-index.json'));
  for (const procartAtlas of process.argv.slice(3)) {
    const ids = Object.values(index.actors).map((a) => a.set).filter((set) => /^mob\/\d+$/.test(set) && index.sets[`${set}/full`]?.atlas === procartAtlas).map((set) => Number(set.split('/')[1]));
    if (ids.length === 0) throw new Error(`${procartAtlas}에 procart 몹이 없다`);
    const atlas = `poe-mob-${procartAtlas.replace(/^pc-mob-/, 'm')}`;
    const mobs = [];
    for (const id of ids) mobs.push(await mobSheet(id, { atlas, title: `몹 ${id} 부위 다시 그리기(Codex)`, over: CODEX }));
    writeJobs(`mobs-${procartAtlas}.json`, mobs);
  }
} else if (process.argv[2] === 'npcs') {
  // Codex CLI로 procart NPC 묶음 전신을 만든다. 사용: node tools/artgen/world-sheets.mjs npcs pc-npc-0 [...] → jobs/world/npcs-<atlas>.json, 정식 atlas poe-npc-n<번호>
  for (const procartAtlas of process.argv.slice(3)) {
    const ids = procartNpcIds(procartAtlas);
    if (ids.length === 0) throw new Error(`${procartAtlas}에 procart NPC가 없다`);
    const atlas = `poe-npc-${procartAtlas.replace(/^pc-npc-/, 'n')}`;
    const jobs = [];
    for (const id of ids) jobs.push(await npcSheet(id, { atlas, title: `NPC ${id} 전신 다시 그리기(Codex)`, over: CODEX }));
    writeJobs(`npcs-${procartAtlas}.json`, jobs);
  }
} else if (process.argv[2] === 'npc-blinks') {
  // 승인된 Codex NPC 전신 위에 눈 감기를 덧그린다. 사용: node tools/artgen/world-sheets.mjs npc-blinks pc-npc-0 [...]
  // 전신 승인 뒤에는 visual index가 정식 atlas를 가리키므로 작업 파일(npcs-<atlas>.json)의 id를 쓴다.
  for (const procartAtlas of process.argv.slice(3)) {
    const ids = readJson(join(JOB_DIR, `npcs-${procartAtlas}.json`)).jobs.map((j) => Number(j.id.split('-').pop()));
    const atlas = `poe-npc-${procartAtlas.replace(/^pc-npc-/, 'n')}`;
    const jobs = [];
    for (const id of ids) if (existsSync(join(ART_ROOT, 'approved', 'world', `npc-${id}`))) jobs.push(await npcBlink(id, { atlas, title: `NPC ${id} 눈 감은 전신(Codex, 승인 전신 위 덧그림)`, over: CODEX }));
    writeJobs(`npc-blinks-${procartAtlas}.json`, jobs);
  }
} else if (process.argv[2] === 'regions') {
  // Codex CLI 지역 세트. 사용: node tools/artgen/world-sheets.mjs regions cave snow ... → jobs/world/regions-codex.json
  //   이름 뒤에 :층,층을 붙이면 그 층만 만든다(예: forest:sky harbor:sky,clouds,treeline).
  const jobs = [];
  for (const arg of process.argv.slice(3)) {
    const [name, only] = arg.split(':');
    jobs.push(...await regionJobs(name, { codex: true, ...(only ? { parts: only.split(',') } : { parts: ['terrain', 'sky', 'clouds', 'mountains', 'hills', 'treeline', 'objects'] }) }));
  }
  writeJobs('regions-codex.json', jobs);
} else if (process.argv[2] === 'icons') {
  writeJobs('icons-codex.json', await iconJobs());
} else if (process.argv[2] === 'fx') {
  writeJobs('fx-codex.json', await fxJobs());
} else if (process.argv[2] === 'misc') {
  // 리액터 상태별 그림·안개·소환수·펫
  const jobs = await reactorJobs();
  jobs.push(await mobSheet('default', { key: 'summon/default', atlas: 'poe-reactor', title: '소환수 기본 그림 부위 다시 그리기(Codex)', over: CODEX, extra: 'summoned spirit' }));
  jobs.push(await mobSheet('5000000', { key: 'pet/5000000', atlas: 'poe-reactor', title: '펫 5000000 부위 다시 그리기(Codex)', over: CODEX, extra: 'pet' }));
  writeJobs('misc-codex.json', jobs);
} else if (process.argv[2] === 'avatar') {
  writeJobs('avatar-codex.json', await avatarJobs());
} else if (process.argv[2] === 'special') {
  writeJobs('special-codex.json', [await minigameJob(), ...await doorJobs(), ...specialSingles(), await previewJob('male'), await previewJob('female')]);
} else if (process.argv[2] === 'preview-blinks') {
  writeJobs('preview-blinks-codex.json', [await previewBlink('male'), await previewBlink('female')]);
} else if (process.argv[2] === 'accessories') {
  writeJobs('accessories-codex.json', await accessoryJobs());
} else if (process.argv[2] === 'pet-equip') {
  writeJobs('pet-equip-codex.json', [await petEquipJob(5000000)]);
} else if (process.argv[2] === 'npc-blink') {
  const jobs = [];
  for (const id of POE_NPCS) if (existsSync(join(ART_ROOT, 'approved', 'world', `npc-${id}`))) jobs.push(await npcBlink(id));
  writeJobs('npc-blink.json', jobs);
} else {
  const mobs = [];
  for (const id of POE_MOBS) mobs.push(await mobSheet(id));
  writeJobs('mobs.json', mobs);
  const npcs = [];
  for (const id of POE_NPCS) npcs.push(await npcSheet(id));
  writeJobs('npcs.json', npcs);
  const regions = [];
  for (const name of POE_REGIONS) regions.push(...await regionJobs(name));
  writeJobs('regions.json', regions);
}
