// HUD 상태 규칙의 결함 검사다(CL15, 계획 10.3). DB·socket·브라우저를 쓰지 않는다.
// 잡는 결함:
// - 채팅: 중복 eventId를 두 번 기록하거나, 중복이라고 ACK를 빠뜨려 서버가 같은 채팅을 계속 다시 보냄. 다른 맵·세션 바인딩의 채팅·결과를 받음.
//   로그가 1,000줄을 넘어 계속 자람. social_io_busy 결과에서 요청을 버려 Full 복구 뒤 다시 보내지 않음.
// - EXP 퍼센트: 큰 경험치에서 부동소수 반올림으로 레벨업 직전이 100.00%로 보임.
// - 채팅 명령: `/w 이름 내용`에서 받는 사람과 내용을 잘못 나눔.
// - 퀵슬롯: 칸끼리 끌어 놓을 때 교환하지 않고 한쪽을 잃음.
// 사용: node client/scripts/verify-hud.mjs
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const clientDir = fileURLToPath(new URL("..", import.meta.url));
const source = `
import { SocialStore, ChatChannel, CHAT_LOG_LIMIT } from './src/game/state/stores/SocialStore';
import { SocialFull } from './src/generated/protocol/SocialFull';
import { SocialChat } from './src/generated/protocol/SocialChat';
import { SocialResult } from './src/generated/protocol/SocialResult';
import { expPercent } from './src/game/ui/hud/ExpBar';
import { parseChat } from './src/game/ui/hud/ChatInput';
import { dropBinding } from './src/game/ui/hud/QuickSlots';
const ensure = (value: unknown, message: string) => { if (!value) throw new Error(message); };
const equal = (actual: unknown, expected: unknown, message: string) => { const a = JSON.stringify(actual), e = JSON.stringify(expected); if (a !== e) throw new Error(message + ': ' + a + ' != ' + e); };

// ---- SocialStore ----
const sent: string[] = [], acks: string[] = [], requests: number[] = [];
let poll = () => {};
let clock = 0;
const store = new SocialStore({ use: (_, intent) => sent.push(intent.operationId), request: () => requests.push(1), ack: (_, id) => acks.push(id) }, (_, fn) => { poll = fn; return () => {}; }, () => clock);
const me = '00000000-0000-0000-0000-000000000001';
const baseline = { worldId: 1, channelId: 1, mapId: 100000000, instanceId: '00000000-0000-0000-0000-000000000000', baselineId: 7n, ownerEpoch: 3n } as any;
store.session(5n, me);
store.project(baseline, false);
const bind = { baselineId: 7n, sessionGeneration: 5n, ownerEpoch: 3n };
const chat = (eventId: string, extra: object = {}) => Object.assign(new SocialChat(), { eventId, messageId: eventId, senderCharacterId: 'x', senderName: 'a', channel: 0, text: 'hi', membershipRevision: 1n, senderSlot: 0, senderGeneration: 0, ...bind, ...extra });
store.chat(chat('e1')); store.chat(chat('e1'));
equal(store.get().log.length, 1, '중복 채팅은 한 번만 기록한다');
equal(acks, ['e1', 'e1'], '중복 채팅도 ACK한다(서버 재전송 중단)');
store.chat(chat('e2', { baselineId: 6n }));
equal(store.get().log.length, 1, '다른 baseline의 채팅은 받지 않는다');
equal(acks.length, 2, '받지 않은 채팅은 ACK하지 않는다');
for (let i = 0; i < CHAT_LOG_LIMIT + 50; i++) store.chat(chat('bulk' + i));
equal(store.get().log.length, CHAT_LOG_LIMIT, '로그는 최근 1,000줄만 둔다');
equal(store.get().log.at(-1)!.id, 'bulk' + (CHAT_LOG_LIMIT + 49), '가장 최근 줄이 마지막이다');
// Full 전에는 보내지 않는다. Full 후 한 번에 하나.
ensure(!store.sendChat(ChatChannel.Local, 'x'), 'Full 전에는 보내지 않는다');
const full = Object.assign(new SocialFull(), { ...baseline, characterId: me, sessionGeneration: 5n, revision: 1n, buddies: [], invitations: [], partyId: '00000000-0000-0000-0000-000000000000', leaderCharacterId: '00000000-0000-0000-0000-000000000000', partyMembers: [], snapshotId: '00000000-0000-0000-0000-0000000000a1', chunkIndex: 0, chunkCount: 1, buddyCapacity: 20 });
store.full(full);
ensure(store.sendChat(ChatChannel.Local, '안녕'), 'Full 후에는 보낸다');
ensure(!store.sendChat(ChatChannel.Local, '또'), '응답 전 두 번째 요청은 보내지 않는다');
const op = store.get().pending!.operationId;
const result = (code: string, accepted: boolean, extra: object = {}) => Object.assign(new SocialResult(), { operationId: op, accepted, code, revision: 1n, ...bind, ...extra });
store.result(result('Committed', true, { sessionGeneration: 4n }));
ensure(store.get().pending, '다른 세션의 결과로 요청을 끝내지 않는다');
store.result(result('social_io_busy', false));
ensure(store.get().pending?.operationId === op, 'social_io_busy면 같은 요청을 유지한다');
store.project({ ...baseline, baselineId: 8n }, false);
store.full(Object.assign(new SocialFull(), full, { baselineId: 8n, snapshotId: '00000000-0000-0000-0000-0000000000a2' }));
equal(sent.filter(id => id === op).length, 2, '새 맵 Full을 받으면 유지한 요청을 다시 보낸다');
// 2초 주기 Full 조회
const before = requests.length; poll(); poll(); clock = 2500; poll();
equal(requests.length - before, 2, 'Full 조회는 2초 간격이다');

// ---- EXP 퍼센트 ----
equal(expPercent(999_999_999_999n, 1_000_000_000_000n), '99.99', '레벨업 직전은 100.00%가 아니다');
equal(expPercent(1n, 3n), '33.33', '소수 둘째 자리 내림');
equal(expPercent(5n, 0n), '0.00', '필요 경험치 0');

// ---- 채팅 명령 ----
equal(parseChat('/w 달빛궁수 같이 가요', ChatChannel.Local, ''), { channel: ChatChannel.Whisper, target: '달빛궁수', text: '같이 가요' }, '/w 이름 내용');
equal(parseChat('/w 달빛궁수', ChatChannel.Local, '').text, '', '/w 이름만 있으면 내용 없음');
equal(parseChat('/p 모여요', ChatChannel.Local, '').channel, ChatChannel.Party, '/p 파티');
equal(parseChat('그냥 말', ChatChannel.Buddy, ''), { channel: ChatChannel.Buddy, text: '그냥 말', target: '' }, '명령이 아니면 고른 대상');

// ---- 퀵슬롯 교환 ----
const map = { Home: { kind: 'skill', id: 1001 }, Delete: { kind: 'item', id: 2000000 } } as any;
equal(dropBinding(map, 'Home', { kind: 'quickslot', data: { code: 'Delete' } }), { Home: { kind: 'item', id: 2000000 }, Delete: { kind: 'skill', id: 1001 } }, '칸끼리 교환');
equal(dropBinding(map, 'End', { kind: 'quickslot', data: { code: 'Delete' } }), { Home: { kind: 'skill', id: 1001 }, End: { kind: 'item', id: 2000000 } }, '빈 칸으로 옮기면 원래 칸은 빈다');
equal(dropBinding(map, 'Home', { kind: 'npc', data: {} }), undefined, '배치할 수 없는 것');
console.log('hud checks passed');
`;
const result = await build({ stdin: { contents: source, resolveDir: clientDir, loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false, target: "es2022", jsx: "automatic", jsxImportSource: "preact", loader: { ".css": "empty" }, define: { "import.meta.env": '{"DEV":false,"MODE":"check"}' }, logLevel: "error" });
try { await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64")); }
catch (error) { console.error("verify-hud FAIL: " + error.message); process.exitCode = 1; }
