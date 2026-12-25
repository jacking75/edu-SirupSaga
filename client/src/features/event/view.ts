import { FieldEventAction, PersonalRewardKind, PartyEventKind, WorldNpcAction, emptyEventId, eventActive, eventStageNpc, type FieldEventState, type EventNpc } from "./types";
import type { WorldDrop } from "../world/combatProjection";

const names = ["뒷골목 파티 퀘스트", "장난감 성 파티 퀘스트", "폐광 시련", "그림자 마왕 원정"];
export interface EventPresentation {
  state?: FieldEventState; characterId: string; npcs: EventNpc[]; blocked: boolean; pending: boolean; canQuery: boolean; canRetry: boolean;
  items: { itemId: number; quantity: number }[]; gates: { id: string; targetMapId: number }[];
  drops: WorldDrop[]; bosses: { slot: number; generation: number; name: string; hp: number; maxHp: number }[];
}

export class EventView {
  private readonly panel = document.createElement("section");
  private participantsStamp = "";
  private boatsStamp = "";
  private state: EventPresentation = { characterId: "", npcs: [], blocked: true, pending: false, canQuery: false, canRetry: false, items: [], gates: [], drops: [], bosses: [] };
  constructor(host: HTMLElement, private readonly submit: (action: FieldEventAction, reward?: PersonalRewardKind) => void,
    refresh: () => void, query: () => void, retry: () => void, cancel: () => void, private readonly mapName: (mapId: number) => string, interact: () => void, worldNpc: (action: WorldNpcAction) => void, private readonly boat: (routeId: string, action: FieldEventAction.BuyBoatTicket | FieldEventAction.BoardBoat) => void) {
    this.panel.className = "panel event-panel";
    this.panel.innerHTML = `<h2>파티 퀘스트 · 이벤트</h2>
      <p id="event-status" role="status">이벤트 NPC 가까이 이동해 입장하거나 단계를 확인한다.</p>
      <div class="toolbar"><label>이벤트 NPC <select id="event-npc"><option value="">NPC를 선택한다.</option></select></label><button id="event-enter" disabled>파티 입장</button><button id="event-refresh" disabled>이벤트 상태 확인</button></div>
      <p id="event-summary" class="muted">진행 중인 파티 퀘스트가 없다.</p><p id="event-countdown" role="timer"></p>
      <div class="toolbar"><button id="event-world-jump-enter" hidden>폐광 점프 퀘스트 입장</button><button id="event-world-eye" hidden>재료를 불의 눈 5개로 교환</button><button id="event-world-jump-reward" hidden>점프 퀘스트 보상과 퇴장</button><button id="event-world-pap" hidden>시계 마왕 준비 퀘스트</button><button id="event-world-ludi-exit" hidden>장난감 성 보너스 출구 이용</button><button id="event-world-ludi-prize" hidden>장난감 성 완료 보상과 퇴장</button><button id="event-world-nella" hidden>넬라와 퇴장하기</button></div>
      <h3>참가자</h3><ul id="event-participants"></ul>
      <p id="event-question"></p><p id="event-items" class="muted"></p>
      <div class="toolbar"><button id="event-stage" disabled>현재 단계 조건 확인</button><button id="event-coupon" disabled>쿠폰을 통행증으로 교환</button><button id="event-prize" disabled>개인 최종 보상 받기</button><button id="event-zakum-keys" disabled>폐광 열쇠 7개 교환</button><button id="event-zakum-documents" disabled>문서 32개 교환</button><button id="event-leave" disabled>이벤트 퇴장</button><button id="event-query" hidden>원래 요청 결과 확인</button><button id="event-retry" hidden>원래 요청 재전송</button><button id="event-cancel" hidden>미확정 요청 취소</button></div>
      <h3>단계 · 포탈</h3><ul id="event-gates"></ul><p id="event-cleared" class="muted"></p>
      <h3>리액터</h3><div class="toolbar"><label>리액터 <select id="event-reactor"></select></label><label>바닥 아이템 <select id="event-reactor-drop"></select></label><button id="event-reactor-use" disabled>선택 리액터 상호작용</button></div><p id="event-reactor-required" class="muted"></p><div id="event-reactors"></div><h3>보스 HP</h3><div id="event-bosses"></div><div id="event-boats"></div>`;
    host.append(this.panel);
    this.element<HTMLSelectElement>("event-npc").addEventListener("change", () => this.render(this.state));
    for (const [id, action, reward] of [
      ["event-enter", FieldEventAction.Enter], ["event-stage", FieldEventAction.Stage], ["event-coupon", FieldEventAction.PersonalReward, PersonalRewardKind.CouponPass],
      ["event-prize", FieldEventAction.PersonalReward, PersonalRewardKind.AlleyPrize], ["event-zakum-keys", FieldEventAction.PersonalReward, PersonalRewardKind.MineKeys],
      ["event-zakum-documents", FieldEventAction.PersonalReward, PersonalRewardKind.MineDocuments], ["event-leave", FieldEventAction.Leave]
    ] as const) this.element<HTMLButtonElement>(id).addEventListener("click", () => this.submit(action, reward));
    this.element<HTMLButtonElement>("event-refresh").addEventListener("click", refresh);
    this.element<HTMLButtonElement>("event-query").addEventListener("click", query);
    this.element<HTMLButtonElement>("event-retry").addEventListener("click", retry);
    this.element<HTMLButtonElement>("event-cancel").addEventListener("click", cancel);
    for (const id of ["event-reactor", "event-reactor-drop"]) this.element<HTMLSelectElement>(id).addEventListener("change", () => this.render(this.state));
    this.element<HTMLButtonElement>("event-reactor-use").addEventListener("click", interact);
    this.element("event-boats").addEventListener("click", event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-boat-action]");
      if (button && !button.disabled && button.dataset.routeId) this.boat(button.dataset.routeId, Number(button.dataset.boatAction) as FieldEventAction.BuyBoatTicket | FieldEventAction.BoardBoat);
    });
    for (const [id, action] of [["event-world-jump-enter", WorldNpcAction.JumpEnter], ["event-world-eye", WorldNpcAction.EyeExchange], ["event-world-jump-reward", WorldNpcAction.JumpReward], ["event-world-pap", WorldNpcAction.PapRequest], ["event-world-ludi-exit", WorldNpcAction.LudiBonusExit], ["event-world-ludi-prize", WorldNpcAction.LudiPrize], ["event-world-nella", WorldNpcAction.NellaTown]] as const) this.element<HTMLButtonElement>(id).addEventListener("click", () => worldNpc(action));
    this.render(this.state);
  }
  private element<T extends HTMLElement>(id: string): T { return this.panel.querySelector<T>(`#${id}`)!; }
  get npcValue(): string { return this.element<HTMLSelectElement>("event-npc").value; }
  get reactorValue(): string { return this.element<HTMLSelectElement>("event-reactor").value; }
  get reactorDropValue(): string { return this.element<HTMLSelectElement>("event-reactor-drop").value; }
  status(message: string): void { this.element("event-status").textContent = message; }
  focusNpc(value: string): void { this.element<HTMLSelectElement>("event-npc").value = value; this.render(this.state); this.panel.scrollIntoView({ block: "nearest" }); }
  countdown(state: FieldEventState | undefined): void {
    const seconds = state && eventActive(state) ? Math.max(0, Math.ceil((Number(state.deadline) - Date.now()) / 1000)) : 0;
    this.element("event-countdown").textContent = eventActive(state) ? seconds > 0 ? `남은 시간 ${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, "0")}초다.` : "제한 시간이 지났다. 서버의 종료와 퇴장 확정을 기다린다." : "";
  }
  render(presentation: EventPresentation): void {
    this.state = presentation; const state = presentation.state, active = eventActive(state), selected = this.element<HTMLSelectElement>("event-npc"), previous = selected.value;
    const options = [["", "NPC를 선택한다."], ...presentation.npcs.map(npc => [npc.value, npc.name])];
    if (selected.options.length !== options.length || options.some(([value, label], index) => selected.options[index]?.value !== value || selected.options[index]?.textContent !== label)) {
      selected.replaceChildren(...options.map(([value, label]) => new Option(label, value))); if (options.some(([value]) => value === previous)) selected.value = previous;
    }
    const npc = presentation.npcs.find(npc => npc.value === selected.value), blocked = presentation.blocked, leader = state?.leaderCharacterId === presentation.characterId;
    const stageNpc = Boolean(state && npc?.templateId === eventStageNpc(state.kind, state.mapId));
    selected.disabled = blocked; this.element<HTMLButtonElement>("event-refresh").disabled = !presentation.canQuery;
    this.element<HTMLButtonElement>("event-enter").disabled = blocked || active || npc?.entryKind === undefined;
    this.element<HTMLButtonElement>("event-enter").textContent = npc?.entryKind !== undefined ? `${names[npc.entryKind]} 입장` : "파티 입장";
    const set = (id: string, enabled: boolean, visible = enabled) => { const button = this.element<HTMLButtonElement>(id); button.disabled = blocked || !enabled; button.hidden = !visible; };
    const normal = state?.instanceId === emptyEventId;
    const adobis = normal && state?.mapId === 211042300 && npc?.templateId === 2030008;
    set("event-world-jump-enter", Boolean(adobis)); set("event-world-eye", Boolean(adobis));
    set("event-world-jump-reward", Boolean(normal && state?.mapId === 280020000 && npc?.templateId === 2032003));
    set("event-world-pap", Boolean(normal && state?.mapId === 220080000 && npc?.templateId === 2041024));
    set("event-world-ludi-exit", Boolean(npc?.templateId === 2040045 && (normal && state?.mapId === 922011100 || active && state?.kind === PartyEventKind.ToyCastle && state.mapId === 922011000)));
    set("event-world-ludi-prize", Boolean(normal && state?.mapId === 922011100 && npc?.templateId === 9103003));
    set("event-world-nella", Boolean(npc?.templateId === 9020002 && (active || normal && state?.mapId === 103000890)));
    const boxStage=active&&state?.kind===PartyEventKind.ToyCastle&&state.mapId===922010600;
    set("event-stage", Boolean(active && leader && stageNpc && state?.kind !== PartyEventKind.AbandonedMine && state?.kind !== PartyEventKind.ShadowLordEasy&&!boxStage), Boolean(active && state?.kind !== PartyEventKind.AbandonedMine && state?.kind !== PartyEventKind.ShadowLordEasy&&!boxStage));
    const kerning = active && state?.kind === PartyEventKind.Alley, zakum = active && state?.kind === PartyEventKind.AbandonedMine;
    set("event-coupon", Boolean(kerning && state?.mapId === 103000800 && !leader && stageNpc && state?.question && !state.questionCompleted), Boolean(kerning && !leader && state?.mapId === 103000800));
    set("event-prize", Boolean(kerning && state?.mapId === 103000804 && state.clearedMaps.includes(103000804) && stageNpc), Boolean(kerning && state?.mapId === 103000804));
    set("event-zakum-keys", Boolean(zakum && state?.mapId === 280010000 && stageNpc), Boolean(zakum && state?.mapId === 280010000));
    set("event-zakum-documents", Boolean(zakum && state?.mapId === 280010000 && stageNpc), Boolean(zakum && state?.mapId === 280010000));
    set("event-leave", active, active); const query = this.element<HTMLButtonElement>("event-query"); query.hidden = !presentation.pending; query.disabled = !presentation.canQuery;
    for (const id of ["event-retry", "event-cancel"]) { const button = this.element<HTMLButtonElement>(id); button.hidden = !presentation.canRetry; button.disabled = !presentation.canQuery; }
    this.element("event-summary").textContent = state && active ? `${names[state.kind]} · 채널 ${state.channelId} · ${this.mapName(state.mapId)} · ${leader ? "파티장" : "파티원"}이다.` : state?.eventId !== emptyEventId && state?.status && state.instanceGeneration > 0n ? `이벤트 ${this.statusName(state.status)} 상태다.` : "진행 중인 파티 퀘스트가 없다.";
    this.countdown(state);
    this.element("event-question").textContent = boxStage&&npc?.templateId===2040041 ? leader
      ? "공개 단서: 1, 3, 3, 2, 가운데, 1, 3, 3, 3, 왼쪽, 2, 3, 1, 1, ?다. 번호상자 가까이에서 포탈을 선택한다."
      : "번호상자를 선택하여 이동한다. 단서는 파티장에게 표시된다."
      : state?.question ? `개인 질문: ${state.question}${state.questionCompleted ? " · 통행증 교환을 확정했다." : ""}` : "";
    const itemLabels: Record<number, string> = { 4001007: "쿠폰", 4001008: "뒷골목 통행증", 4001022: "장난감 성 통행증", 4001023: "차원의 열쇠", 4001016: "폐광 열쇠", 4001015: "폐광 문서" };
    this.element("event-items").textContent = Object.entries(itemLabels).map(([id, label]) => `${label} ${presentation.items.filter(item => item.itemId === Number(id)).reduce((total, item) => total + item.quantity, 0)}개`).join(" · ");
    this.options("event-reactor", (state?.reactors ?? []).map(reactor => [`${reactor.slot}:${reactor.actorGeneration}`, `리액터 ${reactor.templateId} · 상태 ${reactor.state}${reactor.retired ? " · 종료" : ""}`]), "리액터를 선택한다.");
    this.options("event-reactor-drop", presentation.drops.filter(drop => !drop.isMesos).map(drop => [drop.dropId, `아이템 ${drop.itemId} ×${drop.quantity}`]), "바닥 아이템을 선택한다.");
    const reactor = state?.reactors.find(reactor => `${reactor.slot}:${reactor.actorGeneration}` === this.reactorValue), drop = presentation.drops.find(drop => drop.dropId === this.reactorDropValue);
    this.element<HTMLSelectElement>("event-reactor").disabled = blocked;
    this.element<HTMLSelectElement>("event-reactor-drop").disabled = blocked || !reactor?.requiredItemId;
    this.element<HTMLButtonElement>("event-reactor-use").disabled = blocked || !reactor || reactor.retired || Boolean(reactor.requiredItemId && (!drop || drop.itemId !== reactor.requiredItemId || drop.quantity < 1n || drop.quantity > 32767n || reactor.requiredQuantity > 0 && drop.quantity !== BigInt(reactor.requiredQuantity)));
    this.element("event-reactor-required").textContent = reactor ? `상호작용 거리 ${reactor.interactionRange}px다. ${reactor.requiredItemId ? `아이템 ${reactor.requiredItemId} ${reactor.requiredQuantity > 0 ? `${reactor.requiredQuantity}개` : "양수 수량"}의 바닥 드롭이 필요하다. 가방에서 필요한 수량을 버린 뒤 그 드롭을 선택한다.` : "필요 아이템 없이 상호작용한다."}` : "현재 맵의 리액터를 선택한다.";
    const bossStamp = JSON.stringify(presentation.bosses);
    if (this.element("event-bosses").dataset.stamp !== bossStamp) {
      this.element("event-bosses").dataset.stamp = bossStamp;
      this.element("event-bosses").replaceChildren(...presentation.bosses.map(boss => { const row = document.createElement("p"); row.dataset.bossSlot = String(boss.slot); row.dataset.bossGeneration = String(boss.generation); const meter = document.createElement("progress"); meter.max = boss.maxHp; meter.value = boss.hp; meter.setAttribute("aria-label", `${boss.name} HP`); row.append(`${boss.name} · HP ${boss.hp}/${boss.maxHp} `, meter); return row; }));
    }
    this.renderBoats(presentation);
    const stamp = JSON.stringify([state?.participants, state?.clearedMaps, presentation.gates, state?.reactors, state?.boats], (_, value) => typeof value === "bigint" ? String(value) : value);
    if (stamp === this.participantsStamp) return; this.participantsStamp = stamp;
    this.element("event-participants").replaceChildren(...(state?.participants ?? []).map(participant => { const row = document.createElement("li"); row.dataset.characterId = participant.characterId; row.textContent = `${participant.name}${participant.characterId === state?.leaderCharacterId ? " · 파티장" : ""} · ${this.mapName(participant.mapId)} · ${participant.present ? "입장 중" : "입장 확인 중"}이다.`; return row; }));
    this.element("event-cleared").textContent = state?.clearedMaps.length ? `통과한 단계: ${state.clearedMaps.map(this.mapName).join(" · ")}다.` : active ? "현재 단계의 조건을 서버가 확인한다." : "";
    this.element("event-gates").replaceChildren(...presentation.gates.map(gate => { const row = document.createElement("li"); row.dataset.portalId = gate.id; row.textContent = `${gate.id} → ${this.mapName(gate.targetMapId)} · 단계 포탈의 통과 조건은 서버가 확인한다.`; return row; }));
    this.element("event-reactors").replaceChildren(...(state?.reactors ?? []).map(reactor => { const row = document.createElement("p"); row.dataset.reactorSlot = String(reactor.slot); row.textContent = `리액터 ${reactor.templateId} · 상태 ${reactor.state}${reactor.retired ? " · 종료" : ""}다.`; return row; }));
  }
  private renderBoats(presentation: EventPresentation): void {
    const stamp = JSON.stringify([presentation.state?.boats, presentation.blocked, this.npcValue, presentation.items], (_, value) => typeof value === "bigint" ? String(value) : value);
    if (stamp === this.boatsStamp) return; this.boatsStamp = stamp;
    const names: Record<string, string> = { DeepForestCloudGarden: "깊은 숲 마을 → 구름 정원", CloudGardenDeepForest: "구름 정원 → 깊은 숲 마을", CloudGardenToyCastle: "구름 정원 → 장난감 성", ToyCastleCloudGarden: "장난감 성 → 구름 정원" };
    const states: Record<string, string> = { Waiting: "승선 대기", Boarding: "승선 창 열림", Boarded: "승선 완료", Flying: "운항 중", Arrived: "도착" };
    this.element("event-boats").replaceChildren(...(presentation.state?.boats ?? []).map(route => {
      const row = document.createElement("div"); row.dataset.routeId = route.routeId;
      const tickets = presentation.items.filter(item => item.itemId === route.ticketId).reduce((sum, item) => sum + item.quantity, 0);
      const text = document.createElement("p"); text.textContent = `${names[route.routeId] ?? route.routeId} · ${states[route.state] ?? route.state} · 다음 출발 ${new Date(Number(route.nextDeparture)).toLocaleTimeString("ko-KR")} · 티켓 ${tickets}개 · 가격 ${route.ticketPrice.toLocaleString("ko-KR")}메소${route.invasion ? " · 그림자 마왕 침입" : ""}다.`; row.append(text);
      for (const [action, slot, generation, label] of [[FieldEventAction.BuyBoatTicket, route.ticketNpcSlot, route.ticketNpcGeneration, "티켓 1개 구매"], [FieldEventAction.BoardBoat, route.boardingNpcSlot, route.boardingNpcGeneration, "선택 노선 승선"]] as const) {
        const button = document.createElement("button"); button.dataset.boatAction = String(action); button.dataset.routeId = route.routeId; button.textContent = label;
        button.disabled = presentation.blocked || slot < 1 || generation < 1 || this.npcValue !== `${slot}:${generation}` || action === FieldEventAction.BoardBoat && (!route.boardingAllowed || tickets < 1);
        row.append(button);
      }
      return row;
    }));
  }
  private statusName(status: string): string { return ({ Active: "진행", Finished: "완료", Closed: "종료", TimedOut: "시간 종료", CrashedClosed: "서버 복구 후 종료", Left: "퇴장", Exited: "퇴장" } as Record<string, string>)[status] ?? status; }
  private options(id: string, values: string[][], placeholder: string): void {
    const selected = this.element<HTMLSelectElement>(id), previous = selected.value, options = [["", placeholder], ...values];
    if (selected.options.length === options.length && options.every(([value, label], index) => selected.options[index]?.value === value && selected.options[index]?.textContent === label)) return;
    selected.replaceChildren(...options.map(([value, label]) => new Option(label, value))); if (options.some(([value]) => value === previous)) selected.value = previous;
  }
}
