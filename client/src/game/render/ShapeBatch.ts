// 세계 좌표 도형(선·사각형·원)을 삼각형으로 모아 하나의 mesh로 그린다.
// - 좌표는 세계 좌표(y 아래)이고 mesh 정점에서만 y를 뒤집는다(CL06 카메라 공간).
// - 색은 sRGB hex로 받아 three.js 작업 색 공간(linear)으로 바꿔 둔다. 출력 단계에서 다시 sRGB가 된다.
// - Layers.add로 넣으므로 material은 transparent·depthTest/depthWrite false다(CL06.md).
// - WebGL 선 두께는 1px로 고정되므로 굵은 선은 사각형 두 삼각형으로 만든다.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial } from "three";

const linear = new Map<number, [number, number, number]>();
function rgb(hex: number): [number, number, number] {
  let value = linear.get(hex);
  if (!value) {
    const c = new Color(hex);
    value = [c.r, c.g, c.b];
    linear.set(hex, value);
  }
  return value;
}

export class ShapeBatch {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private positions = new Float32Array(0);
  private colors = new Float32Array(0);
  private count = 0;
  private capacity = 0;

  constructor(initialVertices = 8192) {
    const material = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide });
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.grow(initialVertices);
  }

  begin(): void {
    this.count = 0;
  }

  end(): void {
    const geometry = this.mesh.geometry;
    const position = geometry.getAttribute("position") as BufferAttribute;
    const color = geometry.getAttribute("color") as BufferAttribute;
    position.clearUpdateRanges();
    position.addUpdateRange(0, this.count * 3);
    position.needsUpdate = true;
    color.clearUpdateRanges();
    color.addUpdateRange(0, this.count * 4);
    color.needsUpdate = true;
    geometry.setDrawRange(0, this.count);
  }

  triangle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, color: number, alpha = 1): void {
    if (this.count + 3 > this.capacity) this.grow(this.capacity * 2);
    const [r, g, b] = rgb(color);
    this.vertex(ax, ay, r, g, b, alpha);
    this.vertex(bx, by, r, g, b, alpha);
    this.vertex(cx, cy, r, g, b, alpha);
  }

  private vertex(x: number, y: number, r: number, g: number, b: number, a: number): void {
    const i = this.count++;
    const p = this.positions;
    const c = this.colors;
    p[i * 3] = x; p[i * 3 + 1] = -y; p[i * 3 + 2] = 0;
    c[i * 4] = r; c[i * 4 + 1] = g; c[i * 4 + 2] = b; c[i * 4 + 3] = a;
  }

  /** 네 점(둘레 순서) 사각형 */
  quad(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number, color: number, alpha = 1): void {
    this.triangle(ax, ay, bx, by, cx, cy, color, alpha);
    this.triangle(ax, ay, cx, cy, dx, dy, color, alpha);
  }

  rect(x: number, y: number, width: number, height: number, color: number, alpha = 1): void {
    this.quad(x, y, x + width, y, x + width, y + height, x, y + height, color, alpha);
  }

  /** 두께 width의 선분 */
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha = 1): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy);
    if (length === 0) return;
    const nx = -dy / length * width / 2;
    const ny = dx / length * width / 2;
    this.quad(x1 + nx, y1 + ny, x2 + nx, y2 + ny, x2 - nx, y2 - ny, x1 - nx, y1 - ny, color, alpha);
  }

  dashed(x1: number, y1: number, x2: number, y2: number, width: number, dash: number, gap: number, color: number, alpha = 1): void {
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (length === 0) return;
    const ux = (x2 - x1) / length;
    const uy = (y2 - y1) / length;
    for (let t = 0; t < length; t += dash + gap) {
      const e = Math.min(length, t + dash);
      this.line(x1 + ux * t, y1 + uy * t, x1 + ux * e, y1 + uy * e, width, color, alpha);
    }
  }

  rectOutline(x: number, y: number, width: number, height: number, lineWidth: number, color: number, alpha = 1): void {
    const h = lineWidth / 2;
    this.line(x - h, y, x + width + h, y, lineWidth, color, alpha);
    this.line(x - h, y + height, x + width + h, y + height, lineWidth, color, alpha);
    this.line(x, y, x, y + height, lineWidth, color, alpha);
    this.line(x + width, y, x + width, y + height, lineWidth, color, alpha);
  }

  circle(x: number, y: number, radius: number, color: number, alpha = 1, segments = 16): void {
    for (let i = 0; i < segments; i += 1) {
      const a0 = i / segments * Math.PI * 2;
      const a1 = (i + 1) / segments * Math.PI * 2;
      this.triangle(x, y, x + Math.cos(a0) * radius, y + Math.sin(a0) * radius, x + Math.cos(a1) * radius, y + Math.sin(a1) * radius, color, alpha);
    }
  }

  ring(x: number, y: number, radius: number, lineWidth: number, color: number, alpha = 1, segments = 20): void {
    for (let i = 0; i < segments; i += 1) {
      const a0 = i / segments * Math.PI * 2;
      const a1 = (i + 1) / segments * Math.PI * 2;
      this.line(x + Math.cos(a0) * radius, y + Math.sin(a0) * radius, x + Math.cos(a1) * radius, y + Math.sin(a1) * radius, lineWidth, color, alpha);
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private grow(vertices: number): void {
    const positions = new Float32Array(vertices * 3);
    const colors = new Float32Array(vertices * 4);
    positions.set(this.positions.subarray(0, this.count * 3));
    colors.set(this.colors.subarray(0, this.count * 4));
    this.positions = positions;
    this.colors = colors;
    this.capacity = vertices;
    // 크기가 바뀐 attribute는 같은 geometry에 다시 넣을 수 없어 geometry를 새로 만든다.
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute("color", new BufferAttribute(colors, 4).setUsage(DynamicDrawUsage));
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
  }
}
