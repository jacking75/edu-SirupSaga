import type { MapBaseline } from "../world/projection";
import type { InventorySnapshot } from "../inventory/projection";
import type { ChairFull } from "../../generated/protocol/ChairFull";
import type { ChairResult } from "../../generated/protocol/ChairResult";

const empty="00000000-0000-0000-0000-000000000000";
export interface ChairInput {
  operationId:string;action:number;itemInstanceId:string;expectedRevision:bigint;inventoryRevision:bigint;statsRevision:bigint;
  readOnly:boolean;requestFull:boolean;mapId:number;baselineId:bigint;sessionGeneration:bigint;ownerEpoch:bigint;
}
export class ChairController {
  private readonly panel:HTMLElement;
  private readonly status:HTMLElement;
  private readonly list:HTMLSelectElement;
  private baseline:MapBaseline|undefined;
  private generation=0n;
  private character="";
  private inventory:InventorySnapshot|undefined;
  private state:ChairFull|undefined;
  private pending:ChairInput|undefined;
  private readonly unresolved=new Map<string,ChairInput>();
  private retryAt=0;
  get ownPending():boolean{return Boolean(this.pending);}
  constructor(host:HTMLElement,private readonly send:(input:ChairInput)=>void,private readonly available:()=>boolean,private readonly changed:()=>void) {
    this.panel=document.createElement("section");this.panel.className="chair-panel";
    this.panel.innerHTML='<h3>의자</h3><p role="status">착석 상태를 기다린다.</p><label>보유한 의자 <select data-chair-item></select></label><button data-chair-sit>앉기</button><button data-chair-stand>서기</button><button data-chair-query hidden>원래 작업 확인</button><button data-chair-retry hidden>원래 작업 다시 보내기</button>';
    host.append(this.panel);this.status=this.panel.querySelector("[role=status]")!;this.list=this.panel.querySelector("[data-chair-item]")!;
    this.panel.querySelector("[data-chair-sit]")!.addEventListener("click",()=>this.use(1,this.list.value));
    this.panel.querySelector("[data-chair-stand]")!.addEventListener("click",()=>this.use(2,empty));
    this.panel.querySelector("[data-chair-query]")!.addEventListener("click",()=>this.query());
    this.panel.querySelector("[data-chair-retry]")!.addEventListener("click",()=>{if(this.pending&&this.binding()&&this.available())this.send({...this.pending,...this.binding()!,readOnly:false});});
    setInterval(()=>{if(this.binding()&&this.available()&&Date.now()>=this.retryAt){this.retryAt=Date.now()+1000;if(this.pending)this.query();else if(!this.state)this.request();}},1000);
  }
  session(generation:bigint,character:string):void {
    if(this.pending)this.unresolved.set(this.character,this.pending);
    this.generation=generation;this.character=character;this.pending=this.unresolved.get(character);this.baseline=undefined;this.state=undefined;this.inventory=undefined;this.retryAt=0;this.render();
  }
  project(baseline:MapBaseline|undefined,loading:boolean):void {
    if(loading||!baseline){this.baseline=undefined;this.state=undefined;this.render();return;}
    if(this.baseline?.baselineId!==baseline.baselineId||this.baseline?.ownerEpoch!==baseline.ownerEpoch||this.baseline?.mapId!==baseline.mapId||this.baseline?.instanceId!==baseline.instanceId){this.state=undefined;this.retryAt=0;}
    this.baseline=baseline;this.render();
  }
  assets(value:InventorySnapshot|undefined):void {this.inventory=value;this.render();}
  private binding():Pick<ChairInput,"mapId"|"baselineId"|"sessionGeneration"|"ownerEpoch">|undefined {
    const b=this.baseline;return b?{mapId:b.mapId,baselineId:b.baselineId,sessionGeneration:this.generation,ownerEpoch:b.ownerEpoch}:undefined;
  }
  private request():void {
    const binding=this.binding();if(!binding)return;
    this.send({...binding,operationId:empty,action:1,itemInstanceId:empty,expectedRevision:0n,inventoryRevision:0n,statsRevision:0n,readOnly:false,requestFull:true});
  }
  private use(action:number,item:string):void {
    const binding=this.binding();if(!binding||!this.state||!this.inventory||this.pending||!this.available()||!item)return;
    this.pending={...binding,operationId:crypto.randomUUID(),action,itemInstanceId:item,expectedRevision:this.state.revision,
      inventoryRevision:this.inventory.revision,statsRevision:this.inventory.stats.statsRevision,readOnly:false,requestFull:false};
    this.unresolved.set(this.character,this.pending);this.status.textContent="서버의 착석 처리를 기다린다.";this.send(this.pending);this.changed();this.render();
  }
  private query():void {const binding=this.binding();if(this.pending&&binding&&this.available())this.send({...this.pending,...binding,readOnly:true});}
  full(value:ChairFull):void {
    const b=this.baseline;if(!b||value.mapId!==b.mapId||value.worldId!==b.worldId||value.channelId!==b.channelId||value.instanceId!==b.instanceId||value.baselineId!==b.baselineId||value.ownerEpoch!==b.ownerEpoch||value.sessionGeneration!==this.generation)return;
    if(this.state&&value.revision<this.state.revision)return;
    this.state=value;this.status.textContent=value.itemId?`의자 ${value.itemId}에 앉았다. 서버가 10초마다 HP를 회복한다.`:"서 있는 상태다.";this.render();
  }
  result(value:ChairResult):void {
    const b=this.baseline;if(!b||value.mapId!==b.mapId||value.baselineId!==b.baselineId||value.ownerEpoch!==b.ownerEpoch||value.sessionGeneration!==this.generation||!this.pending||value.operationId!==this.pending.operationId)return;
    if(value.status==="Committed"||value.status==="Rejected") {this.pending=undefined;this.unresolved.delete(this.character);this.status.textContent=value.accepted?"착석 작업을 확인했다.":`착석 작업이 거절됐다. ${value.code??""}다.`;this.changed();}
    else if(value.status==="NotFound"){this.status.textContent="원래 작업이 아직 확정되지 않았다. 원래 ID로 다시 보낸다.";this.panel.querySelector<HTMLButtonElement>("[data-chair-retry]")!.hidden=false;}
    this.render();
  }
  refresh():void {this.render();}
  clear():void {if(this.pending)this.unresolved.set(this.character,this.pending);this.pending=undefined;this.baseline=undefined;this.state=undefined;this.inventory=undefined;this.render();}
  private render():void {
    // 검증 hook: ready는 서버가 이 맵의 착석 상태(입장 초기화 포함)를 확정해 ChairFull을 보냈다는 뜻이다(CL36).
    Object.assign(window,{sirupSagaChair:{ready:Boolean(this.state),ownPending:Boolean(this.pending)}});
    const selected=this.list.value;const items=this.inventory?.items.filter(item=>Math.trunc(item.itemId/10000)===301&&item.category===3&&item.slot>0&&item.quantity>0)??[];
    if(this.list.dataset.items!==items.map(item=>item.instanceId).join(",")){this.list.replaceChildren(...items.map(item=>{const option=document.createElement("option");option.value=item.instanceId;option.textContent=`의자 ${item.itemId}`;return option;}));this.list.value=items.some(item=>item.instanceId===selected)?selected:items[0]?.instanceId??"";this.list.dataset.items=items.map(item=>item.instanceId).join(",");}
    const enabled=Boolean(this.binding()&&this.state&&this.inventory&&!this.pending&&this.available());
    this.panel.querySelector<HTMLButtonElement>("[data-chair-sit]")!.disabled=!enabled||items.length===0;
    this.panel.querySelector<HTMLButtonElement>("[data-chair-stand]")!.disabled=!enabled||!this.state?.itemId;
    this.panel.querySelector<HTMLButtonElement>("[data-chair-query]")!.hidden=!this.pending;
    if(!this.pending)this.panel.querySelector<HTMLButtonElement>("[data-chair-retry]")!.hidden=true;
  }
}
