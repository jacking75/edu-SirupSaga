// 눈·입·볼 같은 얼굴 부품. 몹과 캐릭터가 함께 쓴다. 정면(+z)을 향한 납작한 도형이라 앞 layer에 그린다.
import { Group, type Object3D } from "three";
import { capsule, sphere, torus } from "./shapes.ts";
import { OUTLINE_COLOR, flatMesh, group, place, ramp, toonMesh, type RampName } from "./toon.ts";

export type EyeStyle = "round" | "tall" | "sleepy" | "sharp" | "sparkle" | "button" | "happy";

export interface EyeOptions {
  /** 눈 크기 배율(기본 1 = 폭 5.2, 높이 6.8) */
  size?: number;
  style?: EyeStyle;
  iris?: RampName;
  /** 먼 쪽 눈의 가로 압축(3/4 시점) */
  squash?: number;
}

const LINE = 0.85;

/** 위로 볼록한 짧은 호 선(감은 눈·웃는 입). 가운데 (0,0), 폭 w */
export function arcLine(w: number, bend: number, thickness = LINE, color = OUTLINE_COLOR): Object3D {
  // 원호의 일부를 쓴다. bend > 0이면 위로 볼록(∩), < 0이면 아래로 볼록(∪)
  const span = Math.max(0.4, Math.min(2.6, Math.abs(bend) * 2.2));
  const radius = w / 2 / Math.sin(span / 2);
  const arc = flatMesh(torus(radius, thickness / 2, span), color);
  const g = new Group();
  arc.rotation.z = Math.PI / 2 - span / 2;
  arc.position.y = -radius * Math.cos(span / 2);
  g.add(arc);
  if (bend < 0) g.scale.y = -1;
  return g;
}

/** 눈 하나(정면 +z). 흰자 없이 큰 눈동자 + 반사광 2개. */
export function eye(options: EyeOptions = {}): Object3D {
  const s = options.size ?? 1;
  const style = options.style ?? "round";
  const iris = options.iris ?? "eye";
  const rx = 2.6 * s * (options.squash ?? 1);
  let ry = 3.4 * s;
  if (style === "tall") ry *= 1.18;
  if (style === "sleepy") ry *= 0.62;
  if (style === "sharp") ry *= 0.8;
  if (style === "happy") return place(arcLine(rx * 2.2, 0.9, LINE * 1.3), 0, 0, 1);
  if (style === "button") {
    return group(
      place(toonMesh(sphere(1, 16), "eye", { outline: 0.4 }), 0, 0, 0, { scale: [rx * 0.9, rx * 0.9, 0.6] }),
      place(flatMesh(sphere(1, 10), "#FFFFFF"), -rx * 0.3, rx * 0.3, 1, { scale: [rx * 0.25, rx * 0.25, 0.2] })
    );
  }
  const parts: Object3D[] = [
    place(toonMesh(sphere(1, 18), iris, { outline: 0.45 }), 0, 0, 0, { scale: [rx, ry, 0.8] })
  ];
  const r = ramp(iris);
  // 아래쪽 밝은 눈동자 띠
  parts.push(place(flatMesh(sphere(1, 14), r[0]), 0, -ry * 0.42, 0.7, { scale: [rx * 0.62, ry * 0.32, 0.2] }));
  // 반사광(왼쪽 위 광원)
  parts.push(place(flatMesh(sphere(1, 12), "#FFFFFF"), -rx * 0.3, ry * 0.36, 1.1, { scale: [rx * 0.36, ry * 0.3, 0.2] }));
  parts.push(place(flatMesh(sphere(1, 10), "#FFFFFF"), rx * 0.35, -ry * 0.1, 1.1, { scale: [rx * 0.16, ry * 0.13, 0.2] }));
  if (style === "sparkle") {
    parts.push(place(flatMesh(sphere(1, 10), "#FFFFFF"), rx * 0.1, -ry * 0.5, 1.1, { scale: [rx * 0.14, ry * 0.11, 0.2] }));
  }
  if (style === "sleepy" || style === "sharp") {
    // 눈꺼풀 선
    parts.push(place(flatMesh(capsule(LINE * 0.6, rx * 2.1, 6), OUTLINE_COLOR), 0, ry * 0.95, 1.2, { rotZ: Math.PI / 2 + (style === "sharp" ? -0.25 : 0.08) }));
  }
  return group(...parts);
}

/** 감은 눈(깜박임). eye()와 같은 자리·폭 */
export function closedEye(options: EyeOptions = {}): Object3D {
  const s = options.size ?? 1;
  const rx = 2.6 * s * (options.squash ?? 1);
  return place(arcLine(rx * 2.3, -0.7, LINE * 1.3), 0, -0.6 * s, 1);
}

/**
 * 3/4 시점 눈 한 쌍. 가까운 눈이 (0,0), 먼 눈은 왼쪽 gap 거리에 좁게 놓인다(왼쪽을 본다).
 */
export function eyePair(gap: number, options: EyeOptions = {}, closed = false): Object3D {
  const make = (o: EyeOptions) => closed ? closedEye(o) : eye(o);
  return group(
    place(make({ ...options, squash: (options.squash ?? 1) * 0.78 }), -gap, 0.3, 0),
    place(make(options), 0, 0, 0)
  );
}

export type MouthStyle = "smile" | "open" | "flat" | "frown" | "cat" | "o";

/** 입. 가운데 (0,0) */
export function mouth(style: MouthStyle = "smile", size = 1): Object3D {
  switch (style) {
    case "open":
      return group(
        place(toonMesh(sphere(1, 16), "mouth", { outline: 0.45 }), 0, 0, 0, { scale: [2.0 * size, 1.5 * size, 0.6] }),
        place(flatMesh(sphere(1, 12), ramp("mouth")[0]), 0.2 * size, -0.6 * size, 0.7, { scale: [1.1 * size, 0.6 * size, 0.2] })
      );
    case "o":
      return place(toonMesh(sphere(1, 14), "mouth", { outline: 0.45 }), 0, 0, 0, { scale: [1.1 * size, 1.4 * size, 0.6] });
    case "flat":
      return place(flatMesh(capsule(LINE * 0.55, 2.4 * size, 6), OUTLINE_COLOR), 0, 0, 1, { rotZ: Math.PI / 2 });
    case "frown":
      return arcLine(3.6 * size, 0.6);
    case "cat":
      return group(place(arcLine(2.0 * size, -0.8), -1.0 * size, 0, 0), place(arcLine(2.0 * size, -0.8), 1.0 * size, 0, 0));
    case "smile":
    default:
      return arcLine(4.6 * size, -0.8);
  }
}

/** 볼 홍조(외곽선 없는 납작한 타원) */
export function blush(rx: number, ry: number): Object3D {
  return place(flatMesh(sphere(1, 14), ramp("blush")[1]), 0, 0, 0, { scale: [rx, ry, 0.2] });
}
