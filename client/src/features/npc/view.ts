import { renderNpcMarkup } from "./markup";
import { NpcAction, type NpcIntent, type NpcNames, type NpcPresentation } from "./types";

const emptyGuid = "00000000-0000-0000-0000-000000000000";
const actionNames: Record<NpcAction, string> = {
  [NpcAction.Next]: "다음", [NpcAction.Back]: "이전", [NpcAction.Yes]: "예", [NpcAction.No]: "아니오",
  [NpcAction.Choose]: "선택", [NpcAction.Number]: "숫자 입력", [NpcAction.Text]: "답변 보내기",
  [NpcAction.Buy]: "구매", [NpcAction.Sell]: "판매", [NpcAction.Recharge]: "충전",
  [NpcAction.StoreItem]: "창고에 맡기기", [NpcAction.WithdrawItem]: "창고에서 꺼내기",
  [NpcAction.StoreMesos]: "메소 맡기기", [NpcAction.WithdrawMesos]: "메소 꺼내기",
  [NpcAction.Style]: "외형 변경", [NpcAction.QuestStart]: "퀘스트 시작",
  [NpcAction.QuestComplete]: "퀘스트 완료", [NpcAction.QuestForfeit]: "퀘스트 포기", [NpcAction.Cancel]: "대화 종료",
};

export class NpcView {
  private readonly panel = document.createElement("section");
  private state: NpcPresentation = { blocked: true, query: false, retry: false };
  private readonly title = document.createElement("h3");
  private readonly statusLine = document.createElement("p");
  private readonly markup = document.createElement("div");
  private readonly controls = document.createElement("div");
  private readonly choices = document.createElement("select");
  private readonly shop = document.createElement("select");
  private readonly bag = document.createElement("select");
  private readonly storage = document.createElement("select");
  private readonly quantity = document.createElement("input");
  private readonly number = document.createElement("input");
  private readonly text = document.createElement("input");
  private readonly mesos = document.createElement("input");
  private readonly storageSummary = document.createElement("p");
  private readonly quests = document.createElement("ul");
  private readonly appearance = document.createElement("p");
  private readonly query = document.createElement("button");
  private readonly retry = document.createElement("button");
  private readonly targets = document.createElement("select");
  private readonly open = document.createElement("button");
  private controlsKey = "";
  private markupKey = "";

  constructor(host: HTMLElement, private readonly names: NpcNames,
    private readonly submit: (intent: Omit<NpcIntent, "operationId">) => void,
    query: () => void, retry: () => void, open: (value: string) => void) {
    this.panel.className = "npc-panel"; this.panel.setAttribute("aria-label", "NPC 대화");
    this.title.textContent = "NPC 대화"; this.statusLine.id = "npc-status"; this.statusLine.setAttribute("role", "status");
    this.markup.id = "npc-markup"; this.markup.style.whiteSpace = "pre-wrap";
    this.controls.className = "toolbar"; this.controls.id = "npc-actions";
    const fields = document.createElement("div"); fields.className = "toolbar";
    this.choices.id = "npc-choice"; this.shop.id = "npc-shop-item"; this.bag.id = "npc-bag-item"; this.storage.id = "npc-storage-item";
    for (const [element, id, value] of [[this.quantity, "npc-quantity", "1"], [this.number, "npc-number", "0"], [this.mesos, "npc-mesos", "1"]] as const) {
      element.id = id; element.inputMode = "numeric"; element.value = value;
    }
    this.text.id = "npc-text";
    for (const [caption, element] of [["선택", this.choices], ["상점 상품", this.shop], ["가방 아이템", this.bag], ["창고 아이템", this.storage], ["수량", this.quantity], ["숫자", this.number], ["답변", this.text], ["메소", this.mesos]] as const) {
      const label = document.createElement("label"); label.append(document.createTextNode(caption + " "), element); fields.append(label);
    }
    this.query.id = "npc-query"; this.query.textContent = "같은 작업 결과 확인"; this.query.addEventListener("click", query);
    this.retry.id = "npc-retry"; this.retry.textContent = "같은 작업 재전송"; this.retry.addEventListener("click", retry);
    this.quests.id = "quest-log"; this.quests.setAttribute("aria-label", "퀘스트 기록");
    this.storageSummary.id = "npc-storage-summary"; this.appearance.id = "npc-appearance";
    const targets = document.createElement("div"); targets.className = "toolbar";
    this.targets.id = "npc-target"; this.targets.setAttribute("aria-label", "가까운 NPC");
    this.open.id = "npc-open"; this.open.textContent = "선택 NPC와 대화"; this.open.addEventListener("click", () => open(this.targets.value));
    targets.append(this.targets, this.open);
    this.panel.append(this.title, targets, this.statusLine, this.markup, fields, this.controls, this.query, this.retry,
      this.storageSummary, this.quests, this.appearance); host.append(this.panel);
    this.status("가까운 NPC를 선택하면 대화한다."); this.update(this.state);
  }

  status(message: string): void { this.statusLine.textContent = message; }
  targetsChanged(values: { value: string; label: string }[], blocked: boolean): void {
    this.options(this.targets, [["", "NPC를 선택한다."], ...values.map(value => [value.value, value.label])]);
    this.open.disabled = blocked;
  }
  update(state: NpcPresentation): void {
    this.state = state; const page = state.page, allowed = page?.allowedActions ?? [];
    this.title.textContent = page?.title ?? "NPC 대화";
    const choiceEnabled = !state.blocked && allowed.includes(NpcAction.Choose);
    const markupKey = JSON.stringify([page?.conversationId, page?.stepId?.toString(), page?.markup]);
    if (markupKey !== this.markupKey) {
      this.markupKey = markupKey;
      renderNpcMarkup(this.markup, page?.markup ?? [], this.names, choice => this.intent(NpcAction.Choose, choice), choiceEnabled);
    } else for (const button of this.markup.querySelectorAll<HTMLButtonElement>("[data-npc-choice]")) button.disabled = !choiceEnabled;
    this.options(this.choices, (page?.choices ?? []).map(choice => [String(choice.id), choice.label]));
    this.options(this.shop, (page?.shopEntries ?? []).map((entry, index) => [String(index), `${this.names.item(entry.itemId)} · ${entry.price}메소`]));
    this.options(this.bag, (state.inventory?.items ?? []).filter(item => item.slot > 0).map(item => [item.instanceId, `${this.names.item(item.itemId)} ×${item.quantity} · ${item.slot}칸`]));
    this.options(this.storage, (page?.storage?.items ?? []).map(item => [item.instanceId, `${this.names.item(item.itemId)} ×${item.quantity} · ${item.slot}칸`]));
    const controlsKey = JSON.stringify([page?.conversationId, page?.stepId?.toString(), allowed]);
    if (controlsKey !== this.controlsKey) {
      this.controlsKey = controlsKey; this.controls.replaceChildren();
      for (const action of allowed) {
        const button = document.createElement("button"); button.type = "button"; button.dataset.npcAction = String(action); button.textContent = actionNames[action];
        button.addEventListener("click", () => this.intent(action)); this.controls.append(button);
      }
    }
    for (const button of this.controls.querySelectorAll<HTMLButtonElement>("[data-npc-action]")) {
      const action = Number(button.dataset.npcAction);
      button.disabled = state.blocked || page?.closed === true || action === NpcAction.Back && !page?.canBack;
    }
    this.query.hidden = !state.query; this.retry.hidden = !state.retry;
    this.storageSummary.textContent = page?.storage ? `창고 ${page.storage.items.length}/${page.storage.capacity}칸 · ${page.storage.mesos}메소다.` : "";
    this.quests.replaceChildren(...(state.quests?.quests ?? page?.quests.quests ?? []).map(quest => {
      const li = document.createElement("li"); li.dataset.questId = String(quest.questId);
      const progress = quest.kills.map(kill => `${kill.mobId}: ${kill.count}`).join(" · ");
      li.textContent = `퀘스트 ${quest.questId} · ${["시작 전", "진행 중", "완료"][quest.status] ?? quest.status}${quest.record ? ` · ${quest.record}` : ""}${progress ? ` · ${progress}` : ""}`; return li;
    }));
    this.appearance.textContent = state.appearance ? `확정 외형 · 피부 ${state.appearance.skin}, 얼굴 ${state.appearance.face}, 머리 ${state.appearance.hair}다.` : "";
    const visibility = new Map<HTMLElement, boolean>([
      [this.choices, allowed.includes(NpcAction.Choose) || allowed.includes(NpcAction.Style)],
      [this.shop, allowed.includes(NpcAction.Buy)], [this.bag, [NpcAction.Sell, NpcAction.Recharge, NpcAction.StoreItem].some(action => allowed.includes(action))],
      [this.storage, allowed.includes(NpcAction.WithdrawItem)], [this.quantity, [NpcAction.Buy, NpcAction.Sell, NpcAction.StoreItem, NpcAction.WithdrawItem].some(action => allowed.includes(action))],
      [this.number, allowed.includes(NpcAction.Number)], [this.text, allowed.includes(NpcAction.Text)],
      [this.mesos, allowed.includes(NpcAction.StoreMesos) || allowed.includes(NpcAction.WithdrawMesos)],
    ]);
    for (const [element, visible] of visibility) { element.parentElement!.hidden = !visible; (element as HTMLInputElement).disabled = state.blocked; }
  }
  private options(select: HTMLSelectElement, values: string[][]): void {
    if (select.options.length === values.length && values.every(([value, label], index) => select.options[index].value === value && select.options[index].textContent === label)) return;
    const previous = select.value; select.replaceChildren(...values.map(([value, label]) => new Option(label, value)));
    if (values.some(([value]) => value === previous)) select.value = previous;
  }
  private intent(action: NpcAction, choice?: number): void {
    const page = this.state.page, inventory = this.state.inventory;
    if (!page || !inventory || this.state.blocked || !page.allowedActions.includes(action)) return;
    const intent: Omit<NpcIntent, "operationId"> = { conversationId: page.conversationId, expectedStepId: page.stepId, action,
      choice: 0, number: 0n, text: "", itemInstanceId: emptyGuid, quantity: 0, mesosAmount: 0n,
      expectedInventoryRevision: inventory.revision, expectedStorageRevision: page.storage?.revision ?? 0n };
    if ([NpcAction.Choose, NpcAction.Style, NpcAction.Buy].includes(action)) {
      intent.choice = choice ?? Number(action === NpcAction.Buy ? this.shop.value : this.choices.value);
      if (!Number.isInteger(intent.choice) || intent.choice < 0) { this.status("항목을 선택한다."); return; }
    }
    if ([NpcAction.Sell, NpcAction.Recharge, NpcAction.StoreItem, NpcAction.WithdrawItem].includes(action)) {
      intent.itemInstanceId = action === NpcAction.WithdrawItem ? this.storage.value : this.bag.value;
      if (!intent.itemInstanceId) { this.status("아이템을 선택한다."); return; }
    }
    if ([NpcAction.Buy, NpcAction.Sell, NpcAction.StoreItem, NpcAction.WithdrawItem].includes(action)) {
      if (!/^[1-9][0-9]*$/.test(this.quantity.value) || BigInt(this.quantity.value) > 32767n) { this.status("수량은 1부터 32767까지 정수로 입력한다."); return; }
      intent.quantity = Number(this.quantity.value);
    }
    if (action === NpcAction.Number) {
      if (!/^[0-9]+$/.test(this.number.value)) { this.status("숫자는 정수로 입력한다."); return; }
      intent.number = BigInt(this.number.value);
      if (intent.number < page.minNumber || intent.number > page.maxNumber) { this.status(`숫자는 ${page.minNumber}부터 ${page.maxNumber}까지 입력한다.`); return; }
    }
    if (action === NpcAction.Text) {
      intent.text = this.text.value;
      if (new TextEncoder().encode(intent.text).length > page.maxTextBytes) { this.status(`답변은 UTF-8 ${page.maxTextBytes}바이트 안으로 입력한다.`); return; }
    }
    if ([NpcAction.StoreMesos, NpcAction.WithdrawMesos].includes(action)) {
      if (!/^[1-9][0-9]*$/.test(this.mesos.value) || BigInt(this.mesos.value) > 2147483647n) { this.status("메소는 1부터 2147483647까지 정수로 입력한다."); return; }
      intent.mesosAmount = BigInt(this.mesos.value);
    }
    this.submit(intent);
  }
}
