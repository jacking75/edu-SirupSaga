import { capacityFor, type InventoryItem, type InventorySnapshot } from "./projection";
import { categoryNames, itemGlyph, slotNames, statNames, type ItemRulePack } from "./rules";

export interface InventoryIntent {
  operationId: string; expectedRevision: bigint; action: number; instanceId: string; targetSlot: number;
  quantity: number; targetInstanceId: string; mesosAmount: bigint;
}
const emptyGuid = "00000000-0000-0000-0000-000000000000";
export class InventoryView {
  private readonly panel: HTMLDivElement;
  private category = 1;
  private selected = "";
  private snapshot: InventorySnapshot | undefined;
  private rules: ItemRulePack | undefined;
  private blocked = true;
  private drag: { item: InventoryItem; revision: bigint; quantity: number } | undefined;
  constructor(host: HTMLElement, private readonly submit: (value: Omit<InventoryIntent, "operationId">) => void,
    query: () => void, retry: () => void) {
    this.panel = document.createElement("div"); this.panel.className = "inventory-panel";
    this.panel.innerHTML = `<details open><summary>가방과 장비</summary><p id="inventory-status" role="status">인벤토리를 기다리는 중이다.</p>
      <div class="toolbar inventory-tabs" role="tablist" aria-label="가방 분류"></div>
      <div class="inventory-layout"><div><p id="inventory-capacity" class="muted"></p><div id="inventory-grid" class="inventory-grid" aria-label="가방 슬롯"></div></div><div><h3>장비 창</h3><div id="equipment-grid" class="equipment-grid" aria-label="장착한 장비"></div></div></div>
      <p id="inventory-tooltip" class="inventory-tooltip">아이템을 선택하면 조건과 능력치를 확인한다.</p>
      <div class="toolbar"><label>수량 <input id="inventory-quantity" type="number" min="1" max="32767" value="1"></label><label>옮길 가방 슬롯 <input id="inventory-target-slot" type="number" min="1" max="255" value="1"></label><button id="inventory-move">옮기기</button><label>장착 위치 <select id="inventory-equip-slot"></select></label><button id="inventory-equip">장착</button><button id="inventory-unequip">장착 해제</button><button id="inventory-use">소비 아이템 사용</button></div>
      <div class="toolbar"><label>강화할 장비 <select id="inventory-scroll-target"></select></label><button id="inventory-scroll">선택 주문서 적용</button><button id="inventory-drop">선택 수량 버리기</button><label>버릴 메소 <input id="inventory-mesos" inputmode="numeric" value="1"></label><button id="inventory-drop-mesos">메소 버리기</button><button id="inventory-query" hidden>같은 작업 결과 확인</button><button id="inventory-retry" hidden>같은 작업 재전송</button></div></details>`;
    host.querySelector(".world-layout")!.before(this.panel);
    for (let category = 1; category <= 5; category++) {
      const tab = document.createElement("button"); tab.type = "button"; tab.dataset.inventoryCategory = String(category); tab.setAttribute("role", "tab");
      tab.textContent = categoryNames[category]; tab.addEventListener("click", () => { this.category = category; this.render(); }); this.element(".inventory-tabs").append(tab);
    }
    this.button("query").addEventListener("click", query); this.button("retry").addEventListener("click", retry);
    for (const [name, action] of [["move", 0], ["equip", 1], ["unequip", 2], ["use", 3], ["scroll", 4], ["drop", 5], ["drop-mesos", 6]] as const)
      this.button(name).addEventListener("click", () => this.intent(action));
  }
  update(snapshot: InventorySnapshot | undefined, rules: ItemRulePack | undefined, blocked: boolean, query: boolean, retry: boolean): void {
    this.snapshot = snapshot; this.rules = rules; this.blocked = blocked;
    this.button("query").hidden = !query; this.button("retry").hidden = !retry;
    this.render();
  }
  status(message: string): void { this.element("#inventory-status").textContent = message; }
  private element<T extends HTMLElement = HTMLElement>(selector: string): T { return this.panel.querySelector<T>(selector)!; }
  private button(name: string): HTMLButtonElement { return this.element(`#inventory-${name}`); }
  private definition(item: InventoryItem) { return this.rules?.items.find(value => value.itemId === item.itemId); }
  private quantity(): number { return Number(this.element<HTMLInputElement>("#inventory-quantity").value); }
  private render(): void {
    const snapshot = this.snapshot;
    for (const tab of this.panel.querySelectorAll<HTMLButtonElement>("[data-inventory-category]")) tab.setAttribute("aria-selected", String(Number(tab.dataset.inventoryCategory) === this.category));
    this.element("#inventory-grid").replaceChildren(); this.element("#equipment-grid").replaceChildren();
    if (snapshot) {
      const capacity = capacityFor(snapshot.capacity, this.category), used = snapshot.items.filter(item => item.category === this.category && item.slot > 0).length;
      this.element("#inventory-capacity").textContent = `${categoryNames[this.category]} ${used}/${capacity}칸 · 메소 ${snapshot.stats.mesos}다.`;
      for (let slot = 1; slot <= capacity; slot++) this.slot(this.element("#inventory-grid"), this.category, slot, snapshot.items.find(item => item.category === this.category && item.slot === slot));
      const slots = [...new Set(this.rules?.items.flatMap(item => item.equipSlots) ?? [])].sort((first, second) => second - first);
      for (const slot of slots) this.slot(this.element("#equipment-grid"), 1, slot, snapshot.items.find(item => item.category === 1 && item.slot === slot));
    } else this.element("#inventory-capacity").textContent = "전체 가방 상태를 기다리는 중이다.";
    const item = snapshot?.items.find(value => value.instanceId === this.selected), definition = item ? this.definition(item) : undefined;
    const tooltip = this.element("#inventory-tooltip");
    if (item && definition) {
      const stats = Object.entries(item.stats).filter(([, value]) => value !== 0).map(([key, value]) => `${statNames[key] ?? key} +${value}`).join(" · ");
      const required = definition.requirements;
      tooltip.textContent = `${definition.name} · ${categoryNames[item.category]} · 수량 ${item.quantity}/${definition.stackMax} · ${item.slot < 0 ? slotNames[item.slot] ?? "장착" : `가방 ${item.slot}칸`} · 요구 레벨 ${required.level}, 힘 ${required.strength}, 민첩 ${required.dexterity}, 지능 ${required.intelligence}, 행운 ${required.luck}${required.jobFamily >= 0 ? `, 직업군 ${required.jobFamily}` : ""}${stats ? ` · ${stats}` : ""}${item.category === 1 ? ` · 남은 강화 ${item.upgradeSlots}회 · 성공 ${item.scrollLevel}회` : ""}${item.expiresAt ? ` · 만료 ${new Date(Number(item.expiresAt)).toLocaleString("ko-KR")}` : ""}다.`;
    } else tooltip.textContent = "아이템을 선택하면 조건과 능력치를 확인한다.";
    const equipSelect = this.element<HTMLSelectElement>("#inventory-equip-slot"), equipSlot = equipSelect.value;
    equipSelect.replaceChildren(...(definition?.equipSlots ?? []).map(slot => new Option(slotNames[slot] ?? `장비 ${slot}`, String(slot))));
    if ([...equipSelect.options].some(option => option.value === equipSlot)) equipSelect.value = equipSlot;
    const targetSelect = this.element<HTMLSelectElement>("#inventory-scroll-target"), targetId = targetSelect.value;
    const targets = snapshot?.items.filter(target => target.category === 1 && target.upgradeSlots > 0 && definition?.scrollSuccess && Math.floor(target.itemId / 10000) % 100 * 100 === definition.itemId % 10000 - definition.itemId % 100) ?? [];
    targetSelect.replaceChildren(new Option("장비를 선택한다.", ""), ...targets.map(target => new Option(`${this.definition(target)?.name ?? target.itemId} · ${target.slot < 0 ? "장착" : `가방 ${target.slot}`}`, target.instanceId)));
    if ([...targetSelect.options].some(option => option.value === targetId)) targetSelect.value = targetId;
    const unavailable = this.blocked || !snapshot || !this.rules;
    this.button("move").disabled = unavailable || !item || item.slot < 0;
    this.button("equip").disabled = unavailable || !item || item.category !== 1 || item.slot < 0;
    this.button("unequip").disabled = unavailable || !item || item.slot > 0;
    this.button("use").disabled = unavailable || !item || !(definition?.hp || definition?.mp || definition?.hpPercent || definition?.mpPercent || definition?.spawnMobs?.length) || snapshot!.stats.hp === 0;
    this.button("use").textContent = definition?.spawnMobs?.length ? "소환가방을 연다" : "사용한다";
    this.button("scroll").disabled = unavailable || !item || !definition?.scrollSuccess || targets.length === 0 || snapshot!.stats.hp === 0;
    this.button("drop").disabled = unavailable || !item || item.slot < 0 || !definition?.canDrop || item.flags !== 0;
    this.button("drop-mesos").disabled = unavailable || snapshot!.stats.mesos === 0n;
  }
  private slot(parent: HTMLElement, category: number, slot: number, item: InventoryItem | undefined): void {
    const button = document.createElement("button"); button.type = "button"; button.className = "inventory-slot";
    button.dataset.category = String(category); button.dataset.slot = String(slot); button.dataset.instance = item?.instanceId ?? "";
    button.classList.toggle("selected", item?.instanceId === this.selected); button.draggable = Boolean(item && !this.blocked);
    const definition = item ? this.definition(item) : undefined;
    const glyph = document.createElement("span"); glyph.className = `item-icon item-category-${category}`; glyph.textContent = item ? itemGlyph(definition) : slot < 0 ? "◇" : "·";
    const text = document.createElement("span"); text.className = "item-caption"; text.textContent = item ? `${definition?.name ?? `아이템 ${item.itemId}`} ×${item.quantity}` : slot < 0 ? slotNames[slot] ?? `장비 ${slot}` : String(slot);
    button.append(glyph, text); button.title = text.textContent; button.setAttribute("aria-label", `${slot < 0 ? slotNames[slot] : `${categoryNames[category]} ${slot}칸`}: ${text.textContent}`);
    button.addEventListener("click", () => { if (item) { this.selected = item.instanceId; this.render(); } });
    button.addEventListener("dragstart", event => {
      if (!item || this.blocked || !this.snapshot) { event.preventDefault(); return; }
      this.drag = { item: { ...item, stats: { ...item.stats } }, revision: this.snapshot.revision, quantity: Math.min(item.quantity, Math.max(1, this.quantity())) };
      event.dataTransfer!.effectAllowed = "move"; event.dataTransfer!.setData("text/plain", item.instanceId);
    });
    button.addEventListener("dragover", event => { if (!this.blocked && this.drag?.item.category === category) event.preventDefault(); });
    button.addEventListener("drop", event => {
      event.preventDefault(); const drag = this.drag; this.drag = undefined;
      if (!drag || this.blocked || drag.item.category !== category || drag.item.slot === slot) return;
      this.submit({ expectedRevision: drag.revision, action: slot < 0 ? 1 : drag.item.slot < 0 ? 2 : 0, instanceId: drag.item.instanceId,
        targetSlot: slot, quantity: slot > 0 && drag.item.slot > 0 ? drag.quantity : 0, targetInstanceId: emptyGuid, mesosAmount: 0n });
    });
    button.addEventListener("dragend", () => { this.drag = undefined; }); parent.append(button);
  }
  private intent(action: number): void {
    const snapshot = this.snapshot, item = snapshot?.items.find(value => value.instanceId === this.selected);
    if (this.blocked || !snapshot || action !== 6 && !item) return;
    const number = (id: string) => Number(this.element<HTMLInputElement | HTMLSelectElement>(`#inventory-${id}`).value);
    const value: Omit<InventoryIntent, "operationId"> = { expectedRevision: snapshot.revision, action, instanceId: action === 6 ? emptyGuid : item!.instanceId,
      targetSlot: action === 0 ? number("target-slot") : action === 1 ? number("equip-slot") : 0,
      quantity: action === 0 || action === 5 ? this.quantity() : 0, targetInstanceId: action === 4 ? this.element<HTMLSelectElement>("#inventory-scroll-target").value : emptyGuid, mesosAmount: 0n };
    if ((action === 0 || action === 5) && (!Number.isInteger(value.quantity) || value.quantity < 1 || value.quantity > item!.quantity)) { this.status("수량은 보유 수량 안의 양의 정수로 입력한다."); return; }
    if (action === 6) {
      const raw = this.element<HTMLInputElement>("#inventory-mesos").value;
      if (!/^[1-9][0-9]*$/.test(raw) || BigInt(raw) > snapshot.stats.mesos || BigInt(raw) > 9223372036854775807n) { this.status("버릴 메소는 보유량 안의 양의 정수로 입력한다."); return; }
      value.mesosAmount = BigInt(raw);
    }
    if (action === 4 && !value.targetInstanceId) { this.status("주문서에 맞는 장비를 선택한다."); return; }
    this.submit(value);
  }
}
