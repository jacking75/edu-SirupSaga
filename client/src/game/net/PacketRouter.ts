import type { PacketId } from "../../generated/protocol/PacketContract";
import { decodeSafe } from "../../protocolSafety";
import { ProtocolViolation } from "./errors";
import type { PacketHeader } from "./GameSocket";

/** handshake: 입장 전, world: AuthResult 수락 뒤, any: 항상 */
export type RoutePhase = "handshake" | "world" | "any";
export type Decoder<T> = (body: ArrayBuffer) => T;
export interface Route<T> { id: PacketId; decode: Decoder<T>; phase: RoutePhase; handle(packet: T, header: PacketHeader): void }

/** 생성 reader를 preflight 검사와 함께 쓰는 decoder다. */
export const reader = <T>(id: PacketId, type: { deserialize(data: ArrayBuffer): T | null }): Decoder<T> => body => decodeSafe(id, body, type);

/**
 * PacketId별 route 표다. 기존 `entry.ts`의 if/else 분기를 대체한다.
 * 미등록 packet과 단계가 맞지 않는 packet은 ProtocolViolation으로 세션을 닫는다.
 */
export class PacketRouter {
  private readonly routes = new Map<PacketId, Route<unknown>>();

  constructor(private readonly phase: () => "handshake" | "world") {}

  register<T>(route: Route<T>): void {
    if (this.routes.has(route.id)) throw new Error(`이미 등록한 PacketId ${route.id}다.`);
    this.routes.set(route.id, route as Route<unknown>);
  }

  has(id: PacketId): boolean { return this.routes.has(id); }

  dispatch(header: PacketHeader, body: ArrayBuffer): void {
    const route = this.routes.get(header.packetId);
    if (!route || route.phase !== "any" && route.phase !== this.phase()) throw new ProtocolViolation("현재 상태에서 허용하지 않는 패킷이다.");
    route.handle(route.decode(body), header);
  }
}
