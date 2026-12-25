// 기본 도형 geometry. 모두 결정적이며 세계 단위(1x px)로 만든다.
import {
  BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Shape,
  SphereGeometry, TorusGeometry, Vector2
} from "three";

export function sphere(radius: number, segments = 28): BufferGeometry {
  return new SphereGeometry(radius, segments, Math.max(10, Math.round(segments * 0.7)));
}

/** 위쪽 일부만 있는 구 껍질(머리카락·모자 덮개). thetaLength는 꼭대기에서 잰 각(라디안)이다. */
export function sphereCap(radius: number, thetaLength: number, segments = 28): BufferGeometry {
  return new SphereGeometry(radius, segments, Math.max(8, Math.round(segments * 0.6)), 0, Math.PI * 2, 0, thetaLength);
}

/** 세로(y) 캡슐. length는 양 끝 반구를 뺀 길이다. */
export function capsule(radius: number, length: number, segments = 16): BufferGeometry {
  return new CapsuleGeometry(radius, Math.max(0.001, length), 6, segments);
}

export function cylinder(radiusTop: number, radiusBottom: number, height: number, segments = 20): BufferGeometry {
  return new CylinderGeometry(radiusTop, radiusBottom, height, segments, 1);
}

export function cone(radius: number, height: number, segments = 18): BufferGeometry {
  return new ConeGeometry(radius, height, segments, 1);
}

export function torus(radius: number, tube: number, arc = Math.PI * 2): BufferGeometry {
  return new TorusGeometry(radius, tube, 10, 36, arc);
}

export type Pt = [number, number];

/** 2D 다각형(반시계/시계 무관)을 두께 depth로 밀고 가장자리를 둥글린다. 정면은 +z다. */
export function extrude(points: readonly Pt[], depth: number, bevel = Math.min(1.2, depth * 0.4), curveSegments = 6): BufferGeometry {
  const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  const geometry = new ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** 둥근 모서리 사각형 판. (cx, cy) 중심, 반지름 radius */
export function roundedRect(w: number, h: number, radius: number, depth: number, bevel?: number): BufferGeometry {
  const r = Math.min(radius, w / 2, h / 2);
  const pts: Pt[] = [];
  const corners: [number, number, number][] = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, Math.PI * 1.5]];
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= 5; i += 1) {
      const a = start + (Math.PI / 2) * (i / 5);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return extrude(pts, depth, bevel);
}

/** 원 둘레 점 n개(타원·물결 반지름 함수) */
export function ring(n: number, radius: (angle: number, i: number) => number, cx = 0, cy = 0, sy = 1): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const r = radius(a, i);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * sy]);
  }
  return pts;
}

/**
 * 점 목록을 지나는 굵기 있는 띠(리본) 판. 이펙트 베기 궤적·로프·가지에 쓴다.
 * widths[i]는 i번째 점의 폭이다.
 */
export function ribbon(points: readonly Pt[], widths: readonly number[], depth: number, bevel = 0): BufferGeometry {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let dx = next[0] - prev[0];
    let dy = next[1] - prev[1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    const hw = widths[i] / 2;
    left.push([points[i][0] - dy * hw, points[i][1] + dx * hw]);
    right.push([points[i][0] + dy * hw, points[i][1] - dx * hw]);
  }
  return extrude([...left, ...right.reverse()], depth, bevel);
}

/** 정점 색 없이 평면 사각형 두 삼각형(배경 하늘 등). 정면 +z */
export function quad(x0: number, y0: number, x1: number, y1: number): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0], 3));
  geometry.setAttribute("uv", new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setAttribute("normal", new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}
