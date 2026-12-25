import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const generated = path.join(root, 'artifacts', 'transport-ts');
execFileSync(process.execPath, [path.join(root, 'client/node_modules/typescript/bin/tsc'), '--target', 'ES2022', '--module', 'ES2022', '--moduleResolution', 'Bundler', '--strict', '--outDir', generated,
  ...['Hello', 'HelloResult', 'Ping', 'Pong', 'ProtocolError', 'PacketContract'].map(x => path.join(root, `client/src/generated/protocol/${x}.ts`)), path.join(root, 'client/src/protocolSafety.ts')], { cwd: root, stdio: 'inherit' });
// Parent artifacts have no package type; .js files are imported as ES modules.
const { writeFileSync } = await import('node:fs'); writeFileSync(path.join(generated, 'package.json'), '{"type":"module"}\n');
const load = name => import(pathToFileURL(path.join(generated, `generated/protocol/${name}.js`)));
const { Hello } = await load('Hello'); const { HelloResult } = await load('HelloResult');
const { Ping } = await load('Ping'); const { Pong } = await load('Pong'); const { ProtocolError } = await load('ProtocolError');
const { PacketId, ProtocolHash, encodePacket, decodePacket } = await load('PacketContract');
const { decodeSafe } = await import(pathToFileURL(path.join(generated, 'protocolSafety.js')));
const url = new URL(process.env.TEST_GATEWAY_URL ?? 'ws://127.0.0.1:25043/game');
if (url.protocol !== 'ws:') throw new Error('로컬 transport 검증은 loopback ws URL을 사용한다.');
const content = await fetch(process.env.TEST_CONTENT_URL ?? 'http://127.0.0.1:25042/api/content/preview').then(r => {
  assert.equal(r.status, 200); return r.json();
});
const contentHash = content.contentHash;
assert.equal(typeof contentHash, 'string');
const arrayBuffer = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

class RawSocket {
  messages = []; waiters = []; closed = false; pending = Buffer.alloc(0); ready = false;
  constructor(socket) {
    this.socket = socket;
    socket.on('data', data => { this.pending = Buffer.concat([this.pending, data]); if (this.ready) this.parse(); else this.flush(); });
    socket.on('close', () => { this.closed = true; this.flush(); });
    socket.on('error', () => { this.closed = true; this.flush(); });
  }
  flush() { for (const notify of this.waiters.splice(0)) notify(); }
  parse() {
    while (this.pending.length >= 2) {
      const opcode = this.pending[0] & 15;
      let length = this.pending[1] & 127, start = 2;
      assert.equal(this.pending[1] & 128, 0, '서버 WS frame은 mask하지 않는다.');
      if (length === 126) { if (this.pending.length < 4) return; length = this.pending.readUInt16BE(2); start = 4; }
      if (length === 127) { if (this.pending.length < 10) return; length = Number(this.pending.readBigUInt64BE(2)); start = 10; }
      assert.ok(length <= 65536, 'S2C frame 크기 상한이다.');
      if (this.pending.length < start + length) return;
      const bytes = this.pending.subarray(start, start + length); this.pending = this.pending.subarray(start + length);
      if (opcode === 2) this.messages.push(bytes);
      else if (opcode === 8) { this.closed = true; this.socket.end(); }
      else if (opcode === 9) this.send(bytes, 10);
      this.flush();
    }
  }
  send(bytes, opcode = 2, final = true) {
    const data = Buffer.from(bytes), mask = randomBytes(4);
    const headerLength = data.length < 126 ? 2 : data.length <= 65535 ? 4 : 10;
    const frame = Buffer.alloc(headerLength + 4 + data.length);
    frame[0] = (final ? 128 : 0) | opcode;
    frame[1] = 128 | (headerLength === 2 ? data.length : headerLength === 4 ? 126 : 127);
    if (headerLength === 4) frame.writeUInt16BE(data.length, 2);
    if (headerLength === 10) frame.writeBigUInt64BE(BigInt(data.length), 2);
    mask.copy(frame, headerLength);
    for (let i = 0; i < data.length; ++i) frame[headerLength + 4 + i] = data[i] ^ mask[i % 4];
    this.socket.write(frame);
  }
  async until(condition, timeout = 3000) {
    const deadline = Date.now() + timeout;
    while (!condition()) {
      const remaining = deadline - Date.now(); if (remaining <= 0) throw new Error('WS 응답 deadline을 초과했다.');
      await new Promise(resolve => {
        const notify = () => { clearTimeout(timer); const index = this.waiters.indexOf(notify); if (index >= 0) this.waiters.splice(index, 1); resolve(); };
        const timer = setTimeout(notify, remaining); this.waiters.push(notify);
      });
    }
  }
  async next() { await this.until(() => this.messages.length > 0 || this.closed); assert.ok(this.messages.length > 0, '응답 전에 연결이 닫혔다.'); return decodePacket(arrayBuffer(this.messages.shift())); }
  dispose() { this.socket.destroy(); }
}
async function connect(origin = 'http://127.0.0.1:25041') {
  const socket = net.createConnection({ host: url.hostname, port: Number(url.port || 80) });
  const client = new RawSocket(socket);
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
  socket.write(`GET ${url.pathname} HTTP/1.1\r\nHost: ${url.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\nOrigin: ${origin}\r\n\r\n`);
  await client.until(() => client.pending.includes('\r\n\r\n') || client.closed);
  const end = client.pending.indexOf('\r\n\r\n');
  assert.ok(end >= 0, 'handshake 응답이 없다.');
  const header = client.pending.subarray(0, end).toString(); client.pending = client.pending.subarray(end + 4);
  if (!header.startsWith('HTTP/1.1 101')) { client.dispose(); throw new Error(`Handshake 거절: ${header.split('\r\n')[0]}`); }
  client.ready = true; client.parse(); return client;
}
const operationId = '01234567-89ab-cdef-0123-456789abcdef';
function hello(hash = ProtocolHash) {
  const dto = new Hello(); dto.protocolHash = hash; dto.contentHash = contentHash; dto.label = '한글 Hello 🧁';
  dto.operationId = operationId; dto.clientTime = 9223372036854775807n; dto.samples = [-9223372036854775808n, 9007199254740993n];
  return encodePacket(PacketId.Hello, 1, 18446744073709551615n, Hello.serialize(dto));
}
async function accepted(client, fragmented = false) {
  const bytes = hello();
  if (fragmented) { client.send(bytes.subarray(0, 11), 2, false); client.send(bytes.subarray(11), 0, true); }
  else client.send(bytes);
  const response = await client.next(); assert.equal(response.packetId, PacketId.HelloResult);
  const value = decodeSafe(PacketId.HelloResult, response.body, HelloResult);
  assert.equal(value.accepted, true); assert.equal(value.message, '한글 Hello 🧁'); assert.equal(value.operationId, operationId);
  assert.deepEqual(value.samples, [-9223372036854775808n, 9007199254740993n]); assert.equal(response.requestId, 18446744073709551615n);
}
let client = await connect();
try {
  await accepted(client, true);
  await new Promise(resolve => setTimeout(resolve, 5500));
  assert.equal(client.closed, false, 'Hello를 승인한 정상 연결은 handshake deadline 뒤에도 유지한다.');
  let seq = 1;
  for (const [label, samples] of [['한글 Ping 🧁', [9223372036854775807n, -9007199254740993n]], [null, null], ['', []]]) {
    const dto = new Ping(); dto.clientTime = 9223372036854775807n; dto.operationId = operationId; dto.label = label; dto.samples = samples;
    client.send(encodePacket(PacketId.Ping, ++seq, BigInt(seq), Ping.serialize(dto)));
    const response = await client.next(); assert.equal(response.packetId, PacketId.Pong);
    const value = decodeSafe(PacketId.Pong, response.body, Pong);
    assert.equal(value.clientTime, dto.clientTime); assert.equal(value.operationId, operationId); assert.equal(value.label, label); assert.deepEqual(value.samples, samples);
    assert.ok(value.serverTick > 0n); assert.equal(response.requestId, BigInt(seq));
  }
} finally { client.dispose(); }
console.log('Transport PASS: 실제 WS fragment Hello 및 Gateway→TCP→GameNode→WS 한글/bigint/Guid/null/empty Ping 왕복');

client = await connect();
try { client.send(hello('invalid-schema')); const packet = await client.next(); assert.equal(packet.packetId, PacketId.ProtocolError); assert.equal(decodeSafe(packet.packetId, packet.body, ProtocolError).code, 'VersionMismatch'); }
finally { client.dispose(); }
console.log('Transport PASS: protocol schema hash 불일치 거절');
await assert.rejects(() => connect('https://untrusted.invalid'), /403/);
for (const [name, packet, opcode] of [
  ['Hello 이전 Ping', encodePacket(PacketId.Ping, 1, 0n, Ping.serialize(new Ping())), 2],
  ['지원하지 않는 flags', (() => { const b = hello(); b[20] = 1; return b; })(), 2],
  ['64KiB 초과', new Uint8Array(65537), 2],
  ['JSON text packet', Buffer.from('{}'), 1]
]) {
  client = await connect();
  try { client.send(packet, opcode); await client.until(() => client.closed); }
  finally { client.dispose(); }
  console.log(`Transport PASS: ${name} 연결 종료`);
}
client = await connect();
try { await client.until(() => client.closed, 6500); }
finally { client.dispose(); }
console.log('Transport PASS: 미완료 Hello deadline 5초 연결 종료');

if (process.argv.includes('--slow')) {
  const healthUrl = process.env.TEST_NODE_HEALTH_URL ?? 'http://127.0.0.1:25045/health';
  const initial = await fetch(healthUrl).then(r => r.json());
  client = await connect();
  let timer;
  try {
    await accepted(client);
    const dto = new Ping(); dto.label = 'x'.repeat(4096); dto.samples = Array(128).fill(9223372036854775807n);
    dto.operationId = operationId;
    const body = Ping.serialize(dto);
    let sequence = 1, sent = 0;
    client.socket.pause();
    // 60 packets/sec is below the Gateway rate limit. Only S2C consumption is paused.
    timer = setInterval(() => {
      if (client.closed) return;
      client.send(encodePacket(PacketId.Ping, ++sequence, BigInt(sequence), body)); ++sent;
    }, 1000 / 60);
    const deadline = Date.now() + 20000;
    let reclaimed = false;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 250));
      const status = await fetch(healthUrl).then(r => r.json());
      assert.equal(status.fatalError, null, 'slow receiver 때문에 frame loop가 중단되면 안 된다.');
      if (status.sessions <= initial.sessions && sent > 60) { reclaimed = true; break; }
    }
    clearInterval(timer);
    assert.equal(reclaimed, true, 'slow receiver는 byte backpressure 또는 send deadline으로 정리되어야 한다.');
    client.socket.resume();
    await client.until(() => client.closed);
    console.log(`Transport slow receiver PASS: 수신 중단, 약60pps/packet${body.length + 24}bytes, ${sent}개 입력 후 node session 회수와 frame loop 생존`);
  } finally { clearInterval(timer); client.socket.resume(); client.dispose(); }
  client = await connect();
  try { await accepted(client); } finally { client.dispose(); }
  console.log('Transport slow receiver PASS: backpressure 종료 뒤 새로운 정상 Hello 연결');
}
