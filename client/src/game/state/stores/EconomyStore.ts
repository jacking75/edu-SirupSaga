// 교환·개인상점·반환함·길드 상태(CL19 길드, CL20 교환·상점·반환함). 기존 개발 도구 EconomyController(features/economy/controller.ts)의
// 규칙을 DOM 없이 옮겼다.
// - 맵 바인딩(baseline·세션 세대·owner·월드·채널·맵·인스턴스)이 맞는 Full·Result만 받는다. Full은 snapshotId별 분할 조립이며 3초 안에 다 오지 않으면 버리고 다시 묻는다.
// - 입장 중에는 2초마다 Full을 묻는다(요청은 Full 조회라 읽기 전용이다).
// - 작업은 한 번에 하나다. 결과 status가 Pending이면 유지하고, Full을 처음 받으면(복구) 같은 의도를 다시 보낸다(같은 OperationId).
// - 자산은 서버 확정 결과(Full·InventoryFull)로만 바뀐다. 이 store는 화면에 보일 확정 상태와 대기 작업만 가진다.
import { EconomyFull } from "../../../generated/protocol/EconomyFull";
import { EconomyInputIntent } from "../../../generated/protocol/EconomyInputIntent";
import type { EconomyResult } from "../../../generated/protocol/EconomyResult";
import type { MapBaseline } from "../../../features/world/projection";
import type { CommandBinding } from "../GameState";
import { StoreBase } from "../Store";

export const EMPTY_GUID = "00000000-0000-0000-0000-000000000000";
const FULL_INTERVAL_MS = 2000;
const ASSEMBLY_TIMEOUT_MS = 3000;

/** EconomyInputIntent.action(서버 EconomyRules와 같은 번호, 기존 개발 도구 기준) */
export enum EconomyAction {
  TradeInvite = 0, TradeAccept = 1, TradeOfferItem = 2, TradeOfferMesos = 3, TradeLock = 4, TradeConfirm = 5, TradeCancel = 6,
  ShopList = 7, ShopBuy = 8, ShopCancel = 9, ClaimReturn = 10,
  GuildCreate = 11, GuildInvite = 12, GuildAccept = 13, GuildDecline = 14, GuildLeave = 15, GuildKick = 16, GuildRole = 17,
  GuildNotice = 18, GuildEmblem = 19, GuildDisband = 20, GuildTitles = 21
}

export interface EconomySender {
  use(binding: CommandBinding, intent: EconomyInputIntent): void;
  request(binding: CommandBinding): void;
}

export interface EconomyFields {
  groupId?: string; targetCharacterId?: string; targetName?: string; itemInstanceId?: string; quantity?: number; mesos?: bigint;
  invitationId?: string; role?: number; text?: string; emblemBackground?: number; emblemSymbol?: number; emblemColor?: number;
}

export interface EconomyState {
  full: EconomyFull | undefined;
  pending: EconomyInputIntent | undefined;
  lastResult: { operationId: string; action: number; accepted: boolean; code: string; status: string } | undefined;
  ready: boolean;
}

export class EconomyStore extends StoreBase<EconomyState> {
  private character = "";
  private generation = 0n;
  private baseline: MapBaseline | undefined;
  private assembly: { id: string; chunks: Map<number, EconomyFull>; started: number } | undefined;
  private nextFull = 0;
  private readonly stopPolling: () => void;

  constructor(private readonly send: EconomySender, every: (ms: number, fn: () => void) => () => void, private readonly now: () => number = () => performance.now()) {
    super({ full: undefined, pending: undefined, lastResult: undefined, ready: false });
    this.stopPolling = every(500, () => {
      const key = this.binding();
      if (!key) return;
      if (this.assembly && this.now() - this.assembly.started > ASSEMBLY_TIMEOUT_MS) { this.assembly = undefined; this.nextFull = 0; }
      if (this.now() >= this.nextFull) { this.nextFull = this.now() + FULL_INTERVAL_MS; this.send.request(key); }
    });
  }

  get characterId(): string { return this.character; }

  session(generation: bigint, characterId: string): void {
    if (characterId !== this.character) this.patch({ pending: undefined, lastResult: undefined });
    this.generation = generation; this.character = characterId; this.baseline = undefined; this.assembly = undefined; this.nextFull = 0;
    this.patch({ full: undefined, ready: false });
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : baseline;
    if (next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch) return;
    this.baseline = next; this.assembly = undefined; this.nextFull = 0;
    this.patch({ full: undefined, ready: false });
  }

  clear(): void { this.baseline = undefined; this.assembly = undefined; this.patch({ full: undefined, ready: false }); }
  dispose(): void { this.stopPolling(); }

  full(value: EconomyFull): void {
    const b = this.baseline;
    if (!this.matches(value) || value.characterId !== this.character || value.worldId !== b?.worldId || value.channelId !== b?.channelId || value.mapId !== b?.mapId || value.instanceId !== b?.instanceId) return;
    if (this.state.full && value.revision < this.state.full.revision) return;
    if (!value.trades || !value.listings || !value.returns || !value.balanceReturns || !value.players || !value.invitations || value.chunkIndex >= value.chunkCount) throw new Error("경제 상태 계약이 잘못되었다.");
    if (this.assembly?.id !== value.snapshotId) this.assembly = { id: value.snapshotId, chunks: new Map(), started: this.now() };
    const assembly = this.assembly;
    assembly.chunks.set(value.chunkIndex, value);
    if (assembly.chunks.size !== value.chunkCount) return;
    const chunks = Array.from({ length: value.chunkCount }, (_, i) => assembly.chunks.get(i));
    if (chunks.some(c => !c || c.revision !== value.revision || c.chunkCount !== value.chunkCount || c.totalTrades !== value.totalTrades || c.totalListings !== value.totalListings || c.totalReturns !== value.totalReturns)) throw new Error("경제 상태 조각이 일치하지 않는다.");
    const full = Object.assign(new EconomyFull(), chunks[0]);
    full.trades = chunks.flatMap(c => c!.trades!); full.listings = chunks.flatMap(c => c!.listings!); full.returns = chunks.flatMap(c => c!.returns!);
    full.balanceReturns = chunks.flatMap(c => c!.balanceReturns!); full.players = chunks.flatMap(c => c!.players!); full.invitations = chunks.flatMap(c => c!.invitations!);
    if (full.trades.length !== full.totalTrades || full.listings.length !== full.totalListings || full.returns.length !== full.totalReturns
      || [...full.trades, ...full.listings, ...full.returns, ...full.balanceReturns, ...full.players, ...full.invitations].some(c => !c)) throw new Error("경제 상태 수량이 일치하지 않는다.");
    const recovered = !this.state.full;
    this.assembly = undefined;
    this.patch({ full, ready: true });
    if (recovered) this.retry();
  }

  result(value: EconomyResult): void {
    const intent = this.state.pending;
    if (!this.matches(value) || !intent || value.operationId !== intent.operationId) return;
    const status = value.status ?? "";
    this.nextFull = 0;
    this.patch({ pending: status === "Pending" ? intent : undefined, lastResult: { operationId: value.operationId, action: intent.action, accepted: value.accepted, code: value.code ?? "", status } });
    this.notify({ key: value.accepted ? "committed" : "rejected", code: value.code ?? "", accepted: value.accepted, value: intent.action });
  }

  /** 작업을 보낸다. 보낼 수 없으면(입장 전·Full 없음·대기 중) false */
  submit(action: EconomyAction, fields: EconomyFields = {}): boolean {
    const key = this.binding(), full = this.state.full;
    if (!key || !full || this.state.pending) return false;
    const intent = Object.assign(new EconomyInputIntent(), {
      operationId: crypto.randomUUID(), action, groupId: fields.groupId ?? EMPTY_GUID, targetCharacterId: fields.targetCharacterId ?? EMPTY_GUID,
      targetName: fields.targetName ?? "", itemInstanceId: fields.itemInstanceId ?? EMPTY_GUID, quantity: fields.quantity ?? 0, mesos: fields.mesos ?? 0n,
      invitationId: fields.invitationId ?? EMPTY_GUID, role: fields.role ?? 0, text: fields.text ?? "",
      emblemBackground: fields.emblemBackground ?? 0, emblemSymbol: fields.emblemSymbol ?? 0, emblemColor: fields.emblemColor ?? 0, expectedRevision: full.revision
    });
    this.patch({ pending: intent });
    this.send.use(key, intent);
    return true;
  }

  /** 이름 조회(같은 맵·길드·교환 상대의 players 목록) */
  nameOf(characterId: string): string | undefined {
    return this.state.full?.players?.find(p => p?.characterId === characterId)?.name ?? undefined;
  }

  private retry(): void {
    const key = this.binding(), intent = this.state.pending;
    if (key && intent) this.send.use(key, intent);
  }

  private binding(): CommandBinding | undefined {
    const b = this.baseline;
    return b && this.generation > 0n ? { mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch } : undefined;
  }

  private matches(value: { baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }): boolean {
    const b = this.binding();
    return Boolean(b) && value.baselineId === b!.baselineId && value.sessionGeneration === b!.sessionGeneration && value.ownerEpoch === b!.ownerEpoch;
  }

  private patch(value: Partial<EconomyState>): void { this.publish({ ...this.state, ...value }); }
}
