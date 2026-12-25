import type { MapContent } from "../../../content";
import type { SyrupView } from "../../../generated/protocol/SyrupView";
import { episodeRoute, EPISODE_ROUTES, villageTask, type EpisodeRoute } from "../../state/syrup/episode";
import { envelope, lantern, oilCan, resident, syrupBottle, syrupBug, villageProp } from "./SyrupStoryArt";
import { CART_ARRIVED, CART_CROSSING, CART_WAITING, nearbySyrupSlot, syrupSlot, SYRUP_MAP_ID, SYRUP_TOWN_ID } from "../../state/syrup/route";
import { LayerGroup, mapZ, sortKey, ZKind } from "../Layers";
import type { Renderer } from "../Renderer";
import { ShapeBatch } from "../ShapeBatch";
import type { TextStyle } from "../text/BitmapText";

const LABEL_LAYER = sortKey(LayerGroup.WORLD_UI, 70_000);
const INK = 0x48282a;
const FOAM = 0xfff7db;
const GOLD = 0xffb644;
const AMBER = 0xc06831;
const LABEL: TextStyle = {
  size: 13, weight: "bold", color: "#fff3cf",
  background: { color: "rgba(48, 30, 33, 0.92)", radius: 8, padX: 9, padY: 5 }
};
const ACTION: TextStyle = {
  ...LABEL, size: 15, color: "#35212a",
  background: { color: "#ffde8b", radius: 8, padX: 12, padY: 6 }
};
const TITLE: TextStyle = { ...LABEL, size: 17, color: "#ffde8b" };

type Point = { x: number; y: number };
type Self = Point & { facing: -1 | 1 };

/** 서버가 설치한 발판의 윗면과 수레의 바퀴 기준점에 맞춘 임시 three.js 도형이다. */
export class SyrupFieldView {
  private readonly shapes = new ShapeBatch(1536);
  private readonly remove: () => void;
  private lastSnapshot: SyrupView | undefined;
  private cart: Point = { x: 0, y: 0 };
  private cartFrom: Point = this.cart;
  private cartAt = 0;
  private dropPosition: Point | undefined;
  private dropFrom: Point | undefined;
  private dropTo: Point | undefined;
  private dropAt = 0;
  private bug: { from: Point; to: Point; at: number; fallAt: number | undefined } | undefined;
  private retiredBridge: { slot: NonNullable<ReturnType<typeof syrupSlot>>; at: number } | undefined;

  constructor(private readonly renderer: Renderer, private readonly sound?: (id: string) => void) {
    this.remove = renderer.layers.add(this.shapes.mesh, mapZ(6, ZKind.OBJECT));
    this.hide();
  }

  hide(): void { this.shapes.mesh.visible = false; }

  draw(map: Pick<MapContent, "mapId" | "portals">, view: SyrupView | undefined, self: Self | undefined, key: string, now: number): void {
    this.hide();
    const town = map.mapId === SYRUP_TOWN_ID;
    if (!town && map.mapId !== SYRUP_MAP_ID) return;
    if (town && view?.mode !== "tutorial") {
      this.drawTownSign(map, self, key);
      if (view) this.drawReturn(view, self, key);
      return;
    }
    if (!view) return;

    const tutorial = view.mode === "tutorial";
    const episode = view.mode === "episode";
    const chosen = episodeRoute(view.selectedRouteId);
    if (!town && self && self.x < -685) {
      this.text("시럽 연습길 → · 사냥터는 더 동쪽", -952, 239, TITLE);
      this.text(`높은 홈은 사다리 [${key}] · 낮은 홈은 점프`, -952, 260);
    }
    if (tutorial && self && self.x < 160 && self.y > 270) this.text("작은 수액 홈 · 점프해서 오르기 →", 146, 218, TITLE);

    this.updateCart(view, now);
    this.shapes.begin();
    if (!tutorial && !episode) this.drawLift(view);
    for (const slot of view.slots ?? []) {
      if (!slot) continue;
      const { x1, x2, y } = slot;
      const flowing = view.activeSlotId === 0 && view.flowSlotId === slot.id;
      this.socket(x1, y, -1, flowing);
      this.socket(x2, y, 1, flowing);
      if (view.activeSlotId === slot.id) this.bridge(x1, x2, y);

      const option = episodeRoute(slot.id);
      if (!tutorial && option) {
        const route = EPISODE_ROUTES[option];
        const here = !self || Math.abs(self.x - x1) < 250;
        if (here && !episode) {
          resident(this.shapes, x1 - 88, y, option);
          this.text(route.reason, x1 - 141, y - 56);
        }
        if (episode && option !== chosen) {
          resident(this.shapes, x1 - 74, y, option);
          this.drawCart(x1 - 38, y, 0, false, option);
        }
        this.text(route.destination, x1 - 39, y - 10, flowing ? ACTION : LABEL);
      }
    }
    if (this.retiredBridge && now - this.retiredBridge.at < 440) {
      const { x1, x2, y } = this.retiredBridge.slot;
      this.bridgeCracks(x1, x2, y, (now - this.retiredBridge.at) / 440);
    }
    this.updateDrop(view, now);
    if (this.dropPosition) this.drop(this.dropPosition.x, this.dropPosition.y, now);

    if (episode) this.drawBug(view, self, key, now);
    else this.bug = undefined;
    if (episode && self) syrupBottle(this.shapes, self.x - self.facing * 18, self.y - 23, view.cartPhase !== CART_WAITING);
    const wheelTurn = view.cartPhase === CART_CROSSING ? this.cart.x / 8 : 0;
    const cartRoute = (episode && chosen) || 1;
    if (episode || tutorial) resident(this.shapes, this.cart.x + 13, this.cart.y - 3, cartRoute);
    this.drawCart(this.cart.x, this.cart.y, wheelTurn, view.cartPhase === CART_ARRIVED, cartRoute);
    this.shapes.end();
    this.shapes.mesh.visible = true;
    this.drawPrompts(view, self, key);
  }

  private drawBug(view: SyrupView, self: Point | undefined, key: string, now: number): void {
    if (!view.bugX || view.bugMotion === 3 || view.cartPhase !== CART_WAITING) {
      this.bug = undefined;
      return;
    }
    const to = { x: view.bugX, y: view.bugY };
    const current = this.bug;
    if (!current || current.to.x !== to.x || current.to.y !== to.y ||
        (current.fallAt !== undefined) !== (view.bugMotion === 2)) {
      this.bug = {
        from: current ? this.bugPoint(current, now) : to, to, at: now,
        fallAt: view.bugMotion === 2 ? current?.fallAt ?? now : undefined
      };
    }
    const bug = this.bug!;
    const point = this.bugPoint(bug, now);
    const angle = bug.fallAt === undefined ? 0 : (now - bug.fallAt) / 105;
    syrupBug(this.shapes, point.x, point.y, view.bugBlocking, now, angle);
    if (!self || Math.abs(self.x - point.x) >= 128 || Math.abs(self.y - point.y) >= 72) return;
    if (view.bugMotion === 1 && !view.activeSlotId) this.text(`[${key}] 굳혀서 벌레 떨어뜨리기`, point.x, point.y - 76, ACTION);
    else if (view.bugBlocking) this.text("기본 공격으로 수액벌레 밀어내기", point.x, point.y - 72, LABEL);
  }

  private bugPoint(bug: NonNullable<SyrupFieldView["bug"]>, now: number): Point {
    const t = Math.min(1, (now - bug.at) / 180);
    return { x: bug.from.x + (bug.to.x - bug.from.x) * t, y: bug.from.y + (bug.to.y - bug.from.y) * t };
  }

  private drawTownSign(map: Pick<MapContent, "portals">, self: Point | undefined, key: string): void {
    const portal = map.portals.find(portal => portal.targetMapId === SYRUP_MAP_ID);
    if (!portal) return;
    this.text("수액 물길 · 동쪽 출구 →", portal.x - 600, portal.y - 116, TITLE);
    if (self && Math.abs(portal.x - self.x) < 580) this.text(`근교로 가기 [${key}]`, portal.x - 96, portal.y - 111, TITLE);
  }

  private drawReturn(view: SyrupView, self: Self | undefined, key: string): void {
    const task = villageTask(view, self);
    if (!task) return;
    const route = EPISODE_ROUTES[task.routeId];
    this.shapes.begin();
    villageProp(this.shapes, route.homeX, 300, task.routeId, view.visitStage >= 1);
    resident(this.shapes, route.homeX + 27, 300, task.routeId);
    if (view.visitStage >= 2) {
      resident(this.shapes, route.errandX + 19, 300, task.routeId);
      if (view.visitStage === 2 && self) {
        if (task.routeId === 1) envelope(this.shapes, self.x + self.facing * 17 - 5, self.y - 26, 11);
        else oilCan(this.shapes, self.x + self.facing * 19, self.y - 21);
      }
    }
    this.shapes.end();
    this.shapes.mesh.visible = true;

    if (task.action && task.near) this.text(`[${key}] ${task.prompt}`, task.x, 235, ACTION);
    else if (task.action) this.text(task.prompt, task.x, 238);
    else if (self && Math.abs(self.x - route.homeX) < 160) this.text(view.visitStage >= 3 ? route.completed : route.arrival, route.homeX, 240);
  }

  private drawPrompts(view: SyrupView, self: Point | undefined, key: string): void {
    const tutorial = view.mode === "tutorial";
    const episode = view.mode === "episode";
    const near = self && nearbySyrupSlot(view, self);
    const active = syrupSlot(view, view.activeSlotId);
    if (near) {
      const x = Math.abs(self.x - near.x1) < Math.abs(self.x - near.x2) ? near.x1 - 53 : near.x2 + 62;
      if (!tutorial && !view.saving && near.id === view.activeSlotId && view.cartPhase !== CART_CROSSING &&
          !(episode && (view.cartPhase === CART_ARRIVED || view.bugBlocking))) {
        this.text(`[${key}] 녹이기`, x, near.y - 55, ACTION);
      } else if (view.activeSlotId === 0 && (!episode || view.selectedRouteId === near.id)) {
        if (episode && (view.bugBlocking || view.bugMotion === 1)) return;
        const hint = near.id === view.flowSlotId ? `[${key}] 굳히기` : "이 홈에 방울이 올 때까지 기다리기";
        this.text(hint, x, near.y - 55, near.id === view.flowSlotId ? ACTION : LABEL);
      }
    }
    if (active) {
      const center = (active.x1 + active.x2) / 2;
      if (view.cartPhase === CART_WAITING) this.text("다리를 건너면 수레가 따라온다", center, active.y - 90);
      if (view.cartPhase === CART_CROSSING) this.text("수레가 다리를 건너는 중", center, active.y - 90, ACTION);
      if (view.cartPhase === CART_ARRIVED) this.text(episode ? "수레 도착 · 광장으로 돌아가기" : "수레 도착", center, active.y - 90, ACTION);
    } else if (!tutorial && !episode) this.text("방울이 고인 홈 가장자리에서 시럽을 굳힌다", -395, 25);
  }

  private text(text: string, x: number, y: number, style = LABEL): void {
    const frame = this.renderer.text.get(text, style);
    if (frame) this.renderer.sprites.push({ frame, x, y, z: LABEL_LAYER });
  }

  private socket(x: number, y: number, direction: -1 | 1, ready: boolean): void {
    const g = this.shapes;
    const outer = x + direction * 9;
    const inner = x + direction * 20;
    g.line(x, y + 3, inner, y + 3, 4, INK);
    g.line(outer, y + 3, outer, y - 10, 7, INK);
    g.circle(outer, y - 13, 5, ready ? GOLD : 0x98765a);
    g.circle(outer, y - 14, 2, ready ? FOAM : 0xdab08b);
  }

  private bridge(x1: number, x2: number, y: number): void {
    const g = this.shapes;
    g.quad(x1, y, x2, y, x2 - 5, y + 13, x1 + 5, y + 13, INK);
    g.rect(x1 + 3, y + 2, x2 - x1 - 6, 7, AMBER);
    g.rect(x1 + 1, y + 2, x2 - x1 - 2, 3, GOLD);
    // 흰 윗면은 서버 발판과 같은 y에서 시작한다.
    g.rect(x1, y, x2 - x1, 2, FOAM);
    for (let x = x1 + 15; x < x2 - 8; x += 18) g.line(x, y + 5, x + 5, y + 9, 1, GOLD);
  }

  private bridgeCracks(x1: number, x2: number, y: number, progress: number): void {
    const alpha = 1 - progress;
    const g = this.shapes;
    const fall = progress * progress * 17;
    for (let x = x1 + 4; x < x2 - 4; x += 13) {
      const offset = fall * (0.7 + Math.abs(Math.sin(x)));
      g.quad(x, y + offset, x + 9, y + offset, x + 5, y + offset + 12, x + 1, y + offset + 6, GOLD, alpha);
      g.line(x, y + offset, x + 9, y + offset, 2, FOAM, alpha);
    }
  }

  private drop(x: number, y: number, now: number): void {
    const g = this.shapes;
    const sway = Math.sin(now / 260) * 5;
    const tip = y - 37 + Math.cos(now / 180) * 3;
    g.line(x - 4, tip - 24, x + sway, tip + 2, 4, AMBER, 0.9);
    g.quad(x + sway, tip - 13, x + sway + 8, tip + 1, x + sway, tip + 10, x + sway - 8, tip + 1, AMBER);
    g.circle(x + sway, tip + 4, 8, GOLD);
    g.circle(x + sway - 2, tip + 1, 2, FOAM);
    for (let i = 0; i < 3; i++) {
      const progress = (now / 440 + i / 3) % 1;
      g.circle(x + sway + Math.sin(progress * Math.PI * 2 + i) * 5, tip + 7 + progress * 25, 2, GOLD, 1 - progress);
    }
  }

  private drawLift(view: SyrupView): void {
    const upper = syrupSlot(view, 1), lower = syrupSlot(view, 2);
    if (!upper || !lower) return;
    const x = lower.x1 - 16;
    const g = this.shapes;
    for (const rail of [x - 22, x + 22]) {
      g.line(rail, upper.y - 15, rail, lower.y + 3, 5, INK);
      g.line(rail - 1, upper.y - 15, rail - 1, lower.y + 3, 1, 0xb08251);
    }
    g.line(x - 25, upper.y - 15, x + 25, upper.y - 15, 5, INK);
    g.circle(x, upper.y - 15, 6, 0xb08251);
    const deckY = view.activeSlotId === upper.id ? this.cart.y : lower.y;
    g.line(x - 23, deckY + 1, x + 23, deckY + 1, 4, 0x9e6346);
  }

  private updateDrop(view: SyrupView, now: number): void {
    const slot = syrupSlot(view, view.flowSlotId);
    if (!slot || view.activeSlotId) {
      this.dropPosition = this.dropFrom = this.dropTo = undefined;
      return;
    }
    const x = (slot.x1 + slot.x2) / 2;
    if (!this.dropTo || this.dropTo.y !== slot.y) {
      this.dropTo = { x, y: slot.y };
      this.dropFrom = this.dropPosition ?? this.dropTo;
      this.dropAt = now;
    }
    const from = this.dropFrom ?? this.dropTo;
    const t = Math.min(1, (now - this.dropAt) / 240);
    this.dropPosition = { x: from.x + (x - from.x) * t, y: from.y + (slot.y - from.y) * t };
  }

  private updateCart(view: SyrupView, now: number): void {
    if (view !== this.lastSnapshot) {
      const previous = this.lastSnapshot;
      const sameBaseline = previous && view.baselineId === previous.baselineId && view.mode === previous.mode;
      const melted = sameBaseline && previous.activeSlotId !== 0 && view.activeSlotId === 0 && syrupSlot(previous, previous.activeSlotId);
      if (melted) {
        this.retiredBridge = { slot: melted, at: now };
        this.sound?.("sfx/syrup-crack");
      }
      else if (!sameBaseline || view.activeSlotId) this.retiredBridge = undefined;
      if (!sameBaseline) {
        this.dropPosition = this.dropFrom = this.dropTo = undefined;
        this.bug = undefined;
      }
      const sameRoute = sameBaseline &&
        (view.activeSlotId === previous.activeSlotId || previous.activeSlotId === 0);
      this.cartFrom = sameRoute ? this.cart : { x: view.cartX, y: view.cartY };
      this.cartAt = now;
      this.lastSnapshot = view;
    }
    const progress = Math.min(1, (now - this.cartAt) / 50);
    this.cart = { x: this.cartFrom.x + (view.cartX - this.cartFrom.x) * progress, y: this.cartFrom.y + (view.cartY - this.cartFrom.y) * progress };
  }

  private drawCart(x: number, y: number, wheelTurn: number, arrived: boolean, route: EpisodeRoute): void {
    const g = this.shapes;
    g.rect(x - 14, y - 16, 28, 9, INK);
    g.rect(x - 16, y - 21, 32, 9, 0x9e6346);
    g.rect(x - 15, y - 20, 30, 3, 0xdd9b61);
    if (route === 1) {
      g.line(x - 15, y - 20, x - 15, y - 38, 3, INK);
      g.line(x + 15, y - 20, x + 15, y - 38, 3, INK);
      g.quad(x - 20, y - 37, x - 12, y - 43, x + 12, y - 43, x + 20, y - 37, INK);
      g.rect(x - 19, y - 37, 38, 5, arrived ? 0xf6cf75 : 0xd16e56);
      envelope(g, x - 8, y - 29, 16);
    } else {
      g.line(x - 14, y - 20, x - 14, y - 32, 3, INK);
      g.line(x - 14, y - 32, x + 13, y - 28, 3, 0x848c71);
      oilCan(g, x, y - 24);
      lantern(g, x + 19, y - 15, arrived);
    }
    for (const wheelX of [x - 10, x + 10]) {
      g.circle(wheelX, y - 6, 6, INK);
      g.ring(wheelX, y - 6, 4, 1, 0xd99e61);
      g.line(wheelX - Math.cos(wheelTurn) * 4, y - 6 - Math.sin(wheelTurn) * 4,
        wheelX + Math.cos(wheelTurn) * 4, y - 6 + Math.sin(wheelTurn) * 4, 1, 0xd99e61);
    }
  }

  dispose(): void {
    this.remove();
    this.shapes.dispose();
  }
}
