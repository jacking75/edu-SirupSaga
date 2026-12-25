import type { CombatPart, WorldDrop } from "./combatProjection";
import type { ActorProjection, MapBaseline } from "./projection";
import type { InventorySnapshot } from "../inventory/projection";
import { CombatStore, type AttackReply, type CombatBinding, type CombatPolicy, type CombatSender, type CombatState, type PickupReply, type ReviveHandling, type ReviveReply } from "../../game/state/stores/CombatStore";
import type { ContentStore } from "../../game/state/ContentStore";
import type { Notice } from "../../game/state/Store";

export type { AttackReply, CombatBinding, CombatPolicy, PickupReply, ReviveHandling, ReviveReply };

export interface CombatViewHooks {
  recover(): void;
  world: { combat: (drops: WorldDrop[], range?: { direction: number; pixels: number; vertical: number }) => void };
  alive(value: boolean): void;
  pauseMovement(): void;
  assetChanged?(busy: boolean): void;
  recoverInventory?(): void;
  committed?(value: CombatPart): void;
  settleRevive?(): void;
  recoverAbility?(): void;
}

// 개발 도구 전투 패널이다. 상태 처리는 CombatStore에 있고, 이 클래스는 선택 상자·버튼·window hook만 맡는다.
export class WorldCombat {
  readonly store: CombatStore;
  private readonly panel: HTMLDivElement;

  constructor(host: HTMLElement, content: ContentStore, send: CombatSender, private readonly hooks: CombatViewHooks) {
    this.panel = document.createElement("div"); this.panel.className = "combat-panel";
    this.panel.innerHTML = `<p id="combat-hud" class="combat-hud">전투 상태를 기다리는 중이다.</p><div class="toolbar"><label>몬스터 <select id="combat-target"><option value="">대상을 선택한다.</option></select></label><label>공격 방향 <select id="attack-direction"><option value="1">오른쪽</option><option value="-1">왼쪽</option></select></label><button id="attack-melee" disabled>근접 공격</button><button id="attack-ranged" disabled>원거리 공격</button><button id="revive-character" disabled>마을로 복귀</button></div><div class="toolbar"><label>드롭 <select id="drop-select"><option value="">드롭을 선택한다.</option></select></label><button id="pickup-drop" disabled>선택 드롭 줍기</button></div><p id="combat-status" role="status" class="muted">몬스터를 선택하고 공격 방향과 범위를 확인한다.</p>`;
    host.querySelector(".world-layout")!.before(this.panel);
    const pickupQuery = document.createElement("button"); pickupQuery.id = "pickup-query"; pickupQuery.textContent = "같은 획득 결과 확인"; pickupQuery.hidden = true;
    const pickupRetry = document.createElement("button"); pickupRetry.id = "pickup-retry"; pickupRetry.textContent = "같은 획득 재전송"; pickupRetry.hidden = true;
    this.button("pickup-drop").after(pickupQuery, pickupRetry);
    this.store = new CombatStore(content, send, {
      recover: () => hooks.recover(), alive: value => hooks.alive(value), pauseMovement: () => hooks.pauseMovement(),
      recoverInventory: () => hooks.recoverInventory?.(), committed: value => hooks.committed?.(value), settleRevive: () => hooks.settleRevive?.(), recoverAbility: () => hooks.recoverAbility?.()
    });
    this.store.notices(notice => this.status(this.message(notice)));
    this.store.subscribe(state => this.render(state));
    pickupQuery.addEventListener("click", () => this.store.queryPickup()); pickupRetry.addEventListener("click", () => this.store.retryPickup());
    this.button("attack-melee").addEventListener("click", () => this.attack(0));
    this.button("attack-ranged").addEventListener("click", () => this.attack(1));
    this.button("pickup-drop").addEventListener("click", () => { if (!this.button("pickup-drop").disabled) this.store.pickup(this.select("drop-select").value); });
    this.button("revive-character").addEventListener("click", () => { if (!this.button("revive-character").disabled) this.store.revive(); });
    this.select("combat-target").addEventListener("change", () => this.render(this.store.get()));
    this.select("attack-direction").addEventListener("change", () => this.render(this.store.get()));
    this.select("drop-select").addEventListener("change", () => this.render(this.store.get()));
    this.button("attack-melee").addEventListener("mouseenter", () => this.range(0));
    this.button("attack-ranged").addEventListener("mouseenter", () => this.range(1));
    setInterval(() => { const state = this.store.get(); if (state.snapshot && this.hasBaseline) this.render(state); }, 1000);
  }

  private hasBaseline = false;
  session(generation: bigint, characterId: string): void { this.store.session(generation, characterId); }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void { this.hasBaseline = Boolean(baseline); this.store.project(baseline, actors, loading); }
  full(value: CombatPart): void { this.store.full(value); }
  whenRulesLoaded(): Promise<void> { return this.store.whenRulesLoaded(); }
  get ready(): boolean { return this.store.ready; }
  get groundDrops(): WorldDrop[] { return this.store.groundDrops; }
  pause(): void { this.store.pause(); }
  resume(): void { this.store.resume(); }
  inventory(value: InventorySnapshot | undefined, busy: boolean): void { this.store.inventory(value, busy); }
  npcPresentation(value: boolean): void { this.store.npcPresentation(value); }
  attackResult(value: AttackReply): void { this.store.attackResult(value); }
  pickupResult(value: PickupReply): void { this.store.pickupResult(value); }
  reviveResult(value: ReviveReply, leaving = false): ReviveHandling { return this.store.reviveResult(value, leaving); }
  clear(): void { this.hasBaseline = false; this.store.clear(); }

  private attack(kind: number): void {
    const handle = this.select("combat-target").value.split(":").map(Number);
    if (this.button(kind ? "attack-ranged" : "attack-melee").disabled || handle.length !== 2) return;
    // 범위 표시는 요청 직전 상태로 그린다.
    this.range(kind);
    this.store.attack(kind, { slot: handle[0], generation: handle[1] }, Number(this.select("attack-direction").value));
  }
  private render(state: CombatState): void {
    const stats = state.stats;
    this.panel.querySelector("#combat-hud")!.textContent = stats ? `Lv. ${stats.level} · HP ${stats.hp}/${stats.maxHp} · MP ${stats.mp}/${stats.maxMp} · EXP ${stats.exp}/${stats.expToNext} · 메소 ${stats.mesos}${stats.hp === 0 ? " · 사망했다. 마을로 복귀한다." : ""}` : "전투 상태를 기다리는 중이다.";
    this.options(this.select("combat-target"), state.actors.filter(actor => actor.kind === 3 && (actor.hp ?? 0) > 0).map(actor => ({ value: `${actor.slot}:${actor.generation}`, label: `${actor.name} · HP ${actor.hp}/${actor.maxHp}` })), "대상을 선택한다.");
    const drops = state.drops;
    this.options(this.select("drop-select"), drops.map(drop => ({ value: drop.dropId, label: `${drop.isMesos ? "메소" : `아이템 ${drop.itemId}`} ×${drop.quantity} · ${drop.ownerCharacterId === state.characterId ? "내 드롭" : Number(drop.ownerUntil) > Date.now() ? "소유권 보호 중" : "누구나 획득"}` })), "드롭을 선택한다.");
    const target = !this.select("combat-target").value;
    this.button("attack-melee").disabled = target || this.store.attackBlocked(0);
    this.button("attack-ranged").disabled = target || this.store.attackBlocked(1);
    this.button("pickup-drop").disabled = this.store.pickupBlocked() || !this.select("drop-select").value;
    this.button("pickup-query").hidden = !state.pickupPending || state.suspended || state.loading;
    this.button("pickup-retry").hidden = !state.pickupNotFound || state.suspended || state.loading;
    this.button("revive-character").disabled = this.store.reviveBlocked();
    this.hooks.world.combat(drops);
    this.hooks.assetChanged?.(state.pickupPending);
    Object.assign(window, { sirupSagaCombat: { stats: stats && { ...stats }, drops: drops.map(drop => ({ ...drop })), loading: state.loading, lastAttack: state.lastAttack, lastPickup: state.lastPickup, rewardIds: [...state.rewardIds] } });
  }
  private range(kind: number): void {
    const state = this.store.get();
    if (state.policy) this.hooks.world.combat(state.drops, { direction: Number(this.select("attack-direction").value), pixels: kind ? state.policy.rangedRangePixels : state.policy.meleeRangePixels, vertical: state.policy.verticalRangePixels });
  }
  private options(select: HTMLSelectElement, values: { value: string; label: string }[], empty: string): void {
    const selected = select.value;
    if (JSON.stringify([...select.options].map(option => [option.value, option.textContent])) === JSON.stringify([["", empty], ...values.map(value => [value.value, value.label])])) return;
    select.replaceChildren(new Option(empty, ""), ...values.map(value => new Option(value.label, value.value)));
    if (values.some(value => value.value === selected)) select.value = selected;
  }
  private button(id: string): HTMLButtonElement { return this.panel.querySelector(`#${id}`)!; }
  private select(id: string): HTMLSelectElement { return this.panel.querySelector(`#${id}`)!; }
  private status(text: string): void { this.panel.querySelector("#combat-status")!.textContent = text; }
  private message(notice: Notice): string {
    switch (notice.key) {
      case "rulesFailed": return "전투 범위를 불러오지 못했다. 다시 입장하여 확인한다.";
      case "revived": return "마을로 복귀했다.";
      case "killed": return "몬스터를 처치했다. 보상 확정을 기다리는 중이다.";
      case "damage": return `피해 ${notice.value}을 주었다.`;
      case "pickupPending": return "획득을 확정하는 중이다.";
      case "pickupNotFound": return "확정된 획득이 없다. 같은 요청을 확인하거나 재전송한다.";
      case "pickedUp": return "드롭 획득을 확정했다.";
      case "reviveChecking": return "복귀 후 체력과 맵 상태를 확인하는 중이다.";
      case "attacking": return "공격 결과를 기다리는 중이다.";
      case "pickingUp": return "드롭 획득 확정을 기다리는 중이다.";
      case "reviving": return "마을 복귀를 기다리는 중이다.";
      case "pickupQuerying": return "같은 획득 ID의 결과를 확인하는 중이다.";
      case "pickupResent": return "원래 획득을 같은 ID로 다시 보냈다.";
      case "pickupStalled": return "획득 응답이 지연됐다. 같은 획득 결과를 확인한다.";
      case "stalled": return "결과가 지연됐다. 서버 상태를 다시 확인하는 중이다.";
      default: return this.explain(notice.code ?? "");
    }
  }
  private explain(code: string): string {
    const key = code.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
    const messages: Record<string, string> = { out_of_range: "대상까지의 거리와 공격 방향을 확인한다.", wrong_direction: "대상이 있는 방향으로 공격한다.", cooldown: "다음 공격을 잠시 기다린다.", dead: "사망했다. 마을로 복귀한다.", drop_owner: "다른 캐릭터의 소유권 보호 기간이다.", drop_owner_or_map: "드롭의 소유권과 현재 맵을 확인한다.", drop_too_far: "드롭에 더 가까이 이동한다.", drop_unavailable: "드롭이 만료되거나 이미 획득됐다.", drop_taken: "이미 획득한 드롭이다.", drop_missing: "드롭이 만료되거나 이미 획득됐다.", stale_target: "대상 몬스터를 다시 선택한다.", target_dead: "대상이 이미 사망했다.", asset_busy: "진행 중인 보상 확정을 기다린다.", inactive: "현재 입장 상태를 다시 확인한다." };
    return messages[key] ?? `명령을 완료하지 못했다. ${code}다.`;
  }
}
