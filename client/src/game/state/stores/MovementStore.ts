import type { SyrupView } from "../../../generated/protocol/SyrupView";
import { syrupFootholds } from "../syrup/route";
import type { ContentPreview } from "../../../content";
import { fromFixed, TICK_MS, worldFromMap, type PhysicsInput, type PhysicsState } from "../../../features/world/physics";
import { MovementPrediction, type InputFrame, type MovementAck } from "../../../features/world/prediction";
import type { ActorProjection, MapBaseline } from "../../../features/world/projection";

export interface BoundInput extends InputFrame { mapId: number; baselineId: bigint; ownerEpoch: bigint; sessionGeneration: bigint }
export interface MovementPose { x: number; y: number; action: string; direction: number }

/** 키 입력 원천이다. 개발 도구는 DOM 포커스 영역, 정식 클라이언트는 InputMapper(CL11)가 제공한다. */
export interface InputSource {
  focused(): boolean;
  hidden(): boolean;
  read(): { left: boolean; right: boolean; up: boolean; down: boolean; jump: boolean };
  /** 눌림 상태를 모두 해제한다. */
  clear(): void;
}

export interface MovementDebug {
  state: PhysicsState | undefined; authoritativeState: PhysicsState | undefined; inputSequence: bigint; clientTick: bigint;
  clock: { tick: bigint; receivedAt: number; offset: bigint } | undefined; inputOrigin: { clientTick: bigint; serverTick: bigint } | undefined;
  acceptedInput: bigint | undefined; serverTick: bigint | undefined; pendingCount: number | undefined; mapId: number | undefined; baselineId: bigint | undefined;
  blocked: boolean; loading: boolean; paused: boolean; recovering: boolean; waitingAbility: boolean;
  skillRevision: bigint | undefined; effectRevision: bigint | undefined; modifiers: { speedPercent: number; jumpPercent: number } | undefined;
  dead: boolean; releaseReason: string; releaseCount: number;
}

export interface MovementHooks {
  send(input: BoundInput): void;
  recover(): void;
  /** 포즈가 사라졌다(clear). 그리기는 frame()이 돌려준 포즈로 한다. */
  cleared(): void;
  debug(value: MovementDebug | undefined): void;
}

const neutral = (): PhysicsInput => ({ horizontal: 0, vertical: 0, jump: false, dropThrough: false });

/**
 * 50ms 입력 tick·sequence·서버 시계 오프셋·예측 재실행·능력 revision 보류를 담당한다. DOM을 다루지 않는다.
 * 기존 world/movement.ts의 규칙을 그대로 옮겼다.
 */
export class MovementStore {
  private generation = 0n;
  private sequence = 0n;
  private lastClientTick = -1n;
  private startedAt = performance.now();
  private baseline: MapBaseline | undefined;
  private prediction: MovementPrediction | undefined;
  private authoritativeState: PhysicsState | undefined;
  private loading = true;
  private paused = false;
  private recovering = false;
  private waitingAbility = false;
  private abilityGate = false;
  private abilityVersion: { skill: bigint; effect: bigint } | undefined;
  private pendingAbilityAck: MovementAck | undefined;
  private ackBaselineId = 0n;
  private jumpIntent: { drop: boolean; sentSequence?: bigint } | undefined;
  private releaseReason = "initial";
  private releaseCount = 0;
  private lastPose: { x: number; y: number } | undefined;
  private correction = { x: 0, y: 0, at: 0 };
  private serverClock: { tick: bigint; receivedAt: number; offset: bigint } | undefined;
  private dead = false;
  private inputOrigin: { clientTick: bigint; serverTick: bigint } | undefined;
  private rebaseInputSequence = false;
  private syrupView: SyrupView | undefined;
  private activeSyrupSlot = 0;

  constructor(private readonly content: () => ContentPreview | undefined, private readonly input: InputSource, private readonly hooks: MovementHooks) {}

  get blocked(): boolean { return this.loading || this.paused || this.recovering || this.waitingAbility; }

  session(generation: bigint): void {
    this.generation = generation; this.sequence = 0n; this.startedAt = performance.now(); this.lastClientTick = -1n;
    this.serverClock = undefined;
    this.clear();
  }

  project(baseline: MapBaseline | undefined, _actors: ActorProjection[], loading: boolean): void {
    if (!baseline) { this.clear(true); return; }
    if (!this.baseline || this.baseline.baselineId !== baseline.baselineId || this.baseline.ownerEpoch !== baseline.ownerEpoch || this.baseline.mapId !== baseline.mapId) {
      const previous = this.baseline;
      const preserveHeld = previous && previous.worldId === baseline.worldId && previous.channelId === baseline.channelId &&
        previous.mapId === baseline.mapId && previous.instanceId === baseline.instanceId && previous.ownerEpoch === baseline.ownerEpoch &&
        previous.contentHash === baseline.contentHash && !this.paused && !this.dead && this.input.focused() && !this.input.hidden();
      if (preserveHeld) this.jumpIntent = undefined;
      else this.release("baseline-change");
      const map = this.content()?.maps.find(value => value.mapId === baseline.mapId);
      if (!map) throw new Error("이동 맵 콘텐츠가 없다.");
      // 새 baseline은 이전 입력을 서버에서 거절한다. 첫 ACK의 수락 sequence부터 새 입력을 잇는다.
      this.serverClock = undefined; this.lastClientTick = -1n; this.inputOrigin = undefined; this.rebaseInputSequence = true;
      this.baseline = baseline;
      this.syrupView = undefined;
      this.activeSyrupSlot = 0;
      this.pendingAbilityAck = undefined; this.waitingAbility = false; this.ackBaselineId = 0n;
      this.recovering = false;
      this.prediction = new MovementPrediction(baseline, this.generation, baseline.contentHash, worldFromMap(map));
      this.authoritativeState = undefined;
      this.lastPose = undefined; this.correction = { x: 0, y: 0, at: 0 };
    }
    this.loading = loading;
    // 생사 판정은 같은 inventory revision에서 확정된 성장 상태가 setAlive로 전달한다.
  }

  setSyrupView(view: SyrupView): void { this.syrupView = view; }

  acknowledge(value: MovementAck): boolean {
    const key = this.baseline;
    if (!key || value.worldId !== key.worldId || value.channelId !== key.channelId || value.mapId !== key.mapId || value.instanceId !== key.instanceId || value.baselineId !== key.baselineId || value.ownerEpoch !== key.ownerEpoch || value.sessionGeneration !== this.generation || value.contentHash !== key.contentHash) return false;
    if (this.pendingAbilityAck && (value.serverTick < this.pendingAbilityAck.serverTick || (value.skillRevision ?? 0n) < (this.pendingAbilityAck.skillRevision ?? 0n) || (value.effectRevision ?? 0n) < (this.pendingAbilityAck.effectRevision ?? 0n))) return false;
    if (this.abilityGate && (!this.abilityVersion || value.skillRevision !== this.abilityVersion.skill || value.effectRevision !== this.abilityVersion.effect)) {
      if (this.abilityVersion && ((value.skillRevision ?? -1n) < this.abilityVersion.skill || (value.effectRevision ?? -1n) < this.abilityVersion.effect)) return false;
      if (!this.pendingAbilityAck || value.serverTick > this.pendingAbilityAck.serverTick) this.pendingAbilityAck = { ...value, state: { ...value.state } };
      this.waitingAbility = true;
      this.debug(this.prediction?.state);
      return false;
    }
    const origin = value.inputOrigin;
    if (origin && (origin.clientTick < 0n || origin.clientTick > 9_000_000_000_000n || origin.serverTick < 0n || origin.serverTick > value.serverTick)) throw new Error("서버 입력 원점이 유효하지 않다.");
    const previous = this.lastPose;
    // 발판을 닫거나 열었다면 같은 서버 tick의 상태에 보류 입력을 재실행하기 전에 반영한다.
    const syrup = this.syrupView;
    const nextSlot = syrup && syrup.serverTick <= value.serverTick ? syrup.activeSlotId : this.activeSyrupSlot;
    const map = nextSlot !== this.activeSyrupSlot ? this.content()?.maps.find(map => map.mapId === key.mapId) : undefined;
    const footholds = map && syrup ? syrupFootholds(map.footholds, syrup) : undefined;
    if (!this.prediction?.acknowledge(value, this.rebaseInputSequence ? value.lastAcceptedInput : this.sequence, footholds)) return false;
    this.activeSyrupSlot = nextSlot;
    if (this.rebaseInputSequence) { this.sequence = value.lastAcceptedInput; this.lastClientTick = -1n; this.rebaseInputSequence = false; }
    this.waitingAbility = false; this.pendingAbilityAck = undefined; this.ackBaselineId = value.baselineId;
    this.authoritativeState = { ...value.state };
    if (this.jumpIntent?.sentSequence !== undefined && value.lastAcceptedInput >= this.jumpIntent.sentSequence) this.jumpIntent = undefined;
    const now = performance.now();
    this.inputOrigin = origin ? { ...origin } : undefined;
    this.serverClock = { tick: value.serverTick, receivedAt: now, offset: origin ? origin.serverTick - origin.clientTick : this.serverClock?.offset ?? value.serverTick - BigInt(Math.floor((now - this.startedAt) / TICK_MS)) };
    const state = this.prediction.state!;
    const next = { x: fromFixed(state.x), y: fromFixed(state.y) };
    const distance = previous ? Math.hypot(previous.x - next.x, previous.y - next.y) : 0;
    this.correction = distance > 0 && distance < 24 && previous ? { x: previous.x - next.x, y: previous.y - next.y, at: performance.now() } : { x: 0, y: 0, at: 0 };
    this.debug(state);
    if (!this.recovering && this.sequence - value.lastAcceptedInput >= 64n) {
      // 128 간격의 서버 상한 전에 송신을 멈춘다. 현재 owner의 새 baseline/ACK로만 sequence를 다시 잇는다.
      this.recovering = true; this.release("input-ack-stall"); this.prediction.discardPending(); this.hooks.recover(); this.debug(state);
    }
    return true;
  }

  pause(): void { this.release("pause"); this.paused = true; this.prediction?.discardPending(); }
  resume(): void { this.paused = false; }
  setAlive(alive: boolean): void { if (!alive && !this.dead) { this.release("death"); this.prediction?.discardPending(); } this.dead = !alive; }
  get binding(): MapBaseline | undefined { return this.baseline; }
  get sessionGeneration(): bigint { return this.generation; }
  get acknowledgedBaselineId(): bigint { return this.ackBaselineId; }
  get predictedState(): PhysicsState | undefined { return this.prediction?.state; }
  requireAbilities(): void { this.abilityGate = true; }
  abilities(skill: bigint, effect: bigint): void {
    if (this.abilityVersion && (skill < this.abilityVersion.skill || effect < this.abilityVersion.effect)) return;
    this.abilityVersion = { skill, effect };
    const pending = this.pendingAbilityAck;
    if (pending?.skillRevision === skill && pending.effectRevision === effect) this.acknowledge(pending);
    else if (pending && ((pending.skillRevision ?? -1n) < skill || (pending.effectRevision ?? -1n) < effect)) { this.pendingAbilityAck = undefined; this.waitingAbility = false; }
  }
  get nearbyPortals() {
    const state = this.prediction?.state;
    if (this.blocked || this.dead || !state || !this.baseline) return [];
    return this.content()?.maps.find(map => map.mapId === this.baseline!.mapId)?.portals.filter(portal => portal.kind !== "spawn" && Math.abs(portal.x - fromFixed(state.x)) <= (portal.kind === "script" ? 100 : 48) && Math.abs(portal.y - fromFixed(state.y)) <= (portal.kind === "script" ? 100 : 72)) ?? [];
  }
  get nearbyPortal() { return this.nearbyPortals[0]; }
  clear(preservePause = false): void {
    this.input.clear(); this.jumpIntent = undefined; this.loading = true; this.recovering = false;
    this.waitingAbility = false; this.abilityVersion = undefined; this.pendingAbilityAck = undefined; this.ackBaselineId = 0n;
    if (!preservePause) this.paused = false;
    this.inputOrigin = undefined; this.rebaseInputSequence = false;
    this.syrupView = undefined; this.activeSyrupSlot = 0;
    this.dead = false; this.baseline = undefined; this.prediction = undefined; this.authoritativeState = undefined; this.lastPose = undefined;
    this.hooks.cleared(); this.hooks.debug(undefined);
  }

  /** 점프 키를 새로 눌렀다. 다음 tick 입력에 한 번 반영하고 서버가 받을 때까지 유지한다. */
  jump(drop: boolean): void { if (!this.blocked) this.jumpIntent = { drop }; }

  /** 눌림 상태를 모두 풀고 가능하면 중립 입력을 바로 보낸다. */
  release(reason: string): void { this.releaseReason = reason; this.releaseCount++; this.input.clear(); this.jumpIntent = undefined; if (!this.blocked && this.prediction?.state) this.tick(true); }

  /** 탭이 다시 보이면 이전 예측 입력을 버린다. */
  discardPending(): void { this.prediction?.discardPending(); }

  /** 50ms 입력 tick이다. 호출 주기는 개발 도구의 setInterval 또는 정식 클라이언트의 RenderLoop가 정한다. */
  tick(forceNeutral = false): void {
    if (this.blocked || this.dead || !this.prediction?.state || !this.baseline) return;
    const now = performance.now();
    // 입력 시계는 수신한 권위 tick만 따른다. 긴 렌더 지연을 미래 입력이나 누적 시뮬레이션 시간으로 만들지 않는다.
    const clientTick = this.serverClock ? this.serverClock.tick - this.serverClock.offset : BigInt(Math.floor((now - this.startedAt) / TICK_MS));
    if (clientTick <= this.lastClientTick) return;
    // 탭 복귀 후 경과 tick만 전진한다. 누적 입력을 한꺼번에 보내지 않는다.
    const skipped = this.lastClientTick >= 0n && clientTick - this.lastClientTick > 8n;
    if (skipped) this.prediction.discardPending();
    const frame: InputFrame = { ...(forceNeutral || skipped ? neutral() : this.readInput()), inputSequence: ++this.sequence, clientTick };
    if (forceNeutral || skipped) this.jumpIntent = undefined;
    else if (this.jumpIntent && this.jumpIntent.sentSequence === undefined) this.jumpIntent.sentSequence = frame.inputSequence;
    this.lastClientTick = clientTick;
    try {
      this.prediction.push(frame);
      this.hooks.send({ ...frame, mapId: this.baseline.mapId, baselineId: this.baseline.baselineId, ownerEpoch: this.baseline.ownerEpoch, sessionGeneration: this.generation });
      this.debug(this.prediction.state);
    } catch {
      this.input.clear(); this.jumpIntent = undefined;
      this.recovering = true; this.prediction.discardPending(); this.hooks.recover();
    }
  }

  /** 렌더 프레임마다 보정 혼합을 적용한 자기 캐릭터 포즈를 돌려준다. 그릴 수 없으면 undefined다. */
  frame(): MovementPose | undefined {
    const state = this.prediction?.state;
    if (!state || this.blocked) return undefined;
    const blend = Math.max(0, 1 - (performance.now() - this.correction.at) / 100);
    this.lastPose = { x: fromFixed(state.x) + this.correction.x * blend, y: fromFixed(state.y) + this.correction.y * blend };
    return { ...this.lastPose, action: state.action, direction: Math.sign(state.vx) };
  }

  private readInput(): PhysicsInput {
    if (!this.input.focused() || this.input.hidden()) return neutral();
    const keys = this.input.read();
    const jump = keys.jump, down = keys.down;
    return { horizontal: Number(keys.right) - Number(keys.left), vertical: Number(down) - Number(keys.up), jump: this.jumpIntent ? !this.jumpIntent.drop : jump && !down, dropThrough: this.jumpIntent ? this.jumpIntent.drop : jump && down };
  }

  private debug(state: PhysicsState | undefined): void {
    this.hooks.debug({ state: state ? { ...state } : undefined, authoritativeState: this.authoritativeState ? { ...this.authoritativeState } : undefined, inputSequence: this.sequence, clientTick: this.lastClientTick, clock: this.serverClock, inputOrigin: this.inputOrigin, acceptedInput: this.prediction?.acceptedInput, serverTick: this.prediction?.serverTick, pendingCount: this.prediction?.pendingCount, mapId: this.baseline?.mapId,
      baselineId: this.baseline?.baselineId, blocked: this.blocked, loading: this.loading, paused: this.paused, recovering: this.recovering, waitingAbility: this.waitingAbility, skillRevision: this.abilityVersion?.skill, effectRevision: this.abilityVersion?.effect, modifiers: this.prediction?.modifiers, dead: this.dead, releaseReason: this.releaseReason, releaseCount: this.releaseCount });
  }
}
