import { CommunityIntent } from "../../generated/protocol/CommunityIntent";
import { CommunityFull } from "../../generated/protocol/CommunityFull";
import { CommunityResult } from "../../generated/protocol/CommunityResult";
import type { MapBaseline } from "../world/projection";
import { empty, PendingIntent, type P14Binding } from "./pending";

// C# non-null 문자열 계약을 poll/명령/복구 요청에 동일하게 유지한다.
const communityIntent = (): CommunityIntent => Object.assign(new CommunityIntent(), { targetName: "", text: "" });

export class CommunityController {
  private readonly panel: HTMLElement;
  private readonly pending = new PendingIntent("community", () => communityIntent(), ["expectedRevision"]);
  private current?: CommunityFull;
  private baseline?: MapBaseline;
  private character = "";
  private generation = 0n;
  private recovered = false;
  private renderKey = "";
  private lastResult?: CommunityResult;
  private readonly timer: ReturnType<typeof setInterval>;
  constructor(host: HTMLElement, private readonly send: (binding:P14Binding,intent:CommunityIntent,readOnly:boolean,requestFull:boolean)=>void) {
    this.panel=document.createElement("section");this.panel.className="panel community-panel";
    this.panel.innerHTML=`<h2>Communication · 명성</h2><p id="community-status" role="status">입장 후 대화 창을 이용한다.</p><div class="toolbar"><label>대상 이름 <input id="community-target" maxlength="24" /></label><button id="community-create">대화 창 생성</button><button id="community-invite">대화 초대</button><button id="community-leave">대화 창 퇴장</button><button id="community-refresh">외형 갱신</button><button id="fame-up">명성 +1</button><button id="fame-down">명성 -1</button></div><div id="community-invitations"></div><div id="community-members"></div><p id="community-fame"></p><form id="community-chat-form" class="toolbar"><input id="community-text" maxlength="256" aria-label="Communication 대화" /><button type="submit">대화 보내기</button></form><ol id="community-messages"></ol><div class="toolbar"><button id="community-query" hidden>원래 요청 결과 확인</button><button id="community-retry" hidden>미확정 원래 요청 재시도</button><button id="community-cancel" hidden>미확정 요청 취소</button></div>`;host.append(this.panel);
    for(const [id,action] of [["community-create",0],["community-invite",1],["community-leave",4],["community-refresh",6],["fame-up",7],["fame-down",8]] as const)this.el<HTMLButtonElement>(id).onclick=()=>this.submit(action);
    this.el<HTMLFormElement>("community-chat-form").onsubmit=e=>{e.preventDefault();this.submit(5,{text:this.el<HTMLInputElement>("community-text").value});};
    this.el<HTMLButtonElement>("community-query").onclick=()=>this.query();
    this.el<HTMLButtonElement>("community-retry").onclick=()=>{const key=this.binding(),intent=this.pending.intent;if(key&&intent&&this.pending.state==="notFound"){this.pending.begin(intent);this.send(key,intent,false,false);this.render();}};
    this.el<HTMLButtonElement>("community-cancel").onclick=()=>{if(this.pending.state==="notFound"){this.pending.finish();this.render();}};
    this.timer=setInterval(()=>{const key=this.binding();if(key)this.send(key,communityIntent(),true,true);},5000);
  }
  private el<T extends HTMLElement>(id:string):T{return this.panel.querySelector<T>(`#${id}`)!;}
  session(generation:bigint,character:string):void{this.generation=generation;this.character=character;this.pending.session(character);this.clear();}
  clear():void{this.current=undefined;this.lastResult=undefined;this.baseline=undefined;this.recovered=false;this.render();}
  project(baseline:MapBaseline|undefined,loading:boolean):void{const next=loading?undefined:baseline;if(next?.baselineId===this.baseline?.baselineId&&next?.ownerEpoch===this.baseline?.ownerEpoch)return;this.baseline=next;this.current=undefined;this.recovered=false;this.render();}
  private binding():P14Binding|undefined{const b=this.baseline;return b&&this.generation>0n?{mapId:b.mapId,baselineId:b.baselineId,sessionGeneration:this.generation,ownerEpoch:b.ownerEpoch}:undefined;}
  private matches(v:{baselineId:bigint;sessionGeneration:bigint;ownerEpoch:bigint}):boolean{const b=this.binding();return !!b&&v.baselineId===b.baselineId&&v.sessionGeneration===b.sessionGeneration&&v.ownerEpoch===b.ownerEpoch;}
  full(value:CommunityFull):void{if(!this.matches(value)||value.characterId!==this.character||value.worldId!==this.baseline?.worldId||value.channelId!==this.baseline?.channelId||value.mapId!==this.baseline?.mapId||value.instanceId!==this.baseline?.instanceId||this.current&&value.revision<this.current.revision)return;this.current=value;this.pending.full(value.lastOperationId);this.render();if(!this.recovered){this.recovered=true;this.query();}}
  result(value:CommunityResult):void{if(!this.matches(value)||this.pending.intent?.operationId!==value.operationId)return;this.lastResult=value;this.pending.result(value.operationId,value.code,value.accepted);this.el("community-status").textContent=value.accepted?"요청을 확정했다.":`요청 결과는 ${value.code}다.`;this.render();}
  private window(){return this.current?.windows?.find(w=>w?.members?.some(m=>m?.characterId===this.character));}
  private submit(action:number,extra:Partial<CommunityIntent>={}):void{const key=this.binding(),window=this.window();if(!key||!this.current||this.pending.intent||action>0&&action<7&&!window&&!extra.windowId)return;const intent=Object.assign(communityIntent(),{operationId:crypto.randomUUID(),action,windowId:window?.windowId??empty,expectedRevision:window?.revision??0n,targetName:this.el<HTMLInputElement>("community-target").value},extra);this.pending.begin(intent);this.send(key,intent,false,false);this.render();}
  private query():void{const key=this.binding(),intent=this.pending.intent;if(key&&intent)this.send(key,intent,true,false);}
  private render():void{
    const ready=!!this.binding()&&!!this.current,busy=!!this.pending.intent,w=this.window();
    if(import.meta.env.MODE==="verification")Object.assign(window,{sirupSagaCommunity:structuredClone({full:this.current,currentWindow:w,pending:this.pending.intent,pendingState:this.pending.state,lastResult:this.lastResult})});
    const key=JSON.stringify({full:this.current,ready,busy,state:this.pending.state},(_,value)=>typeof value==="bigint"?value.toString():value);if(key===this.renderKey)return;this.renderKey=key;
    for(const b of this.panel.querySelectorAll<HTMLButtonElement>("button"))b.disabled=!ready||busy;
    this.el<HTMLButtonElement>("community-create").disabled=!ready||busy||!!w;for(const id of ["community-invite","community-leave","community-refresh"])this.el<HTMLButtonElement>(id).disabled=!ready||busy||!w;
    const members=this.el("community-members");members.replaceChildren();for(const m of w?.members??[]){if(!m)continue;const p=document.createElement("p");p.textContent=`${m.name} · 채널 ${m.channelId} · 피부 ${m.skin} / 얼굴 ${m.face} / 머리 ${m.hair} · 장비 ${(m.equipmentIds??[]).join(", ")}`;members.append(p);}
    this.el("community-fame").textContent=(this.current?.fame??[]).filter(v=>v).map(v=>`${v!.name}: 명성 ${v!.fame}`).join(" · ");
    const invitations=this.el("community-invitations");invitations.replaceChildren();for(const i of this.current?.invitations??[]){if(!i)continue;const row=document.createElement("p");row.textContent=`${i.fromName}의 대화 초대 `;const view=this.current?.windows?.find(v=>v?.windowId===i.roomId);for(const [label,action]of [["참가",2],["거절 및 차단",3]] as const){const b=document.createElement("button");b.textContent=label;b.disabled=!ready||busy||action===2&&!!w;b.onclick=()=>this.submit(action,{windowId:i.roomId,expectedRevision:view?.revision??i.generation});row.append(b);}invitations.append(row);}
    const messages=this.el("community-messages");messages.replaceChildren();for(const c of w?.chats??[]){if(!c)continue;const li=document.createElement("li");li.textContent=`${c.name}: ${c.text}`;messages.append(li);}
    for(const id of ["community-query","community-retry","community-cancel"]){const b=this.el<HTMLButtonElement>(id);b.hidden=id==="community-query"?!busy:this.pending.state!=="notFound";b.disabled=!ready;}
  }
  dispose():void{clearInterval(this.timer);this.panel.remove();}
}
