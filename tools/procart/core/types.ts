// 레시피·작업·출력 그림(shot) 계약.
//
// 좌표 규칙
// - 세계 1 단위 = 게임 1x 1px. 직교 측면 카메라이고 대상은 왼쪽(-x)을 본다. 세계 y는 위가 +다.
// - shot의 origin(1x px, 이미지 왼쪽 위 기준, y 아래)이 세계 원점 (0, 0)에 놓인다. actor는 발 기준점,
//   부위는 템플릿 pivot, 무기는 손잡이, 반복 재료는 재료가 정한 기준선이다.
// - layers는 차례로 그리며 사이마다 depth를 비운다. 뒤 layer의 외곽선이 앞 layer 위에 그려져 부위 경계선이 남는다.
import type { Object3D } from "three";
import type { Rng } from "./rng.ts";

export type Category = "mob" | "humanoid" | "equip" | "terrain" | "background" | "object" | "icon" | "effect";

export interface Job {
  /** 출력 묶음 이름(작업 단위). 예: "mob/100100", "avatar/hair/3" */
  name: string;
  /** 레시피 ID. 예: "mob.blob" */
  recipe: string;
  /** seed 문자열(콘텐츠 ID 등) */
  seed: string;
  params: Record<string, unknown>;
}

export interface ShotMeta {
  /** 템플릿 부위: origin = (pivot - rect) / unitPx × scale + pad */
  attach?: { template: string; cell: string; scale: number; pad: [number, number] };
  [key: string]: unknown;
}

export interface Shot {
  /** set 이름 = atlas frame 이름. 예: "mob/100100/body" */
  name: string;
  /** 1x px */
  size: [number, number];
  /** 1x px, 이미지 왼쪽 위 기준 */
  origin: [number, number];
  layers: () => Object3D[];
  meta?: ShotMeta;
}

export interface RecipeContext {
  rng: Rng;
}

export interface Recipe {
  id: string;
  version: number;
  category: Category;
  /** 작업 하나가 만드는 shot 목록. 같은 job이면 같은 목록이어야 한다. */
  plan(job: Job, ctx: RecipeContext): Shot[];
}

export interface ShotResult {
  name: string;
  size: [number, number];
  origin: [number, number];
  meta?: ShotMeta;
  /** 2x 크기 */
  width: number;
  height: number;
  /** 2x premultiplied RGBA(위→아래 행), base64 */
  rgba: string;
}

export function param<T>(job: Job, key: string, fallback: T): T {
  const value = job.params[key];
  return value === undefined ? fallback : value as T;
}
