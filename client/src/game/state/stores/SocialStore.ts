// 채팅·친구·파티 상태(CL15). 기존 개발 도구 SocialController(features/social/controller.ts)의 규칙을 DOM 없이 옮겼다.
// - 맵 바인딩(baseline·세션 세대·owner)이 맞는 SocialFull·Result·Chat만 받는다. Full은 분할 조립(SocialFullProjection)이다.
// - 입장 중에는 2초마다 Full을 다시 묻는다(세션 수명에 묶인 every). 요청은 한 번에 하나다(pending).
// - 채팅은 eventId 4096개로 중복을 거르고, 받은 채팅은 중복이어도 ACK한다(서버 재전송 중단). 화면 로그는 최근 CHAT_LOG_LIMIT줄이다.
// - 결과 code가 Pending·social_unavailable·social_io_busy면 같은 요청을 유지한다(Full 수신 후 재전송).
import { SocialFull } from "../../../generated/protocol/SocialFull";
import { SocialIntent } from "../../../generated/protocol/SocialIntent";
import type { SocialResult } from "../../../generated/protocol/SocialResult";
import type { SocialChat } from "../../../generated/protocol/SocialChat";
import { SocialFullProjection } from "../../../features/social/fullProjection";
import type { MapBaseline } from "../../../features/world/projection";
import { StoreBase } from "../Store";
import type { CommandBinding } from "../GameState";

export const EMPTY_GUID = "00000000-0000-0000-0000-000000000000";
export const CHAT_LOG_LIMIT = 1000;
const SEEN_LIMIT = 4096;
const FULL_INTERVAL_MS = 2000;

/** 채팅 채널(서버 SocialChat.channel): 지역·월드·귓속말·친구·파티. 길드 채널은 현재 계약에 없다. */
export enum ChatChannel { Local = 0, World = 1, Whisper = 2, Buddy = 3, Party = 4 }
/** SocialIntent.action */
export enum SocialAction { BuddyInvite = 0, BuddyAccept = 1, BuddyDecline = 2, BuddyRemove = 3, PartyCreate = 4, PartyInvite = 5, PartyAccept = 6, PartyDecline = 7, PartyKick = 8, PartyLeave = 9, Chat = 10 }

export interface ChatLine { id: string; channel: ChatChannel | "system"; sender: string; text: string; own: boolean }

export interface SocialSender {
  use(binding: CommandBinding, intent: SocialIntent): void;
  request(binding: CommandBinding): void;
  ack(binding: CommandBinding, eventId: string): void;
}

export interface SocialState {
  full: SocialFull | undefined;
  pending: SocialIntent | undefined;
  lastResult: { operationId: string; action: number; accepted: boolean; code: string } | undefined;
  log: readonly ChatLine[];
  ready: boolean;
}

export class SocialStore extends StoreBase<SocialState> {
  private character = "";
  private generation = 0n;
  private baseline: MapBaseline | undefined;
  private readonly projection = new SocialFullProjection();
  private readonly seen = new Set<string>();
  private readonly seenOrder: string[] = [];
  private nextFull = 0;
  private readonly stopPolling: () => void;

  constructor(private readonly send: SocialSender, every: (ms: number, fn: () => void) => () => void, private readonly now: () => number = () => performance.now()) {
    super({ full: undefined, pending: undefined, lastResult: undefined, log: [], ready: false });
    this.stopPolling = every(500, () => {
      const key = this.binding();
      if (key && this.now() >= this.nextFull) { this.nextFull = this.now() + FULL_INTERVAL_MS; this.send.request(key); }
    });
  }

  get characterId(): string { return this.character; }

  session(generation: bigint, characterId: string): void {
    if (characterId !== this.character) { this.seen.clear(); this.seenOrder.length = 0; this.patch({ log: [], pending: undefined, lastResult: undefined }); }
    this.generation = generation; this.character = characterId; this.baseline = undefined; this.projection.clear(); this.nextFull = 0;
    this.patch({ full: undefined, ready: false });
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : baseline;
    const same = next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch && next?.worldId === this.baseline?.worldId &&
      next?.channelId === this.baseline?.channelId && next?.mapId === this.baseline?.mapId && next?.instanceId === this.baseline?.instanceId;
    if (same) return;
    this.baseline = next; this.projection.clear(); this.nextFull = 0;
    this.patch({ full: undefined, ready: false });
  }

  clear(): void { this.baseline = undefined; this.projection.clear(); this.patch({ full: undefined, ready: false }); }
  dispose(): void { this.stopPolling(); }

  full(value: SocialFull): void {
    const b = this.baseline;
    if (!this.matches(value) || value.characterId !== this.character || value.worldId !== b?.worldId || value.channelId !== b?.channelId || value.mapId !== b?.mapId || value.instanceId !== b?.instanceId) return;
    const completed = this.projection.accept(value);
    if (!completed) return;
    const recovered = !this.state.full;
    this.patch({ full: completed, ready: true });
    if (recovered) this.retry();
  }

  result(value: SocialResult): void {
    const intent = this.state.pending;
    if (!this.matches(value) || !intent || value.operationId !== intent.operationId) return;
    const code = value.code ?? "";
    const keep = ["Pending", "social_unavailable", "social_io_busy"].includes(code);
    this.nextFull = 0;
    this.patch({ pending: keep ? intent : undefined, lastResult: { operationId: value.operationId, action: intent.action, accepted: value.accepted, code } });
  }

  chat(value: SocialChat): void {
    if (!this.matches(value) || typeof value.text !== "string" || typeof value.senderName !== "string" || value.text.length > 256) return;
    if (!this.seen.has(value.eventId)) {
      this.seen.add(value.eventId); this.seenOrder.push(value.eventId);
      if (this.seenOrder.length > SEEN_LIMIT) this.seen.delete(this.seenOrder.shift()!);
      this.append({ id: value.eventId, channel: value.channel as ChatChannel, sender: value.senderName, text: value.text, own: value.senderCharacterId === this.character });
    }
    const key = this.binding();
    if (key) this.send.ack(key, value.eventId);
  }

  /** 시스템 줄(노랑): 거절 문구 등 화면 안내 */
  system(text: string): void { this.append({ id: `system:${crypto.randomUUID()}`, channel: "system", sender: "", text, own: false }); }

  /** 채팅을 보낸다. 보낼 수 없으면 false(입력 내용을 비우지 않는다) */
  sendChat(channel: ChatChannel, text: string, targetName = ""): boolean {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 256) return false;
    return this.submit(SocialAction.Chat, { chatChannel: channel, text: trimmed, targetName: channel === ChatChannel.Whisper ? targetName.trim() : "" });
  }

  /** 친구·파티 요청 */
  submit(action: SocialAction, fields: { targetName?: string; targetCharacterId?: string; invitationId?: string; chatChannel?: number; text?: string } = {}): boolean {
    const key = this.binding(), full = this.state.full;
    if (!key || !full || this.state.pending) return false;
    const intent = Object.assign(new SocialIntent(), {
      operationId: crypto.randomUUID(), action, targetCharacterId: fields.targetCharacterId ?? EMPTY_GUID, invitationId: fields.invitationId ?? EMPTY_GUID,
      targetName: fields.targetName ?? "", chatChannel: fields.chatChannel ?? 0, text: fields.text ?? "", expectedRevision: full.revision
    });
    this.patch({ pending: intent });
    this.send.use(key, intent);
    return true;
  }

  private retry(): void {
    const key = this.binding(), intent = this.state.pending;
    if (key && intent) this.send.use(key, intent);
  }

  private append(line: ChatLine): void {
    const log = this.state.log.length >= CHAT_LOG_LIMIT ? this.state.log.slice(this.state.log.length - CHAT_LOG_LIMIT + 1) : this.state.log.slice();
    log.push(line);
    this.patch({ log });
  }

  private binding(): CommandBinding | undefined {
    const b = this.baseline;
    return b && this.generation > 0n ? { mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch } : undefined;
  }

  private matches(value: { baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }): boolean {
    const b = this.binding();
    return Boolean(b) && value.baselineId === b!.baselineId && value.sessionGeneration === b!.sessionGeneration && value.ownerEpoch === b!.ownerEpoch;
  }

  private patch(value: Partial<SocialState>): void { this.publish({ ...this.state, ...value }); }
}
