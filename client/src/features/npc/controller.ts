import type { ContentPreview } from "../../content";
import type { ActorProjection, MapBaseline } from "../world/projection";
import type { InventorySnapshot } from "../inventory/projection";
import type { ItemRulePack } from "../inventory/rules";
import type { NpcFullPart, NpcSnapshot, QuestFullPart, StorageFullPart } from "./projection";
import { NpcView } from "./view";
import { NpcStore, type NpcBinding, type NpcCommand, type NpcOpenIntent, type NpcReply, type NpcSender } from "../../game/state/stores/NpcStore";
import type { Notice } from "../../game/state/Store";

export type { NpcBinding, NpcCommand, NpcOpenIntent, NpcReply };

// 개발 도구 NPC 화면이다. 상태 처리는 NpcStore에 있고, 이 클래스는 DOM과 window hook만 맡는다.
export class NpcController {
  readonly store: NpcStore;
  private readonly view: NpcView;
  constructor(host: HTMLElement, content: () => ContentPreview | undefined, send: NpcSender,
    changed: (snapshot: NpcSnapshot | undefined, pending: boolean, presentationId: string | undefined) => void,
    openEvent?: (actor: ActorProjection) => boolean) {
    this.store = new NpcStore(send, openEvent);
    const names = { item: (id: number) => this.store.rules?.items.find(item => item.itemId === id)?.name ?? `아이템 ${id}`, itemIcon: () => "◇", map: (id: number) => content()?.maps.find(map => map.mapId === id)?.name ?? `맵 ${id}`, npc: (id: number) => content()?.actors.find(actor => actor.contentId === `npc:${id}`)?.name ?? `NPC ${id}` };
    this.view = new NpcView(host, names, value => this.store.submit(value), () => this.store.query(), () => this.store.retry(), value => this.store.open(value));
    this.store.notices(notice => this.view.status(this.message(notice)));
    this.store.subscribe(state => {
      this.view.update({ page: state.page, inventory: state.inventory, quests: state.quests, appearance: state.appearance, blocked: state.blocked, query: state.queryVisible, retry: state.retryVisible });
      this.view.targetsChanged(state.targets, state.blocked);
      // window hook을 changed보다 먼저 쓴다. changed가 다른 store를 바꿔 이 store가 재진입 발행하면, 뒤에 쓰는 바깥 호출의 옛 상태가
      // 새 hook을 덮어쓴다(CL30에서 AP 분배 뒤 능력 hook이 이전 revision에 머문 원인).
      Object.assign(window, { sirupSagaNpc: { snapshot: state.displayed, authoritativeSnapshot: state.snapshot, loading: state.loading || !state.displayed, pending: state.pending, lastResult: state.lastResult, ownPending: state.ownPending, conflict: state.conflict, suspended: state.suspended } });
      changed(state.displayed, state.ownPending, state.presentationId);
    });
  }
  session(generation: bigint, characterId: string): void { this.store.session(generation, characterId); }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void { this.store.project(baseline, actors, loading); }
  assets(snapshot: InventorySnapshot | undefined, rules: ItemRulePack | undefined, ready: boolean, ownBusy: boolean): void { this.store.assets(snapshot, rules, ready, ownBusy); }
  setConflict(value: boolean): void { this.store.setConflict(value); }
  full(value: NpcFullPart): void { this.store.full(value); }
  quest(value: QuestFullPart): void { this.store.quest(value); }
  storage(value: StorageFullPart): void { this.store.storage(value); }
  result(value: NpcReply): void { this.store.result(value); }
  pause(): void { this.store.pause(); }
  resume(): void { this.store.resume(); }
  get ownPending(): boolean { return this.store.ownPending; }
  clear(): void { this.store.clear(); }

  private message(notice: Notice): string {
    switch (notice.key) {
      case "committed": return "NPC 작업을 확정했다.";
      case "pending": case "waiting": return "NPC 작업 확정을 기다리는 중이다.";
      case "notFound": return "확정된 작업이 없다. 같은 작업을 조회하거나 재전송한다.";
      case "stalled": return "NPC 응답이 지연됐다. 같은 작업 결과를 확인한다.";
      default: return this.explain(notice.code ?? "");
    }
  }
  private explain(code: string): string {
    const key = code.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
    const messages: Record<string, string> = {
      inventory_full: "가방이 가득 찼다. 재료와 비용은 변경하지 않았다.", npc_out_of_range: "NPC 가까이 이동한 뒤 대화한다.",
      npc_conversation_unavailable: "현재 대화할 수 없다. 캐릭터와 NPC 위치를 확인한다.", npc_step_conflict: "대화 단계가 바뀌었다. 최신 내용을 확인한다.",
      npc_binding_changed: "맵이나 입장 상태가 바뀌었다. 현재 NPC를 다시 선택한다.", npc_conversation_closed: "대화가 종료됐다. NPC를 다시 선택한다.",
      asset_busy: "다른 자산 작업 확정을 기다린다.", npc_rechargeable_not_for_sale: "이 충전형 아이템은 현재 구매할 수 없다.",
      npc_original_api_missing: "해당 NPC 기능은 아직 지원하지 않는다. 자산은 변경하지 않았다.",
      npc_sell_price_missing: "판매할 수 없는 물건이다(퀘스트·캐시·거래 불가).", npc_sell_quantity_invalid: "표창·탄환은 묶음 전체를 한 번에 판다.", npc_recharge_price_missing: "원본 충전 가격이 없어 충전할 수 없다.",
      insufficient_mesos: "메소가 부족하다. 자산은 변경하지 않았다.", insufficient_storage_mesos: "창고 메소가 부족하다.",
      storage_full_or_item_equipped: "창고가 가득 찼거나 장착 중인 아이템이다.", npc_coupon_missing: "필요한 외형 쿠폰이 없다.",
      quest_not_ready: "퀘스트 완료 조건을 먼저 충족한다.", quest_start_invalid: "이미 시작하거나 완료한 퀘스트다.",
      npc_material_missing: "제작 재료가 부족하다. 재료와 비용은 변경하지 않았다.", npc_action_forbidden: "현재 대화 단계에서 사용할 수 없는 선택이다.",
    };
    return messages[key] ?? "NPC 작업을 완료하지 못했다. 현재 대화와 자산 상태를 확인한다.";
  }
}
