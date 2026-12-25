import { PHYSICS_VERSION, stepTick, type PhysicsInput, type PhysicsState, type PhysicsWorld } from "./physics";
import type { MapKey } from "./projection";

export interface MovementAck extends MapKey {
  sessionGeneration: bigint; serverTick: bigint; lastAcceptedInput: bigint;
  physicsVersion: string; contentHash: string; state: PhysicsState;
  speedPercent?: number; jumpPercent?: number; skillRevision?: bigint; effectRevision?: bigint;
  inputOrigin?: { clientTick: bigint; serverTick: bigint } | null;
}
export interface InputFrame extends PhysicsInput { inputSequence: bigint; clientTick: bigint }

// 서버 full state를 시작점으로 아직 확정되지 않은 입력만 재실행한다.
export class MovementPrediction {
  state: PhysicsState | undefined;
  acceptedInput = 0n;
  serverTick = -1n;
  private readonly pending: InputFrame[] = [];
  constructor(readonly key: MapKey, readonly sessionGeneration: bigint, readonly contentHash: string, private readonly world: PhysicsWorld) {}

  push(frame: InputFrame): void {
    if (!this.state) return;
    if (this.pending.length >= 128) throw new Error("이동 확인이 오래 지연됐다. 전체 상태를 다시 받아야 한다.");
    this.pending.push({ ...frame });
    this.state = stepTick(this.world, this.state, frame);
  }

  acknowledge(value: MovementAck, sentSequence: bigint, footholds?: PhysicsWorld["footholds"]): boolean {
    const key = this.key;
    if (value.worldId !== key.worldId || value.channelId !== key.channelId || value.mapId !== key.mapId || value.instanceId !== key.instanceId || value.baselineId !== key.baselineId || value.ownerEpoch !== key.ownerEpoch || value.sessionGeneration !== this.sessionGeneration) return false;
    if (value.physicsVersion !== PHYSICS_VERSION || value.contentHash !== this.contentHash) throw new Error("물리·콘텐츠 version이 다르다.");
    if (value.serverTick <= this.serverTick || value.lastAcceptedInput < this.acceptedInput) return false;
    if (value.lastAcceptedInput > sentSequence) throw new Error("보내지 않은 이동 입력을 서버가 확인했다.");
    const speed = value.speedPercent ?? 100, jump = value.jumpPercent ?? 100;
    if (!Number.isInteger(speed) || speed < 1 || speed > 140 || !Number.isInteger(jump) || jump < 1 || jump > 123) throw new Error("서버 이동 보정값이 범위를 벗어났다.");
    if (footholds) this.world.footholds = footholds;
    this.world.speedPercent = speed; this.world.jumpPercent = jump;
    this.serverTick = value.serverTick;
    this.acceptedInput = value.lastAcceptedInput;
    while (this.pending.length && this.pending[0].inputSequence <= value.lastAcceptedInput) this.pending.shift();
    let state = { ...value.state };
    for (const input of this.pending) state = stepTick(this.world, state, input);
    this.state = state;
    return true;
  }

  discardPending(): void { this.pending.length = 0; }
  get pendingCount(): number { return this.pending.length; }
  get modifiers(): { speedPercent: number; jumpPercent: number } { return { speedPercent: this.world.speedPercent ?? 100, jumpPercent: this.world.jumpPercent ?? 100 }; }
}
