import type { MapBaseline } from "../world/projection";

export interface DoorView { instanceId:string; ownerCharacterId:string; canUse:boolean; mapId:number; x:number; y:number; targetMapId:number; expiresAt:bigint }
export interface DoorFull { doors:(DoorView|null)[]|null; worldId:number; channelId:number; mapId:number; instanceId:string; baselineId:bigint; sessionGeneration:bigint; ownerEpoch:bigint; serverTick:bigint }
export interface DoorResult { operationId:string; doorInstanceId:string; accepted:boolean; code:string|null; status:string|null; mapId:number; baselineId:bigint; sessionGeneration:bigint; ownerEpoch:bigint; serverTick:bigint }
export interface DoorInput { operationId:string; doorInstanceId:string; action:number; mapId:number; baselineId:bigint; sessionGeneration:bigint; ownerEpoch:bigint }
export class DoorController {
  private readonly panel:HTMLElement;
  private readonly rows:HTMLElement;
  private readonly status:HTMLElement;
  private baseline:MapBaseline|undefined;
  private generation=0n;
  private doors:DoorView[]=[];
  private pending:{operationId:string; doorInstanceId:string; notFound?:boolean}|undefined;
  private readonly unresolved=new Map<string,NonNullable<DoorController["pending"]>>();
  private characterId="";
  private recoveryBaseline=-1n;
  private tick=-1n;
  private rowStamp="";
  get ownPending():boolean{return Boolean(this.pending);}
  constructor(host:HTMLElement,private readonly send:(value:DoorInput)=>void,private readonly available:()=>boolean,
    private readonly changed:(doors:DoorView[])=>void,private readonly conflict:()=>void) {
    this.panel=document.createElement("section");this.panel.className="door-panel";
    this.panel.innerHTML='<h3>미스틱 도어</h3><p role="status">사용 가능한 문을 기다린다.</p><div></div><button data-door-query hidden>같은 이동 결과 확인</button><button data-door-retry hidden>원래 이동 다시 보내기</button>';
    host.append(this.panel);this.status=this.panel.querySelector("p")!;this.rows=this.panel.querySelector("div")!;
    this.panel.querySelector("button")!.addEventListener("click",()=>{if(this.pending)this.submit(this.pending.doorInstanceId,1,this.pending.operationId);});
    this.panel.querySelector("[data-door-retry]")!.addEventListener("click",()=>{if(this.pending?.notFound)this.submit(this.pending.doorInstanceId,0,this.pending.operationId);});
  }
  session(generation:bigint,characterId:string):void{this.clear();this.generation=generation;this.characterId=characterId;this.pending=this.unresolved.get(characterId);this.conflict();}
  project(baseline:MapBaseline|undefined,loading:boolean):void {
    if(!baseline||loading){this.baseline=undefined;this.doors=[];this.changed([]);this.render();return;}
    if(this.baseline?.baselineId!==baseline.baselineId||this.baseline.ownerEpoch!==baseline.ownerEpoch){this.doors=[];this.tick=-1n;this.changed([]);}
    this.baseline=baseline;this.render();
  }
  full(value:DoorFull):void {
    const key=this.baseline;
    if(!key||value.sessionGeneration!==this.generation||value.ownerEpoch!==key.ownerEpoch||value.baselineId!==key.baselineId||value.worldId!==key.worldId||value.channelId!==key.channelId||value.mapId!==key.mapId||value.instanceId!==key.instanceId||value.serverTick<this.tick)return;
    if(!Array.isArray(value.doors)||value.doors.length>128)throw new Error("문 Full 배열이 유효하지 않다.");
    const ids=new Set<string>();this.doors=value.doors.map(door=>{if(!door||ids.has(door.instanceId)||door.mapId!==key.mapId||door.expiresAt<1n)throw new Error("문 위치·식별자가 유효하지 않다.");ids.add(door.instanceId);return {...door};});
    this.tick=value.serverTick;this.changed(this.doors);this.render();
  }
  result(value:DoorResult):void {
    if(value.sessionGeneration!==this.generation||value.operationId!==this.pending?.operationId||value.doorInstanceId!==this.pending.doorInstanceId)return;
    if(value.status==="Pending")return;
    if(value.status!=="NotFound"){this.pending=undefined;this.unresolved.delete(this.characterId);}
    else this.pending.notFound=true;
    this.status.textContent=value.accepted?"문 이동을 확정했다.":value.status==="NotFound"?"이동 영수증이 없다. 원래 작업 결과를 다시 확인한다.":`문을 사용할 수 없다. ${value.code??"현재 문 상태를 확인한다."}`;
    this.render();this.conflict();
  }
  clear():void {this.baseline=undefined;this.doors=[];this.pending=undefined;this.characterId="";this.recoveryBaseline=-1n;this.tick=-1n;this.changed([]);this.render();this.conflict();}
  refresh():void{
    this.render();
    if(this.pending&&this.baseline&&this.available()&&this.recoveryBaseline!==this.baseline.baselineId){this.recoveryBaseline=this.baseline.baselineId;this.submit(this.pending.doorInstanceId,1,this.pending.operationId);}
  }
  private submit(doorInstanceId:string,action=0,operationId:string=crypto.randomUUID()):void {
    const key=this.baseline;if(!key||!this.available()||action===0&&this.pending&&(!this.pending.notFound||this.pending.operationId!==operationId))return;
    if(action===0){this.pending={operationId,doorInstanceId};this.unresolved.set(this.characterId,this.pending);this.recoveryBaseline=key.baselineId;this.status.textContent="문 이동의 확정을 기다린다.";this.conflict();}
    this.send({operationId,doorInstanceId,action,mapId:key.mapId,baselineId:key.baselineId,sessionGeneration:this.generation,ownerEpoch:key.ownerEpoch});this.render();
  }
  private render():void {
    const stamp=JSON.stringify([this.doors.map(door=>[door.instanceId,door.targetMapId,door.x,door.y,door.canUse]),this.available(),Boolean(this.pending)]);
    if(stamp!==this.rowStamp){this.rowStamp=stamp;this.rows.replaceChildren(...this.doors.map(door=>{const button=document.createElement("button");button.dataset.doorInstance=door.instanceId;
      button.textContent=`${door.targetMapId}행 문 이용 · (${door.x}, ${door.y})${door.canUse?"":" · 현재 파티 전용"}`;button.disabled=!door.canUse||!this.available()||Boolean(this.pending);button.addEventListener("click",()=>this.submit(door.instanceId));return button;}));}
    this.panel.querySelector<HTMLButtonElement>("[data-door-query]")!.hidden=!this.pending;
    this.panel.querySelector<HTMLButtonElement>("[data-door-retry]")!.hidden=!this.pending?.notFound;
    Object.assign(window,{sirupSagaDoors:{doors:this.doors,pending:this.pending,baseline:this.baseline}});
  }
}
