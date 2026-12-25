import { decodePacket, encodePacket, type PacketId } from "../../generated/protocol/PacketContract";
import { ProtocolViolation } from "./errors";

export interface PacketHeader { packetId: PacketId; sequence: number; requestId: bigint }

/** 브라우저 WebSocket과 검사용 가짜 소켓이 공통으로 맞추는 최소 형태다. */
export interface SocketLike {
  binaryType: string;
  readonly readyState: number;
  send(data: Uint8Array): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
}

export interface GameSocketHandlers {
  open(): void;
  packet(header: PacketHeader, body: ArrayBuffer): void;
  /** 입장 후 수신 순번 공백이다. 호출자는 baseline을 다시 요청한다. */
  gap(): void;
  /** 처리 중 오류다. 소켓은 이 호출 직후 닫힌다. */
  failure(error: unknown): void;
  /** 소켓이 닫혔다. code는 WebSocket close code(CL23 종료 사유 안내) */
  close(code?: number): void;
  error(): void;
}

export interface GameSocketOptions {
  /** 입장(AuthResult 수락) 뒤인지 알려준다. 입장 전 순번 공백은 계약 위반이다. */
  inWorld(): boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

const OPEN = 1;
/** Gateway 상한(초당 100 packet) 아래로 50ms마다 최대 4개를 보낸다. */
export const SEND_WINDOW_MS = 50;
export const SEND_PER_WINDOW = 4;

/**
 * 외부 24byte header와 송수신 순번을 소유한다. 송신 sequence·requestId는 소켓 인스턴스마다 새로 시작한다.
 * 같은 50ms 창에서 4개를 넘으면 순서를 지킨 채 다음 창까지 대기열에 둔다.
 */
export class GameSocket {
  private sequence = 0;
  private requestId = 2n;
  private inbound = 0;
  private readonly queue: { packetId: PacketId; requestId: bigint; body: Uint8Array }[] = [];
  private windowStart = -Infinity;
  private sentInWindow = 0;
  private flushScheduled = false;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;

  constructor(readonly socket: SocketLike, private readonly handlers: GameSocketHandlers, private readonly options: GameSocketOptions) {
    this.now = options.now ?? (() => performance.now());
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    socket.binaryType = "arraybuffer";
    socket.onopen = () => handlers.open();
    socket.onmessage = event => this.receive(event.data as ArrayBuffer);
    socket.onclose = event => { this.queue.length = 0; handlers.close(event?.code); };
    socket.onerror = () => handlers.error();
  }

  get open(): boolean { return this.socket.readyState === OPEN; }

  /** 다음 일반 requestId를 예약한다. Hello(1)·Authenticate(2)는 고정값을 직접 넘긴다. */
  nextRequestId(): bigint { return ++this.requestId; }

  send(packetId: PacketId, body: Uint8Array, requestId: bigint = this.nextRequestId()): bigint {
    this.queue.push({ packetId, requestId, body });
    this.flush();
    return requestId;
  }

  close(code?: number, reason?: string): void { this.socket.close(code, reason); }

  private flush(): void {
    while (this.queue.length) {
      const now = this.now();
      if (now - this.windowStart >= SEND_WINDOW_MS) { this.windowStart = now; this.sentInWindow = 0; }
      if (this.sentInWindow >= SEND_PER_WINDOW) {
        if (!this.flushScheduled) {
          this.flushScheduled = true;
          this.setTimer(() => { this.flushScheduled = false; this.flush(); }, Math.max(1, SEND_WINDOW_MS - (now - this.windowStart)));
        }
        return;
      }
      const next = this.queue.shift()!;
      this.sentInWindow++;
      this.socket.send(encodePacket(next.packetId, ++this.sequence, next.requestId, next.body));
    }
  }

  private receive(data: ArrayBuffer): void {
    try {
      const packet = decodePacket(data);
      if (packet.sequence <= this.inbound) return;
      if (packet.sequence !== this.inbound + 1) {
        if (!this.options.inWorld()) throw new ProtocolViolation("입장 응답 순번이 일치하지 않는다.");
        this.handlers.gap();
      }
      this.inbound = packet.sequence;
      this.handlers.packet({ packetId: packet.packetId, sequence: packet.sequence, requestId: packet.requestId }, packet.body);
    } catch (error) {
      this.handlers.failure(error);
      this.socket.close();
    }
  }
}
