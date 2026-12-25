import type { ContentPreview } from "../../content";
import { TICK_MS } from "./physics";
import type { MovementAck } from "./prediction";
import type { ActorProjection, MapBaseline } from "./projection";
import { MovementStore, type BoundInput, type MovementDebug } from "../../game/state/stores/MovementStore";

export type { BoundInput };
const inputCodes = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyA", "KeyD", "KeyW", "KeyS", "Space"]);

// 개발 도구 이동 영역이다. 키·포커스 DOM 처리만 맡고, 예측·sequence·서버 시계 규칙은 MovementStore에 있다.
export class WorldMovement {
  readonly store: MovementStore;
  private readonly held = new Set<string>();
  private focused = false;

  constructor(private readonly host: HTMLElement, content: () => ContentPreview | undefined,
    send: (input: BoundInput) => void,
    private readonly render: (pose: { x: number; y: number; action: string; direction: number } | undefined) => void,
    recover: () => void) {
    const key = (...codes: string[]) => codes.some(code => this.held.has(code));
    this.store = new MovementStore(content, {
      focused: () => this.focused, hidden: () => document.hidden,
      read: () => ({ left: key("ArrowLeft", "KeyA"), right: key("ArrowRight", "KeyD"), up: key("ArrowUp", "KeyW"), down: key("ArrowDown", "KeyS"), jump: key("Space") }),
      clear: () => this.held.clear()
    }, { send, recover, cleared: () => render(undefined), debug: value => this.debug(value) });
    host.tabIndex = 0;
    host.setAttribute("aria-label", "게임 이동 영역: 방향키 또는 WASD, Space 점프, 아래와 Space 점프다운이다.");
    host.addEventListener("pointerdown", () => host.focus({ preventScroll: true }));
    host.addEventListener("focus", () => { this.focused = true; });
    host.addEventListener("blur", () => { this.focused = false; this.store.release("host-blur"); });
    host.addEventListener("keydown", event => {
      if (!inputCodes.has(event.code)) return;
      event.preventDefault(); this.held.add(event.code);
      if (event.code === "Space" && !event.repeat) this.store.jump(this.held.has("ArrowDown") || this.held.has("KeyS"));
    });
    host.addEventListener("keyup", event => { if (inputCodes.has(event.code)) { event.preventDefault(); this.held.delete(event.code); } });
    window.addEventListener("blur", () => this.store.release("window-blur"));
    document.addEventListener("visibilitychange", () => { this.store.release(document.hidden ? "visibility-hidden" : "visibility-visible"); if (!document.hidden) this.store.discardPending(); });
    setInterval(() => this.store.tick(), TICK_MS);
    const animate = () => { const pose = this.store.frame(); if (pose) this.render(pose); requestAnimationFrame(animate); };
    requestAnimationFrame(animate);
  }

  session(generation: bigint): void { this.store.session(generation); }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void { this.store.project(baseline, actors, loading); }
  acknowledge(value: MovementAck): boolean { return this.store.acknowledge(value); }
  pause(): void { this.store.pause(); }
  resume(): void { this.store.resume(); }
  setAlive(alive: boolean): void { this.store.setAlive(alive); }
  get binding(): MapBaseline | undefined { return this.store.binding; }
  get sessionGeneration(): bigint { return this.store.sessionGeneration; }
  get acknowledgedBaselineId(): bigint { return this.store.acknowledgedBaselineId; }
  requireAbilities(): void { this.store.requireAbilities(); }
  abilities(skill: bigint, effect: bigint): void { this.store.abilities(skill, effect); }
  get nearbyPortals() { return this.store.nearbyPortals; }
  get nearbyPortal() { return this.store.nearbyPortal; }
  clear(preservePause = false): void { this.store.clear(preservePause); }

  private debug(value: MovementDebug | undefined): void {
    if (!value) { Object.assign(window, { sirupSagaMovement: undefined }); return; }
    Object.assign(window, { sirupSagaMovement: { state: value.state, authoritativeState: value.authoritativeState, inputSequence: value.inputSequence, clientTick: value.clientTick, clock: value.clock, inputOrigin: value.inputOrigin, acceptedInput: value.acceptedInput, serverTick: value.serverTick, pendingCount: value.pendingCount, mapId: value.mapId,
      baselineId: value.baselineId, focused: this.focused, held: [...this.held], blocked: value.blocked, loading: value.loading, paused: value.paused, recovering: value.recovering, waitingAbility: value.waitingAbility, skillRevision: value.skillRevision, effectRevision: value.effectRevision, modifiers: value.modifiers, dead: value.dead, releaseReason: value.releaseReason, releaseCount: value.releaseCount } });
  }
}
