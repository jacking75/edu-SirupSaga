import { EconomyFull } from "../../generated/protocol/EconomyFull";
import { EconomyInputIntent } from "../../generated/protocol/EconomyInputIntent";
import { EconomyResult } from "../../generated/protocol/EconomyResult";
import type { MapBaseline } from "../world/projection";
import type { InventoryItemView } from "../../generated/protocol/InventoryItemView";

const empty = "00000000-0000-0000-0000-000000000000";
type Binding = { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint };
export class EconomyController {
  private readonly panel: HTMLElement;
  private baseline?: MapBaseline;
  private generation = 0n;
  private character = "";
  private current?: EconomyFull;
  private assembly?: { id: string; chunks: Map<number, EconomyFull>; started: number };
  private readonly pending = new Map<string, EconomyInputIntent>();
  private stamp = "";
  private nextFull = 0;
  private lastResult?: EconomyResult;
  constructor(host: HTMLElement, private readonly send: (binding: Binding, intent: EconomyInputIntent) => void,
    private readonly request: (binding: Binding) => void) {
    this.panel = document.createElement("section"); this.panel.className = "panel economy-panel";
    this.panel.innerHTML = `<h2>교환 · 개인상점 · 길드</h2><p id="economy-status" role="status">입장 후 상태를 확인한다.</p>
      <div class="toolbar"><label>대상 이름 <input id="economy-target" maxlength="24" /></label><button id="trade-invite">교환 초대</button><button id="guild-invite">길드 초대</button></div>
      <div class="toolbar"><label>가방 아이템 <select id="economy-item"></select></label><label>수량 <input id="economy-quantity" type="number" min="1" max="32767" value="1" /></label><label>메소 / 판매가 <input id="economy-mesos" type="number" min="0" max="1000000000000" value="0" /></label><button id="shop-list">개인상점 등록</button></div>
      <h3>교환</h3><div id="economy-trades"></div><h3>개인상점</h3><div id="economy-listings"></div><h3>반환함</h3><div id="economy-returns"></div>
      <h3>길드</h3><div class="toolbar"><label>이름 / 공지 / 직급 이름 <input id="guild-text" maxlength="256" /></label><button id="guild-create">길드 생성 · 500만 메소</button><button id="guild-notice">공지 저장</button><button id="guild-titles">직급 이름 저장</button><button id="guild-leave">탈퇴</button><button id="guild-disband">해산</button></div>
      <p>직급 이름은 다섯 개를 |로 구분한다.</p><div class="toolbar"><label>문장 배경 <input id="guild-background" type="number" min="0" max="255" value="0" /></label><label>모양 <input id="guild-symbol" type="number" min="0" max="255" value="0" /></label><label>색 <input id="guild-color" type="number" min="0" max="15" value="0" /></label><button id="guild-emblem">문장 저장 · 100만 메소</button></div>
      <div id="economy-guild"></div><div id="economy-invitations"></div><button id="economy-retry" hidden>원래 요청 결과 확인</button>`;
    host.append(this.panel);
    for (const [id, action] of [["trade-invite", 0], ["shop-list", 7], ["guild-create", 11], ["guild-invite", 12], ["guild-leave", 15], ["guild-notice", 18], ["guild-emblem", 19], ["guild-disband", 20], ["guild-titles", 21]] as const)
      this.element(id).addEventListener("click", () => this.submit(action));
    this.element("economy-retry").addEventListener("click", () => this.retry());
    setInterval(() => {
      const binding = this.binding(); if (!binding) return;
      if (this.assembly && performance.now() - this.assembly.started > 3000) { this.assembly = undefined; this.nextFull = 0; }
      if (performance.now() >= this.nextFull) { this.nextFull = performance.now() + 2000; this.request(binding); }
    }, 500);
    this.render();
  }
  private element<T extends HTMLElement = HTMLElement>(id: string): T { return this.panel.querySelector<T>(`#${id}`)!; }
  private binding(): Binding | undefined { const b = this.baseline; return b && this.generation > 0n ? { mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch } : undefined; }
  private matches(v: { baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }): boolean { const b = this.binding(); return !!b && v.baselineId === b.baselineId && v.sessionGeneration === b.sessionGeneration && v.ownerEpoch === b.ownerEpoch; }
  session(generation: bigint, character: string): void { this.generation = generation; this.character = character; this.clear(); }
  project(b: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : b;
    if (next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch) return;
    this.baseline = next; this.current = undefined; this.assembly = undefined; this.nextFull = 0; this.render();
  }
  full(v: EconomyFull): void {
    if (!this.matches(v) || v.characterId !== this.character || v.worldId !== this.baseline?.worldId || v.channelId !== this.baseline?.channelId || v.mapId !== this.baseline?.mapId || v.instanceId !== this.baseline?.instanceId) return;
    if (this.current && v.revision < this.current.revision) return;
    if (!v.trades || !v.listings || !v.returns || !v.balanceReturns || !v.players || !v.invitations || v.chunkIndex >= v.chunkCount) throw new Error("경제 상태 계약이 잘못되었다.");
    if (this.assembly?.id !== v.snapshotId) this.assembly = { id: v.snapshotId, chunks: new Map(), started: performance.now() };
    const assembly = this.assembly; assembly.chunks.set(v.chunkIndex, v);
    if (assembly.chunks.size !== v.chunkCount) return;
    const chunks = Array.from({ length: v.chunkCount }, (_, i) => assembly.chunks.get(i));
    if (chunks.some(c => !c || c.revision !== v.revision || c.chunkCount !== v.chunkCount || c.totalTrades !== v.totalTrades || c.totalListings !== v.totalListings || c.totalReturns !== v.totalReturns)) throw new Error("경제 상태 조각이 일치하지 않는다.");
    const full = Object.assign(new EconomyFull(), chunks[0]);
    full.trades = chunks.flatMap(c => c!.trades!); full.listings = chunks.flatMap(c => c!.listings!); full.returns = chunks.flatMap(c => c!.returns!); full.balanceReturns = chunks.flatMap(c => c!.balanceReturns!);
    full.players = chunks.flatMap(c => c!.players!); full.invitations = chunks.flatMap(c => c!.invitations!);
    if (full.trades.length !== full.totalTrades || full.listings.length !== full.totalListings || full.returns.length !== full.totalReturns || [...full.trades, ...full.listings, ...full.returns, ...full.balanceReturns, ...full.players!, ...full.invitations!].some(c => !c)) throw new Error("경제 상태 수량이 일치하지 않는다.");
    const recovered = !this.current; this.current = full; this.assembly = undefined; this.render(); if (recovered) this.retry();
  }
  result(v: EconomyResult): void {
    if (!this.matches(v)) return;
    this.lastResult = v;
    const intent = this.pending.get(this.character); if (!intent || intent.operationId !== v.operationId) return;
    if (v.status !== "Pending") this.pending.delete(this.character);
    this.element("economy-status").textContent = v.accepted ? "요청을 확정했다." : `요청 결과는 ${v.code}다.`;
    this.nextFull = 0; this.render();
  }
  private submit(action: number, groupId = empty, targetCharacterId = empty, invitationId = empty, role = 0): void {
    const binding = this.binding(); if (!binding || !this.current || this.pending.has(this.character)) return;
    const text = this.element<HTMLInputElement>("guild-text").value.trim();
    const intent = Object.assign(new EconomyInputIntent(), { operationId: crypto.randomUUID(), action, groupId, targetCharacterId, invitationId, role,
      targetName: [0, 12].includes(action) ? this.element<HTMLInputElement>("economy-target").value.trim() : "",
      itemInstanceId: [2, 7].includes(action) ? this.element<HTMLSelectElement>("economy-item").value : empty,
      quantity: [2, 7, 8].includes(action) ? Number(this.element<HTMLInputElement>("economy-quantity").value) : 0,
      mesos: [3, 7].includes(action) ? BigInt(this.element<HTMLInputElement>("economy-mesos").value || "0") : 0n,
      text: [11, 18, 21].includes(action) ? text : "", expectedRevision: this.current.revision,
      emblemBackground: action === 19 ? Number(this.element<HTMLInputElement>("guild-background").value) : 0,
      emblemSymbol: action === 19 ? Number(this.element<HTMLInputElement>("guild-symbol").value) : 0,
      emblemColor: action === 19 ? Number(this.element<HTMLInputElement>("guild-color").value) : 0 });
    if ([2, 7].includes(action) && (!intent.itemInstanceId || intent.itemInstanceId === empty)) { this.element("economy-status").textContent = "가방에서 제공할 아이템을 선택한다."; return; }
    this.pending.set(this.character, intent); this.send(binding, intent); this.element("economy-status").textContent = "서버 확정을 기다리는 중이다."; this.render();
  }
  private retry(): void { const binding = this.binding(), intent = this.pending.get(this.character); if (binding && intent) this.send(binding, intent); }
  private render(): void {
    const blocked = !this.binding() || !this.current || this.pending.has(this.character);
    this.element<HTMLButtonElement>("economy-retry").hidden = !this.pending.has(this.character);
    for (const button of this.panel.querySelectorAll<HTMLButtonElement>("button")) if (button.id !== "economy-retry") button.disabled = blocked;
    if (import.meta.env.MODE === "verification") Object.assign(window, { sirupSagaEconomy: { full: this.current, pending: this.pending.get(this.character), lastResult: this.lastResult } });
    const { trades, listings, guild, players, invitations, returns, balanceReturns } = this.current ?? {};
    const stamp = JSON.stringify({trades,listings,guild,players,invitations,returns,balanceReturns,character:this.character}, (_, v: unknown) => typeof v === "bigint" ? v.toString() : v) + blocked;
    if (stamp === this.stamp) return; this.stamp = stamp;
    const button = (label: string, action: number, group = empty, target = empty, invitation = empty, role = 0) => {
      const b = document.createElement("button"); b.textContent = label; b.disabled = blocked; b.dataset.action = String(action);
      b.addEventListener("click", () => this.submit(action, group, target, invitation, role)); return b;
    };
    const row = (text: string, ...buttons: HTMLButtonElement[]) => { const r = document.createElement("p"); r.append(document.createTextNode(text), ...buttons); return r; };
    this.element("economy-trades").replaceChildren(...(this.current?.trades ?? []).map(t => row(`${t!.tradeId} ${t!.state} ${t!.offers?.map(o => `${o!.characterId}: ${o!.mesos} 메소 / ${o!.items?.map(i => `${i!.itemId} ×${i!.quantity}`).join(", ")} ${o!.locked ? "잠금" : ""} ${o!.confirmed ? "확인" : ""}`).join(" | ")}`, ...[ ["수락",1],["아이템 제공",2],["메소 제공",3],["잠금",4],["확정",5],["취소",6] ].map(([label, action]) => button(String(label), Number(action), t!.tradeId)))));
    this.element("economy-listings").replaceChildren(...(this.current?.listings ?? []).map(l => row(`${l!.item!.itemId} ×${l!.item!.quantity} / ${l!.price} 메소`, button(l!.sellerId === this.character ? "판매 취소" : "구매", l!.sellerId === this.character ? 9 : 8, l!.listingId))));
    this.element("economy-returns").replaceChildren(...(this.current?.returns ?? []).map(r => row(`${r!.item!.itemId} ×${r!.item!.quantity}`, button("아이템 수령",10,r!.returnId))), ...(this.current?.balanceReturns ?? []).map(r => row(`${r!.mesos} 메소`,button("메소 수령",10,r!.returnId))));
    this.element("economy-guild").replaceChildren(...(guild ? [row(`${guild.name} · ${guild.points}점 · ${guild.notice}`), ...guild.members!.map(m => row(`${this.current?.players?.find(p => p!.characterId === m!.characterId)?.name ?? m!.characterId} · ${guild.titles?.[m!.role-1]}`, button("추방",16,guild.guildId,m!.characterId), ...[2,3,4,5].map(role => button(`직급 ${role}`,17,guild.guildId,m!.characterId,empty,role))))] : []));
    if (guild) {
      const emblem = document.createElement("span"); emblem.dataset.guildEmblem = "temporary";
      emblem.dataset.background = String(guild.emblemBackground); emblem.dataset.symbol = String(guild.emblemSymbol); emblem.dataset.color = String(guild.emblemColor);
      emblem.textContent = ["◆", "●", "▲", "■"][guild.emblemSymbol % 4];
      Object.assign(emblem.style, { display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", border: "1px solid currentColor", marginRight: "8px", background: `hsl(${guild.emblemBackground * 360 / 256} 45% 25%)`, color: `hsl(${guild.emblemColor * 360 / 16} 80% 70%)` });
      const description = document.createElement("span"); description.textContent = `임시 문장 · 배경 ${guild.emblemBackground} · 모양 ${guild.emblemSymbol} · 색 ${guild.emblemColor}다.`;
      const visual = document.createElement("p"); visual.append(emblem, description); this.element("economy-guild").prepend(visual);
    }
    this.element("economy-invitations").replaceChildren(...(this.current?.invitations ?? []).map(i => row(
      i!.creationContract ? `길드 계약 ${i!.name} · ${i!.signedCount}/${i!.requiredSignatures}명 서명 · 전원 서명 후 길드장 비용500만 메소다.` : `길드 초대 ${i!.name || i!.guildId}`,
      button(i!.creationContract ? "계약 서명" : "수락",13,i!.guildId,empty,i!.invitationId),button(i!.creationContract ? "계약 거절" : "거절",14,i!.guildId,empty,i!.invitationId))));
  }
  clear(): void { this.baseline = undefined; this.current = undefined; this.assembly = undefined; this.stamp = ""; this.nextFull = 0; this.render(); }
  inventory(items: readonly (InventoryItemView | null)[]): void {
    const select = this.element<HTMLSelectElement>("economy-item"), old = select.value;
    const choices = items.filter((i): i is InventoryItemView => !!i && i.slot > 0).map(item => {
      const option = document.createElement("option"); option.value = item.instanceId; option.textContent = `${item.itemId} · 슬롯 ${item.slot} · ${item.quantity}개`; return option;
    });
    select.replaceChildren(...choices); if (choices.some(o => o.value === old)) select.value = old;
  }
}
