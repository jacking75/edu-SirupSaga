// 바닥 드롭의 표현이다(계획 CL10 9번, 4.4절 드롭).
//
// 권위 목록은 CombatStore.drops(CombatFull.Drops)다. 연출 사건은 S5 DropEventBatch → GameEventBus "drop" 이벤트다.
// - Spawn: From에서 위로 튀어 올라(초기 vy −360px/s, 중력 1200px/s²) X,Y에 떨어진다. 비행 시간은 두 값과 높이 차로
//   정해지며 같은 높이면 0.6초다(계획의 "약 0.45초"는 이 두 값과 맞지 않아 두 물리 값을 우선했다, CL10.md).
//   Spawn이 권위 목록보다 먼저 오면 기다렸다가, 목록에 들어올 때 Spawn 시각 기준으로 이어서 날린다.
// - 착지 후에는 주기 1.6초로 위아래 3px(바닥에서 0~6px)씩 떠다닌다. 드롭마다 위상을 다르게 둔다.
// - 권위 목록에 있으나 Spawn을 받지 못한 드롭은 바로 착지 상태로 그린다.
// - PickedUp: 줍는 actor(by)의 현재 표시 위치(몸 가운데) 쪽으로 0.2초 동안 빨려 들어가며 작아지고 사라진다.
// - Expired: 0.3초 흐려진다. 사건 없이 권위 목록에서 빠지면 0.15초 기다렸다가(사건이 늦게 오는 경우) 지운다.
// - 메소 아이콘은 액수 구간 4종(1~49, 50~99, 100~999, 1000 이상: `icon/meso/1~4`), 아이템은 visual index 아이콘이다.
// 판정(줍기 범위)은 그림이 아니라 서버·rule pack이 한다.
import type { WorldDrop } from "../../../features/world/combatProjection";
import type { ActorRef, Point } from "../../state/GameEventBus";
import type { AtlasFrame } from "../Atlas";
import { clamp01, phaseOf, pushSprite, type ActorDrawContext } from "./viewCommon";

export const DROP_LAUNCH_VY = -360;
export const DROP_GRAVITY = 1200;
export const DROP_HOVER_AMPLITUDE = 3;
export const DROP_HOVER_PERIOD_MS = 1600;
export const DROP_PICKUP_MS = 200;
const EXPIRE_MS = 300;
const MISSING_GRACE_MS = 150;
const PENDING_SPAWN_TTL_MS = 3000;
/** 아이콘 반 높이(32px 아이콘, origin 가운데) */
const ICON_HALF = 16;

/** 메소 아이콘 단계(1~4) */
export function mesoTier(quantity: bigint | number): 1 | 2 | 3 | 4 {
  const value = typeof quantity === "bigint" ? quantity : BigInt(Math.floor(quantity));
  if (value < 50n) return 1;
  if (value < 100n) return 2;
  if (value < 1000n) return 3;
  return 4;
}

/** From → To 포물선 비행 시간(초). 목표가 너무 높아 닿지 못하면 0.45초로 직선 보정한다. */
export function dropFlightSeconds(fromY: number, toY: number): number {
  const dy = toY - fromY;
  const disc = DROP_LAUNCH_VY * DROP_LAUNCH_VY + 2 * DROP_GRAVITY * dy;
  if (disc < 0) return 0.45;
  return Math.max(0.2, Math.min(1.2, (-DROP_LAUNCH_VY + Math.sqrt(disc)) / DROP_GRAVITY));
}

/** 비행 중 위치(아이콘 아래 끝 기준). u는 0~1 */
export function dropFlightPoint(from: Point, to: Point, seconds: number, u: number): Point {
  const t = seconds * u;
  const ballistic = from.y + DROP_LAUNCH_VY * t + 0.5 * DROP_GRAVITY * t * t;
  // 포물선 끝점이 목표와 어긋나는 경우(목표가 너무 높음)는 끝으로 갈수록 목표에 맞춘다.
  const end = from.y + DROP_LAUNCH_VY * seconds + 0.5 * DROP_GRAVITY * seconds * seconds;
  return { x: from.x + (to.x - from.x) * u, y: ballistic + (to.y - end) * u };
}

interface DropState {
  id: string;
  isMesos: boolean;
  itemId: number;
  quantity: bigint;
  x: number;
  y: number;
  phase: "air" | "ground" | "picked" | "expired";
  phaseAt: number;
  from?: Point;
  flight: number;
  /** 줍기 시작 위치와 줍는 actor */
  pickFrom?: Point;
  pickBy?: ActorRef;
  /** 권위 목록에서 빠진 시각(사건 대기) */
  missingAt?: number;
  /** 떠다님 위상(0~1). 비행 뒤 착지한 드롭은 0이라 바닥에서 시작한다 */
  hoverPhase: number;
}

export interface DropIcons {
  meso(tier: 1 | 2 | 3 | 4): AtlasFrame | undefined;
  item(itemId: number): AtlasFrame | undefined;
}

export class DropLayer {
  private readonly drops = new Map<string, DropState>();
  private readonly pendingSpawns = new Map<string, { from: Point; to?: Point; at: number }>();
  private readonly pendingPicks = new Map<string, { by?: ActorRef; at: number; phase: "pickedUp" | "expired" }>();

  constructor(private readonly icons: DropIcons) {}

  get count(): number { return this.drops.size; }

  /** 권위 목록(CombatStore.drops)으로 맞춘다. */
  setAuthority(list: readonly WorldDrop[], nowMs: number): void {
    const seen = new Set<string>();
    for (const drop of list) {
      seen.add(drop.dropId);
      const current = this.drops.get(drop.dropId);
      if (current) {
        current.missingAt = undefined;
        current.quantity = drop.quantity;
        if (current.phase === "ground") { current.x = drop.x; current.y = drop.y; }
        continue;
      }
      const state: DropState = {
        id: drop.dropId, isMesos: drop.isMesos, itemId: drop.itemId, quantity: drop.quantity, x: drop.x, y: drop.y,
        phase: "ground", phaseAt: nowMs, flight: 0, hoverPhase: phaseOf(drop.dropId)
      };
      const spawn = this.pendingSpawns.get(drop.dropId);
      if (spawn) {
        this.pendingSpawns.delete(drop.dropId);
        const flight = dropFlightSeconds(spawn.from.y, drop.y);
        if (nowMs - spawn.at < flight * 1000) Object.assign(state, { phase: "air", phaseAt: spawn.at, from: spawn.from, flight, hoverPhase: 0 });
      }
      this.drops.set(drop.dropId, state);
      const early = this.pendingPicks.get(drop.dropId);
      if (early) {
        this.pendingPicks.delete(drop.dropId);
        this.finish(state, early.phase, early.by, nowMs);
      }
    }
    for (const state of this.drops.values()) {
      if (!seen.has(state.id) && (state.phase === "air" || state.phase === "ground")) state.missingAt ??= nowMs;
    }
  }

  /** S5 사건 하나(GameEventBus "drop") */
  event(event: { dropId: string; phase: "spawn" | "pickedUp" | "expired"; from?: Point; to?: Point; by?: ActorRef }, nowMs: number): void {
    const state = this.drops.get(event.dropId);
    if (event.phase === "spawn") {
      if (!event.from) return;
      if (state) {
        // 권위 목록이 먼저 왔다: 아직 날고 있어야 할 시간이면 이어서 날린다.
        if (state.phase === "ground" && nowMs - state.phaseAt < 100) {
          Object.assign(state, { phase: "air", phaseAt: nowMs, from: event.from, flight: dropFlightSeconds(event.from.y, state.y), hoverPhase: 0 });
        }
        return;
      }
      this.pendingSpawns.set(event.dropId, { from: event.from, to: event.to, at: nowMs });
      return;
    }
    if (state) this.finish(state, event.phase, event.by, nowMs);
    else this.pendingPicks.set(event.dropId, { by: event.by, at: nowMs, phase: event.phase });
  }

  clear(): void {
    this.drops.clear();
    this.pendingSpawns.clear();
    this.pendingPicks.clear();
  }

  draw(ctx: ActorDrawContext, z: number, positionOf: (ref: ActorRef) => Point | undefined): void {
    const now = ctx.nowMs;
    for (const [id, spawn] of this.pendingSpawns) if (now - spawn.at > PENDING_SPAWN_TTL_MS) this.pendingSpawns.delete(id);
    for (const [id, pick] of this.pendingPicks) if (now - pick.at > PENDING_SPAWN_TTL_MS) this.pendingPicks.delete(id);
    for (const state of this.drops.values()) {
      if (state.missingAt !== undefined && now - state.missingAt > MISSING_GRACE_MS) {
        this.drops.delete(state.id);
        continue;
      }
      const frame = state.isMesos ? this.icons.meso(mesoTier(state.quantity)) : this.icons.item(state.itemId);
      let bottom: Point = { x: state.x, y: state.y };
      let alpha = 1;
      let scale = 1;
      if (state.phase === "air") {
        const u = (now - state.phaseAt) / (state.flight * 1000);
        if (u >= 1) {
          state.phase = "ground";
          state.phaseAt = state.phaseAt + state.flight * 1000;
        } else {
          bottom = dropFlightPoint(state.from!, { x: state.x, y: state.y }, state.flight, Math.max(0, u));
        }
      }
      if (state.phase === "ground") {
        const hover = hoverOffset(state, now);
        bottom = { x: state.x, y: state.y - hover };
      } else if (state.phase === "picked") {
        const u = clamp01((now - state.phaseAt) / DROP_PICKUP_MS);
        if (u >= 1) { this.drops.delete(state.id); continue; }
        const from = state.pickFrom!;
        const picker = state.pickBy ? positionOf(state.pickBy) : undefined;
        const target = picker ? { x: picker.x, y: picker.y - 24 } : { x: from.x, y: from.y - 24 };
        const e = u * u;
        bottom = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e };
        alpha = 1 - u * 0.8;
        scale = 1 - 0.5 * u;
      } else if (state.phase === "expired") {
        const u = clamp01((now - state.phaseAt) / EXPIRE_MS);
        if (u >= 1) { this.drops.delete(state.id); continue; }
        bottom = state.pickFrom ?? bottom;
        alpha = 1 - u;
      }
      if (frame) pushSprite(ctx, frame, bottom.x, bottom.y - ICON_HALF * scale, z, { alpha, scaleX: scale, scaleY: scale });
    }
  }

  private finish(state: DropState, phase: "pickedUp" | "expired", by: ActorRef | undefined, nowMs: number): void {
    if (state.phase === "picked" || state.phase === "expired") return;
    if (state.phase === "air") {
      // 날던 중이면 지금 비행 위치에서 시작한다.
      const u = Math.min(1, Math.max(0, (nowMs - state.phaseAt) / (state.flight * 1000)));
      state.pickFrom = dropFlightPoint(state.from!, { x: state.x, y: state.y }, state.flight, u);
    } else {
      const hover = hoverOffset(state, nowMs);
      state.pickFrom = { x: state.x, y: state.y - hover };
    }
    state.pickBy = by;
    state.phase = phase === "pickedUp" ? "picked" : "expired";
    state.phaseAt = nowMs;
    state.missingAt = undefined;
  }
}

/** 바닥에서 떠오른 높이(0~2×진폭 px, 주기 1.6초). 착지 순간(t=0, 위상 0)은 0이라 튀지 않는다. */
function hoverOffset(state: DropState, nowMs: number): number {
  const t = (nowMs - state.phaseAt) / DROP_HOVER_PERIOD_MS + state.hoverPhase;
  return DROP_HOVER_AMPLITUDE * (1 - Math.cos(2 * Math.PI * t));
}
