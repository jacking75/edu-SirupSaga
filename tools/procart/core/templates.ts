// CL05 부위 템플릿(humanoid-parts-v1, mob-parts-v1)을 게임 px 단위로 바꾼다.
// procart 부위 그림은 템플릿 칸의 pivot을 그대로 origin으로 써서 Poe 부위 그림과 같은 리그에 바꿔 끼울 수 있다.
import humanoidTemplate from "../../../assets-src/art/templates/humanoid-parts-v1.json";
import mobTemplate from "../../../assets-src/art/templates/mob-parts-v1.json";
import type { ShotMeta } from "./types.ts";

interface Point { x: number; y: number }
interface Cell { name: string; bone: string; layer: string; rect: { x: number; y: number; w: number; h: number }; pivot: Point; joints: Record<string, Point> }
interface Bone { name: string; parent?: string; x?: number; y?: number }
interface Template { id: string; unitPx: number; cells: Cell[]; bones: Bone[] }

const TEMPLATES: Record<string, Template> = {
  [humanoidTemplate.id]: humanoidTemplate as unknown as Template,
  [mobTemplate.id]: mobTemplate as unknown as Template
};

export const HUMANOID = humanoidTemplate.id;
export const MOB = mobTemplate.id;

/** [왼쪽, 위, 오른쪽, 아래] 여백(1x px). 칸보다 큰 그림(긴 머리·망토)에 쓴다. */
export type Pad = [number, number, number, number];

export interface PartFrame {
  size: [number, number];
  origin: [number, number];
  /** pivot 기준 joint 위치(1x px, y 아래) */
  joints: Record<string, [number, number]>;
  meta: ShotMeta;
}

function cellOf(templateId: string, cellName: string): { template: Template; cell: Cell } {
  const template = TEMPLATES[templateId];
  if (!template) throw new Error(`없는 템플릿이다: ${templateId}`);
  const cell = template.cells.find(c => c.name === cellName);
  if (!cell) throw new Error(`${templateId}에 없는 칸이다: ${cellName}`);
  return { template, cell };
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** 템플릿 칸 하나의 frame 크기·origin·joint. scale은 리그 단위 1당 1x px이다(사람 1, 몹은 대상별). */
export function partFrame(templateId: string, cellName: string, scale: number, pad: Pad = [0, 0, 0, 0]): PartFrame {
  const { template, cell } = cellOf(templateId, cellName);
  const u = scale / template.unitPx;
  const size: [number, number] = [Math.ceil(cell.rect.w * u) + pad[0] + pad[2], Math.ceil(cell.rect.h * u) + pad[1] + pad[3]];
  const origin: [number, number] = [round3((cell.pivot.x - cell.rect.x) * u + pad[0]), round3((cell.pivot.y - cell.rect.y) * u + pad[1])];
  const joints = Object.fromEntries(Object.entries(cell.joints).map(([name, p]) =>
    [name, [round3((p.x - cell.pivot.x) * u), round3((p.y - cell.pivot.y) * u)] as [number, number]]));
  return { size, origin, joints, meta: { attach: { template: templateId, cell: cellName, scale, pad: [pad[0], pad[1]] }, joints } };
}

/** 템플릿 뼈 위치(리그 단위, 부모 누적, y 아래)를 돌려준다. */
export function boneWorld(templateId: string): Record<string, [number, number]> {
  const template = TEMPLATES[templateId];
  const out: Record<string, [number, number]> = {};
  for (const bone of template.bones) {
    const parent = bone.parent ? out[bone.parent] : [0, 0];
    out[bone.name] = [parent[0] + (bone.x ?? 0), parent[1] + (bone.y ?? 0)];
  }
  return out;
}

export function templateBones(templateId: string): Bone[] {
  return TEMPLATES[templateId].bones;
}
