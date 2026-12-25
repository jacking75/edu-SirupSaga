import { PacketId, ProtocolHash } from "../../generated/protocol/PacketContract";
import { Hello } from "../../generated/protocol/Hello";
import { Authenticate } from "../../generated/protocol/Authenticate";
import { LeaveWorld } from "../../generated/protocol/LeaveWorld";
import type { AuthResult } from "../../generated/protocol/AuthResult";
import { GameSocket, type SocketLike } from "./GameSocket";
import { PacketRouter } from "./PacketRouter";
import { ProtocolViolation } from "./errors";
import { decodeAuthResult, decodeHelloResult, decodeLeaveResult, decodeProtocolError } from "./decoders";

/** Gateway 세션 상태와 같은 이름이다. */
export type SessionState = "Idle" | "Connecting" | "Hello" | "Authenticating" | "Entering" | "Active"
  | "Transferring" | "Recovering" | "Leaving" | "Closed";

export interface SessionIdentity {
  worldId: number; channelId: number; characterId: string; admissionId: string;
  sessionGeneration: bigint; ownerEpoch: bigint;
}

/** API가 발급한 선택 채널 ticket이다. AuthResult의 월드·채널·캐릭터·admission과 같아야 한다. */
export interface SessionTicket { ticket: string; worldId: number; channelId: number; characterId: string; admissionId: string }

/** 일시정지 사유다. 사유마다 멈추는 store 집합이 다르다(기존 entry.ts 규칙). */
export type PauseReason = "leave" | "portal" | "transfer" | "revive";

/** store가 세션 수명 알림을 받는 형태다. `reasons`에 없는 사유의 pause/resume은 받지 않는다. */
export interface SessionListener {
  session?(identity: SessionIdentity): void;
  clear?(): void;
  pause?(reason: PauseReason): void;
  resume?(reason: PauseReason): void;
  reasons?: ReadonlySet<PauseReason>;
}

export interface SessionEvents {
  /** AuthResult 수락 직후다. listener의 session() 다음에 호출한다. */
  authenticated(identity: SessionIdentity, result: AuthResult): void;
  /** LeaveResult로 퇴장 저장이 확정됐다. 소켓은 곧 닫힌다. */
  left?(): void;
  /** 소켓이 닫혔다. listener의 clear() 다음에 호출한다. code는 WebSocket close code다. */
  closed(wasInWorld: boolean, code?: number): void;
  /** 처리 중 오류다. 소켓은 닫힌다. */
  failure(error: unknown): void;
  socketError?(): void;
  /** 입장 응답이 제한 시간 안에 오지 않아 소켓을 닫는다. */
  entryTimeout?(): void;
  /** 입장 후 수신 순번 공백이다. */
  gap(): void;
  state?(state: SessionState): void;
}

export interface SessionMachineOptions {
  connect(): SocketLike;
  contentHash(): string | undefined;
  operationId?(): string;
  clientTime?(): bigint;
  now?(): number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
  entryTimeoutMs?: number;
}

const guidKey = (value: string) => value.replaceAll("-", "").toLowerCase();

/**
 * Hello(requestId 1) → HelloResult 검증 → Authenticate(requestId 2) → AuthResult 검증 → Entering → 첫 snapshot에서 Active.
 * store 알림(session·clear·pause·resume)을 한 곳에서 보낸다.
 */
export class SessionMachine {
  readonly router: PacketRouter;
  private current: SessionState = "Idle";
  private ticket: SessionTicket | undefined;
  private socket: GameSocket | undefined;
  private helloOperationId = "";
  private leaveRequestId: bigint | undefined;
  private entryTimer: unknown;
  private authenticated = false;
  private recovering = false;
  private readonly listeners: SessionListener[] = [];
  private identityValue: SessionIdentity | undefined;

  constructor(private readonly options: SessionMachineOptions, private readonly events: SessionEvents) {
    this.router = new PacketRouter(() => this.authenticated ? "world" : "handshake");
    this.router.register({ id: PacketId.HelloResult, phase: "handshake", decode: decodeHelloResult, handle: (result, header) => {
      if (!result.accepted || result.contentHash !== this.options.contentHash() || result.protocolHash !== ProtocolHash || result.operationId !== this.helloOperationId || header.requestId !== 1n)
        throw new ProtocolViolation("프로토콜·콘텐츠·Hello 요청 계약이 일치하지 않는다.");
      const auth = new Authenticate(); auth.ticket = this.ticket!.ticket;
      this.transition("Authenticating");
      this.socket!.send(PacketId.Authenticate, Authenticate.serialize(auth), 2n);
    } });
    this.router.register({ id: PacketId.AuthResult, phase: "handshake", decode: decodeAuthResult, handle: (result, header) => {
      if (header.requestId !== 2n) throw new ProtocolViolation("인증 RequestId가 일치하지 않는다.");
      const ticket = this.ticket!;
      if (!result.accepted || result.channelId !== ticket.channelId || result.worldId !== ticket.worldId || guidKey(result.characterId) !== guidKey(ticket.characterId) || guidKey(result.admissionId) !== guidKey(ticket.admissionId))
        throw new ProtocolViolation(result.code || "선택 채널·캐릭터 계약이 일치하지 않는다.");
      this.stopEntryTimer();
      this.authenticated = true;
      this.identityValue = { worldId: result.worldId, channelId: result.channelId, characterId: result.characterId, admissionId: result.admissionId, sessionGeneration: result.sessionGeneration, ownerEpoch: result.ownerEpoch };
      this.transition(this.recovering ? "Recovering" : "Entering");
      for (const listener of this.listeners) listener.session?.(this.identityValue);
      this.events.authenticated(this.identityValue, result);
    } });
    this.router.register({ id: PacketId.LeaveResult, phase: "any", decode: decodeLeaveResult, handle: (result, header) => {
      if (header.requestId !== this.leaveRequestId) throw new ProtocolViolation("퇴장 저장 RequestId가 일치하지 않는다.");
      if (!result.saved) throw new ProtocolViolation("퇴장 저장이 확정되지 않았다.");
      this.authenticated = false;
      this.events.left?.();
      this.socket!.close(1000, "저장 후 퇴장");
    } });
    this.router.register({ id: PacketId.ProtocolError, phase: "any", decode: decodeProtocolError, handle: result => {
      throw new ProtocolViolation(`${result.code}: ${result.message}`);
    } });
  }

  get state(): SessionState { return this.current; }
  get identity(): SessionIdentity | undefined { return this.identityValue; }
  /** AuthResult를 수락했고 아직 퇴장 저장으로 닫히지 않았다. */
  get inWorld(): boolean { return this.authenticated; }
  get leaving(): boolean { return this.leaveRequestId !== undefined; }
  /** 입장했고 퇴장 요청 전이며 소켓이 열려 있다. */
  get connectedWorld(): boolean { return this.authenticated && this.leaveRequestId === undefined && Boolean(this.socket?.open); }

  addListener(listener: SessionListener): () => void {
    this.listeners.push(listener);
    return () => { const index = this.listeners.indexOf(listener); if (index >= 0) this.listeners.splice(index, 1); };
  }

  connect(ticket: SessionTicket, recovering = false): void {
    if (this.socket && this.current !== "Closed" && this.current !== "Idle") throw new Error("이미 연결 중인 세션이 있다.");
    this.ticket = ticket; this.recovering = recovering; this.authenticated = false; this.leaveRequestId = undefined; this.identityValue = undefined;
    this.transition("Connecting");
    this.socket = new GameSocket(this.options.connect(), {
      open: () => {
        const hello = new Hello();
        hello.protocolHash = ProtocolHash; hello.contentHash = this.options.contentHash() ?? "";
        hello.operationId = this.options.operationId?.() ?? crypto.randomUUID(); this.helloOperationId = hello.operationId;
        hello.clientTime = this.options.clientTime?.() ?? BigInt(Date.now());
        this.transition("Hello");
        this.socket!.send(PacketId.Hello, Hello.serialize(hello), 1n);
      },
      packet: (header, body) => this.router.dispatch(header, body),
      gap: () => this.events.gap(),
      failure: error => this.events.failure(error),
      close: code => this.closed(code),
      error: () => this.events.socketError?.()
    }, { inWorld: () => this.authenticated, now: this.options.now });
    const set = this.options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.entryTimer = set(() => { this.entryTimer = undefined; this.events.entryTimeout?.(); this.socket?.close(); }, this.options.entryTimeoutMs ?? 5000);
  }

  /** 첫 snapshot 설치로 조작 가능한 상태가 됐다. */
  activate(): void { if (this.authenticated && (this.current === "Entering" || this.current === "Recovering" || this.current === "Transferring")) this.transition("Active"); }

  beginTransfer(): void { if (this.authenticated) this.transition("Transferring"); }

  /** 채널·서버 인계로 SessionGeneration·OwnerEpoch가 바뀌었다. store에 새 세션을 알리고 새 baseline을 기다린다. */
  rebind(identity: SessionIdentity): void {
    this.identityValue = { ...identity };
    for (const listener of this.listeners) listener.session?.(this.identityValue);
    this.transition("Entering");
  }

  pause(reason: PauseReason): void { for (const listener of this.listeners) if (!listener.reasons || listener.reasons.has(reason)) listener.pause?.(reason); }
  resume(reason: PauseReason): void { for (const listener of this.listeners) if (!listener.reasons || listener.reasons.has(reason)) listener.resume?.(reason); }

  /** 게임 C2S를 보낸다. 입장 전·퇴장 요청 뒤·소켓이 닫힌 뒤에는 보내지 않는다. */
  send(packetId: PacketId, body: Uint8Array): bigint | undefined {
    if (!this.connectedWorld) return undefined;
    return this.socket!.send(packetId, body);
  }

  /** 퇴장 저장을 요청한다. LeaveResult의 requestId가 이 값과 같아야 한다. */
  leave(): bigint | undefined {
    if (!this.connectedWorld) return undefined;
    this.leaveRequestId = this.socket!.nextRequestId();
    this.transition("Leaving");
    this.socket!.send(PacketId.LeaveWorld, LeaveWorld.serialize(new LeaveWorld()), this.leaveRequestId);
    return this.leaveRequestId;
  }

  close(code?: number, reason?: string): void { this.socket?.close(code, reason); }

  private closed(code?: number): void {
    this.stopEntryTimer();
    const wasInWorld = this.authenticated;
    this.authenticated = false; this.leaveRequestId = undefined;
    this.transition("Closed");
    for (const listener of this.listeners) listener.clear?.();
    this.events.closed(wasInWorld, code);
  }

  private stopEntryTimer(): void {
    if (this.entryTimer !== undefined) (this.options.clearTimer ?? (handle => clearTimeout(handle as ReturnType<typeof setTimeout>)))(this.entryTimer);
    this.entryTimer = undefined;
  }

  private transition(state: SessionState): void {
    if (this.current === state) return;
    this.current = state;
    this.events.state?.(state);
  }
}
