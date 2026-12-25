// 개발 장면용 가짜 REST API와 가짜 연결(CL14, 개발 전용). 서버 없이 로그인 → 월드 → 채널 → 캐릭터 → 로딩 → 필드 흐름을 돈다.
// - FakeApi: ApiClient의 fetcher 자리에 넣는다. 계정·월드·채널(만석·점검 포함)·캐릭터(생성·삭제)·외형 선택지·ticket을 흉내 낸다.
//   비밀번호가 "wrongpass1"이면 invalid_credentials, 아이디가 "locked"면 login_locked, 만석 채널 ticket은 channel_full이다.
// - FakeTransport: Transport 자리에 넣는다. SessionMachine처럼 Connecting → Hello → Authenticating → Entering → Active 단계를 시간차로 밟고,
//   인증 뒤 FakeServer(가짜 게임 서버)로 맵 입장·자산 Full을 보낸다.
// 판정 근거가 아니다. 실제 계약은 CL30 E2E에서 실제 서버로 확인한다.
import type { ChannelView, CharacterView } from "../../../generated/api";
import type { GameClient, Transport } from "../../app/GameClient";
import type { SessionIdentity, SessionState, SessionTicket } from "../../net/SessionMachine";
import type { GameSenders, SessionControl } from "../../state/GameState";
import { FakeServer, loadFakeContent, type FakeCombatRules } from "./FakeServer";
import type { ItemRulePack } from "../../../features/inventory/rules";
import type { AbilityRulePack } from "../../../features/ability/types";
import type { ContentPreview } from "../../../content";

const APPEARANCES = {
  skins: [0, 1, 2, 3],
  faces: [20000, 20001, 20002, 21000, 21001, 21002, 20100, 20401, 20402, 21700, 21201],
  hairs: [30000, 30020, 30030, 31000, 31040, 31050].flatMap(hair => [0, 7, 3, 2].map(color => hair + color)),
  genders: [0, 1]
};

interface FakeAccount { username: string; password: string }

export class FakeApi {
  readonly accounts: FakeAccount[] = [{ username: "tester", password: "password1" }];
  loggedIn = false;
  characters: CharacterView[];
  channels: ChannelView[];
  /** 지연(ms). 로딩 표시를 볼 수 있게 조금 늦춘다 */
  delayMs = 120;

  constructor() {
    const state = (level: number, job: number, mapId: number) => ({
      mapId, x: 0, y: 0, hp: 50 + level * 20, mp: 20 + level * 8, maxHp: 50 + level * 20, maxMp: 20 + level * 8, level, job, exp: "0", mesos: "1200",
      ap: 0, sp: 0, strength: 12 + level, dexterity: 6 + level, intelligence: 4, luck: 4, statsRevision: "1"
    });
    this.characters = [
      { characterId: "6d1f5b2a-0000-4000-8000-00000000c011", accountId: "a", worldId: 1, name: "시럽용사", appearance: { skin: 0, face: 20000, hair: 30000, gender: 0 }, state: state(8, 100, 100010000), revision: "1", isActive: false },
      { characterId: "6d1f5b2a-0000-4000-8000-00000000c012", accountId: "a", worldId: 1, name: "달빛궁수", appearance: { skin: 1, face: 21001, hair: 31047, gender: 1 }, state: state(15, 300, 100010000), revision: "1", isActive: false },
      { characterId: "6d1f5b2a-0000-4000-8000-00000000c013", accountId: "a", worldId: 1, name: "초록마법", appearance: { skin: 2, face: 20402, hair: 30033, gender: 0 }, state: state(3, 0, 100010000), revision: "1", isActive: false }
    ];
    const channel = (id: number, population: number, state = "open"): ChannelView => ({
      worldId: 1, channelId: id, capacity: 100, pending: 0, active: population, state, revision: "1", updatedAt: "0", number: id, status: state, population,
      congestion: population >= 100 ? "full" : population >= 80 ? "busy" : "normal"
    });
    this.channels = [channel(1, 42), channel(2, 85), channel(3, 100), channel(4, 12), channel(5, 0, "maintenance"), channel(6, 61), channel(7, 30), channel(8, 5)];
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input), location.origin);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    await new Promise(resolve => setTimeout(resolve, this.delayMs));
    const ok = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "Content-Type": "application/json" } });
    const fail = (status: number, code: string) => new Response(JSON.stringify({ code, message: code }), { status, headers: { "Content-Type": "application/json" } });
    const path = url.pathname;
    if (path === "/api/auth/csrf") return ok({ csrfToken: "dev" });
    const rules = /^\/api\/content\/rules\/([a-z]+)$/.exec(path);
    if (rules) return fetch(`/__sirup-dev/content/rules/${rules[1]}.json`);
    if (path === "/api/accounts" && method === "POST") {
      if (this.accounts.some(account => account.username === body.username)) return fail(409, "account_exists");
      if (!body.eulaAccepted) return fail(400, "eula_required");
      this.accounts.push({ username: String(body.username), password: String(body.password) });
      return ok({ created: true });
    }
    if (path === "/api/auth/login") {
      if (body.username === "locked") return fail(429, "login_locked");
      if (!this.accounts.some(account => account.username === body.username && account.password === body.password)) return fail(401, "invalid_credentials");
      this.loggedIn = true;
      return ok({ ok: true });
    }
    if (!this.loggedIn) return fail(401, "unauthenticated");
    if (path === "/api/auth/logout") { this.loggedIn = false; return ok({}); }
    if (path === "/api/worlds") return ok([{ worldId: 1, name: "시럽 월드", state: "open" }, { worldId: 2, name: "구름 월드", state: "maintenance" }]);
    if (path === "/api/worlds/1/channels") return ok(this.channels);
    if (path === "/api/worlds/1/characters") return ok(this.characters);
    if (path === "/api/characters/appearance-options") return ok(APPEARANCES);
    if (path === "/api/characters" && method === "POST") {
      if (this.characters.some(character => character.name === body.name)) return fail(409, "character_name_exists");
      const base = this.characters[0];
      this.characters.push({ ...base, characterId: crypto.randomUUID(), name: String(body.name), appearance: { skin: Number(body.skin), face: Number(body.face), hair: Number(body.hair), gender: Number(body.gender) }, state: { ...base.state, level: 1, job: 0 } });
      return ok({ created: true });
    }
    const character = /^\/api\/characters\/([0-9a-f-]+)(\/inventory)?$/.exec(path);
    if (character && method === "DELETE" && this.characters.some(value => value.characterId === character[1] && value.isActive)) return fail(409, "character_active");
    if (character && method === "DELETE") { this.characters = this.characters.filter(value => value.characterId !== character[1]); return ok({ deleted: true }); }
    if (character?.[2]) {
      const equips = character[1].endsWith("c012") ? [1040002, 1060002, 1072001, 1452000] : character[1].endsWith("c013") ? [1040002, 1060002] : [1040002, 1060002, 1072001, 1302000];
      return ok({ revision: "1", capacity: { equipment: 24, use: 24, setup: 24, etc: 24, cash: 24 }, items: equips.map((itemId, index) => ({ instanceId: `e${index}`, itemId, category: 1, slot: [-5, -6, -7, -11][index], quantity: 1 })) });
    }
    if (path === "/api/game-tickets" && method === "POST") {
      const channel = this.channels.find(value => value.channelId === body.channelId);
      if (!channel || channel.state !== "open") return fail(409, "channel_closed");
      if (channel.population >= channel.capacity) return fail(409, "channel_full");
      return ok({ ticket: "dev-ticket", admissionId: crypto.randomUUID(), worldId: body.worldId, channelId: body.channelId, characterId: body.characterId, expiresAt: "0" });
    }
    return fail(404, "invalid_request");
  };
}

export interface FakeData { preview: ContentPreview; combat: FakeCombatRules; items: ItemRulePack; abilities: AbilityRulePack }

export class FakeTransport implements Transport {
  readonly control: SessionControl;
  readonly senders: GameSenders;
  private server: FakeServer | undefined;
  private connected = false;
  private leavingValue = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  /** 단계 사이 간격(ms) */
  stepMs = 260;

  constructor(private readonly client: GameClient, private readonly data: Promise<FakeData>) {
    this.control = {
      connected: () => this.connected,
      canSend: () => this.connected && !this.leavingValue,
      leaving: () => this.leavingValue,
      pause: reason => { for (const listener of client.state.sessionListeners()) if (!listener.reasons || listener.reasons.has(reason)) listener.pause?.(reason); },
      resume: reason => { for (const listener of client.state.sessionListeners()) if (!listener.reasons || listener.reasons.has(reason)) listener.resume?.(reason); },
      activate: () => { if (this.connected) client.sessionState("Active"); }
    };
    const forward = <K extends "combat" | "inventory" | "npc" | "ability">(key: K): GameSenders[K] => new Proxy({} as object, {
      get: (_, name: string) => (...args: unknown[]) => { const target = this.server?.[key] as unknown as Record<string, (...a: unknown[]) => void> | undefined; target?.[name]?.(...args); }
    }) as GameSenders[K];
    this.senders = {
      moveInput: input => this.server?.moveInput(input),
      baselineRequest: id => this.server?.baselineRequest(id),
      portalUse: value => this.server?.portalUse(value),
      emotionUse: value => this.server?.emotionUse(value),
      combat: forward("combat"), inventory: forward("inventory"), npc: forward("npc"), ability: forward("ability"),
      social: { use: (binding, intent) => this.server?.social.use(binding, intent), request: binding => this.server?.social.request(binding), ack: (binding, eventId) => this.server?.social.ack(binding, eventId) },
      worldAdmin: (binding, intent, readOnly, requestFull) => this.server?.worldAdmin(binding, intent, readOnly, requestFull),
      characterInfo: value => this.server?.characterInfo(value)
    };
  }

  get fakeServer(): FakeServer | undefined { return this.server; }

  /** 가짜 서버 tick(개발 장면 RenderLoop tick에서 부른다) */
  tick(): void { this.server?.tick(); }

  connect(ticket: SessionTicket, _recovering: boolean): void {
    const step = (state: SessionState, delay: number, then?: () => void) => this.timers.push(setTimeout(() => { this.client.sessionState(state); then?.(); }, delay));
    this.client.sessionState("Connecting");
    step("Hello", this.stepMs);
    step("Authenticating", this.stepMs * 2, () => void this.data.then(data => this.authenticate(ticket, data)));
  }

  private authenticate(ticket: SessionTicket, data: FakeData): void {
    const character = this.client.session.character;
    const identity: SessionIdentity = { worldId: ticket.worldId, channelId: ticket.channelId, characterId: ticket.characterId, admissionId: ticket.admissionId, sessionGeneration: 1n, ownerEpoch: 1n };
    this.connected = true;
    this.leavingValue = false;
    this.client.session.setInWorld(true);
    for (const listener of this.client.state.sessionListeners()) listener.session?.(identity);
    this.client.authenticated(identity, false);
    this.client.sessionState("Entering");
    this.server = new FakeServer({ preview: data.preview, mapId: character?.state.mapId ?? 100010000, combat: data.combat, items: data.items, abilities: data.abilities, now: () => performance.now(), name: character?.name, characterId: ticket.characterId, start: { x: -760, y: 300 }, otherPlayer: true, contactDamage: false,
      // 개발 확인용 URL 값: hp=낮은 HP 시작, quest=1 진행 중 퀘스트 하나
      startHp: Number(new URLSearchParams(location.search).get("hp")) || undefined,
      quests: new URLSearchParams(location.search).has("quest") ? [{ questId: 2, status: 1, record: "", generation: 1n, completedAt: 0n, kills: [{ mobId: 100100, count: 3 }, { mobId: 120100, count: 1 }] }] : undefined });
    this.server.attach(this.client.state);
    this.timers.push(setTimeout(() => this.server?.start(), this.stepMs));
  }

  leave(): void {
    this.leavingValue = true;
    this.client.sessionState("Leaving");
    this.timers.push(setTimeout(() => this.close(), this.stepMs));
  }

  close(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    const wasInWorld = this.connected;
    this.connected = false;
    this.server = undefined;
    for (const listener of this.client.state.sessionListeners()) listener.clear?.();
    this.client.sessionState("Closed");
    this.client.closed(wasInWorld);
  }
}

export function fakeData(): Promise<FakeData> { return loadFakeContent(); }

/** `/play/?fake=1`: 정식 앱을 가짜 API·가짜 연결로 돌리는 클라이언트(개발 전용) */
export async function createFakeClient(): Promise<{ client: GameClient; tick(): void }> {
  const { GameClient } = await import("../../app/GameClient");
  const { ApiClient } = await import("../../net/ApiClient");
  const api = new FakeApi();
  const data = fakeData();
  let transport: FakeTransport | undefined;
  const client = new GameClient({
    api: new ApiClient(api.fetch),
    contentFetcher: api.fetch,
    loadPreview: async () => (await data).preview,
    transport: owner => (transport = new FakeTransport(owner, data))
  });
  Object.assign(window, { __sirupFake: { api, client, get transport() { return transport; } } });
  return { client, tick: () => transport?.tick() };
}
