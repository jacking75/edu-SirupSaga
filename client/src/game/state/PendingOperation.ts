// 기능마다 복제돼 있던 대기·재조회·재전송 규칙을 한 곳에 모은다.
// 규칙: 같은 operationId로만 재전송한다. 결과 revision이 Full에 반영될 때까지 settled로 보지 않는다.
// 5초 무응답 → Query 최대 3회 → NotFound는 사용자 확인 후 같은 ID 재전송. 세션이 바뀌어도 미해결 작업은 유지한다.

export type PendingState = "sending" | "waiting" | "querying" | "notFound" | "settled";
export interface PendingResult { status: string }

export interface PendingOperation<I, R extends PendingResult = PendingResult> {
  readonly operationId: string;
  readonly intent: I;
  readonly characterId: string;
  sentAt: number;
  queries: number;
  /** 전송했다. 아직 보내지 못한 작업은 조회하지 않는다. */
  sent: boolean;
  /** 재입장·맵 변경 뒤 복구 조회가 필요하다. */
  recovery: boolean;
  result?: R;
  state: PendingState;
}

export const PENDING_TIMEOUT_MS = 5000;
export const PENDING_MAX_QUERIES = 3;

/**
 * 캐릭터별 미해결 작업 하나와 응답 타이머를 관리한다. 완료 판정(어떤 revision까지 Full에 반영돼야 하는지)은
 * 기능 store가 결정하고 `settle()`을 부른다.
 */
export class PendingOperations<I, R extends PendingResult = PendingResult> {
  private pending: PendingOperation<I, R> | undefined;
  private readonly unresolved = new Map<string, PendingOperation<I, R>>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly storage?: PendingStorage<I>) {}

  get current(): PendingOperation<I, R> | undefined { return this.pending; }

  /** 새 세션에서 같은 캐릭터의 미해결 작업을 이어받는다. */
  restore(characterId: string, recovery: boolean): PendingOperation<I, R> | undefined {
    let value = this.unresolved.get(characterId);
    if (!value && this.storage) {
      const stored = this.storage.load(characterId);
      if (stored) { value = this.create(characterId, stored.operationId, stored.intent, true); this.unresolved.set(characterId, value); }
    }
    this.pending = value;
    if (value) { value.queries = 0; value.result = undefined; if (recovery) value.recovery = true; value.state = value.sent ? "waiting" : "sending"; }
    return value;
  }

  begin(characterId: string, operationId: string, intent: I): PendingOperation<I, R> {
    this.pending = this.create(characterId, operationId, intent, false);
    this.unresolved.set(characterId, this.pending);
    this.storage?.save(characterId, operationId, intent);
    return this.pending;
  }

  markSent(now = Date.now()): void { if (this.pending) { this.pending.sent = true; this.pending.sentAt = now; this.pending.state = "waiting"; } }

  /** 같은 operationId 조회를 보냈다. */
  queried(): void { if (this.pending) { this.pending.queries++; this.pending.state = "querying"; } }

  /** NotFound 뒤 같은 ID·내용으로 다시 보내기 전에 결과를 비운다. */
  resend(): void { if (this.pending) { this.pending.result = undefined; this.pending.queries = 0; this.pending.recovery = false; this.pending.sent = false; this.pending.state = "sending"; } }

  record(result: R): void {
    if (!this.pending) return;
    this.pending.result = result;
    this.pending.state = result.status === "NotFound" ? "notFound" : result.status === "Pending" ? "waiting" : "settled";
  }

  /** 결과가 Full에 반영돼 작업을 끝냈다. */
  settle(): void {
    if (!this.pending) return;
    this.unresolved.delete(this.pending.characterId);
    this.storage?.remove(this.pending.characterId);
    this.pending.state = "settled";
    this.pending = undefined;
    this.disarm();
  }

  /** 화면에서 작업을 내려놓는다. 미해결 기록은 다음 세션을 위해 남긴다. */
  detach(): void { this.pending = undefined; }

  /** 응답 대기 타이머다. 만료 시 `query()`(조회 3회 미만) 또는 `stalled()`를 부른다. */
  arm(handlers: { query(): void; stalled(): void }, ms = PENDING_TIMEOUT_MS): void {
    this.disarm();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.pending && this.pending.queries < PENDING_MAX_QUERIES) handlers.query();
      else handlers.stalled();
    }, ms);
  }

  disarm(): void { if (this.timer) clearTimeout(this.timer); this.timer = undefined; }

  private create(characterId: string, operationId: string, intent: I, sent: boolean): PendingOperation<I, R> {
    return { operationId, intent, characterId, sentAt: 0, queries: 0, sent, recovery: false, state: sent ? "waiting" : "sending" };
  }
}

/**
 * 새로고침을 넘어 보존할 작업의 LocalStorage 기록이다. 키는 `sirupsaga.pending.{kind}.{characterId}`이고,
 * 이전 키 `sirupsaga.p14.{kind}.{characterId}`가 있으면 읽어서 새 키로 옮긴다.
 */
export class PendingStorage<I> {
  constructor(private readonly kind: string, private readonly construct: () => I, private readonly longs: readonly string[] = []) {}

  key(characterId: string): string { return `sirupsaga.pending.${this.kind}.${characterId}`; }
  private legacyKey(characterId: string): string { return `sirupsaga.p14.${this.kind}.${characterId}`; }

  load(characterId: string): { operationId: string; intent: I } | undefined {
    const key = this.key(characterId), legacy = this.legacyKey(characterId);
    try {
      let raw = localStorage.getItem(key);
      if (!raw) {
        raw = localStorage.getItem(legacy);
        if (raw) { localStorage.setItem(key, raw); localStorage.removeItem(legacy); }
      }
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const name of this.longs) if (typeof parsed[name] === "string") parsed[name] = BigInt(parsed[name] as string);
      const intent = Object.assign(this.construct() as object, parsed) as I & { operationId?: unknown };
      if (typeof intent.operationId !== "string" || intent.operationId === emptyGuid) return undefined;
      return { operationId: intent.operationId, intent };
    } catch {
      localStorage.removeItem(key); localStorage.removeItem(legacy);
      return undefined;
    }
  }

  save(characterId: string, _operationId: string, intent: I): void {
    localStorage.setItem(this.key(characterId), JSON.stringify(intent, (_, value: unknown) => typeof value === "bigint" ? value.toString() : value));
  }

  remove(characterId: string): void { localStorage.removeItem(this.key(characterId)); localStorage.removeItem(this.legacyKey(characterId)); }
}

export const emptyGuid = "00000000-0000-0000-0000-000000000000";

/**
 * 방·커뮤니티·운영(P14) 작업 하나의 대기(CL20에 features/community/pending.ts에서 옮김). 새로고침을 넘어 PendingStorage에 보존한다.
 * - 수락 결과는 같은 OperationId가 Full의 lastOperationId로 반영된 뒤에만 끝낸다(확정 결과만 표시).
 * - NotFound면 사용자 확인 뒤 같은 의도를 다시 보낼 수 있게 남긴다. Pending·io_busy 계열은 유지하고 나머지 거절은 끝낸다.
 */
export class PendingIntent<T extends { operationId: string | null }> {
  private value?: T;
  private character = "";
  private fullOperation: string | null = null;
  private confirmed = false;
  private readonly storage: PendingStorage<T>;
  state: "waiting" | "notFound" | "settled" = "settled";
  constructor(kind: string, construct: () => T, longs: string[]) { this.storage = new PendingStorage(kind, construct, longs); }
  session(character: string): void {
    this.character = character; this.value = undefined; this.state = "settled"; this.fullOperation = null; this.confirmed = false;
    const stored = this.storage.load(character);
    if (stored) { this.value = stored.intent; this.state = "waiting"; }
  }
  get intent(): T | undefined { return this.value; }
  begin(intent: T): void { this.value = intent; this.state = "waiting"; this.fullOperation = null; this.confirmed = false; this.storage.save(this.character, intent.operationId ?? emptyGuid, intent); }
  full(operation: string | null): void { this.fullOperation = operation; if (this.confirmed && this.value?.operationId === operation) this.finish(); }
  result(operation: string | null, code: string | null, accepted = false): void {
    if (!this.value || operation !== this.value.operationId) return;
    if (code === "NotFound") this.state = "notFound";
    else if (accepted) { this.confirmed = true; if (this.fullOperation === operation) this.finish(); }
    else if (!["Pending", "room_io_busy", "community_io_busy", "admin_asset_busy"].includes(code ?? "")) this.finish();
  }
  finish(): void { this.value = undefined; this.state = "settled"; this.fullOperation = null; this.confirmed = false; this.storage.remove(this.character); }
}
