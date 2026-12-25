import type { ActorProjection, MapBaseline } from "../world/projection";
import type { InventorySnapshot } from "../inventory/projection";
import { AbilityView } from "./view";
import type { AbilityReply, AbilityFullPart, AbilitySnapshot, AbilityEventPart } from "./types";
import { AbilityStore, type AbilityBinding, type AbilitySender } from "../../game/state/stores/AbilityStore";
import type { ContentStore } from "../../game/state/ContentStore";
import type { Notice } from "../../game/state/Store";

export type { AbilityBinding };

// 개발 도구 능력 화면이다. 상태 처리는 AbilityStore에 있고, 이 클래스는 DOM과 window hook만 맡는다.
export class AbilityController {
  readonly store: AbilityStore;
  private readonly view: AbilityView;
  private cleared = 0;
  constructor(host: HTMLElement, content: ContentStore, send: AbilitySender,
    changed: (authoritative: AbilitySnapshot | undefined, displayed: AbilitySnapshot | undefined, presentationId: string | undefined) => void,
    effect: (value: AbilityEventPart) => void) {
    this.store = new AbilityStore(content, send, effect);
    this.view = new AbilityView(host, (...args) => this.store.submit(...args), () => this.store.query(), () => this.store.retry());
    this.store.notices(notice => this.view.status(this.message(notice)));
    this.store.subscribe(state => {
      if (state.cleared !== this.cleared) { this.cleared = state.cleared; this.view.clear(); }
      this.view.update({ snapshot: state.displayed, inventory: state.inventory, rules: state.rules, baseline: state.baseline, actors: state.actors, blocked: state.blocked, query: state.queryVisible, retry: state.retryVisible });
      // window hook을 changed보다 먼저 쓴다. changed가 다른 store를 바꿔 이 store가 재진입 발행하면, 뒤에 쓰는 바깥 호출의 옛 상태가
      // 새 hook을 덮어쓴다(CL30에서 AP 분배 뒤 능력 hook이 이전 revision에 머문 원인).
      Object.assign(window, { sirupSagaAbility: { snapshot: state.displayed, authoritativeSnapshot: state.snapshot, pending: state.pending, lastResult: state.lastResult, loading: state.loading, ownPending: state.ownPending, suspended: state.suspended, conflict: state.conflict, ruleVersion: state.rules?.ruleVersion } });
      changed(state.snapshot, state.displayed, state.presentationId);
    });
  }
  session(generation: bigint, characterId: string): void { this.store.session(generation, characterId); }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void { this.store.project(baseline, actors, loading); }
  assets(snapshot: InventorySnapshot | undefined, displayed: InventorySnapshot | undefined, ready: boolean): void { this.store.assets(snapshot, displayed, ready); }
  full(value: AbilityFullPart): void { this.store.full(value); }
  result(value: AbilityReply): void { this.store.result(value); }
  event(value: AbilityEventPart): void { this.store.event(value); }
  setConflict(value: boolean): void { this.store.setConflict(value); }
  pause(): void { this.store.pause(); }
  resume(): void { this.store.resume(); }
  get ownPending(): boolean { return this.store.ownPending; }
  get ready(): boolean { return this.store.ready; }
  get displayedSnapshot(): AbilitySnapshot | undefined { return this.store.displayedSnapshot; }
  dispose(): void { this.store.dispose(); this.view.dispose(); }
  clear(): void { this.store.clear(); }

  private message(notice: Notice): string {
    switch (notice.key) {
      case "rulesFailed": return "스킬 정보를 불러오지 못했다. 연결 상태를 확인한다.";
      case "committed": return "능력 작업을 확정했다.";
      case "pending": case "waiting": return "능력 작업 확정을 기다리는 중이다.";
      case "notFound": return "확정된 작업이 없다. 같은 작업을 조회하거나 다시 보낸다.";
      case "stalled": return "능력 응답이 지연됐다. 같은 작업 결과를 확인한다.";
      default: return this.explain(notice.code ?? "");
    }
  }
  private explain(code: string): string {
    const key = code.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
    const messages: Record<string, string> = { insufficient_ap: "AP가 부족하다. 능력치는 변경하지 않았다.", insufficient_sp: "SP가 부족하다. 스킬 level은 변경하지 않았다.", ability_data_missing: "원본 스킬 수치가 없어 학습·사용할 수 없다.", ability_definition_missing: "원본 스킬 정의가 없다.", ability_job_forbidden: "현재 직업에서 배울 수 없는 스킬이다.", ability_job_or_action_forbidden: "현재 직업이나 사용 조건에 맞지 않는 스킬이다.", ability_max_level: "배울 수 있는 최대 level을 넘었다.", ability_prerequisite: "선행 스킬 level을 먼저 충족한다.", insufficient_ability_resources: "HP·MP·메소·아이템 비용이 부족하다. 비용은 변경하지 않았다.", ability_projectile_required: "사용 가능한 탄환이 필요하다.", ability_cooldown: "스킬 재사용 시간을 기다린다.", ability_not_learned_or_missing: "아직 배우지 않았거나 원본 수치가 없는 스킬이다.", asset_busy: "다른 자산 작업의 확정을 기다린다.", stale_cast_sequence: "현재 사용 상태를 다시 확인한다.", revision_conflict: "능력이나 자산 상태가 바뀌었다. 최신 상태를 확인한다.", ability_cast_unavailable: "현재는 스킬을 사용할 수 없다.", buff_missing: "현재 활성화된 버프가 아니다." };
    return messages[key] ?? "능력 작업을 완료하지 못했다. 현재 스킬과 자산 상태를 확인한다.";
  }
}
