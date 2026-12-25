// CL01 패킷 재생 검사다. 실제 서버 없이 기록된 패킷 열을 SessionMachine·router·store에 넣어 다음 결함을 잡는다.
// (a) 과거 SessionGeneration·OwnerEpoch의 world packet이 store에 반영된다.
// (b) 입장 후 수신 순번 공백이 baseline 재요청을 반복해서 보낸다.
// (c) HelloResult의 콘텐츠 hash가 다른데 Authenticate를 보낸다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = `
export { SessionMachine } from './src/game/net/SessionMachine';
export { decodeMapEnter, decodeSnapshotChunk, decodeMoveAck } from './src/game/net/decoders';
export { WorldStore } from './src/game/state/stores/WorldStore';
export { MovementStore } from './src/game/state/stores/MovementStore';
export { encodePacket, decodePacket, PacketId, ProtocolHash } from './src/generated/protocol/PacketContract';
export { HelloResult } from './src/generated/protocol/HelloResult';
export { AuthResult } from './src/generated/protocol/AuthResult';
export { MapEnter } from './src/generated/protocol/MapEnter';
export { SnapshotChunk } from './src/generated/protocol/SnapshotChunk';
export { ActorView } from './src/generated/protocol/ActorView';
export { MoveAck } from './src/generated/protocol/MoveAck';
export { PhysicsFrame } from './src/generated/protocol/PhysicsFrame';
export { BaselineRequest } from './src/generated/protocol/BaselineRequest';
export { PHYSICS_VERSION, toFixed } from './src/features/world/physics';
`;
const bundled = await build({ stdin: { contents: entry, resolveDir: client, loader: "ts" }, bundle: true, platform: "neutral", format: "esm", write: false, target: "es2022", logLevel: "silent" });
const m = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const { PacketId } = m;

const preview = JSON.parse(await readFile(path.resolve(client, "../content/preview.json"), "utf8"));
const HASH = preview.contentHash;
const MAP = preview.maps[0];
const CHARACTER = "11111111-1111-4111-8111-111111111111";
const ADMISSION = "22222222-2222-4222-8222-222222222222";
const HELLO_OPERATION = "33333333-3333-4333-8333-333333333333";
const ticket = { ticket: "ticket", worldId: 1, channelId: 1, characterId: CHARACTER, admissionId: ADMISSION };

const bytesOf = view => view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
const body = (type, value) => type.serialize(Object.assign(new type(), value));
class FakeSocket {
  binaryType = ""; readyState = 0; sent = []; closed = false;
  onopen = null; onmessage = null; onclose = null; onerror = null;
  send(data) { this.sent.push(m.decodePacket(bytesOf(data))); }
  close() { if (this.closed) return; this.closed = true; this.readyState = 3; this.onclose?.({}); }
  open() { this.readyState = 1; this.onopen?.({}); }
  deliver(id, sequence, requestId, payload) { this.onmessage?.({ data: bytesOf(m.encodePacket(id, sequence, requestId, payload)) }); }
  count(id) { return this.sent.filter(packet => packet.packetId === id).length; }
}

function harness(contentHash = HASH) {
  const socket = new FakeSocket();
  const log = { states: [], failures: [], closed: 0 };
  let world, movement;
  const machine = new m.SessionMachine({ connect: () => socket, contentHash: () => contentHash, operationId: () => HELLO_OPERATION, setTimer: () => 0, clearTimer: () => {} }, {
    authenticated: identity => world.session({ worldId: identity.worldId, channelId: identity.channelId, ownerEpoch: identity.ownerEpoch, contentHash }),
    closed: () => { log.closed++; },
    failure: error => log.failures.push(error.message),
    gap: () => world.sequenceGap(),
    state: state => log.states.push(state)
  });
  world = new m.WorldStore(baselineId => machine.send(PacketId.BaselineRequest, body(m.BaselineRequest, { baselineId })));
  movement = new m.MovementStore(() => preview, { focused: () => false, hidden: () => false, read: () => ({ left: false, right: false, up: false, down: false, jump: false }), clear: () => {} },
    { send: () => {}, recover: () => world.sequenceGap(), cleared: () => {}, debug: () => {} });
  machine.addListener({ session: identity => movement.session(identity.sessionGeneration), clear: () => movement.clear() });
  world.subscribe(state => { movement.project(state.baseline, state.actors, state.loading); if (state.baseline && !state.loading) machine.activate(); });
  const route = (id, decode, handle) => machine.router.register({ id, phase: "world", decode, handle });
  route(PacketId.MapEnter, m.decodeMapEnter, value => world.enter(value));
  route(PacketId.SnapshotChunk, m.decodeSnapshotChunk, value => world.snapshot(value));
  route(PacketId.MoveAck, m.decodeMoveAck, value => movement.acknowledge(value));
  return { socket, log, machine, world, movement };
}

const helloResult = (contentHash = HASH) => body(m.HelloResult, { accepted: true, protocolHash: m.ProtocolHash, contentHash, message: "", sessionGeneration: 0n, serverTick: 1n, operationId: HELLO_OPERATION, samples: [] });
const authResult = (generation, epoch) => body(m.AuthResult, { accepted: true, code: "active", characterId: CHARACTER, worldId: 1, channelId: 1, admissionId: ADMISSION, ownerEpoch: epoch, sessionGeneration: generation });
const mapKey = (baselineId, epoch) => ({ worldId: 1, channelId: 1, mapId: MAP.mapId, instanceId: "44444444-4444-4444-8444-444444444444", baselineId, ownerEpoch: epoch });
const mapEnter = (baselineId, epoch) => body(m.MapEnter, { ...mapKey(baselineId, epoch), selfSlot: 1, selfGeneration: 1, contentHash: HASH, serverTick: 10n, snapshotId: `55555555-5555-4555-8555-00000000000${baselineId}`, chunkCount: 1 });
const snapshot = (baselineId, epoch) => body(m.SnapshotChunk, { ...mapKey(baselineId, epoch), snapshotId: `55555555-5555-4555-8555-00000000000${baselineId}`, contentHash: HASH, chunkIndex: 0, chunkCount: 1,
  actors: [Object.assign(new m.ActorView(), { appearance: null, equipment: [], slot: 1, generation: 1, kind: 1, contentId: "character:character", name: "검사", x: 0, y: 0, revision: 1n, hp: 50, maxHp: 50, action: "stand" })] });
const moveAck = (baselineId, epoch, generation, tick) => body(m.MoveAck, { ...mapKey(baselineId, epoch), speedPercent: 100, jumpPercent: 100, skillRevision: 0n, effectRevision: 0n, sessionGeneration: generation, serverTick: tick, lastAcceptedInput: 0n,
  physicsVersion: m.PHYSICS_VERSION, contentHash: HASH, inputOrigin: null,
  state: Object.assign(new m.PhysicsFrame(), { x: m.toFixed(0), y: m.toFixed(0), vx: 0, vy: 0, footholdId: 0, climbingId: null, dropRemaining: 0, droppedFootholdId: 0, jumpHeld: false, dropHeld: false, action: "stand" }) });

// (c) 콘텐츠 hash가 다른 HelloResult에는 Authenticate를 보내지 않고 세션을 닫는다.
{
  const { socket, log, machine } = harness("client-content-hash");
  machine.connect(ticket);
  socket.open();
  assert.equal(socket.sent[0].packetId, PacketId.Hello);
  assert.equal(socket.sent[0].requestId, 1n);
  socket.deliver(PacketId.HelloResult, 1, 1n, helloResult(HASH));
  assert.equal(socket.count(PacketId.Authenticate), 0, "hash가 다른 서버에 인증 ticket을 보내면 안 된다.");
  assert.equal(socket.closed, true);
  assert.equal(machine.inWorld, false);
  assert.match(log.failures[0], /계약이 일치하지 않는다/);
}

// 정상 입장 흐름과 (b) 순번 공백의 baseline 재요청 한 번
const { socket, log, machine, world, movement } = harness();
machine.connect(ticket);
socket.open();
socket.deliver(PacketId.HelloResult, 1, 1n, helloResult());
const authenticate = socket.sent.find(packet => packet.packetId === PacketId.Authenticate);
assert.equal(authenticate?.requestId, 2n, "Authenticate는 requestId 2로 보낸다.");
socket.deliver(PacketId.AuthResult, 2, 2n, authResult(1n, 2n));
assert.equal(machine.state, "Entering");
socket.deliver(PacketId.MapEnter, 3, 0n, mapEnter(1n, 2n));
assert.equal(world.get().loading, true, "snapshot 전에는 반쪽 월드를 설치하지 않는다.");
socket.deliver(PacketId.SnapshotChunk, 4, 0n, snapshot(1n, 2n));
assert.equal(machine.state, "Active");
assert.deepEqual(log.states, ["Connecting", "Hello", "Authenticating", "Entering", "Active"]);
socket.deliver(PacketId.SnapshotChunk, 6, 0n, snapshot(1n, 2n));
socket.deliver(PacketId.SnapshotChunk, 8, 0n, snapshot(1n, 2n));
socket.deliver(PacketId.SnapshotChunk, 5, 0n, snapshot(1n, 2n));
const baselineRequests = socket.sent.filter(packet => packet.packetId === PacketId.BaselineRequest);
assert.equal(baselineRequests.length, 1, "연속 순번 공백은 baseline 재요청 하나로 이어져야 한다.");
assert.equal(log.failures.length, 0);

// (a) 인계로 SessionGeneration 2·OwnerEpoch 3이 된 뒤 과거 세대·epoch의 이동 확인은 store에 반영되지 않는다.
world.clear();
machine.rebind({ ...machine.identity, sessionGeneration: 2n, ownerEpoch: 3n });
world.session({ worldId: 1, channelId: 1, ownerEpoch: 3n, contentHash: HASH });
socket.deliver(PacketId.MapEnter, 9, 0n, mapEnter(2n, 3n));
socket.deliver(PacketId.SnapshotChunk, 10, 0n, snapshot(2n, 3n));
assert.equal(machine.state, "Active");
socket.deliver(PacketId.MoveAck, 11, 0n, moveAck(2n, 3n, 1n, 20n));
socket.deliver(PacketId.MoveAck, 12, 0n, moveAck(1n, 2n, 2n, 21n));
assert.equal(movement.acknowledgedBaselineId, 0n, "과거 SessionGeneration·OwnerEpoch의 이동 확인을 설치하면 안 된다.");
socket.deliver(PacketId.MoveAck, 13, 0n, moveAck(2n, 3n, 2n, 22n));
assert.equal(movement.acknowledgedBaselineId, 2n, "현재 세대의 이동 확인은 설치해야 한다.");
assert.equal(log.failures.length, 0);

console.log(JSON.stringify({ hashMismatchBlocksAuth: true, gapBaselineRequests: baselineRequests.length, staleGenerationIgnored: true, states: log.states }));
