import type { EpisodeRoute } from "../../state/syrup/episode";
import type { ShapeBatch } from "../ShapeBatch";

const INK = 0x453233;
const CREAM = 0xffe9bf;
const WOOD = 0x916146;

export function envelope(g: ShapeBatch, x: number, y: number, width = 18): void {
  const height = Math.round(width * 0.62);
  g.rect(x, y, width, height, INK);
  g.rect(x + 1, y + 1, width - 2, height - 2, CREAM);
  g.line(x + 2, y + 2, x + width / 2, y + height * 0.55, 1, WOOD);
  g.line(x + width / 2, y + height * 0.55, x + width - 2, y + 2, 1, WOOD);
}

export function lantern(g: ShapeBatch, x: number, y: number, lit: boolean): void {
  g.ring(x, y - 9, 4, 2, INK, 12);
  if (lit) g.circle(x, y + 4, 22, 0xffdb86, 0.19);
  g.rect(x - 7, y - 7, 14, 18, INK);
  g.rect(x - 4, y - 4, 8, 11, lit ? 0xffdb86 : 0x665248);
  if (lit) g.circle(x, y + 3, 2, 0xffffd9);
  g.rect(x - 8, y + 8, 16, 3, WOOD);
}

export function oilCan(g: ShapeBatch, x: number, y: number): void {
  g.rect(x - 7, y - 6, 14, 14, INK);
  g.rect(x - 5, y - 4, 10, 10, 0x95ab8b);
  g.rect(x - 2, y - 8, 4, 3, INK);
  g.line(x + 5, y - 2, x + 10, y - 7, 3, INK);
  g.line(x - 4, y + 2, x + 4, y + 2, 2, CREAM);
}

export function resident(g: ShapeBatch, x: number, y: number, routeId: EpisodeRoute): void {
  const bright = routeId === 1 ? 0x984950 : 0x3a7671;
  const trim = routeId === 1 ? 0xffd190 : 0xa1d8b3;
  g.rect(x - 9, y - 10, 6, 10, INK);
  g.rect(x + 3, y - 10, 6, 10, INK);
  g.quad(x - 8, y - 27, x + 8, y - 27, x + 12, y - 7, x - 12, y - 7, INK);
  g.quad(x - 6, y - 26, x + 6, y - 26, x + 10, y - 9, x - 10, y - 9, bright);
  g.line(x - 5, y - 23, x + 3, y - 11, 2, trim);
  g.circle(x, y - 32, 10, INK);
  g.circle(x, y - 31, 8, 0xf1ba89);
  g.circle(x + 4, y - 32, 1.4, INK);
  g.rect(x - 8, y - 45, 15, 9, bright);
  g.line(x - 13, y - 36, x + 12, y - 36, 3, INK);
  if (routeId === 1) envelope(g, x + 4, y - 20, 14);
  else oilCan(g, x + 12, y - 13);
}

export function villageProp(g: ShapeBatch, x: number, y: number, routeId: EpisodeRoute, delivered: boolean): void {
  if (routeId === 2) {
    g.line(x, y, x, y - 47, 6, WOOD);
    g.line(x - 2, y - 48, x + 19, y - 48, 5, INK);
    lantern(g, x + 15, y - 32, delivered);
    return;
  }
  g.rect(x - 11, y - 19, 5, 19, INK);
  g.rect(x + 8, y - 14, 5, 14, INK);
  g.rect(x - 12, y - 28, 5, 13, WOOD);
  g.rect(x - 13, y - 15, 28, 6, INK);
  g.rect(x - 13, y - 15, 28, 3, WOOD);
  if (delivered) envelope(g, x - 2, y - 22, 15);
}

export function syrupBug(g: ShapeBatch, x: number, y: number, blocking: boolean, now: number, angle: number): void {
  const bob = angle ? 0 : Math.sin(now / 115) * (blocking ? 2 : 0.8);
  const centerY = y - 9 + bob;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const point = (dx: number, dy: number) => ({ x: x + dx * cos - dy * sin, y: centerY + dx * sin + dy * cos });
  const line = (x1: number, y1: number, x2: number, y2: number, width: number) => {
    const a = point(x1, y1), b = point(x2, y2);
    g.line(a.x, a.y, b.x, b.y, width, INK);
  };
  for (const side of [-1, 1]) {
    line(side * 7, 1, side * 15, 6, 2);
    line(side * 5, -7, side * 12, -14, 2);
  }
  g.circle(x, centerY, 12, INK);
  g.circle(x, centerY, 10, blocking ? 0xa472a2 : 0x866d83);
  line(0, -9, 0, 3, 2);
  for (const side of [-1, 1]) {
    const eye = point(side * 5, -4);
    g.circle(eye.x, eye.y, 2, CREAM);
  }
}

export function syrupBottle(g: ShapeBatch, x: number, y: number, used: boolean): void {
  g.rect(x - 4, y - 8, 8, 12, INK);
  g.rect(x - 3, y - 6, 6, 9, used ? 0xb39b86 : 0xffad49);
  g.rect(x - 3, y - 10, 6, 2, WOOD);
  for (const notch of [-3, 0]) g.rect(x + 1, y + notch, 2, 1, CREAM);
}
