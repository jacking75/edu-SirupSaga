import type { MapBaseline } from "../world/projection";
import type { GrowthStats } from "../world/combatProjection";
import type { InventoryDeltaPart, InventoryFullPart, InventoryIdentity, InventorySnapshot } from "./projection";
import { InventoryView } from "./view";
import type { ItemRulePack } from "./rules";
import { InventoryStore, type InventoryBinding, type InventoryReply, type InventorySender } from "../../game/state/stores/InventoryStore";
import type { ContentStore } from "../../game/state/ContentStore";
import type { Notice } from "../../game/state/Store";

export type { InventoryBinding, InventoryReply };

// 개발 도구 인벤토리 화면이다. 상태 처리는 InventoryStore에 있고, 이 클래스는 DOM과 window hook만 맡는다.
export class InventoryController {
  readonly store: InventoryStore;
  private readonly view: InventoryView;
  constructor(host: HTMLElement, content: ContentStore, send: InventorySender,
    changed: (snapshot: InventorySnapshot | undefined, rules: ItemRulePack | undefined, busy: boolean, displayed: InventorySnapshot | undefined) => void) {
    this.store = new InventoryStore(content, send);
    this.view = new InventoryView(host, value => this.store.submit(value), () => this.store.query(), () => this.store.retry());
    this.store.notices(notice => this.view.status(this.message(notice)));
    this.store.subscribe(state => {
      this.view.update(state.displayed, state.rules, state.blocked, state.queryVisible, state.retryVisible);
      // window hook을 changed보다 먼저 쓴다. changed가 다른 store를 바꿔 이 store가 재진입 발행하면, 뒤에 쓰는 바깥 호출의 옛 상태가
      // 새 hook을 덮어쓴다(CL30에서 AP 분배 뒤 능력 hook이 이전 revision에 머문 원인).
      Object.assign(window, { sirupSagaInventory: { snapshot: state.displayed, authoritativeSnapshot: state.snapshot, loading: state.loading, pending: state.pendingIntent, lastResult: state.lastResult, ruleVersion: state.rules?.ruleVersion, npcPresentation: state.npcPresentation } });
      changed(state.snapshot, state.rules, state.busy, state.displayed);
    });
  }
  session(generation: bigint, characterId: string): void { this.store.session(generation, characterId); }
  project(baseline: MapBaseline | undefined, loading: boolean): void { this.store.project(baseline, loading); }
  full(value: InventoryFullPart): void { this.store.full(value); }
  delta(value: InventoryDeltaPart): void { this.store.delta(value); }
  combatStats(key: InventoryIdentity & { inventoryRevision: bigint; skillRevision: bigint; effectRevision: bigint }, stats: GrowthStats): void { this.store.combatStats(key, stats); }
  requestFull(): void { this.store.requestFull(); }
  result(value: InventoryReply): void { this.store.result(value); }
  pause(): void { this.store.pause(); }
  resume(): void { this.store.resume(); }
  setConflict(value: boolean): void { this.store.setConflict(value); }
  get busy(): boolean { return this.store.busy; }
  get ownBusy(): boolean { return this.store.ownBusy; }
  beginNpcPresentation(operationId: string): void { this.store.beginNpcPresentation(operationId); }
  endNpcPresentation(operationId: string): void { this.store.endNpcPresentation(operationId); }
  get ready(): boolean { return this.store.ready; }
  abilities(skillRevision: bigint, effectRevision: bigint): void { this.store.abilities(skillRevision, effectRevision); }
  requireAbilities(): void { this.store.requireAbilities(); }
  clear(): void { this.store.clear(); }

  private message(notice: Notice): string {
    switch (notice.key) {
      case "rulesFailed": return "아이템 정보를 불러오지 못했다. 연결 상태를 확인한다.";
      case "notFound": return "아직 확정된 작업이 없다. 같은 작업을 조회하거나 재전송한다.";
      case "pending": return "작업을 확정하는 중이다. 같은 작업 결과를 기다린다.";
      case "submitted": return "작업 확정을 기다리는 중이다.";
      case "querying": return "같은 작업 ID의 결과를 확인하는 중이다.";
      case "resent": return "원래 작업을 같은 ID와 내용으로 다시 보냈다.";
      case "stalled": return "작업 응답이 지연됐다. 같은 작업 결과를 확인한다.";
      default: return notice.accepted ? this.explain(notice.code ?? "", true) : this.explain(notice.code ?? "");
    }
  }
  private explain(code: string, accepted = false): string {
    const messages: Record<string, string> = {
      inventory_full: "가방이 가득 찼다. 빈칸을 확보한다.", inventory_revision: "가방 상태가 바뀌었다. 최신 상태를 다시 확인한다.", revision_conflict: "가방 상태가 바뀌었다. 최신 상태를 다시 확인한다.",
      equipment_requirements: "장비 착용 조건을 충족하지 못했다.", invalid_scroll_target: "주문서와 강화 대상이 맞지 않는다.", item_expired: "유효 기간이 지난 아이템이다.", item_missing: "해당 아이템이 현재 가방에 없다.",
      stack_overflow: "묶음의 최대 수량을 넘었다.", item_not_usable: "현재 사용할 수 없는 아이템이다.", item_not_droppable: "버릴 수 없는 아이템이다.", asset_busy: "다른 자산 작업을 확정하는 중이다.",
      ScrollSuccess: "강화에 성공했다.", ScrollFailed: "강화에 실패했다. 주문서와 강화 횟수를 소비했다.", ScrollDestroyed: "강화에 실패하여 장비가 사라졌다.", Consumed: "소비 아이템 사용을 확정했다.", Dropped: "아이템 버리기를 확정했다."
    };
    return messages[code] ?? (accepted ? "아이템 작업을 확정했다." : `작업을 처리하지 못했다. ${code}다.`);
  }
}
