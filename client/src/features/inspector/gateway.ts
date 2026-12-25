import { Hello } from "../../generated/protocol/Hello";
import { HelloResult } from "../../generated/protocol/HelloResult";
import { Ping } from "../../generated/protocol/Ping";
import { Pong } from "../../generated/protocol/Pong";
import { ProtocolError } from "../../generated/protocol/ProtocolError";
import { decodePacket, encodePacket, PacketId, ProtocolHash } from "../../generated/protocol/PacketContract";
import { decodeSafe } from "../../protocolSafety";

export function installGateway(contentHash: () => string | undefined): void {
  const connect = document.querySelector<HTMLButtonElement>("#connect")!;
  const ping = document.querySelector<HTMLButtonElement>("#ping")!;
  const disconnect = document.querySelector<HTMLButtonElement>("#disconnect")!;
  const status = document.querySelector<HTMLPreElement>("#network-status")!;
  let socket: WebSocket | undefined;
  let sequence = 0;
  let inboundSequence = 0;
  let requestId = 0n;
  let accepted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<bigint, { kind: PacketId; operationId: string; clientTime?: bigint; sentAt: number }>();
  const update = (message: string) => { status.textContent = message; };
  const close = () => { if (timer) clearTimeout(timer); socket?.close(1000, "검사 종료"); };
  const expire = () => {
    if ([...pending.values()].some(request => Date.now() - request.sentAt > 5000)) {
      update("Gateway 요청 응답이 5초 안에 도착하지 않아 연결을 종료한다.");
      close();
    } else timer = setTimeout(expire, 1000);
  };
  const send = (id: PacketId, body: Uint8Array, operationId: string, clientTime?: bigint) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error("Gateway가 연결되지 않았다.");
    const request = ++requestId;
    pending.set(request, { kind: id, operationId, clientTime, sentAt: Date.now() });
    socket.send(encodePacket(id, ++sequence, request, body));
  };

  connect.disabled = false;
  update("콘텐츠 로드 후 Gateway 연결 버튼으로 실제 Hello를 전송한다.");
  connect.addEventListener("click", () => {
    const hash = contentHash();
    if (!hash) { update("콘텐츠 API를 먼저 불러와야 한다."); return; }
    connect.disabled = true;
    disconnect.disabled = false;
    accepted = false;
    sequence = 0;
    inboundSequence = 0;
    requestId = 0n;
    pending.clear();
    update("Gateway binary WebSocket에 연결하는 중이다.");
    socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    socket.binaryType = "arraybuffer";
    timer = setTimeout(expire, 1000);
    socket.onopen = () => {
      const hello = new Hello();
      hello.protocolHash = ProtocolHash;
      hello.contentHash = hash;
      hello.label = "한글 브라우저 검사기";
      hello.operationId = crypto.randomUUID();
      hello.clientTime = BigInt(Date.now());
      hello.samples = [9007199254740993n, -9007199254740993n];
      send(PacketId.Hello, Hello.serialize(hello), hello.operationId);
      update("연결했다. 생성 MemoryPack Hello 응답을 기다리는 중이다.");
    };
    socket.onmessage = event => {
      try {
        if (!(event.data instanceof ArrayBuffer)) throw new Error("binary 응답이 아니다.");
        const packet = decodePacket(event.data);
        if (packet.sequence !== ++inboundSequence) throw new Error("서버 패킷 순번이 일치하지 않는다.");
        if (packet.packetId === PacketId.ProtocolError) {
          const error = decodeSafe(packet.packetId, packet.body, ProtocolError);
          throw new Error(`${error.code}: ${error.message}`);
        }
        const request = pending.get(packet.requestId);
        if (!request) throw new Error("응답 RequestId가 일치하지 않는다.");
        pending.delete(packet.requestId);
        if (packet.packetId === PacketId.HelloResult && request.kind === PacketId.Hello && !accepted) {
          const result = decodeSafe(packet.packetId, packet.body, HelloResult);
          if (!result.accepted || result.protocolHash !== ProtocolHash || result.contentHash !== hash || result.operationId !== request.operationId)
            throw new Error(result.message ?? "Hello 계약이 일치하지 않는다.");
          accepted = true;
          ping.disabled = false;
          update(`Hello 수락이다.\n서버 tick ${result.serverTick}\n세션 generation ${result.sessionGeneration}\nGuid ${result.operationId}\nbigint ${result.samples?.join(", ")}\n${result.message ?? ""}`);
          Object.assign(window, { sirupSagaGateway: { accepted: true, hello: result, pong: undefined } });
        } else if (packet.packetId === PacketId.Pong && request.kind === PacketId.Ping && accepted) {
          const result = decodeSafe(packet.packetId, packet.body, Pong);
          if (result.operationId !== request.operationId || result.clientTime !== request.clientTime) throw new Error("Pong 요청 계약이 일치하지 않는다.");
          update(`Pong 수신이다.\n서버 tick ${result.serverTick}\nRTT ${Date.now() - Number(result.clientTime)} ms\n한글 ${result.label}\nGuid ${result.operationId}\nbigint ${result.samples?.join(", ")}`);
          const state = (window as unknown as { sirupSagaGateway: object }).sirupSagaGateway;
          Object.assign(state, { pong: result });
        } else throw new Error("현재 연결 상태에서 허용하지 않는 응답이다.");
      } catch (error) {
        update(`패킷을 거절했다. ${error instanceof Error ? error.message : String(error)}다.`);
        close();
      }
    };
    socket.onerror = () => update("Gateway 연결에 실패했다. 서버 기동 후 다시 연결한다.");
    socket.onclose = event => {
      if (timer) clearTimeout(timer);
      accepted = false;
      pending.clear();
      connect.disabled = false;
      ping.disabled = true;
      disconnect.disabled = true;
      if (event.code !== 1000) update(`${status.textContent}\n연결 종료 code ${event.code} · ${event.reason || "응답 유실 또는 서버 종료"}다.`);
    };
  });
  ping.addEventListener("click", () => {
    if (!accepted) return;
    const value = new Ping();
    value.clientTime = BigInt(Date.now());
    value.operationId = crypto.randomUUID();
    value.label = "한글 Ping · null/empty 구분";
    value.samples = [9007199254740993n, -9007199254740993n];
    send(PacketId.Ping, Ping.serialize(value), value.operationId, value.clientTime);
  });
  disconnect.addEventListener("click", () => { close(); update("사용자가 연결을 종료했다. 다시 연결할 수 있다."); });
}
