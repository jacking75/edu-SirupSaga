// 방(미니게임)·커뮤니티(메신저·명성) store 공통(CL20). 기존 개발 도구 RoomController·CommunityController의 상태 규칙을 DOM 없이 옮겼다.
// - 맵 바인딩(baseline·세션 세대·owner·월드·채널·맵·인스턴스)이 맞고 revision이 줄지 않는 Full만 받는다.
// - 입장 중에는 5초마다 읽기 전용 Full 조회(빈 의도, readOnly + requestFull)를 보낸다.
// - 작업은 한 번에 하나(PendingIntent, 새로고침을 넘어 보존). 수락은 같은 OperationId가 Full lastOperationId에 반영된 뒤에 끝난다.
//   Full을 처음 받으면(복구) 남은 작업의 결과를 읽기 전용으로 묻는다. NotFound면 사용자가 재전송·취소를 고른다.
import type { MapBaseline } from "../../../features/world/projection";
import type { CommandBinding } from "../GameState";
import { PendingIntent } from "../PendingOperation";
import { StoreBase } from "../Store";

export type P14Sender<I> = (binding: CommandBinding, intent: I, readOnly: boolean, requestFull: boolean) => void;

export interface P14FullBase {
  worldId: number; channelId: number; mapId: number; instanceId: string; characterId: string;
  baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint; revision: bigint; lastOperationId: string;
}
export interface P14ResultBase { operationId: string; accepted: boolean; code: string | null; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }

export interface P14State<F, I, R> {
  full: F | undefined;
  pending: I | undefined;
  pendingState: "waiting" | "notFound" | "settled";
  lastResult: R | undefined;
  ready: boolean;
}

export abstract class P14Store<F extends P14FullBase, I extends { operationId: string | null }, R extends P14ResultBase> extends StoreBase<P14State<F, I, R>> {
  protected readonly pendingIntent: PendingIntent<I>;
  private baseline: MapBaseline | undefined;
  private character = "";
  private generation = 0n;
  private recovered = false;
  private readonly stopPolling: () => void;

  constructor(kind: string, protected readonly emptyIntent: () => I, longs: string[], private readonly send: P14Sender<I>, every: (ms: number, fn: () => void) => () => void, intervalMs = 5000) {
    super({ full: undefined, pending: undefined, pendingState: "settled", lastResult: undefined, ready: false });
    this.pendingIntent = new PendingIntent(kind, emptyIntent, longs);
    this.stopPolling = every(intervalMs, () => { const key = this.binding(); if (key) this.send(key, this.emptyIntent(), true, true); });
  }

  get characterId(): string { return this.character; }

  session(generation: bigint, characterId: string): void {
    this.generation = generation; this.character = characterId; this.pendingIntent.session(characterId); this.baseline = undefined; this.recovered = false;
    this.refresh({ full: undefined, lastResult: undefined, ready: false });
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : baseline;
    if (next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch) return;
    this.baseline = next; this.recovered = false;
    this.refresh({ full: undefined, ready: false });
    // 맵에 들어오면 바로 한 번 묻는다(5초 기다리지 않음)
    const key = this.binding();
    if (key) this.send(key, this.emptyIntent(), true, true);
  }

  clear(): void { this.baseline = undefined; this.recovered = false; this.refresh({ full: undefined, lastResult: undefined, ready: false }); }
  dispose(): void { this.stopPolling(); }

  full(value: F): void {
    const b = this.baseline;
    if (!this.matches(value) || value.characterId !== this.character || value.worldId !== b?.worldId || value.channelId !== b?.channelId || value.mapId !== b?.mapId || value.instanceId !== b?.instanceId) return;
    if (this.state.full && value.revision < this.state.full.revision) return;
    this.pendingIntent.full(value.lastOperationId);
    this.refresh({ full: value, ready: true });
    if (!this.recovered) { this.recovered = true; this.query(); }
  }

  result(value: R): void {
    if (!this.matches(value) || this.pendingIntent.intent?.operationId !== value.operationId) return;
    const action = (this.pendingIntent.intent as { action?: number }).action;
    this.pendingIntent.result(value.operationId, value.code, value.accepted);
    this.refresh({ lastResult: value });
    this.notify({ key: value.accepted ? "committed" : value.code === "NotFound" ? "notFound" : "rejected", code: value.code ?? "", accepted: value.accepted, value: action });
  }

  /** 의도를 보낸다. 보낼 수 없으면(입장 전·Full 없음·대기 중) false */
  protected sendIntent(fields: Partial<I>): boolean {
    const key = this.binding();
    if (!key || !this.state.full || this.pendingIntent.intent) return false;
    const intent = Object.assign(this.emptyIntent(), { operationId: crypto.randomUUID() }, fields) as I;
    this.pendingIntent.begin(intent);
    this.send(key, intent, false, false);
    this.refresh({});
    return true;
  }

  /** 남은 작업의 결과를 읽기 전용으로 묻는다 */
  query(): void { const key = this.binding(), intent = this.pendingIntent.intent; if (key && intent) this.send(key, intent, true, false); }
  /** NotFound 작업을 같은 의도로 다시 보낸다 */
  retry(): void { const key = this.binding(), intent = this.pendingIntent.intent; if (key && intent && this.pendingIntent.state === "notFound") { this.pendingIntent.begin(intent); this.send(key, intent, false, false); this.refresh({}); } }
  /** NotFound 작업을 버린다 */
  cancel(): void { if (this.pendingIntent.state === "notFound") { this.pendingIntent.finish(); this.refresh({}); } }

  protected binding(): CommandBinding | undefined {
    const b = this.baseline;
    return b && this.generation > 0n ? { mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch } : undefined;
  }

  private matches(value: { baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }): boolean {
    const b = this.binding();
    return Boolean(b) && value.baselineId === b!.baselineId && value.sessionGeneration === b!.sessionGeneration && value.ownerEpoch === b!.ownerEpoch;
  }

  private refresh(value: Partial<P14State<F, I, R>>): void {
    this.publish({ ...this.state, ...value, pending: this.pendingIntent.intent, pendingState: this.pendingIntent.state });
  }
}
