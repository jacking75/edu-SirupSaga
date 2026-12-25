// 채널·서버 인계 store(CL23). 기존 개발 도구 `features/transfer/controller.ts`의 규칙을 DOM 없이 옮겼다.
// - 분산 실행(AuthResult active_distributed)에서만 쓴다. 채널 변경·다른 노드 포탈은 TransferUse를 보내고, 서버가 먼저 시작하는
//   서버 이동(TransferResult Pending + code ServerWarp: 택시·부활·이벤트 이동)은 같은 흐름으로 받는다.
// - 상태: Pending(목적지 준비) → OwnerTransferred(새 소유권 확정, 세션 rebind) → Activated(목적지 활성화) → 새 baseline·자산 store
//   준비(settle)에서 끝난다. 끝나기 전에는 조작을 멈추고(freeze) 로딩 장면을 보인다. 30초 안에 끝나지 않으면 연결을 정리한다(reconnect).
// - Rejected·Cancelled(소유권 확정 전 실패)면 현재 맵에 남고 원인 코드를 알린다. 확정된 인계가 취소되면 계약 위반이다.
// - 다른 채널로 자동 입장하지 않는다. 목적 채널은 사용자가 고른 것만 쓴다.
import type { ChannelView } from "../../../generated/api";
import { TransferUse } from "../../../generated/protocol/TransferUse";
import type { TransferResult } from "../../../generated/protocol/TransferResult";
import type { MapBaseline } from "../../../features/world/projection";
import { StoreBase } from "../Store";

const EMPTY = "00000000-0000-0000-0000-000000000000";
export const TRANSFER_TIMEOUT_MS = 30_000;

export type TransferKind = "channel" | "portal" | "serverWarp";
export interface TransferState {
  /** idle: 인계 없음 · pending: 목적지 준비 · owner: 새 소유권 확정 · activated: 목적지 활성화, 새 맵을 기다림 */
  phase: "idle" | "pending" | "owner" | "activated";
  kind: TransferKind | undefined;
  targetChannelId: number | undefined;
  /** 분산 실행이라 인계를 쓸 수 있다 */
  enabled: boolean;
  channels: ChannelView[];
  lastResult: TransferResult | undefined;
}

export interface TransferHooks {
  /** 인계를 시작해도 되는지(연결·포탈 대기·자산 작업 잠금) */
  available(): boolean;
  send(intent: TransferUse): void;
  /** 조작을 멈춘다(SessionMachine Transferring·transfer 일시정지) */
  freeze(): void;
  /** 새 소유권으로 세션을 다시 묶는다(store 새 세션·새 world projection) */
  rebind(result: TransferResult): void;
  /** 인계가 끝났다(조작 재개) */
  resume(): void;
  /** 확인이 지연돼 연결을 정리한다 */
  reconnect(): void;
}

export class TransferStore extends StoreBase<TransferState> {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private intent: TransferUse | undefined;
  private committed: TransferResult | undefined;
  private activated = false;
  private installed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly hooks: TransferHooks) {
    super({ phase: "idle", kind: undefined, targetChannelId: undefined, enabled: false, channels: [], lastResult: undefined });
  }

  get busy(): boolean { return Boolean(this.intent); }

  session(generation: bigint, enabled: boolean): void { this.clear(); this.generation = generation; this.publish({ ...this.state, enabled }); }
  configure(channels: ChannelView[]): void { this.publish({ ...this.state, channels }); }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    this.baseline = baseline;
    this.installed = Boolean(baseline) && !loading;
  }

  /** 채널을 바꿀 수 있는지(분산·입장·인스턴스 밖·대기 없음) */
  canChangeChannel(): boolean {
    const key = this.baseline;
    return Boolean(this.state.enabled && key && !this.busy && this.installed && key.instanceId === EMPTY && this.hooks.available());
  }

  /** 고른 채널로 옮긴다. 보냈으면 true */
  changeChannel(channelId: number): boolean {
    const key = this.baseline;
    if (!key || !this.canChangeChannel() || channelId === key.channelId) return false;
    const channel = this.state.channels.find(value => value.channelId === channelId);
    if (!channel || channel.state !== "open" || channel.active + channel.pending >= channel.capacity) return false;
    return this.begin("channel", channelId, key.mapId, "");
  }

  /** 다른 노드로 이어지는 포탈(분산 실행의 모든 포탈, GameState.usePortal). 보냈으면 true */
  portal(targetMapId: number, portalId: string): boolean {
    const key = this.baseline;
    return Boolean(key && this.begin("portal", key.channelId, targetMapId, portalId));
  }

  result(value: TransferResult): void {
    if (!this.intent && value.state === "Pending" && value.code === "ServerWarp") {
      const key = this.baseline;
      if (!key || !this.state.enabled || value.channelId !== key.channelId || value.worldId !== key.worldId || value.ownerEpoch !== key.ownerEpoch || value.sessionGeneration !== this.generation) throw new Error("서버 이동의 현재 채널 또는 소유권이 다르다.");
      this.intent = Object.assign(new TransferUse(), { transferId: value.transferId, targetChannelId: value.channelId, targetMapId: value.mapId, portalId: "", mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.generation });
      this.committed = undefined; this.activated = false; this.installed = false;
      this.hooks.freeze();
      this.arm();
      this.publish({ ...this.state, phase: "pending", kind: "serverWarp", targetChannelId: value.channelId });
    }
    if (!this.intent || value.transferId !== this.intent.transferId || value.sessionGeneration !== this.generation) return;
    this.publish({ ...this.state, lastResult: value });
    if (value.state === "Pending") return;
    if (value.accepted && (value.state === "OwnerTransferred" || value.state === "Activated")) {
      if (value.channelId !== this.intent.targetChannelId || value.ownerEpoch <= this.intent.ownerEpoch) throw new Error("인계 결과의 목적 채널 또는 소유권이 다르다.");
      if (!this.committed) { this.committed = value; this.hooks.rebind(value); } else if (value.ownerEpoch !== this.committed.ownerEpoch || value.routeEpoch !== this.committed.routeEpoch) throw new Error("인계 활성화의 소유권이 다르다.");
      this.activated ||= value.state === "Activated";
      this.publish({ ...this.state, phase: this.activated ? "activated" : "owner" });
      return;
    }
    if (value.state === "Resolved" && value.accepted && !this.committed) {
      this.installed = Boolean(this.baseline);
      this.finish();
      return;
    }
    if (value.state === "Rejected" || value.state === "Cancelled") {
      if (this.committed) throw new Error("확정된 소유권 인계가 취소됐다.");
      this.installed = Boolean(this.baseline);
      this.finish();
      this.notify({ key: "rejected", code: value.code ?? "transfer_rejected" });
    }
  }

  /** 새 baseline·자산 store가 준비됐는지 확인한다(World·인벤토리·전투·능력 변경 때 부른다). */
  settle(assetsReady: boolean): void {
    const key = this.baseline, committed = this.committed;
    if (!this.intent || !committed || !this.activated || !this.installed || !assetsReady || key?.ownerEpoch !== committed.ownerEpoch || key.channelId !== committed.channelId || key.mapId !== committed.mapId || key.instanceId !== committed.instanceId) return;
    const kind = this.state.kind;
    this.finish();
    this.notify({ key: "settled", code: kind, value: key.channelId });
  }

  clear(): void {
    this.disarm();
    this.intent = undefined; this.committed = undefined; this.activated = false; this.installed = false; this.baseline = undefined;
    this.publish({ ...this.state, phase: "idle", kind: undefined, targetChannelId: undefined, enabled: false });
  }

  private begin(kind: TransferKind, channel: number, map: number, portal: string): boolean {
    const key = this.baseline;
    if (!key || !this.state.enabled || this.busy || !this.installed || !this.hooks.available()) return false;
    this.intent = Object.assign(new TransferUse(), { transferId: crypto.randomUUID(), targetChannelId: channel, targetMapId: map, portalId: portal, mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.generation });
    this.committed = undefined; this.activated = false; this.installed = false;
    this.hooks.freeze();
    this.publish({ ...this.state, phase: "pending", kind, targetChannelId: channel });
    this.hooks.send(this.intent);
    this.arm();
    return true;
  }

  private finish(): void {
    this.disarm();
    this.intent = undefined; this.committed = undefined; this.activated = false;
    this.publish({ ...this.state, phase: "idle", kind: undefined, targetChannelId: undefined });
    this.hooks.resume();
  }

  private arm(): void {
    this.disarm();
    this.timer = setTimeout(() => { this.timer = undefined; if (this.intent) { this.notify({ key: "timeout" }); this.hooks.reconnect(); } }, TRANSFER_TIMEOUT_MS);
  }
  private disarm(): void { if (this.timer) clearTimeout(this.timer); this.timer = undefined; }
}
