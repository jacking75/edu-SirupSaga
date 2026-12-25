// 부위 배치 템플릿 생성(CL05 3단계). SVG를 sharp로 PNG로 만든다. 글자는 넣지 않는다(생성 모델이 따라 쓰지 않게).
// 좌표: 템플릿 픽셀(왼쪽 위 원점, y 아래). 리그 단위 1 = unitPx 픽셀. 모든 대상은 왼쪽을 본다.
// humanoid 칸의 joint는 계획 6.5 humanoid-v1 뼈 오프셋에서 계산하므로 pivot과 리그가 어긋나지 않는다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { TEMPLATE_DIR } from './common.mjs';

const SIZE = 1024;
const U = 6; // 템플릿 px / 리그 단위
const INSET = 6;
const COLORS = {
  page: '#C9C9C9', cell: '#EDEDED', border: '#4D4D4D',
  front: '#F4DFC8', back: '#D6BC9F', outline: '#6A4C3B',
  pivot: '#E53935', joint: '#1E63D6', eye: '#3B2A20', white: '#FFFFFF',
};

// 계획 6.5 humanoid-v1 뼈(부모 기준 오프셋, 리그 단위). handBack은 6.5에 없어 armBack 끝에 고정 부착하는 칸으로 둔다.
const HUMANOID_BONES = [
  { name: 'root' },
  { name: 'pelvis', parent: 'root', x: 0, y: -20 },
  { name: 'torso', parent: 'pelvis', x: 0, y: -12 },
  { name: 'head', parent: 'torso', x: 0, y: -14 },
  { name: 'armFront', parent: 'torso', x: 4, y: -10 },
  { name: 'handFront', parent: 'armFront', x: 0, y: 12 },
  { name: 'armBack', parent: 'torso', x: -4, y: -10 },
  { name: 'handBack', parent: 'armBack', x: 0, y: 12, note: '6.5에 없는 보조 뼈. armBack 끝 고정 부착' },
  { name: 'legFront', parent: 'pelvis', x: 3, y: 0 },
  { name: 'legBack', parent: 'pelvis', x: -3, y: 0 },
];

// 임시 몹 뼈(CL10에서 리그 형식으로 옮긴다). 둥근 몸통 + 선택적 머리.
const MOB_BONES = [
  { name: 'root' },
  { name: 'body', parent: 'root', x: 0, y: 0 },
  { name: 'head', parent: 'body', x: 0, y: -28 },
  { name: 'eyes', parent: 'head', x: -6, y: -12 },
  { name: 'mouth', parent: 'head', x: -8, y: -5 },
  { name: 'decorTop', parent: 'head', x: 0, y: -24 },
  { name: 'decorBack', parent: 'body', x: 14, y: -14 },
];

function worldPositions(bones) {
  const pos = {};
  for (const b of bones) {
    const p = b.parent ? pos[b.parent] : { x: 0, y: 0 };
    pos[b.name] = { x: p.x + (b.x ?? 0), y: p.y + (b.y ?? 0) };
  }
  return pos;
}

const stroke = `stroke="${COLORS.outline}" stroke-width="3"`;
const capsule = (cx, top, bottom, width, fill) =>
  `<rect x="${cx - width / 2}" y="${top}" width="${width}" height="${bottom - top}" rx="${width / 2}" fill="${fill}" ${stroke}/>`;

// 부위 모양: (pivot 절대좌표 px, 채움색) → SVG. 모양은 리그 단위로 정의한다.
const HUMANOID_SHAPES = {
  head: (p, fill) =>
    `<ellipse cx="${p.x}" cy="${p.y - 19 * U}" rx="${18 * U}" ry="${18.5 * U}" fill="${fill}" ${stroke}/>` +
    `<ellipse cx="${p.x - 9 * U}" cy="${p.y - 17 * U}" rx="${1.6 * U}" ry="${2.4 * U}" fill="${COLORS.eye}"/>`,
  torso: (p, fill) => `<rect x="${p.x - 8 * U}" y="${p.y - 16 * U}" width="${16 * U}" height="${18 * U}" rx="${5 * U}" fill="${fill}" ${stroke}/>`,
  pelvis: (p, fill) => `<rect x="${p.x - 8 * U}" y="${p.y - 13 * U}" width="${16 * U}" height="${16 * U}" rx="${4 * U}" fill="${fill}" ${stroke}/>`,
  arm: (p, fill) => capsule(p.x, p.y - 2 * U, p.y + 13 * U, 6 * U, fill),
  hand: (p, fill) => `<circle cx="${p.x}" cy="${p.y + 3 * U}" r="${3.5 * U}" fill="${fill}" ${stroke}/>`,
  leg: (p, fill) =>
    capsule(p.x, p.y - 2 * U, p.y + 17 * U, 7 * U, fill) +
    `<ellipse cx="${p.x - 1.5 * U}" cy="${p.y + 17.5 * U}" rx="${4.5 * U}" ry="${2.5 * U}" fill="${fill}" ${stroke}/>`,
};

const MOB_SHAPES = {
  body: (p, fill) => `<ellipse cx="${p.x}" cy="${p.y - 16 * U}" rx="${20 * U}" ry="${16 * U}" fill="${fill}" ${stroke}/>`,
  head: (p, fill) => `<ellipse cx="${p.x}" cy="${p.y - 11 * U}" rx="${15 * U}" ry="${13 * U}" fill="${fill}" ${stroke}/>`,
  eyes: (p) =>
    `<ellipse cx="${p.x - 5 * U}" cy="${p.y}" rx="${3 * U}" ry="${4 * U}" fill="${COLORS.white}" ${stroke}/>` +
    `<ellipse cx="${p.x - 5.8 * U}" cy="${p.y + 0.5 * U}" rx="${1.4 * U}" ry="${2 * U}" fill="${COLORS.eye}"/>` +
    `<ellipse cx="${p.x + 4 * U}" cy="${p.y}" rx="${2.4 * U}" ry="${3.6 * U}" fill="${COLORS.white}" ${stroke}/>` +
    `<ellipse cx="${p.x + 3.4 * U}" cy="${p.y + 0.5 * U}" rx="${1.2 * U}" ry="${1.8 * U}" fill="${COLORS.eye}"/>`,
  mouth: (p) => `<path d="M ${p.x - 4 * U} ${p.y - 1 * U} Q ${p.x} ${p.y + 3 * U} ${p.x + 4 * U} ${p.y - 1 * U}" fill="none" ${stroke}/>`,
  decorTop: (p, fill) =>
    `<path d="M ${p.x} ${p.y + 1 * U} C ${p.x - 9 * U} ${p.y - 6 * U} ${p.x - 5 * U} ${p.y - 15 * U} ${p.x} ${p.y - 17 * U} C ${p.x + 5 * U} ${p.y - 15 * U} ${p.x + 9 * U} ${p.y - 6 * U} ${p.x} ${p.y + 1 * U} Z" fill="${fill}" ${stroke}/>`,
  decorBack: (p, fill) =>
    `<path d="M ${p.x - 1 * U} ${p.y - 4 * U} C ${p.x + 8 * U} ${p.y - 10 * U} ${p.x + 17 * U} ${p.y - 6 * U} ${p.x + 16 * U} ${p.y} C ${p.x + 17 * U} ${p.y + 6 * U} ${p.x + 8 * U} ${p.y + 10 * U} ${p.x - 1 * U} ${p.y + 4 * U} Z" fill="${fill}" ${stroke}/>`,
};

const pivotMark = (p) => `<circle cx="${p.x}" cy="${p.y}" r="8" fill="${COLORS.pivot}" stroke="${COLORS.white}" stroke-width="2"/>`;
const jointMark = (p) => `<circle cx="${p.x}" cy="${p.y}" r="7" fill="none" stroke="${COLORS.joint}" stroke-width="3"/><circle cx="${p.x}" cy="${p.y}" r="2" fill="${COLORS.joint}"/>`;

/**
 * cells: [{ name, bone, shape, back, rect, pivotLocal(리그 단위, 칸 왼쪽 위 기준), childBones }]
 * childBones의 joint 위치 = pivot + 자식 뼈 오프셋 × U.
 */
function buildTemplate({ id, bones, shapes, cells, previewRoot, previewOrder, description }) {
  const boneByName = Object.fromEntries(bones.map((b) => [b.name, b]));
  const world = worldPositions(bones);
  const jsonCells = cells.map((c) => {
    const pivot = { x: c.rect.x + c.pivotLocal.x * U, y: c.rect.y + c.pivotLocal.y * U };
    const joints = {};
    for (const child of c.childBones ?? []) {
      const b = boneByName[child] ?? { x: c.extraJoints[child].x, y: c.extraJoints[child].y };
      joints[child] = { x: pivot.x + (b.x ?? 0) * U, y: pivot.y + (b.y ?? 0) * U };
    }
    return { name: c.name, bone: c.bone, layer: c.back ? 'back' : 'front', rect: c.rect, pivot, joints };
  });

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`;
  svg += `<rect width="${SIZE}" height="${SIZE}" fill="${COLORS.page}"/>`;
  // 조립 미리보기: 각 부위를 뼈 world 위치에 같은 모양으로 놓는다.
  svg += `<rect x="20" y="40" width="320" height="560" fill="${COLORS.cell}" stroke="${COLORS.border}" stroke-width="3" stroke-dasharray="12 8"/>`;
  for (const name of previewOrder) {
    const c = cells.find((cell) => cell.name === name);
    const w = world[c.bone];
    svg += shapes[c.shape]({ x: previewRoot.x + w.x * U, y: previewRoot.y + w.y * U }, c.back ? COLORS.back : COLORS.front);
  }
  for (const b of bones) svg += `<circle cx="${previewRoot.x + world[b.name].x * U}" cy="${previewRoot.y + world[b.name].y * U}" r="4" fill="${COLORS.pivot}"/>`;
  // 부위 칸
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i], j = jsonCells[i];
    svg += `<rect x="${c.rect.x}" y="${c.rect.y}" width="${c.rect.w}" height="${c.rect.h}" fill="${COLORS.cell}" stroke="${COLORS.border}" stroke-width="3"/>`;
    svg += shapes[c.shape](j.pivot, c.back ? COLORS.back : COLORS.front);
    for (const p of Object.values(j.joints)) svg += jointMark(p);
    svg += pivotMark(j.pivot);
  }
  svg += '</svg>';

  const json = {
    id, version: 1, description, width: SIZE, height: SIZE, unitPx: U, sliceInsetPx: INSET, facing: 'left',
    coordinates: '템플릿 픽셀 좌표(왼쪽 위 원점, y 아래). pivot은 부위가 부모 뼈에 붙는 점, joints는 자식 뼈가 붙는 점이다. 리그 단위 1 = unitPx px.',
    markers: { pivot: `${COLORS.pivot} 채운 원`, joint: `${COLORS.joint} 고리`, cellBorder: COLORS.border, background: COLORS.page },
    bones: bones.map(({ name, parent, x, y, note }) => ({ name, parent, x, y, note })).map((b) => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined))),
    preview: { rect: { x: 20, y: 40, w: 320, h: 560 }, root: previewRoot },
    cells: jsonCells,
  };
  return { svg, json };
}

const humanoid = buildTemplate({
  id: 'humanoid-parts-v1',
  description: '캐릭터·NPC 마네킹 부위 배치(머리:몸 약 1:1.2 치비). 뼈 오프셋은 계획 6.5 humanoid-v1을 따른다.',
  bones: HUMANOID_BONES,
  shapes: { head: HUMANOID_SHAPES.head, torso: HUMANOID_SHAPES.torso, pelvis: HUMANOID_SHAPES.pelvis, arm: HUMANOID_SHAPES.arm, hand: HUMANOID_SHAPES.hand, leg: HUMANOID_SHAPES.leg },
  previewRoot: { x: 180, y: 570 },
  previewOrder: ['armBack', 'handBack', 'legBack', 'torso', 'pelvis', 'legFront', 'head', 'armFront', 'handFront'],
  cells: [
    { name: 'head', bone: 'head', shape: 'head', rect: { x: 360, y: 40, w: 264, h: 264 }, pivotLocal: { x: 22, y: 41 } },
    { name: 'torso', bone: 'torso', shape: 'torso', rect: { x: 644, y: 40, w: 156, h: 144 }, pivotLocal: { x: 13, y: 20 }, childBones: ['head', 'armFront', 'armBack'] },
    { name: 'pelvis', bone: 'pelvis', shape: 'pelvis', rect: { x: 820, y: 40, w: 156, h: 144 }, pivotLocal: { x: 13, y: 17 }, childBones: ['torso', 'legFront', 'legBack'] },
    { name: 'armFront', bone: 'armFront', shape: 'arm', rect: { x: 644, y: 204, w: 96, h: 132 }, pivotLocal: { x: 8, y: 4 }, childBones: ['handFront'] },
    { name: 'armBack', bone: 'armBack', shape: 'arm', back: true, rect: { x: 760, y: 204, w: 96, h: 132 }, pivotLocal: { x: 8, y: 4 }, childBones: ['handBack'] },
    { name: 'handFront', bone: 'handFront', shape: 'hand', rect: { x: 876, y: 204, w: 84, h: 84 }, pivotLocal: { x: 7, y: 4 } },
    { name: 'handBack', bone: 'handBack', shape: 'hand', back: true, rect: { x: 876, y: 308, w: 84, h: 84 }, pivotLocal: { x: 7, y: 4 } },
    { name: 'legFront', bone: 'legFront', shape: 'leg', rect: { x: 360, y: 420, w: 120, h: 168 }, pivotLocal: { x: 11, y: 3 }, childBones: ['ground'], extraJoints: { ground: { x: 0, y: 20 } } },
    { name: 'legBack', bone: 'legBack', shape: 'leg', back: true, rect: { x: 500, y: 420, w: 120, h: 168 }, pivotLocal: { x: 11, y: 3 }, childBones: ['ground'], extraJoints: { ground: { x: 0, y: 20 } } },
  ],
});

const mob = buildTemplate({
  id: 'mob-parts-v1',
  description: '둥근 몹 부위 배치(몸통·머리·눈·입·장식). 뼈는 임시이며 CL10에서 리그 형식으로 옮긴다.',
  bones: MOB_BONES,
  shapes: MOB_SHAPES,
  previewRoot: { x: 150, y: 560 },
  previewOrder: ['decorBack', 'body', 'head', 'decorTop', 'eyes', 'mouth'],
  cells: [
    { name: 'body', bone: 'body', shape: 'body', rect: { x: 360, y: 40, w: 312, h: 264 }, pivotLocal: { x: 26, y: 40 }, childBones: ['head', 'decorBack'] },
    { name: 'head', bone: 'head', shape: 'head', rect: { x: 360, y: 330, w: 240, h: 216 }, pivotLocal: { x: 20, y: 32 }, childBones: ['eyes', 'mouth', 'decorTop'] },
    { name: 'eyes', bone: 'eyes', shape: 'eyes', rect: { x: 690, y: 40, w: 144, h: 84 }, pivotLocal: { x: 12, y: 7 } },
    { name: 'mouth', bone: 'mouth', shape: 'mouth', rect: { x: 690, y: 150, w: 96, h: 60 }, pivotLocal: { x: 8, y: 5 } },
    { name: 'decorTop', bone: 'decorTop', shape: 'decorTop', rect: { x: 690, y: 240, w: 132, h: 132 }, pivotLocal: { x: 11, y: 19 } },
    { name: 'decorBack', bone: 'decorBack', shape: 'decorBack', back: true, rect: { x: 850, y: 240, w: 144, h: 144 }, pivotLocal: { x: 6, y: 12 } },
  ],
});

mkdirSync(TEMPLATE_DIR, { recursive: true });
for (const t of [humanoid, mob]) {
  for (const cell of t.json.cells) {
    const { x, y, w, h } = cell.rect;
    if (x < 0 || y < 0 || x + w > SIZE || y + h > SIZE) throw new Error(`${t.json.id}/${cell.name} 칸이 이미지 밖이다`);
  }
  await sharp(Buffer.from(t.svg)).png({ compressionLevel: 9 }).toFile(join(TEMPLATE_DIR, `${t.json.id}.png`));
  writeFileSync(join(TEMPLATE_DIR, `${t.json.id}.json`), `${JSON.stringify(t.json, null, 2)}\n`);
  console.log(`템플릿 생성: ${t.json.id} (${t.json.cells.length}칸)`);
}
