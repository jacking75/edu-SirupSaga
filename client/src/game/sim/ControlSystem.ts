// 키·마우스 동작을 게임 명령으로 바꾼다(CL11 4~8번). InputMapper의 InputHandlers를 구현한다.
//
// - 공격(Ctrl): 무기 공격 간격을 클라이언트에서도 지켜 연타를 막는다. 대상은 Targeting(서버와 같은 범위 규칙)으로 고르고,
//   없으면 헛스윙(S4, slot 0/0)을 보낸다. 공격 자세는 보내는 즉시 재생한다(예측 연출). 피해 숫자는 결과 뒤(CL12).
//   키를 누르고 있으면 간격마다 다시 공격한다.
// - 줍기(Z): 발 주변 ±40/±30px의 주울 수 있는 드롭 중 가장 가까운 것. 누르고 있으면 반복한다.
// - ↑: 수액 홈 → 미스틱 도어(범위 안) → 루디 번호상자 포탈 → 리액터(상호작용 범위 안) → 포탈(MovementStore.nearbyPortals 규칙) 순서다(CL21).
//   아무것도 없으면 사다리 잡기는 물리 엔진이 수직 입력으로 한다. 공격 키도 몹 대상이 없고 리액터가 범위 안이면 리액터를 친다.
// - 의자에 앉아 있으면 이동·점프 키가 일어나기(ChairUse 서기)를 함께 보낸다(CL21).
// - 이벤트 NPC(PQ·배·외부 메뉴)를 더블클릭하면 NpcOpen 대신 이벤트 창을 연다(CL21).
// - NPC 더블클릭: 화면 → 세계 좌표 → content hitbox 판정(ActorRenderer.hitTest) → NpcOpen. 거리 검사는 서버가 한다.
// - 스킬·아이템 키: 스킬은 AbilityUse(공격 스킬은 스킬 범위로 대상 선택), 소비 아이템은 InventoryUse.
//   같은 종류 작업이 대기 중이거나 다른 자산 작업과 충돌하면(conflicts.ts) 보내지 않고 "처리 중"만 알린다.
import { AbilityAction, type AbilityDefinition } from "../../features/ability/types";
import type { GameState } from "../state/GameState";
import { weaponTypeOfItem, type WeaponType } from "../render/avatar/Stances";
import type { KeyBinding, WindowId } from "./KeyBindings";
import type { InputHandlers, InputMapper } from "./InputMapper";
import type { PredictionDriver } from "./PredictionDriver";
import { BASIC_ATTACK_BEHIND, pickAttackTarget, pickDrop, pickSkillTargets, type TargetCandidate } from "./Targeting";

/**
 * 무기별 최소 공격 간격(ms). 서버 헛스윙 간격 규칙(SwingIntervalRules, CL03.md "상한과 자체 결정값")과 같은 provisional 값이다.
 * 대상 공격의 서버 쿨다운(testPolicy 500ms)보다 길어 클라이언트가 먼저 막는다. 원본 무기 속도가 생기면 rule pack으로 옮긴다.
 */
export const WEAPON_ATTACK_INTERVAL_MS: Readonly<Record<WeaponType | "none", number>> = {
  none: 600, oneHandedSword: 600, oneHandedAxe: 600, oneHandedBlunt: 600, dagger: 500, claw: 500, wand: 650, staff: 650,
  twoHandedSword: 750, twoHandedAxe: 750, twoHandedBlunt: 750, spear: 750, polearm: 750, bow: 600, crossbow: 650
};

/** 공격 스킬(대상 필요): Melee 1, Ranged 2, Magic 3, Debuff 10(서버 AbilityEffect) */
const TARGETED_EFFECTS = new Set([1, 2, 3, 10]);
const PASSIVE = 0;
const USE_CATEGORY = 2;
const EMPTY_GUID = "00000000-0000-0000-0000-000000000000";
const CTRL_HINT_KEY = "sirupsaga.hint.ctrl";

/** 렌더 쪽(FieldScene)이 주는 조회·예측 연출 */
export interface ControlPresenter {
  /** 자기 캐릭터 공격 자세를 키 입력 즉시 재생한다. stanceKind 0 근접, 1 원거리(CL03 Stance) */
  localAttack(attack: { attackId?: string; stanceKind: 0 | 1; skillId?: number }, direction: -1 | 1): void;
  screenToWorld(x: number, y: number): { x: number; y: number };
  hitTest(x: number, y: number, kinds: readonly number[]): { slot: number; generation: number; kind: number } | undefined;
}

/** UI(CL13·CL15)가 주는 창·안내 */
export interface ControlUi {
  toggleWindow(id: WindowId): void;
  /** Enter: 채팅 입력을 연다. 처리했으면 true */
  openChat(): boolean;
  /** Esc: 맨 위 창을 닫거나 시스템 메뉴. 처리했으면 true */
  escape(): boolean;
  /** 짧은 안내. key는 messages.ko.ts 사전 키 */
  notice(key: string, code?: string): void;
  /** 조작을 막는 모달(사망 확인 등)이 떠 있다 */
  blocking(): boolean;
  /** 다른 플레이어 우클릭(CL19 플레이어 메뉴) */
  playerMenu?(target: { slot: number; generation: number }, x: number, y: number): void;
  /** 이벤트 NPC 창을 연다(CL21) */
  openEventNpc?(): void;
}

export interface ControlDeps {
  state: GameState;
  driver: PredictionDriver;
  presenter: ControlPresenter;
  ui: ControlUi;
  /** 시계(ms). 공격 간격 기준 */
  now(): number;
  /** 서버 epoch ms 근사(드롭 소유 시간 비교) */
  epochNow?(): number;
  storage?: Pick<Storage, "getItem" | "setItem">;
}

export interface ControlStats { attacks: number; swings: number; pickups: number; portals: number; skills: number; items: number; npcOpens: number; blocked: number }

export class ControlSystem implements InputHandlers {
  private input: InputMapper | undefined;
  private nextAttackAt = 0;
  private nextPickupAt = 0;
  private nextReactorNoticeAt = 0;
  readonly stats: ControlStats = { attacks: 0, swings: 0, pickups: 0, portals: 0, skills: 0, items: 0, npcOpens: 0, blocked: 0 };

  constructor(private readonly deps: ControlDeps) {}

  /** InputMapper를 만든 뒤 연결한다(InputMapper가 이 객체를 handler로 받는다). */
  bind(input: InputMapper): void { this.input = input; }

  // ---- InputHandlers ----

  press(binding: KeyBinding, code: string): void {
    const { ui } = this.deps;
    if (binding.kind === "window") { ui.toggleWindow(binding.id); return; }
    if (ui.blocking()) return;
    if ((binding.kind === "jump" || binding.kind === "move") && this.deps.state.chairs.seated > 0) this.deps.state.chairs.stand();
    switch (binding.kind) {
      case "jump": this.deps.driver.jumpPressed(); return;
      case "move":
        if (binding.id === "up") this.portal();
        // 짧게 눌러도(50ms tick 사이) 그 방향을 바라본다. 사다리·로프에서는 방향을 바꾸지 않는다.
        else if (binding.id === "left" || binding.id === "right") this.deps.driver.turn(binding.id === "left" ? -1 : 1);
        return;
      case "attack":
        if (code.startsWith("Control")) this.ctrlHint();
        this.attack();
        return;
      case "pickup": this.pickup(); return;
      case "skill": this.skill(binding.id); return;
      case "item": this.item(binding.id); return;
      case "emotion": this.deps.state.emote(binding.id); return;
    }
  }

  system(key: "enter" | "escape"): boolean {
    return key === "enter" ? this.deps.ui.openChat() : this.deps.ui.escape();
  }

  pointer(kind: "dblclick" | "contextmenu" | "click", x: number, y: number): void {
    if (this.deps.ui.blocking()) return;
    const world = this.deps.presenter.screenToWorld(x, y);
    if (kind === "dblclick") {
      const npc = this.deps.presenter.hitTest(world.x, world.y, [2]);
      if (npc) this.openNpc(npc);
    } else if (kind === "contextmenu") {
      const player = this.deps.presenter.hitTest(world.x, world.y, [1]);
      if (player) this.deps.ui.playerMenu?.(player, x, y);
    }
  }

  /** 50ms tick. 누르고 있는 공격·줍기를 반복한다. 이동 tick(PredictionDriver)보다 먼저 부른다. */
  tick(): void {
    if (!this.input?.enabled || this.deps.ui.blocking()) return;
    if (this.input.isHeld("attack")) this.attack();
    if (this.input.isHeld("pickup")) this.pickup();
  }

  // ---- 동작 ----

  /** 기본 공격. 보냈으면 true */
  attack(): boolean {
    const { state, driver, presenter } = this.deps;
    const now = this.deps.now();
    if (now < this.nextAttackAt) return false;
    const combat = state.combat.get();
    const policy = combat.policy;
    const self = driver.position;
    const pose = driver.pose(0);
    if (!policy || !self || !pose || pose.action === "ladder" || pose.action === "rope") return false;
    const weapon = weaponTypeOfItem(combat.weaponId);
    const kind: 0 | 1 = weapon === "bow" || weapon === "crossbow" ? 1 : 0;
    if (state.combat.attackBlocked(kind)) return false;
    const direction = driver.facing;
    const target = pickAttackTarget(self, direction, this.candidates(), {
      horizontal: kind === 1 ? policy.rangedRangePixels : policy.meleeRangePixels, vertical: policy.verticalRangePixels, behind: BASIC_ATTACK_BEHIND
    });
    // 몹 대상이 없고 리액터가 범위 안이면 리액터를 친다(CL21 4번)
    if (!target && this.reactor(true)) { this.nextAttackAt = now + WEAPON_ATTACK_INTERVAL_MS[weapon ?? "none"]; presenter.localAttack({ stanceKind: kind }, direction); return true; }
    const attackId = state.combat.attack(kind, target ?? { slot: 0, generation: 0 }, direction);
    if (!attackId) return false;
    this.nextAttackAt = now + WEAPON_ATTACK_INTERVAL_MS[weapon ?? "none"];
    if (target) this.stats.attacks += 1; else this.stats.swings += 1;
    presenter.localAttack({ attackId, stanceKind: kind }, direction);
    return true;
  }

  /** 줍기. 보냈으면 true */
  pickup(): boolean {
    const { state, driver } = this.deps;
    const now = this.deps.now();
    if (now < this.nextPickupAt) return false;
    const self = driver.position;
    const characterId = state.identity?.characterId;
    if (!self || !characterId || state.combat.pickupBlocked()) return false;
    const drop = pickDrop(self, state.combat.get().drops, characterId, this.deps.epochNow?.() ?? Date.now());
    if (!drop) return false;
    state.combat.pickup(drop.dropId);
    this.nextPickupAt = now + 150;
    this.stats.pickups += 1;
    return true;
  }

  /** ↑: 수액 홈·문·번호상자·리액터·포탈. 범위 안에 아무것도 없으면 아무것도 하지 않는다(사다리는 물리 입력으로 잡는다). */
  portal(): boolean {
    const { state, driver } = this.deps;
    const self = driver.position;
    if (self && state.useSyrup(self)) return true;
    const door = self && state.doors.doorInRange(self.x, self.y);
    if (door) {
      if (!door.canUse) { this.deps.ui.notice("door_party_required"); return false; }
      if (!state.doors.use(door)) { this.busy(); return false; }
      this.stats.portals += 1;
      return true;
    }
    const box = state.movement.nearbyPortals.find(value => value.kind === "event-box");
    if (box) {
      if (!state.events.boxPortal(box.id)) { this.busy(); return false; }
      this.stats.portals += 1;
      return true;
    }
    if (this.reactor()) return true;
    if (!state.movement.nearbyPortal) return false;
    const reason = state.portalBlockedReason();
    if (reason === "busy") { this.busy(); return false; }
    if (reason) return false;
    const used = state.usePortal();
    if (used) this.stats.portals += 1;
    return used;
  }

  /**
   * 범위 안 리액터와 상호작용한다. 범위 안 리액터가 있으면(보냈든 막혔든) true.
   * held: 공격 키를 누르고 있어 반복되는 경우다. 처리 중 안내를 내지 않고 아이템 부족 안내는 3초에 한 번만 낸다.
   */
  private reactor(held = false): boolean {
    const { state, driver, ui } = this.deps;
    const self = driver.position;
    const reactor = self && state.events.reactorInRange(self.x, self.y);
    if (!reactor) return false;
    const result = state.events.interactReactor(reactor);
    const now = this.deps.now();
    if (result === "missingItem" && (!held || now >= this.nextReactorNoticeAt)) { this.nextReactorNoticeAt = now + 3000; ui.notice("reactorItemMissing"); }
    else if (result === "blocked" && !held) this.busy();
    return true;
  }

  openNpc(target: { slot: number; generation: number }): boolean {
    const { state, ui } = this.deps;
    const actor = state.world.get().actors.find(value => value.slot === target.slot && value.generation === target.generation);
    if (actor && state.events.openNpc(actor)) { ui.openEventNpc?.(); this.stats.npcOpens += 1; return true; }
    const npc = state.npc.get();
    if (npc.blocked) { if (npc.ownPending || npc.conflict) this.busy(); return false; }
    state.npc.open(`${target.slot}:${target.generation}`);
    this.stats.npcOpens += 1;
    ui.notice("npcOpening");
    return true;
  }

  skill(skillId: number): boolean {
    const { state, driver, ui } = this.deps;
    const ability = state.ability.get();
    const definition = ability.rules?.skills.find(value => value.skillId === skillId);
    const learned = ability.displayed?.skills.find(value => value.skillId === skillId)?.level ?? 0;
    if (!definition || learned < 1 || definition.effect === PASSIVE) { ui.notice("skillNotLearned"); return false; }
    if (ability.blocked) { this.busy(); return false; }
    const self = driver.position;
    if (!self) return false;
    const direction = driver.facing;
    const level = definition.levels[learned - 1];
    let targets: { slot: number; generation: number }[] = [];
    if (TARGETED_EFFECTS.has(definition.effect)) {
      if (!level) return false;
      targets = pickSkillTargets(self, direction, this.candidates(), level.rangeX, level.rangeY, level.maximumTargets);
      if (targets.length === 0) { ui.notice("noTarget"); return false; }
    }
    const operationId = state.ability.submit(AbilityAction.Cast, 0, skillId, 0, direction, targets);
    if (!operationId) return false;
    // 공격 스킬은 키 입력 즉시 자세를 재생한다. S2 스킬 효과의 AttackId는 이 OperationId다(FrameAbility).
    if (attackLike(definition)) this.deps.presenter.localAttack({ attackId: operationId, stanceKind: definition.effect === 2 ? 1 : 0, skillId }, direction);
    this.stats.skills += 1;
    return true;
  }

  item(itemId: number): boolean {
    const { state, ui } = this.deps;
    const inventory = state.inventory.get();
    const displayed = inventory.displayed;
    if (!displayed) return false;
    if (inventory.blocked) { this.busy(); return false; }
    const item = displayed.items.find(value => value.itemId === itemId && value.slot > 0 && value.category === USE_CATEGORY && value.quantity > 0);
    if (!item) { ui.notice("itemMissing"); return false; }
    state.inventory.submit({ expectedRevision: displayed.revision, action: 3, instanceId: item.instanceId, targetSlot: 0, quantity: 0, targetInstanceId: EMPTY_GUID, mesosAmount: 0n });
    this.stats.items += 1;
    return true;
  }

  private candidates(): TargetCandidate[] {
    const { baseline, actors } = this.deps.state.world.get();
    if (!baseline) return [];
    return actors.filter(actor => actor.kind === 3);
  }

  private busy(): void {
    this.stats.blocked += 1;
    this.deps.ui.notice("busy");
  }

  /** Ctrl은 브라우저 단축키(Ctrl+W 등)와 겹칠 수 있어 처음 한 번 안내한다(4.3절). */
  private ctrlHint(): void {
    const storage = this.deps.storage ?? safeStorage();
    try {
      if (storage?.getItem(CTRL_HINT_KEY)) return;
      storage?.setItem(CTRL_HINT_KEY, "1");
    } catch {
      return;
    }
    this.deps.ui.notice("ctrlShortcutHint");
  }
}

function attackLike(definition: AbilityDefinition): boolean {
  return TARGETED_EFFECTS.has(definition.effect);
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== "undefined" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}
