// 개발 장면용 가짜 서버다(CL11~CL15, 개발 전용). 서버·DB 없이 정식 클라이언트의 실제 store(GameState)와 조작·연출을 돌린다.
//
// - GameSenders를 구현한다. 명령을 받으면 서버처럼 검사하고 GameState.receive*로 결과·Full·Delta를 넣는다.
// - 서버 규칙을 흉내 낸 것이다. 판정 근거가 아니고 화면 확인용이다. 서버 계약은 CL30 E2E에서 실제 서버로 확인한다.
// - 이동: 같은 공유 물리(stepTick)로 입력을 적용하고 매 tick MoveAck를 보낸다(예측과 같은 결과라 보정이 없다).
// - 전투: 기본 공격 범위·쿨다운(CombatSystem.Attack과 같은 식), 피해·치명타·빗나감(임의), 처치 → 경험치·레벨업·드롭.
// - 자산: 줍기 → 인벤토리·메소, 포션 사용 → HP, 스킬 사용 → MP·쿨다운·버프. 바뀔 때마다 Inventory·Ability·Combat Full을
//   같은 revision으로 함께 보내 store의 표시 보류 규칙을 통과시킨다.
// 이름은 content의 임시 이름이다. 수치는 combat.json(몹 HP·경험치·드롭)과 이 파일의 자체 값이다.
import type { ContentPreview, MapContent } from "../../../content";
import { createState, fromFixed, PHYSICS_VERSION, stepTick, worldFromMap, type PhysicsState, type PhysicsWorld } from "../../../features/world/physics";
import type { GrowthStats, WorldDrop } from "../../../features/world/combatProjection";
import type { ActorChange, ActorProjection, MapKey } from "../../../features/world/projection";
import type { InventoryCapacity, InventoryItem, ItemStats } from "../../../features/inventory/projection";
import type { InventoryIntent } from "../../../features/inventory/view";
import type { ItemRulePack } from "../../../features/inventory/rules";
import type { AbilityBuff, AbilityCooldown, AbilityIntent, AbilityRulePack } from "../../../features/ability/types";
import type { NpcOpenIntent } from "../../state/stores/NpcStore";
import type { QuestState } from "../../../features/npc/types";
import type { DropEventPart, EffectPart, EffectTargetPart } from "../../state/eventsFromPackets";
import type { BoundInput } from "../../state/stores/MovementStore";
import type { CommandBinding, GameSenders, GameState } from "../../state/GameState";
import { SocialFull } from "../../../generated/protocol/SocialFull";
import { SocialResult } from "../../../generated/protocol/SocialResult";
import { SocialChat } from "../../../generated/protocol/SocialChat";
import { SocialInvitationView } from "../../../generated/protocol/SocialInvitationView";
import { WorldAdminFull } from "../../../generated/protocol/WorldAdminFull";
import { WorldNoticeView } from "../../../generated/protocol/WorldNoticeView";
import type { SocialIntent } from "../../../generated/protocol/SocialIntent";

export const FAKE_CHARACTER_ID = "6d1f5b2a-0000-4000-8000-00000000c011";
const ZERO_GUID = "00000000-0000-0000-0000-000000000000";
const TICK_MS = 50;
const SELF_SLOT = 0;

export interface FakeCombatRules {
  mobs: { mobId: number; name: string; level: number; maxHp: number; exp: number; provisional?: { walkPixelsPerSecond?: number; respawnMilliseconds?: number } }[];
  growth: { expToNext: number[] };
  drops: { chanceDenominator: number; mobs: { mobId: number; entries: { isMesos: boolean; itemId: number; min: number; max: number; chance: number }[] }[] };
  testPolicy: { meleeRangePixels: number; rangedRangePixels: number; verticalRangePixels: number; attackCooldownMilliseconds: number };
}

export interface FakeServerOptions {
  preview: ContentPreview;
  mapId: number;
  combat: FakeCombatRules;
  items: ItemRulePack;
  abilities: AbilityRulePack;
  /** 가짜 서버 시계(ms). 개발 장면의 RenderLoop 시계와 같아야 한다. */
  now(): number;
  /** 시작 위치(없으면 character spawn) */
  start?: { x: number; y: number };
  seed?: number;
  /** 몹 이동을 멈춘다(정지 화면 캡처) */
  frozenMobs?: boolean;
  name?: string;
  /** 입장 캐릭터 ID(기본 FAKE_CHARACTER_ID). 자산 Full의 characterId가 세션과 같아야 store가 설치한다 */
  characterId?: string;
  /** 다른 캐릭터 하나가 근처 몹을 공격한다(S2 연출 확인, CL12) */
  otherPlayer?: boolean;
  /** 몹 접촉 피해(AttackResult Kind 2, CL12) */
  contactDamage?: boolean;
  /** 시작 HP(사망 연출 확인) */
  startHp?: number;
  /** 진행 중 퀘스트(퀘스트 도우미 확인) */
  quests?: QuestState[];
}

interface SimMob {
  slot: number;
  generation: number;
  contentId: string;
  mobId: number;
  name: string;
  x: number;
  y: number;
  footholdId: number;
  minX: number;
  maxX: number;
  facing: -1 | 1;
  hp: number;
  maxHp: number;
  revision: bigint;
  action: string;
  state: "walk" | "idle" | "hit" | "dead" | "gone";
  timer: number;
  speed: number;
  spawnX: number;
  respawnTicks: number;
}

interface SimNpc { slot: number; contentId: string; name: string; x: number; y: number; facing: -1 | 1 }

const zeroStats = (): ItemStats => ({ strength: 0, dexterity: 0, intelligence: 0, luck: 0, maxHp: 0, maxMp: 0, weaponAttack: 0, magicAttack: 0, physicalDefense: 0, magicDefense: 0, accuracy: 0, avoidability: 0, hands: 0, speed: 0, jump: 0 });

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class FakeServer implements GameSenders {
  readonly key: MapKey;
  readonly generation = 1n;
  readonly characterId: string;
  readonly map: MapContent;
  private state!: GameState;
  private readonly world: PhysicsWorld;
  private physics: PhysicsState;
  private lastAccepted = 0n;
  private tickValue = 100n;
  private readonly mobs = new Map<number, SimMob>();
  private readonly npcs: SimNpc[] = [];
  private selfRevision = 1n;
  private selfFacing: -1 | 1 = -1;
  private readonly drops = new Map<string, WorldDrop>();
  private items: InventoryItem[] = [];
  private learned: { skillId: number; level: number }[] = [{ skillId: 1001, level: 1 }, { skillId: 1002, level: 1 }];
  private stats: GrowthStats;
  private inventoryRevision = 1n;
  private skillRevision = 1n;
  private effectRevision = 1n;
  private lastCastSequence = 0n;
  private cooldowns: AbilityCooldown[] = [];
  private buffs: AbilityBuff[] = [];
  private nextAttackAt = 0;
  private readonly random: () => number;
  private readonly capacity: InventoryCapacity = { equipment: 24, use: 24, setup: 24, etc: 24, cash: 24 };
  private started = false;
  /** 응답 대기열. 실제 네트워크처럼 다음 서버 tick에 보낸다(store 안에서 동기 재진입하지 않게). */
  private outbox: (() => void)[] = [];
  /** 이번 tick의 S2 효과·S5 드롭 사건(tick 끝에 묶어 보낸다) */
  private effects: EffectPart[] = [];
  private dropEvents: DropEventPart[] = [];
  private other: { slot: number; generation: number; x: number; y: number; facing: -1 | 1; revision: bigint; nextAttackAt: number; minX: number; maxX: number } | undefined;
  private nextContactAt = 0;
  /** 개발 overlay용 기록 */
  readonly log: string[] = [];
  private get quests(): QuestState[] { return this.options.quests ?? []; }

  constructor(private readonly options: FakeServerOptions) {
    const map = options.preview.maps.find(value => value.mapId === options.mapId);
    if (!map) throw new Error(`content에 맵 ${options.mapId}가 없다`);
    this.map = map;
    this.characterId = options.characterId ?? FAKE_CHARACTER_ID;
    this.key = { worldId: 1, channelId: 1, mapId: map.mapId, instanceId: ZERO_GUID, baselineId: 1n, ownerEpoch: 1n };
    this.world = worldFromMap(map);
    const spawn = options.start ?? map.spawns.find(value => value.contentId.startsWith("character:")) ?? { x: map.footholds[0].x1 + 40, y: map.footholds[0].y1 };
    this.physics = createState(this.world, spawn.x, spawn.y);
    this.random = mulberry32(options.seed ?? 11);
    this.stats = {
      level: 8, job: 0, exp: 30n, expToNext: BigInt(options.combat.growth.expToNext[7] ?? 840), mesos: 1250n,
      hp: options.startHp ?? 380, mp: 120, maxHp: 380, maxMp: 120, ap: 5, sp: 3, strength: 35, dexterity: 22, intelligence: 4, luck: 4, statsRevision: 1n
    };
    const item = (itemId: number, slot: number, quantity = 1): InventoryItem => ({
      instanceId: crypto.randomUUID(), itemId, category: this.category(itemId), slot, quantity, flags: 0, expiresAt: 0n, upgradeSlots: 7, scrollLevel: 0,
      stats: { ...zeroStats(), weaponAttack: itemId === 1302000 ? 17 : 0, physicalDefense: itemId < 1300000 ? 3 : 0 }
    });
    this.items = [item(1040002, -5), item(1060002, -6), item(1072001, -7), item(1302000, -11), item(2000000, 1, 30), item(2000003, 2, 12), item(4000019, 1, 3),
      // CL17 창 확인용: 가방 장비·주문서
      item(1002067, 1), item(1082003, 2), item(2043001, 3, 2)];
  }

  /** GameState가 만들어진 뒤 부른다(서로 참조한다). */
  attach(state: GameState): void { this.state = state; }

  get selfName(): string { return this.options.name ?? "시험 모험가"; }
  get serverTick(): bigint { return this.tickValue; }

  /** 맵 입장: baseline·snapshot·자산 Full을 보낸다. */
  start(): void {
    this.started = true;
    let slot = 1;
    for (const spawn of this.map.spawns) {
      if (spawn.contentId.startsWith("mob:")) {
        const mobId = Number(spawn.contentId.slice(4));
        const rule = this.options.combat.mobs.find(value => value.mobId === mobId);
        const foothold = this.map.footholds.find(value => value.id === spawn.footholdId) ?? this.map.footholds.find(value => spawn.x >= value.x1 && spawn.x <= value.x2);
        const minX = foothold ? Math.min(foothold.x1, foothold.x2) + 16 : spawn.x - 80;
        const maxX = foothold ? Math.max(foothold.x1, foothold.x2) - 16 : spawn.x + 80;
        const maxHp = rule?.maxHp ?? 30;
        this.mobs.set(slot, {
          slot, generation: 1, contentId: spawn.contentId, mobId, name: rule?.name ?? spawn.contentId, x: spawn.x, y: spawn.y, footholdId: foothold?.id ?? 0,
          minX, maxX, facing: this.random() < 0.5 ? -1 : 1, hp: maxHp, maxHp, revision: 1n, action: "idle", state: "idle", timer: Math.floor(this.random() * 40),
          speed: (rule?.provisional?.walkPixelsPerSecond ?? 35) * TICK_MS / 1000, spawnX: spawn.x, respawnTicks: Math.round((rule?.provisional?.respawnMilliseconds ?? 5000) / TICK_MS)
        });
        slot += 1;
      } else if (spawn.contentId.startsWith("npc:")) {
        const content = this.options.preview.actors.find(actor => actor.contentId === spawn.contentId);
        this.npcs.push({ slot: slot++, contentId: spawn.contentId, name: content?.name ?? spawn.contentId, x: spawn.x, y: spawn.y, facing: -1 });
      }
    }
    if (this.options.otherPlayer) {
      const self = this.position;
      const ground = this.map.footholds.find(f => self.x >= Math.min(f.x1, f.x2) && self.x <= Math.max(f.x1, f.x2) && Math.abs(this.surfaceY(f.id, self.x, self.y) - self.y) < 4);
      this.other = { slot: 950, generation: 1, x: self.x + 160, y: self.y, facing: -1, revision: 1n, nextAttackAt: 0,
        minX: ground ? Math.min(ground.x1, ground.x2) + 20 : self.x - 200, maxX: ground ? Math.max(ground.x1, ground.x2) - 20 : self.x + 300 };
      this.other.y = ground ? this.surfaceY(ground.id, this.other.x, self.y) : self.y;
    }
    const baseline = { ...this.key, selfSlot: SELF_SLOT, selfGeneration: 1, contentHash: this.options.preview.contentHash, serverTick: this.tickValue, snapshotId: crypto.randomUUID(), chunkCount: 1 };
    this.state.receiveMapEnter(baseline);
    this.state.receiveSnapshot({ ...this.key, snapshotId: baseline.snapshotId, contentHash: baseline.contentHash, chunkIndex: 0, chunkCount: 1, actors: this.actorViews() });
    this.publishAssets(ZERO_GUID, "enter");
    this.publishNpc(ZERO_GUID);
    this.ack();
  }

  /** 서버 tick 하나(50ms). 개발 장면의 RenderLoop tick에서 부른다. */
  tick(): void {
    if (!this.started) return;
    this.tickValue += 1n;
    const pending = this.outbox;
    this.outbox = [];
    for (const send of pending) send();
    const changes: ActorChange[] = [];
    if (!this.options.frozenMobs) for (const mob of this.mobs.values()) this.stepMob(mob, changes);
    if (this.other) this.stepOther(changes);
    for (let i = 0; i < changes.length; i += 16) this.state.receiveDeltaBatch(changes.slice(i, i + 16));
    if (this.options.contactDamage) this.contact();
    this.expireDrops();
    this.flushPresentation();
    this.ack();
  }

  // ---- GameSenders ----

  moveInput(input: BoundInput): void {
    if (!this.binds(input) || input.inputSequence <= this.lastAccepted) return;
    this.physics = stepTick(this.world, this.physics, input);
    this.lastAccepted = input.inputSequence;
    if (input.horizontal !== 0 && this.physics.climbingId === null) this.selfFacing = input.horizontal > 0 ? 1 : -1;
  }

  baselineRequest(_baselineId: bigint): void {
    this.log.push("baseline 재요청");
  }

  portalUse(value: CommandBinding & { intentId: string; portalId: string }): void {
    // 맵 이동은 이 장면에서 하지 않는다. 같은 맵에 남는 거절 결과다.
    this.log.push(`포탈 ${value.portalId} 요청 → 개발 장면은 맵을 바꾸지 않는다`);
    this.later(() => this.state.receivePortalResult({ ...this.key, intentId: value.intentId, accepted: false, code: "dev_scene_portal" }));
  }

  emotionUse(value: CommandBinding & { emotion: number }): void {
    this.log.push(`표정 ${value.emotion}`);
    // 서버는 S2 Kind5로 자신을 포함한 AOI에 보낸다.
    this.later(() => this.effects.push(this.effect(5, SELF_SLOT, 1, { value: value.emotion })));
  }

  readonly combat: GameSenders["combat"] = {
    attack: value => this.later(() => this.attack(value)),
    pickup: value => this.later(() => this.pickup(value.operationId, value.dropId)),
    revive: value => this.later(() => this.revive(value.intentId)),
    pickupQuery: value => this.log.push(`줍기 조회 ${value.operationId.slice(0, 8)}`)
  };

  readonly inventory: GameSenders["inventory"] = {
    use: value => this.later(() => value.intent.action === 3 ? this.useItem(value.intent) : this.inventoryAction(value.intent)),
    query: value => this.log.push(`인벤토리 조회 ${value.intent.operationId.slice(0, 8)}`),
    full: () => this.later(() => this.publishAssets(ZERO_GUID, "inventory"))
  };

  readonly npc: GameSenders["npc"] = {
    open: value => this.later(() => this.openNpc(value.intent)),
    use: value => this.log.push(`NPC 입력 ${value.intent.operationId.slice(0, 8)}`),
    query: () => this.log.push("NPC 조회"),
    request: () => this.later(() => this.publishNpc(ZERO_GUID))
  };

  readonly ability: GameSenders["ability"] = {
    use: value => this.later(() => value.intent.action === 3 ? this.cancelBuff(value.intent) : value.intent.action === 2 ? this.castSkill(value.intent) : this.allocate(value.intent)),
    query: value => this.log.push(`능력 조회 ${value.intent.operationId.slice(0, 8)}`),
    full: () => this.later(() => this.publishAssets(ZERO_GUID, "ability"))
  };

  // ---- 채팅·친구·파티(CL15): 받은 채팅을 같은 채널로 되돌려 보낸다. 초대 하나를 걸어 둘 수 있다 ----

  private socialRevision = 1n;
  private readonly invitations: SocialInvitationView[] = [];
  private notices: WorldNoticeView[] = [];
  private worldMessage = "";

  readonly social: NonNullable<GameSenders["social"]> = {
    use: (_, intent) => this.later(() => this.socialUse(intent)),
    request: () => this.later(() => this.publishSocial()),
    ack: () => {}
  };

  readonly worldAdmin: NonNullable<GameSenders["worldAdmin"]> = () => this.later(() => this.publishWorldAdmin());

  /** 다른 캐릭터의 채팅 한 줄(개발 장면) */
  fakeChat(senderName: string, channel: number, text: string, eventId: string = crypto.randomUUID()): void {
    const chat = Object.assign(new SocialChat(), {
      eventId, messageId: crypto.randomUUID(), senderCharacterId: ZERO_GUID, senderName, channel, text, membershipRevision: this.socialRevision,
      baselineId: this.key.baselineId, sessionGeneration: this.generation, ownerEpoch: this.key.ownerEpoch, senderSlot: 0, senderGeneration: 0
    });
    this.state.receiveSocialChat(chat);
  }

  /** 받은 초대 하나(알림 열 확인) */
  fakeInvitation(kind: 0 | 1, fromName: string): void {
    this.invitations.push(Object.assign(new SocialInvitationView(), { invitationId: crypto.randomUUID(), kind, fromCharacterId: crypto.randomUUID(), fromName, toCharacterId: this.characterId, toName: this.options.name ?? "", partyId: ZERO_GUID }));
    this.socialRevision += 1n;
    this.publishSocial();
  }

  /** 월드 공지·확성기(공지 띠 확인) */
  fakeNotice(kind: string, text: string): void {
    this.notices = [...this.notices, Object.assign(new WorldNoticeView(), { noticeId: crypto.randomUUID(), channelId: this.key.channelId, kind, text, createdAt: BigInt(Date.now()) })];
    this.publishWorldAdmin();
  }

  setWorldMessage(text: string): void { this.worldMessage = text; this.publishWorldAdmin(); }

  private socialUse(intent: SocialIntent): void {
    const result = (accepted: boolean, code: string) => this.state.receiveSocialResult(Object.assign(new SocialResult(), {
      operationId: intent.operationId, accepted, code, revision: this.socialRevision, baselineId: this.key.baselineId, sessionGeneration: this.generation, ownerEpoch: this.key.ownerEpoch
    }));
    if (intent.action === 10) {
      if (intent.chatChannel === 2 && intent.targetName !== "달빛궁수") { result(false, "social_target_offline"); return; }
      if (intent.chatChannel === 4) { result(false, "party_missing"); return; }
      result(true, "Committed");
      const chat = Object.assign(new SocialChat(), {
        eventId: crypto.randomUUID(), messageId: crypto.randomUUID(), senderCharacterId: this.characterId, senderName: this.options.name ?? "나", channel: intent.chatChannel, text: intent.text,
        membershipRevision: this.socialRevision, baselineId: this.key.baselineId, sessionGeneration: this.generation, ownerEpoch: this.key.ownerEpoch, senderSlot: SELF_SLOT, senderGeneration: 1
      });
      this.state.receiveSocialChat(chat);
      return;
    }
    if (intent.action === 1 || intent.action === 2 || intent.action === 6 || intent.action === 7) {
      const index = this.invitations.findIndex(value => value.invitationId === intent.invitationId);
      if (index < 0) { result(false, "social_target_invalid"); return; }
      this.invitations.splice(index, 1);
      this.socialRevision += 1n;
      result(true, "Committed");
      this.publishSocial();
      return;
    }
    result(false, "social_action_invalid");
  }

  private publishSocial(): void {
    this.state.receiveSocialFull(Object.assign(new SocialFull(), {
      ...this.key, characterId: this.characterId, sessionGeneration: this.generation, revision: this.socialRevision, buddies: [], invitations: [...this.invitations],
      partyId: ZERO_GUID, leaderCharacterId: ZERO_GUID, partyMembers: [], snapshotId: crypto.randomUUID(), chunkIndex: 0, chunkCount: 1, buddyCapacity: 20
    }));
  }

  private publishWorldAdmin(): void {
    this.state.receiveWorldAdminFull(Object.assign(new WorldAdminFull(), {
      ...this.key, characterId: this.characterId, sessionGeneration: this.generation, settingsVersion: 1n, expPermille: 1000, dropPermille: 1000, mesosPermille: 1000,
      message: this.worldMessage, ribbon: 0, authorized: false, commands: [], notices: this.notices, sanctions: [], lastOperationId: ZERO_GUID, map: null
    }));
  }

  private cancelBuff(intent: AbilityIntent): void {
    const found = this.buffs.some(buff => buff.instanceId === intent.buffInstanceId);
    if (found) { this.buffs = this.buffs.filter(buff => buff.instanceId !== intent.buffInstanceId); this.effectRevision += 1n; }
    this.tickValue += 1n;
    this.publishAssets(intent.operationId, "ability");
    this.state.receiveAbilityResult({
      ...this.identity(), operationId: intent.operationId, action: intent.action, accepted: found, code: found ? "Committed" : "ability_buff_missing", status: found ? "Committed" : "Rejected",
      inventoryRevision: this.inventoryRevision, statsRevision: this.stats.statsRevision, skillRevision: this.skillRevision, effectRevision: this.effectRevision
    });
  }

  // ---- 조회(개발 장면 overlay) ----

  get position(): { x: number; y: number } { return { x: fromFixed(this.physics.x), y: fromFixed(this.physics.y) }; }
  mobList(): readonly SimMob[] { return [...this.mobs.values()]; }
  dropList(): readonly WorldDrop[] { return [...this.drops.values()]; }

  /** 몹 하나를 지정 위치로 옮긴다(정지 화면 구성) */
  placeMob(slot: number, x: number, facing: -1 | 1 = -1, y = this.position.y): void {
    const mob = this.mobs.get(slot);
    if (!mob) return;
    // 지정 위치의 발판으로 옮긴다(원래 발판 밖이어도 된다).
    const ground = this.map.footholds.find(f => x >= Math.min(f.x1, f.x2) && x <= Math.max(f.x1, f.x2) && Math.abs(this.surfaceY(f.id, x, y) - y) <= 4);
    if (ground) { mob.footholdId = ground.id; mob.minX = Math.min(ground.x1, ground.x2) + 16; mob.maxX = Math.max(ground.x1, ground.x2) - 16; mob.y = this.surfaceY(ground.id, x, y); }
    mob.x = Math.max(mob.minX, Math.min(mob.maxX, x));
    mob.facing = facing;
    mob.state = "idle";
    mob.action = "idle";
    mob.timer = 1_000_000;
    this.state.receiveDelta(this.change(mob));
  }

  /** 드롭 하나를 지정 위치에 둔다(정지 화면 구성) */
  placeDrop(x: number, y: number, itemId: number, mesos = 0): string {
    const drop = this.makeDrop(x, y, mesos > 0 ? { isMesos: true, itemId: 0, quantity: BigInt(mesos) } : { isMesos: false, itemId, quantity: 1n });
    this.publishCombat(ZERO_GUID, "drop");
    return drop.dropId;
  }

  // ---- 내부 ----

  private later(send: () => void): void { this.outbox.push(send); }

  private identity() {
    return { ...this.key, sessionGeneration: this.generation, serverTick: this.tickValue, characterId: this.characterId, contentHash: this.options.preview.contentHash };
  }

  private binds(value: CommandBinding): boolean {
    return value.mapId === this.key.mapId && value.baselineId === this.key.baselineId && value.ownerEpoch === this.key.ownerEpoch && value.sessionGeneration === this.generation;
  }

  private category(itemId: number): number {
    return this.options.items.items.find(item => item.itemId === itemId)?.category ?? Math.floor(itemId / 1000000);
  }

  private actorViews(): ActorProjection[] {
    const equipment = this.items.filter(item => item.slot < 0).map(item => ({ slot: item.slot, itemId: item.itemId }));
    const self: ActorProjection = { slot: SELF_SLOT, generation: 1, kind: 1, contentId: "character:test", name: this.selfName, x: Math.round(fromFixed(this.physics.x)), y: Math.round(fromFixed(this.physics.y)), revision: this.selfRevision, hp: this.stats.hp, maxHp: this.stats.maxHp, action: "idle", facing: this.selfFacing, equipment };
    const npcs = this.npcs.map(npc => ({ slot: npc.slot, generation: 1, kind: 2, contentId: npc.contentId, name: npc.name, x: npc.x, y: npc.y, revision: 1n, facing: npc.facing }));
    const others = this.other ? [this.otherView()] : [];
    return [self, ...others, ...npcs, ...[...this.mobs.values()].filter(mob => mob.state !== "gone").map(mob => this.mobView(mob))];
  }

  private mobView(mob: SimMob): ActorProjection {
    return { slot: mob.slot, generation: mob.generation, kind: 3, contentId: mob.contentId, name: mob.name, x: Math.round(mob.x), y: mob.y, revision: mob.revision, hp: mob.hp, maxHp: mob.maxHp, action: mob.action, facing: mob.facing };
  }

  private change(mob: SimMob): ActorChange {
    const from = mob.revision;
    mob.revision += 1n;
    return { ...this.key, slot: mob.slot, generation: mob.generation, x: Math.round(mob.x), y: mob.y, fromRevision: from, toRevision: mob.revision, hp: mob.hp, maxHp: mob.maxHp, action: mob.action, facing: mob.facing };
  }

  private stepMob(mob: SimMob, changes: ActorChange[]): void {
    mob.timer -= 1;
    if (mob.state === "gone") {
      if (mob.timer <= 0) this.respawn(mob);
      return;
    }
    if (mob.state === "dead") {
      if (mob.timer <= 0) {
        mob.state = "gone";
        mob.timer = mob.respawnTicks;
        this.state.receiveDespawn({ ...this.key, slot: mob.slot, generation: mob.generation, reason: 2 });
      }
      return;
    }
    if (mob.state === "hit") {
      if (mob.timer <= 0) { mob.state = "idle"; mob.action = "idle"; mob.timer = 20; changes.push(this.change(mob)); }
      return;
    }
    if (mob.timer <= 0) {
      if (mob.state === "walk") { mob.state = "idle"; mob.action = "idle"; mob.timer = 30 + Math.floor(this.random() * 50); }
      else { mob.state = "walk"; mob.action = "walk"; mob.facing = this.random() < 0.5 ? -1 : 1; mob.timer = 40 + Math.floor(this.random() * 80); }
      changes.push(this.change(mob));
      return;
    }
    if (mob.state === "walk") {
      mob.x += mob.facing * mob.speed;
      if (mob.x < mob.minX || mob.x > mob.maxX) { mob.facing = mob.facing === 1 ? -1 : 1; mob.x = Math.max(mob.minX, Math.min(mob.maxX, mob.x)); }
      mob.y = this.surfaceY(mob.footholdId, mob.x, mob.y);
      changes.push(this.change(mob));
    }
  }

  private surfaceY(footholdId: number, x: number, fallback: number): number {
    const f = this.map.footholds.find(value => value.id === footholdId);
    if (!f) return fallback;
    const t = (Math.max(f.x1, Math.min(f.x2, x)) - f.x1) / Math.max(1, f.x2 - f.x1);
    return Math.round(f.y1 + (f.y2 - f.y1) * t);
  }

  private respawn(mob: SimMob): void {
    mob.generation += 1;
    mob.revision = 1n;
    mob.hp = mob.maxHp;
    mob.x = mob.spawnX;
    mob.y = this.surfaceY(mob.footholdId, mob.x, mob.y);
    mob.state = "idle";
    mob.action = "idle";
    mob.timer = 20;
    this.state.receiveSpawn(this.key, this.mobView(mob));
  }

  private ack(): void {
    const origin = { clientTick: 0n, serverTick: 100n };
    this.state.receiveMoveAck({
      ...this.key, sessionGeneration: this.generation, serverTick: this.tickValue, lastAcceptedInput: this.lastAccepted, physicsVersion: PHYSICS_VERSION,
      contentHash: this.options.preview.contentHash, state: { ...this.physics }, speedPercent: 100, jumpPercent: 100,
      skillRevision: this.skillRevision, effectRevision: this.effectRevision, inputOrigin: origin
    });
  }

  private attack(value: CommandBinding & { attackId: string; targetSlot: number; targetGeneration: number; direction: number; kind: number }): void {
    if (!this.binds(value)) return;
    const now = this.options.now();
    const self = this.position;
    const reply = (accepted: boolean, code: string, damage = 0, mob?: SimMob, killed = false, critical = false, miss = false) => this.state.receiveAttackResult({
      ...this.key, sessionGeneration: this.generation, serverTick: this.tickValue, attackId: value.attackId, accepted, code,
      sourceSlot: SELF_SLOT, sourceGeneration: 1, targetSlot: value.targetSlot, targetGeneration: value.targetGeneration,
      damage, targetHp: mob?.hp ?? 0, killed, killRewardId: ZERO_GUID, kind: value.kind, direction: value.direction, critical, miss
    });
    if (now < this.nextAttackAt) { reply(false, "Cooldown"); return; }
    if (value.direction === -1 || value.direction === 1) this.selfFacing = value.direction;
    if (value.targetSlot === 0) {
      this.nextAttackAt = now + 600; reply(true, "Swing"); this.log.push("헛스윙");
      this.effects.push(this.effect(1, SELF_SLOT, 1, { attackId: value.attackId, stance: value.kind, direction: value.direction }));
      return;
    }
    const mob = this.mobs.get(value.targetSlot);
    const policy = this.options.combat.testPolicy;
    if (!mob || mob.generation !== value.targetGeneration) { reply(false, "StaleTarget"); return; }
    if (mob.hp === 0 || mob.state === "dead" || mob.state === "gone") { reply(false, "TargetDead", 0, mob); return; }
    const range = value.kind === 0 ? policy.meleeRangePixels : policy.rangedRangePixels;
    if (Math.abs(mob.x - self.x) > range || Math.abs(mob.y - self.y) > policy.verticalRangePixels || (mob.x - self.x) * value.direction < -12) { reply(false, "OutOfRange", 0, mob); this.log.push("범위 밖 거절"); return; }
    this.nextAttackAt = now + policy.attackCooldownMilliseconds;
    const roll = this.random();
    const miss = roll < 0.08;
    const critical = !miss && roll > 0.85;
    const base = 18 + this.stats.level * 2 + Math.floor(this.random() * 12);
    const damage = miss ? 0 : critical ? Math.floor(base * 1.5) : base;
    mob.hp = Math.max(0, mob.hp - damage);
    const killed = mob.hp === 0;
    mob.facing = mob.x < self.x ? 1 : -1;
    if (killed) { mob.state = "dead"; mob.action = "dead"; mob.timer = 2; }
    else if (!miss) { mob.state = "hit"; mob.action = "hit"; mob.timer = 6; }
    this.state.receiveDelta(this.change(mob));
    reply(true, miss ? "Miss" : "Hit", damage, mob, killed, critical, miss);
    // 공격자 자신에게도 S2를 보낸다(클라이언트가 같은 AttackId를 한 번만 연출한다).
    this.effects.push(this.effect(1, SELF_SLOT, 1, { attackId: value.attackId, stance: value.kind, direction: value.direction,
      targets: [{ slot: mob.slot, generation: mob.generation, damages: [damage], criticalMask: critical ? 1 : 0, miss }] }));
    this.log.push(`공격 ${mob.name} ${miss ? "MISS" : damage}${critical ? " 치명" : ""}${killed ? " 처치" : ""}`);
    if (killed) this.reward(mob, value.attackId);
  }

  private reward(mob: SimMob, operationId: string): void {
    const rule = this.options.combat.mobs.find(value => value.mobId === mob.mobId);
    this.gainExp(BigInt(rule?.exp ?? 5));
    const entries = this.options.combat.drops.mobs.find(value => value.mobId === mob.mobId)?.entries ?? [];
    const denominator = this.options.combat.drops.chanceDenominator;
    let index = 0;
    const place = () => Math.round(mob.x + (index++ - 1) * 22);
    const before = new Set(this.drops.keys());
    // 메소는 항상 하나, 아이템은 확률대로(화면 확인을 위해 확률을 20배로 키웠다)
    this.makeDrop(place(), mob.y, { isMesos: true, itemId: 0, quantity: BigInt(5 + Math.floor(this.random() * 40) * (mob.mobId === 130100 ? 30 : 1)) });
    for (const entry of entries) {
      if (entry.isMesos || this.random() * denominator > entry.chance * 20) continue;
      this.makeDrop(place(), mob.y, { isMesos: false, itemId: entry.itemId, quantity: BigInt(Math.max(1, entry.min)) });
      if (index > 4) break;
    }
    for (const drop of this.drops.values()) if (!before.has(drop.dropId))
      this.dropEvents.push({ dropId: drop.dropId, phase: 1, fromX: Math.round(mob.x), fromY: mob.y - 20, x: drop.x, y: drop.y, pickerSlot: 0, pickerGeneration: 0 });
    this.publishCombat(operationId, "kill");
  }

  private gainExp(amount: bigint): void {
    const stats = { ...this.stats, exp: this.stats.exp + amount, statsRevision: this.stats.statsRevision + 1n };
    while (stats.exp >= stats.expToNext) {
      stats.exp -= stats.expToNext;
      stats.level += 1;
      stats.expToNext = BigInt(this.options.combat.growth.expToNext[stats.level - 1] ?? Number(stats.expToNext) * 2);
      stats.maxHp += 22; stats.maxMp += 10; stats.hp = stats.maxHp; stats.mp = stats.maxMp; stats.ap += 5; stats.sp += 3;
    }
    this.stats = stats;
  }

  private makeDrop(x: number, y: number, what: { isMesos: boolean; itemId: number; quantity: bigint }): WorldDrop {
    const now = BigInt(Date.now());
    const drop: WorldDrop = { dropId: crypto.randomUUID(), ownerCharacterId: this.characterId, isMesos: what.isMesos, itemId: what.itemId, quantity: what.quantity, x, y, ownerUntil: now + 30000n, expiresAt: now + 120000n };
    this.drops.set(drop.dropId, drop);
    return drop;
  }

  private expireDrops(): void {
    const now = Date.now();
    let changed = false;
    for (const [id, drop] of this.drops) if (Number(drop.expiresAt) <= now) {
      this.drops.delete(id); changed = true;
      this.dropEvents.push({ dropId: id, phase: 3, fromX: drop.x, fromY: drop.y, x: drop.x, y: drop.y, pickerSlot: 0, pickerGeneration: 0 });
    }
    if (changed) this.publishCombat(ZERO_GUID, "expire");
  }

  private pickup(operationId: string, dropId: string): void {
    const drop = this.drops.get(dropId);
    const self = this.position;
    const reply = (status: string, code: string, accepted: boolean, balance = 0n) => this.state.receivePickupResult({
      ...this.key, sessionGeneration: this.generation, serverTick: this.tickValue, operationId, dropId, accepted, code, status,
      isMesos: drop?.isMesos ?? false, itemId: drop?.itemId ?? 0, quantity: drop?.quantity ?? 0n, itemBalance: balance
    });
    if (!drop) { reply("Rejected", "drop_missing", false); this.publishAssets(operationId, "pickup"); return; }
    if (Math.abs(drop.x - self.x) > 48 || Math.abs(drop.y - self.y) > 72) { reply("Rejected", "drop_too_far", false); this.publishAssets(operationId, "pickup"); return; }
    this.drops.delete(dropId);
    this.dropEvents.push({ dropId, phase: 2, fromX: drop.x, fromY: drop.y, x: drop.x, y: drop.y, pickerSlot: SELF_SLOT, pickerGeneration: 1 });
    let balance = 0n;
    if (drop.isMesos) { this.stats = { ...this.stats, mesos: this.stats.mesos + drop.quantity, statsRevision: this.stats.statsRevision + 1n }; balance = this.stats.mesos; }
    else {
      const category = this.category(drop.itemId);
      const stack = this.items.find(item => item.itemId === drop.itemId && item.slot > 0 && category !== 1);
      if (stack) { stack.quantity += Number(drop.quantity); balance = BigInt(stack.quantity); }
      else {
        const used = new Set(this.items.filter(item => item.category === category && item.slot > 0).map(item => item.slot));
        let slot = 1;
        while (used.has(slot)) slot += 1;
        this.items.push({ instanceId: crypto.randomUUID(), itemId: drop.itemId, category, slot, quantity: Number(drop.quantity), flags: 0, expiresAt: 0n, upgradeSlots: 7, scrollLevel: 0, stats: zeroStats() });
        balance = drop.quantity;
      }
    }
    this.inventoryRevision += 1n;
    this.tickValue += 1n;
    // 실제 서버처럼 확정된 자산 Full을 결과보다 먼저 보낸다(결과가 먼저 오면 store가 Full을 다시 요청한다).
    this.publishAssets(operationId, "pickup");
    reply("Committed", drop.isMesos ? "Mesos" : "Item", true, balance);
    this.log.push(`줍기 ${drop.isMesos ? `메소 ${drop.quantity}` : `아이템 ${drop.itemId}`}`);
  }

  private useItem(intent: InventoryIntent): void {
    const item = this.items.find(value => value.instanceId === intent.instanceId);
    const result = (accepted: boolean, code: string) => this.state.receiveInventoryResult({
      ...this.identity(), operationId: intent.operationId, action: intent.action, accepted, code, status: accepted ? "Committed" : "Rejected",
      inventoryRevision: this.inventoryRevision, statsRevision: this.stats.statsRevision
    });
    if (intent.action !== 3 || !item || item.quantity < 1 || intent.expectedRevision !== this.inventoryRevision) {
      result(false, intent.expectedRevision !== this.inventoryRevision ? "inventory_revision" : "item_not_usable");
      this.publishAssets(intent.operationId, "inventory");
      return;
    }
    item.quantity -= 1;
    if (item.quantity === 0) this.items = this.items.filter(value => value !== item);
    const heal = item.itemId === 2000003 ? { hp: 0, mp: 100 } : { hp: 150, mp: 0 };
    this.stats = { ...this.stats, hp: Math.min(this.stats.maxHp, this.stats.hp + heal.hp), mp: Math.min(this.stats.maxMp, this.stats.mp + heal.mp), statsRevision: this.stats.statsRevision + 1n };
    this.inventoryRevision += 1n;
    this.tickValue += 1n;
    this.publishAssets(intent.operationId, "inventory");
    result(true, "Consumed");
    this.effects.push(this.effect(6, SELF_SLOT, 1, { value: item.itemId }));
    this.log.push(`아이템 사용 ${item.itemId}`);
  }

  /** CL17 창 확인용: 이동·장착·해제·주문서·버리기·메소 버리기(서버 규칙의 단순 흉내) */
  private inventoryAction(intent: InventoryIntent): void {
    const result = (accepted: boolean, code: string) => this.state.receiveInventoryResult({
      ...this.identity(), operationId: intent.operationId, action: intent.action, accepted, code, status: accepted ? "Committed" : "Rejected",
      inventoryRevision: this.inventoryRevision, statsRevision: this.stats.statsRevision
    });
    const reject = (code: string) => { result(false, code); this.publishAssets(intent.operationId, "inventory"); };
    if (intent.expectedRevision !== this.inventoryRevision) { reject("inventory_revision"); return; }
    const item = this.items.find(value => value.instanceId === intent.instanceId);
    const freeSlot = (category: number) => { const used = new Set(this.items.filter(v => v.category === category && v.slot > 0).map(v => v.slot)); let slot = 1; while (used.has(slot)) slot += 1; return slot; };
    let code = "Applied";
    switch (intent.action) {
      case 0: { // Move: 같은 분류 칸으로, 칸에 다른 아이템이 있으면 맞바꾼다
        if (!item || item.slot < 0 || intent.targetSlot < 1) { reject("item_missing"); return; }
        const other = this.items.find(v => v.category === item.category && v.slot === intent.targetSlot);
        if (other) other.slot = item.slot;
        item.slot = intent.targetSlot;
        break;
      }
      case 1: { // Equip
        const def = this.options.items.items.find(v => v.itemId === item?.itemId);
        if (!item || item.category !== 1 || !def?.equipSlots.includes(intent.targetSlot)) { reject("equipment_requirements"); return; }
        const worn = this.items.find(v => v.slot === intent.targetSlot);
        if (worn) worn.slot = item.slot;
        item.slot = intent.targetSlot;
        break;
      }
      case 2: { // Unequip
        if (!item || item.slot > 0) { reject("item_missing"); return; }
        item.slot = intent.targetSlot > 0 && !this.items.some(v => v.category === 1 && v.slot === intent.targetSlot) ? intent.targetSlot : freeSlot(1);
        break;
      }
      case 4: { // Scroll: 절반 성공(화면 확인용 값), 실패는 업그레이드 횟수만 쓴다
        const target = this.items.find(v => v.instanceId === intent.targetInstanceId);
        if (!item || !target || target.upgradeSlots < 1) { reject("invalid_scroll_target"); return; }
        item.quantity -= 1;
        if (item.quantity === 0) this.items = this.items.filter(v => v !== item);
        target.upgradeSlots -= 1;
        const success = this.random() < 0.5;
        if (success) { target.scrollLevel += 1; target.stats = { ...target.stats, weaponAttack: target.stats.weaponAttack + 1 }; }
        code = success ? "scroll_success" : "scroll_failed";
        break;
      }
      case 5: { // DropItem
        if (!item || item.slot < 0 || intent.quantity < 1 || intent.quantity > item.quantity) { reject("item_not_droppable"); return; }
        item.quantity -= intent.quantity;
        if (item.quantity === 0) this.items = this.items.filter(v => v !== item);
        break;
      }
      case 6: { // DropMesos
        if (intent.mesosAmount < 1n || intent.mesosAmount > this.stats.mesos) { reject("insufficient_mesos"); return; }
        this.stats = { ...this.stats, mesos: this.stats.mesos - intent.mesosAmount, statsRevision: this.stats.statsRevision + 1n };
        break;
      }
      default: reject("item_not_usable"); return;
    }
    this.inventoryRevision += 1n;
    this.tickValue += 1n;
    this.publishAssets(intent.operationId, "inventory");
    result(true, code);
    this.log.push(`인벤토리 ${intent.action}`);
  }

  /** CL17 창 확인용: AP·SP 분배 */
  private allocate(intent: AbilityIntent): void {
    const reply = (accepted: boolean, code: string) => this.state.receiveAbilityResult({
      ...this.identity(), operationId: intent.operationId, action: intent.action, accepted, code, status: accepted ? "Committed" : "Rejected",
      inventoryRevision: this.inventoryRevision, statsRevision: this.stats.statsRevision, skillRevision: this.skillRevision, effectRevision: this.effectRevision
    });
    const s = this.stats;
    if (intent.action === 0) {
      if (s.ap < intent.amount) { reply(false, "insufficient_ap"); this.publishAssets(intent.operationId, "ability"); return; }
      const key = (["strength", "dexterity", "intelligence", "luck", "maxHp", "maxMp"] as const)[intent.stat];
      const add = key === "maxHp" || key === "maxMp" ? 10 * intent.amount : intent.amount;
      this.stats = { ...s, ap: s.ap - intent.amount, [key]: s[key] + add, statsRevision: s.statsRevision + 1n };
    } else {
      if (s.sp < intent.amount) { reply(false, "insufficient_sp"); this.publishAssets(intent.operationId, "ability"); return; }
      const learned = this.learned.find(v => v.skillId === intent.skillId);
      if (learned) learned.level += intent.amount; else this.learned.push({ skillId: intent.skillId, level: intent.amount });
      this.stats = { ...s, sp: s.sp - intent.amount, statsRevision: s.statsRevision + 1n };
      this.skillRevision += 1n;
    }
    this.inventoryRevision += 1n;
    this.tickValue += 1n;
    this.publishAssets(intent.operationId, "ability");
    reply(true, "Committed");
  }

  /** S9 캐릭터 정보: 다른 모험가만 답한다 */
  characterInfo(value: CommandBinding & { queryId: string; targetSlot: number; targetGeneration: number }): void {
    this.later(() => {
      const other = this.other && value.targetSlot === this.other.slot ? this.otherView() : undefined;
      this.state.receiveCharacterInfo({
        queryId: value.queryId, accepted: Boolean(other), code: other ? "Accepted" : "TargetNotFound", worldId: 1, channelId: 1, mapId: this.key.mapId, instanceId: ZERO_GUID,
        baselineId: this.key.baselineId, ownerEpoch: this.key.ownerEpoch, targetSlot: value.targetSlot, targetGeneration: value.targetGeneration,
        name: other?.name ?? null, level: other ? 21 : 0, job: other ? 110 : 0, fame: other ? 12 : 0, guildName: other ? "시럽 원정대" : null,
        equipment: (other?.equipment ?? []).map(e => ({ slot: e.slot, itemId: e.itemId }))
      } as never);
    });
  }

  private castSkill(intent: AbilityIntent): void {
    const skill = this.options.abilities.skills.find(value => value.skillId === intent.skillId);
    const level = skill?.levels[0];
    const now = BigInt(Date.now());
    const cooling = this.cooldowns.find(value => value.skillId === intent.skillId && value.readyAt > now);
    const reply = (accepted: boolean, code: string) => this.state.receiveAbilityResult({
      ...this.identity(), operationId: intent.operationId, action: intent.action, accepted, code, status: accepted ? "Committed" : "Rejected",
      inventoryRevision: this.inventoryRevision, statsRevision: this.stats.statsRevision, skillRevision: this.skillRevision, effectRevision: this.effectRevision
    });
    const rejected = !skill || !level ? "ability_definition_missing" : cooling ? "ability_cooldown" : this.stats.mp < level.mpCost ? "insufficient_ability_resources" : undefined;
    if (rejected) { reply(false, rejected); this.publishAssets(intent.operationId, "ability"); return; }
    this.stats = { ...this.stats, mp: this.stats.mp - level!.mpCost, statsRevision: this.stats.statsRevision + 1n };
    this.lastCastSequence = intent.castSequence > this.lastCastSequence ? intent.castSequence : this.lastCastSequence;
    this.cooldowns = [...this.cooldowns.filter(value => value.skillId !== intent.skillId), { skillId: intent.skillId, readyAt: now + BigInt(Math.max(500, level!.cooldownMs)), operationId: intent.operationId }];
    if (skill!.effect === 4 && level!.durationMs > 0) {
      this.buffs = [...this.buffs.filter(buff => buff.skillId !== intent.skillId), {
        instanceId: crypto.randomUUID(), sourceCharacterId: this.characterId, skillId: intent.skillId, level: 1, stackGroup: skill!.stackGroup,
        startedAt: now, expiresAt: now + BigInt(level!.durationMs), operationId: intent.operationId, rulesVersion: this.options.abilities.ruleVersion
      }];
      this.effectRevision += 1n;
    }
    this.skillRevision += 1n;
    this.tickValue += 1n;
    this.publishAssets(intent.operationId, "ability");
    reply(true, "Committed");
    this.log.push(`스킬 ${skill!.name}`);
  }

  private effect(kind: number, sourceSlot: number, sourceGeneration: number, extra: Partial<EffectPart> = {}): EffectPart {
    return { attackId: ZERO_GUID, sourceSlot, sourceGeneration, kind, stance: 0, direction: 1, skillId: 0, value: 0, targets: [], serverTick: this.tickValue, ...extra };
  }

  private flushPresentation(): void {
    if (this.effects.length > 0) this.state.receiveEffects({ ...this.key, serverTick: this.tickValue, effects: this.effects });
    if (this.dropEvents.length > 0) this.state.receiveDropEvents({ ...this.key, serverTick: this.tickValue, events: this.dropEvents });
    this.effects = [];
    this.dropEvents = [];
  }

  private otherView(): ActorProjection {
    const o = this.other!;
    return { slot: o.slot, generation: o.generation, kind: 1, contentId: "character:test", name: "다른 모험가", x: Math.round(o.x), y: o.y, revision: o.revision, hp: 300, maxHp: 300, action: "idle", facing: o.facing,
      equipment: [{ slot: -5, itemId: 1040002 }, { slot: -6, itemId: 1060002 }, { slot: -7, itemId: 1072001 }, { slot: -11, itemId: 1302000 }] };
  }

  /** 다른 캐릭터: 가까운 몹에게 다가가 1.4초마다 공격한다(S2 Kind1, 다른 사람 피해 숫자 색 확인). */
  private stepOther(changes: ActorChange[]): void {
    const o = this.other!;
    const now = this.options.now();
    const target = [...this.mobs.values()].filter(mob => (mob.state === "idle" || mob.state === "walk" || mob.state === "hit") && Math.abs(mob.y - o.y) < 40)
      .sort((a, b) => Math.abs(a.x - o.x) - Math.abs(b.x - o.x))[0];
    if (!target) return;
    const dx = target.x - o.x;
    const from = o.revision;
    if (Math.abs(dx) > 70) {
      o.facing = dx > 0 ? 1 : -1;
      o.x = Math.max(o.minX, Math.min(o.maxX, o.x + o.facing * 6));
      o.revision += 1n;
      changes.push({ ...this.key, slot: o.slot, generation: o.generation, x: Math.round(o.x), y: o.y, fromRevision: from, toRevision: o.revision, hp: 300, maxHp: 300, action: "walk", facing: o.facing });
      return;
    }
    if (now < o.nextAttackAt) return;
    o.nextAttackAt = now + 1400;
    o.facing = dx >= 0 ? 1 : -1;
    const damages = [12 + Math.floor(this.random() * 20)];
    const critical = this.random() > 0.8;
    target.hp = Math.max(0, target.hp - damages[0]);
    const killed = target.hp === 0;
    if (killed) { target.state = "dead"; target.action = "dead"; target.timer = 2; }
    else { target.state = "hit"; target.action = "hit"; target.timer = 6; }
    changes.push(this.change(target));
    const hit: EffectTargetPart = { slot: target.slot, generation: target.generation, damages, criticalMask: critical ? 1 : 0, miss: false };
    this.effects.push(this.effect(1, o.slot, o.generation, { attackId: crypto.randomUUID(), stance: 0, direction: o.facing, targets: [hit] }));
    if (killed) {
      const drop = this.makeDrop(Math.round(target.x), target.y, { isMesos: true, itemId: 0, quantity: BigInt(20 + Math.floor(this.random() * 60)) });
      drop.ownerCharacterId = "77777777-0000-4000-8000-000000000950";
      this.dropEvents.push({ dropId: drop.dropId, phase: 1, fromX: Math.round(target.x), fromY: target.y - 20, x: drop.x, y: drop.y, pickerSlot: 0, pickerGeneration: 0 });
      this.publishCombat(ZERO_GUID, "drop");
    }
  }

  /** 몹 접촉 피해: 살아 있는 몹과 겹치면 1초 쿨다운으로 AttackResult Kind 2(몹 → 나). */
  private contact(): void {
    const now = this.options.now();
    if (now < this.nextContactAt || this.stats.hp === 0) return;
    const self = this.position;
    const mob = [...this.mobs.values()].find(value => (value.state === "idle" || value.state === "walk") && Math.abs(value.x - self.x) <= 22 && Math.abs(value.y - self.y) <= 30);
    if (!mob) return;
    this.nextContactAt = now + 1000;
    const damage = 30 + Math.floor(this.random() * 25);
    this.stats = { ...this.stats, hp: Math.max(0, this.stats.hp - damage), statsRevision: this.stats.statsRevision + 1n };
    this.state.receiveAttackResult({
      ...this.key, sessionGeneration: this.generation, serverTick: this.tickValue, attackId: ZERO_GUID, accepted: true, code: "Contact",
      sourceSlot: mob.slot, sourceGeneration: mob.generation, targetSlot: SELF_SLOT, targetGeneration: 1, damage, targetHp: this.stats.hp, killed: this.stats.hp === 0,
      killRewardId: ZERO_GUID, kind: 2, direction: 0
    });
    this.publishCombat(ZERO_GUID, "contact");
    this.log.push(`접촉 피해 ${damage}${this.stats.hp === 0 ? " 사망" : ""}`);
  }

  /** 부활: 같은 맵에서 HP 절반으로 돌아온다(실제 서버는 마을 맵으로 보낸다). */
  private revive(intentId: string): void {
    const accepted = this.stats.hp === 0;
    this.state.receiveReviveResult({ ...this.key, sessionGeneration: this.generation, serverTick: this.tickValue, intentId, accepted, code: accepted ? "Revived" : "NotDead" });
    if (!accepted) return;
    this.stats = { ...this.stats, hp: Math.floor(this.stats.maxHp / 2), statsRevision: this.stats.statsRevision + 1n };
    this.inventoryRevision += 1n;
    this.tickValue += 1n;
    this.publishAssets(intentId, "revive");
    this.log.push("부활");
  }

  private openNpc(intent: NpcOpenIntent): void {
    this.log.push(`NPC 대화 요청 slot ${intent.actorSlot}`);
    this.tickValue += 1n;
    this.publishNpc(intent.operationId);
    this.state.receiveNpcResult({
      ...this.identity(), operationId: intent.operationId, conversationId: ZERO_GUID, stepId: 0n, accepted: false, code: "npc_original_api_missing", status: "Rejected",
      inventoryRevision: this.inventoryRevision, statsRevision: this.stats.statsRevision, questRevision: 0n, storageRevision: 0n, appearanceRevision: 0n
    });
  }

  private publishNpc(operationId: string): void {
    // NPC 화면은 같은 tick 이상의 퀘스트 snapshot이 있어야 설치된다(NpcProjection). 서버처럼 퀘스트 Full을 함께 보낸다.
    this.state.receiveQuestFull({ ...this.identity(), operationId, snapshotId: crypto.randomUUID(), chunkIndex: 0, chunkCount: 1, totalQuests: this.quests.length, revision: 0n, quests: this.quests });
    this.state.receiveNpcFull({
      ...this.identity(), operationId, conversation: null, view: null, appearance: { skin: 0, face: 20000, hair: 30000, gender: 0, revision: 0n },
      inventoryRevision: this.inventoryRevision, statsRevision: this.stats.statsRevision, questRevision: 0n, storageRevision: 0n
    });
  }

  /** 인벤토리·능력·전투 Full을 같은 revision으로 보낸다. */
  private publishAssets(operationId: string, reason: string): void {
    const identity = this.identity();
    this.state.receiveInventoryFull({
      ...identity, operationId, snapshotId: crypto.randomUUID(), chunkIndex: 0, chunkCount: 1, totalItems: this.items.length,
      revision: this.inventoryRevision, skillRevision: this.skillRevision, effectRevision: this.effectRevision, capacity: this.capacity, stats: { ...this.stats },
      items: this.items.map(item => ({ ...item, stats: { ...item.stats } }))
    });
    const now = BigInt(Date.now());
    this.buffs = this.buffs.filter(buff => buff.expiresAt > now);
    const s = this.stats;
    this.state.receiveAbilityFull({
      ...identity, operationId, serverNow: now, rulesVersion: this.options.abilities.ruleVersion, snapshotId: crypto.randomUUID(), chunkIndex: 0, chunkCount: 1,
      totalSkills: this.learned.length, totalCooldowns: this.cooldowns.length, totalBuffs: this.buffs.length, statsRevision: s.statsRevision, inventoryRevision: this.inventoryRevision,
      skillRevision: this.skillRevision, effectRevision: this.effectRevision, lastCastSequence: this.lastCastSequence,
      baseStats: { level: s.level, job: s.job, exp: s.exp, maxHp: s.maxHp, maxMp: s.maxMp, ap: s.ap, sp: s.sp, strength: s.strength, dexterity: s.dexterity, intelligence: s.intelligence, luck: s.luck },
      effectiveStats: { ...s }, skills: this.learned.map(value => ({ ...value })), cooldowns: this.cooldowns.map(value => ({ ...value })), buffs: this.buffs.map(value => ({ ...value })), ailments: []
    });
    this.publishCombat(operationId, reason);
  }

  private publishCombat(operationId: string, reason: string): void {
    this.state.receiveCombatFull({
      ...this.key, sessionGeneration: this.generation, serverTick: this.tickValue, characterId: this.characterId, operationId, reason, contentHash: this.options.preview.contentHash,
      inventoryRevision: this.inventoryRevision, skillRevision: this.skillRevision, effectRevision: this.effectRevision, stats: { ...this.stats },
      dropSnapshotId: crypto.randomUUID(), dropChunkIndex: 0, dropChunkCount: 1, drops: [...this.drops.values()].slice(0, 128).map(drop => ({ ...drop }))
    });
  }
}

/** 개발 서버 읽기 전용 경로(`/__sirup-dev/content`)로 content·rule pack을 읽는다. ContentStore fetcher로도 쓴다. */
export async function loadFakeContent(): Promise<{ preview: ContentPreview; combat: FakeCombatRules; items: ItemRulePack; abilities: AbilityRulePack }> {
  const get = async <T>(path: string): Promise<T> => {
    const response = await fetch(`/__sirup-dev/content/${path}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`${path}: ${response.status}(Vite 개발 서버가 필요하다)`);
    return response.json() as Promise<T>;
  };
  const [preview, combat, items, abilities] = await Promise.all([
    get<ContentPreview>("preview.json"), get<FakeCombatRules>("rules/combat.json"), get<ItemRulePack>("rules/items.json"), get<AbilityRulePack>("rules/abilities.json")
  ]);
  return { preview, combat, items, abilities };
}

/** ContentStore가 `/api/content/rules/<name>`을 개발 경로로 읽게 하는 fetcher */
export const devRulesFetcher: typeof fetch = (input, init) => {
  const url = String(input);
  const match = /\/api\/content\/rules\/([a-z]+)$/.exec(url);
  return fetch(match ? `/__sirup-dev/content/rules/${match[1]}.json` : url, init);
};
