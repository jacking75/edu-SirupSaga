import { RoomIntent } from "../../generated/protocol/RoomIntent";
import { RoomFull } from "../../generated/protocol/RoomFull";
import { RoomResult } from "../../generated/protocol/RoomResult";
import type { MiniGameRoomView } from "../../generated/protocol/MiniGameRoomView";
import type { MapBaseline } from "../world/projection";
import { empty, PendingIntent, type P14Binding } from "../community/pending";

// C# non-null 문자열 계약을 poll/명령/복구 요청에 동일하게 유지한다.
const roomIntent = (): RoomIntent => Object.assign(new RoomIntent(), { title: "", password: "", targetName: "", text: "" });

export class RoomController {
  private readonly panel: HTMLElement;
  private readonly pending = new PendingIntent("room", () => roomIntent(), ["generation", "expectedRevision"]);
  private current?: RoomFull;
  private baseline?: MapBaseline;
  private character = "";
  private generation = 0n;
  private readonly timer: ReturnType<typeof setInterval>;
  private recovered = false;
  private renderKey = "";
  private lastResult?: RoomResult;
  constructor(host: HTMLElement, private readonly send: (binding: P14Binding, intent: RoomIntent, readOnly: boolean, requestFull: boolean) => void) {
    this.panel = document.createElement("section"); this.panel.className = "panel room-panel";
    this.panel.innerHTML = `<h2>오목 · 카드 맞추기</h2><p id="room-status" role="status">입장 후 방을 선택한다.</p>
      <div class="toolbar"><label>종류 <select id="room-kind"><option value="0">오목</option><option value="1">카드</option></select></label><label>카드 크기 <select id="room-size"><option value="0">6쌍</option><option value="1">10쌍</option><option value="2">15쌍</option></select></label><label>방 제목 <input id="room-title" value="함께 하는 게임" maxlength="64" /></label><label>비밀번호 <input id="room-password" type="password" maxlength="32" /></label><button id="room-create">방 생성</button></div>
      <div class="toolbar"><label>대상 이름 <input id="room-target" maxlength="24" /></label><button id="room-invite">게임 초대</button><button id="room-kick">상대 추방</button></div>
      <div id="room-invitations"></div><div id="room-lobby"></div><p id="room-players"></p><p id="room-record"></p><div id="room-board"></div>
      <div class="toolbar"><button id="room-ready">준비</button><button id="room-unready">준비 해제</button><button id="room-start">시작</button><button id="room-skip">차례 넘기기</button><button id="room-forfeit">기권</button><button id="room-tie">무승부 요청</button><button id="room-tie-yes">무승부 수락</button><button id="room-tie-no">무승부 거절</button><button id="room-undo">무르기 요청</button><button id="room-undo-yes">무르기 수락</button><button id="room-undo-no">무르기 거절</button><button id="room-exit">게임 후 퇴장</button><button id="room-exit-cancel">퇴장 취소</button><button id="room-leave">방 퇴장</button></div>
      <form id="room-chat-form" class="toolbar"><input id="room-text" maxlength="256" aria-label="방 대화" /><button type="submit">방 대화 보내기</button></form><ol id="room-messages"></ol>
      <div class="toolbar"><button id="room-query" hidden>원래 요청 결과 확인</button><button id="room-retry" hidden>미확정 원래 요청 재시도</button><button id="room-cancel" hidden>미확정 요청 취소</button></div>`; host.append(this.panel);
    this.el<HTMLButtonElement>("room-create").onclick = () => this.submit(0);
    const actions = [["room-invite",1],["room-ready",7],["room-unready",8],["room-start",9],["room-kick",10],["room-skip",13],["room-tie",14],["room-tie-yes",15],["room-tie-no",15],["room-forfeit",16],["room-undo",17],["room-undo-yes",18],["room-undo-no",18],["room-exit",19],["room-exit-cancel",20],["room-leave",5]] as const;
    for (const [id, action] of actions) this.el<HTMLButtonElement>(id).onclick = () => this.submit(action, { accept: id.endsWith("-yes") });
    this.el<HTMLFormElement>("room-chat-form").onsubmit = event => { event.preventDefault(); this.submit(6, { text: this.el<HTMLInputElement>("room-text").value }); };
    this.el<HTMLButtonElement>("room-query").onclick = () => this.query();
    this.el<HTMLButtonElement>("room-retry").onclick = () => { const key = this.binding(), intent = this.pending.intent; if (key && intent && this.pending.state === "notFound") { this.pending.begin(intent); this.send(key, intent, false, false); this.render(); } };
    this.el<HTMLButtonElement>("room-cancel").onclick = () => { if (this.pending.state === "notFound") { this.pending.finish(); this.render(); } };
    this.timer = setInterval(() => { const key = this.binding(); if (key) this.send(key, roomIntent(), true, true); }, 5000);
  }
  private el<T extends HTMLElement>(id: string): T { return this.panel.querySelector<T>(`#${id}`)!; }
  session(generation: bigint, character: string): void { this.generation = generation; this.character = character; this.pending.session(character); this.current = undefined; this.baseline = undefined; this.recovered = false; this.render(); }
  clear(): void { this.current=undefined;this.lastResult=undefined;this.baseline=undefined;this.recovered=false;this.render(); }
  project(baseline: MapBaseline | undefined, loading: boolean): void { const next = loading ? undefined : baseline; if (next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch) return; this.baseline = next; this.current = undefined; this.recovered = false; this.render(); }
  private binding(): P14Binding | undefined { const b = this.baseline; return b && this.generation > 0n ? { mapId:b.mapId,baselineId:b.baselineId,sessionGeneration:this.generation,ownerEpoch:b.ownerEpoch } : undefined; }
  private matches(value: { baselineId:bigint;sessionGeneration:bigint;ownerEpoch:bigint }): boolean { const b = this.binding(); return !!b && value.baselineId === b.baselineId && value.sessionGeneration === b.sessionGeneration && value.ownerEpoch === b.ownerEpoch; }
  full(value: RoomFull): void { if (!this.matches(value) || value.characterId !== this.character || value.worldId !== this.baseline?.worldId || value.channelId !== this.baseline?.channelId || value.mapId !== this.baseline?.mapId || value.instanceId !== this.baseline?.instanceId) return; if (this.current && value.revision < this.current.revision) return; this.current = value; this.pending.full(value.lastOperationId); this.render(); if (!this.recovered) { this.recovered = true; this.query(); } }
  result(value: RoomResult): void { if (!this.matches(value)) return; const intent = this.pending.intent; if (!intent || intent.operationId !== value.operationId) return; this.lastResult=value; this.pending.result(value.operationId, value.code, value.accepted); this.el("room-status").textContent = value.accepted ? "요청을 확정했다." : `요청 결과는 ${value.code}다.`; this.render(); }
  private room(): MiniGameRoomView | undefined { return this.current?.rooms?.find(r => r?.players?.some(p => p?.characterId === this.character) || r?.observers?.includes(this.character)) ?? undefined; }
  private submit(action: number, extra: Partial<RoomIntent> = {}): void {
    const key = this.binding(); if (!key || !this.current || this.pending.intent) return; const room = this.room(); if (action !== 0 && !room && !extra.roomId) return;
    const intent = Object.assign(roomIntent(), { operationId:crypto.randomUUID(),action,roomId:room?.roomId ?? empty,generation:room?.generation ?? 0n,expectedRevision:room?.revision ?? 0n,kind:Number(this.el<HTMLSelectElement>("room-kind").value),boardType:Number(this.el<HTMLSelectElement>("room-size").value),title:this.el<HTMLInputElement>("room-title").value,password:this.el<HTMLInputElement>("room-password").value,targetId:action===10?room?.players?.[1]?.characterId??empty:empty,targetName:this.el<HTMLInputElement>("room-target").value }, extra);
    this.pending.begin(intent); this.send(key,intent,false,false); this.render();
  }
  private query(): void { const key = this.binding(), intent = this.pending.intent; if (key && intent) this.send(key,intent,true,false); }
  private render(): void {
    const ready = !!this.binding() && !!this.current; const room = this.room(); const slot = room?.players?.findIndex(p => p?.characterId === this.character) ?? -1; const busy = !!this.pending.intent;
    if(import.meta.env.MODE==="verification")Object.assign(window,{sirupSagaRoom:structuredClone({full:this.current,currentRoom:room,pending:this.pending.intent,pendingState:this.pending.state,lastResult:this.lastResult})});
    const key=JSON.stringify({full:this.current,ready,busy,state:this.pending.state},(_,value)=>typeof value==="bigint"?value.toString():value);if(key===this.renderKey)return;this.renderKey=key;
    this.el("room-players").textContent = room ? `${room.title} · ${room.players?.map(p=>p?.name).join(" / ")} · 관전자 ${room.observers?.length ?? 0}명 · ${room.active ? `${room.players?.[room.turn]?.name} 차례` : room.winner >= 0 ? `${room.players?.[room.winner]?.name} 승리` : room.draw ? "무승부" : "대기"}` : "참여한 방이 없다.";
    this.el("room-record").textContent = this.current ? `전적 ${this.current.wins}승 ${this.current.losses}패 ${this.current.draws}무 · 평점 ${this.current.rating}` : "";
    for (const button of this.panel.querySelectorAll<HTMLButtonElement>("button")) button.disabled = !ready || busy;
    this.el<HTMLButtonElement>("room-create").disabled = !ready || busy || !!room;
    for (const id of ["room-invite","room-start","room-kick"]) this.el<HTMLButtonElement>(id).disabled = !ready || busy || slot !== 0;
    for (const id of ["room-ready","room-unready"]) this.el<HTMLButtonElement>(id).disabled = !ready || busy || slot !== 1 || !!room?.active;
    for (const id of ["room-skip","room-forfeit","room-tie","room-undo","room-exit","room-exit-cancel"]) this.el<HTMLButtonElement>(id).disabled = !ready || busy || slot < 0 || !room?.active;
    for (const [id,requester] of [["room-tie-yes",room?.tieRequester],["room-tie-no",room?.tieRequester],["room-undo-yes",room?.undoRequester],["room-undo-no",room?.undoRequester]] as const) this.el<HTMLButtonElement>(id).disabled = !ready || busy || slot < 0 || requester === undefined || requester < 0 || requester === slot;
    this.el<HTMLButtonElement>("room-leave").disabled = !ready || busy || !room;
    const lobby = this.el("room-lobby"); lobby.replaceChildren(); for (const r of this.current?.rooms ?? []) { if (!r || room?.roomId === r.roomId) continue; const row=document.createElement("p"); row.append(document.createTextNode(`${r.title} · ${r.kind===0?"오목":"카드"} · ${r.players?.length}/2 `)); for (const [label,action] of [["입장",3],["관전",4]] as const) { const button=document.createElement("button"); button.textContent=label;button.disabled=!ready||busy||!!room||action===3&&(r.active||r.players?.length===2);button.onclick=()=>this.submit(action,{roomId:r.roomId,generation:r.generation,expectedRevision:r.revision});row.append(button); } lobby.append(row); }
    const invitations=this.el("room-invitations");invitations.replaceChildren();for(const i of this.current?.invitations??[]){if(!i)continue;const p=document.createElement("p");p.textContent=`${i.fromName}의 ${i.title} 초대 `;const button=document.createElement("button");button.textContent="거절";button.disabled=!ready||busy;const r=this.current?.rooms?.find(r=>r?.roomId===i.roomId);button.onclick=()=>this.submit(2,{roomId:i.roomId,generation:r?.generation??i.generation,expectedRevision:r?.revision??0n});p.append(button);invitations.append(p);}
    const board=this.el("room-board");board.replaceChildren();board.style.display="grid";board.style.gridTemplateColumns=`repeat(${room?.kind===0?15:6},minmax(24px,1fr))`;if(room){if(room.kind===0)for(let y=0;y<15;y++)for(let x=0;x<15;x++){const piece=room.board?.[y]?.cells?.[x]??0;const button=document.createElement("button");button.textContent=piece===1?"●":piece===2?"○":"·";button.setAttribute("aria-label",`오목 ${x},${y}`);button.dataset.x=String(x);button.dataset.y=String(y);button.disabled=busy||!room.active||slot!==room.turn||piece!==0;button.onclick=()=>this.submit(11,{x,y});board.append(button);}else(room.cards??[]).forEach((card,index)=>{const button=document.createElement("button");button.textContent=card<0?"?":String(card+1);button.dataset.card=String(index);button.disabled=busy||!room.active||slot!==room.turn||(room.matched?.[index]??0)>0||room.firstCard===index;button.onclick=()=>this.submit(12,{card:index});board.append(button);});}
    const messages=this.el("room-messages");messages.replaceChildren();for(const chat of room?.chats??[]){if(!chat)continue;const li=document.createElement("li");li.textContent=`${chat.name}: ${chat.text}`;messages.append(li);}
    for(const id of ["room-query","room-retry","room-cancel"]){const button=this.el<HTMLButtonElement>(id);button.hidden=id==="room-query"?!busy:this.pending.state!=="notFound";button.disabled=!ready;}
  }
  dispose(): void { clearInterval(this.timer);this.panel.remove(); }
}
