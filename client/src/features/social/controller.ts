import { SocialFull } from "../../generated/protocol/SocialFull";
import { SocialIntent } from "../../generated/protocol/SocialIntent";
import { SocialResult } from "../../generated/protocol/SocialResult";
import { SocialChat } from "../../generated/protocol/SocialChat";
import type { MapBaseline } from "../world/projection";
import { SocialFullProjection } from "./fullProjection";

const empty = "00000000-0000-0000-0000-000000000000";
type Binding = { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint };
export class SocialController {
  private readonly panel: HTMLElement;
  private character = "";
  private generation = 0n;
  private baseline?: MapBaseline;
  private current?: SocialFull;
  private readonly fullProjection = new SocialFullProjection();
  private readonly pending = new Map<string, SocialIntent>();
  private readonly seen = new Set<string>();
  private readonly history: string[] = [];
  private listStamp = "";
  private nextFull = 0;
  private readonly stopPolling: () => void;
  constructor(host: HTMLElement, private readonly send: (binding: Binding, intent: SocialIntent) => void,
    private readonly request: (binding: Binding) => void, private readonly ack: (binding: Binding, eventId: string) => void,
    every: (ms: number, fn: () => void) => () => void = (ms, fn) => { const handle = setInterval(fn, ms); return () => clearInterval(handle); }) {
    this.panel = document.createElement("section"); this.panel.className = "panel social-panel";
    this.panel.innerHTML = `<h2>채팅 · 친구 · 파티</h2>
      <p id="social-status" role="status">입장 후 친구와 파티 상태를 확인한다.</p>
      <div class="toolbar"><label>대상 이름 <input id="social-target" maxlength="24" /></label>
      <button id="buddy-invite">친구 초대</button><button id="party-create">파티 생성</button><button id="party-invite">파티 초대</button><button id="party-leave">파티 탈퇴</button></div>
      <h3>친구 <span id="social-buddy-count"></span></h3><div id="social-buddies"></div><h3>초대</h3><div id="social-invitations"></div>
      <h3>파티</h3><div id="social-party"></div>
      <form id="social-chat-form" class="toolbar"><label>대화 <select id="social-channel"><option value="0">지역</option><option value="1">월드</option><option value="2">귓속말</option><option value="3">친구</option><option value="4">파티</option></select></label>
      <label>내용 <input id="social-text" maxlength="256" autocomplete="off" /></label><button id="social-chat-send" type="submit">보내기</button></form>
      <ol id="social-messages" aria-live="polite"></ol><button id="social-retry" hidden>원래 요청 결과 확인</button>`;
    host.append(this.panel);
    for (const [id, action] of [["buddy-invite", 0], ["party-create", 4], ["party-invite", 5], ["party-leave", 9]] as const)
      this.element<HTMLButtonElement>(id).addEventListener("click", () => this.submit(action));
    this.element<HTMLFormElement>("social-chat-form").addEventListener("submit", event => {
      event.preventDefault(); if (this.submit(10)) this.element<HTMLInputElement>("social-text").value = "";
    });
    this.element<HTMLButtonElement>("social-retry").addEventListener("click", () => this.retry());
    // 2초 Full 조회는 세션 수명에 묶인 Scheduler가 돌린다. 입장 전·퇴장 뒤에는 돌지 않는다.
    this.stopPolling = every(500, () => { const key = this.binding(); if (key && performance.now() >= this.nextFull) { this.nextFull = performance.now() + 2000; this.request(key); } });
    this.render();
  }
  private element<T extends HTMLElement>(id: string): T { return this.panel.querySelector<T>(`#${id}`)!; }
  session(generation: bigint, character: string): void {
    if (character !== this.character) { this.seen.clear(); this.history.length = 0; this.element("social-messages").replaceChildren(); }
    this.generation = generation; this.character = character; this.baseline = undefined; this.current = undefined; this.fullProjection.clear(); this.nextFull = 0; this.render();
  }
  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : baseline;
    if (next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch && next?.worldId === this.baseline?.worldId &&
        next?.channelId === this.baseline?.channelId && next?.mapId === this.baseline?.mapId && next?.instanceId === this.baseline?.instanceId) return;
    this.baseline = next; this.current = undefined; this.fullProjection.clear(); this.nextFull = 0;
    this.render();
  }
  private binding(): Binding | undefined {
    const b = this.baseline; return b && this.generation > 0n ? { mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch } : undefined;
  }
  private matches(value: { baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }): boolean {
    const b = this.binding(); return !!b && value.baselineId === b.baselineId && value.sessionGeneration === b.sessionGeneration && value.ownerEpoch === b.ownerEpoch;
  }
  full(value: SocialFull): void {
    if (!this.matches(value) || value.characterId !== this.character || value.worldId !== this.baseline?.worldId || value.channelId !== this.baseline?.channelId || value.mapId !== this.baseline?.mapId || value.instanceId !== this.baseline?.instanceId) return;
    const completed = this.fullProjection.accept(value); if (!completed) return;
    const recovered = !this.current; this.current = completed; this.render(); if (recovered) this.retry();
  }
  result(value: SocialResult): void {
    if (!this.matches(value)) return;
    const intent = this.pending.get(this.character); if (!intent || value.operationId !== intent.operationId) return;
    if (!["Pending", "social_unavailable", "social_io_busy"].includes(value.code ?? "")) this.pending.delete(this.character);
    this.status(value.accepted ? "요청을 확정했다." : `요청 결과는 ${value.code}다.`);
    this.nextFull = 0; this.render();
  }
  chat(value: SocialChat): void {
    if (!this.matches(value) || typeof value.text !== "string" || typeof value.senderName !== "string" || value.text.length > 256) return;
    if (!this.seen.has(value.eventId)) {
      this.seen.add(value.eventId); this.history.push(value.eventId);
      if (this.history.length > 4096) this.seen.delete(this.history.shift()!);
      const row = document.createElement("li"); row.dataset.messageId = value.messageId;
      row.textContent = `[${["지역", "월드", "귓속말", "친구", "파티"][value.channel]}] ${value.senderName}: ${value.text}`;
      const messages = this.element("social-messages"); messages.append(row); if (messages.children.length > 100) messages.firstElementChild!.remove();
    }
    const key = this.binding(); if (key) this.ack(key, value.eventId);
  }
  private submit(action: number, targetCharacterId = empty, invitationId = empty): boolean {
    const key = this.binding(); if (!key || !this.current || this.pending.has(this.character)) return false;
    const intent = new SocialIntent(); Object.assign(intent, { operationId: crypto.randomUUID(), action, targetCharacterId, invitationId,
      targetName: [0, 5, 10].includes(action) ? this.element<HTMLInputElement>("social-target").value.trim() : "",
      chatChannel: action === 10 ? Number(this.element<HTMLSelectElement>("social-channel").value) : 0,
      text: action === 10 ? this.element<HTMLInputElement>("social-text").value.trim() : "", expectedRevision: this.current.revision });
    if (action === 10 && !intent.text) { this.status("내용을 입력한다."); return false; }
    this.pending.set(this.character, intent); this.send(key, intent); this.status("서버 확정을 기다리는 중이다."); this.render(); return true;
  }
  private retry(): void { const key = this.binding(), intent = this.pending.get(this.character); if (key && intent) this.send(key, intent); }
  private status(text: string): void { this.element("social-status").textContent = text; }
  private render(): void {
    const full = this.current, busy = !!this.pending.get(this.character), blocked = !this.binding() || !full || busy;
    this.element("social-buddy-count").textContent = full ? `${full.buddies!.length}/${full.buddyCapacity}` : "";
    for (const node of this.panel.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>("button,input,select")) node.disabled = blocked;
    const retry = this.element<HTMLButtonElement>("social-retry"); retry.hidden = !busy; retry.disabled = !this.binding();
    // 같은 이동 projection과 같은 SQL 조회 결과가 클릭 중인 버튼을 교체하지 않는다.
    const stamp = JSON.stringify([this.character, blocked, full?.buddies, full?.invitations, full?.partyId, full?.leaderCharacterId, full?.partyMembers]);
    if (stamp !== this.listStamp) {
      this.listStamp = stamp;
      const buddies = this.element("social-buddies"); buddies.replaceChildren();
      for (const member of full?.buddies ?? []) {
        const row = document.createElement("div"); row.dataset.characterId = member!.characterId;
        const text = document.createElement("span"); text.textContent = `${member!.name} · ${member!.online ? `채널 ${member!.channelId} · 맵 ${member!.mapId}` : "오프라인"}다. `;
        const remove = document.createElement("button"); remove.textContent = "친구 삭제"; remove.disabled = blocked; remove.onclick = () => this.submit(3, member!.characterId);
        row.append(text, remove); buddies.append(row);
      }
      const invitations = this.element("social-invitations"); invitations.replaceChildren();
      for (const invitation of full?.invitations ?? []) {
        const row = document.createElement("div"); row.dataset.invitationId = invitation!.invitationId;
        const incoming = invitation!.toCharacterId === this.character;
        const label = document.createElement("span"); label.textContent = `${invitation!.kind === 0 ? "친구" : "파티"} · ${invitation!.fromName} → ${invitation!.toName}다. `; row.append(label);
        if (incoming) for (const [text, action] of [["수락", invitation!.kind === 0 ? 1 : 6], ["거절", invitation!.kind === 0 ? 2 : 7]] as const) {
          const button = document.createElement("button"); button.textContent = text; button.disabled = blocked; button.onclick = () => this.submit(action, empty, invitation!.invitationId); row.append(button);
        }
        invitations.append(row);
      }
      const party = this.element("social-party"); party.replaceChildren();
      for (const member of full?.partyMembers ?? []) {
        const row = document.createElement("div"); row.dataset.characterId = member!.characterId;
        const text = document.createElement("span"); text.textContent = `${full!.leaderCharacterId === member!.characterId ? "파티장 · " : ""}${member!.name} · Lv.${member!.level} · ${member!.online ? `HP ${member!.hp}/${member!.maxHp} · 채널 ${member!.channelId}` : "오프라인"}다. `; row.append(text);
        if (full!.leaderCharacterId === this.character && member!.characterId !== this.character) { const kick = document.createElement("button"); kick.textContent = "추방"; kick.disabled = blocked; kick.onclick = () => this.submit(8, member!.characterId); row.append(kick); }
        party.append(row);
      }
    }
    this.element<HTMLButtonElement>("party-create").disabled = blocked || full?.partyId !== empty;
    this.element<HTMLButtonElement>("party-invite").disabled = blocked || full?.leaderCharacterId !== this.character;
    this.element<HTMLButtonElement>("party-leave").disabled = blocked || !full || full.partyId === empty;
    Object.assign(window, { sirupSagaSocial: { full, pending: this.pending.get(this.character), messages: this.element("social-messages").children.length } });
  }
  clear(): void { this.baseline = undefined; this.current = undefined; this.fullProjection.clear(); this.render(); }
  dispose(): void { this.stopPolling(); }
}
