import type { ActorProjection,MapBaseline } from "../world/projection";
import type { InventorySnapshot } from "../inventory/projection";
const empty="00000000-0000-0000-0000-000000000000";
export interface CashProduct {sn:number;itemId:number;name:string|null;price:number;count:number;periodDays:number;packageItems:number[]|null}
export interface CashLocker {instanceId:string;sn:number;itemId:number;quantity:number;expiresAt:bigint}
export interface PetActor {ownerCharacterId:string;ownerSlot:number;ownerGeneration:bigint;instanceId:string;generation:bigint;name:string|null;itemId:number;level:number;closeness:number;fullness:number;expiresAt:bigint;x:number;y:number}
export interface CashEffect {operationId:string;itemId:number;text:string|null;sourceName:string|null;expiresAt:bigint}
export interface CashPetFull {productVersion:string|null;products:(CashProduct|null)[]|null;locker:(CashLocker|null)[]|null;pets:(PetActor|null)[]|null;effects:(CashEffect|null)[]|null;equippedPetId:string;accountRevision:bigint;petRevision:bigint;inventoryRevision:bigint;teleportRevision?:bigint;regularTeleportMaps?:number[]|null;vipTeleportMaps?:number[]|null;nx:bigint;syrupPoints:bigint;mapId:number;instanceId:string;baselineId:bigint;sessionGeneration:bigint;ownerEpoch:bigint;serverTick:bigint}
export interface CashPetInput {operationId:string;query:boolean;action:number;accountRevision:bigint;petRevision:bigint;inventoryRevision:bigint;teleportRevision?:bigint;productVersion:string;sn:number;currency:number;instanceId:string;text:string;value:number;targetValue:number;mapId:number;baselineId:bigint;sessionGeneration:bigint;ownerEpoch:bigint}
export interface CashPetResult {operationId:string;accepted:boolean;code:string|null;status:string|null;effectItemId:number;effectText:string|null;mapId:number;baselineId:bigint;sessionGeneration:bigint;ownerEpoch:bigint;serverTick:bigint}
interface Pending {input:CashPetInput;notFound?:boolean;result?:CashPetResult}

export class CashPetController {
  private readonly panel:HTMLElement;
  private readonly status:HTMLElement;
  private readonly balance:HTMLElement;
  private readonly rows:HTMLElement;
  private readonly locker:HTMLElement;
  private readonly held:HTMLElement;
  private readonly teleportLists:HTMLElement;
  private baseline:MapBaseline|undefined;
  private actors:ActorProjection[]=[];
  private generation=0n;
  private characterId="";
  private state:CashPetFull|undefined;
  private inventory:InventorySnapshot|undefined;
  private pending:Pending|undefined;
  private readonly unresolved=new Map<string,Pending>();
  private recoveryBaseline=-1n;
  private readonly text:HTMLInputElement;
  private readonly value:HTMLInputElement;
  private readonly target:HTMLInputElement;
  private readonly currency:HTMLSelectElement;
  private renderKey="";
  get ownPending():boolean{return Boolean(this.pending);}
  constructor(host:HTMLElement,private readonly send:(input:CashPetInput)=>void,private readonly available:()=>boolean,private readonly changed:(pets:PetActor[],effects:CashEffect[])=>void,private readonly conflict:()=>void) {
    this.panel=document.createElement("section");this.panel.className="cashpet-panel";
    this.panel.innerHTML='<h3>펫과 캐시 상점</h3><p role="status">계정 보관함을 기다린다.</p><p data-cash-balance></p><label>사용 잔액 <select data-cash-currency><option value="0">NX</option><option value="1">시럽 포인트</option></select></label><label>펫 이름·메시지·이동할 캐릭터 이름 <input data-cash-text maxlength="120"></label><label>대상 맵·올릴 AP(0 STR/1 DEX/2 INT/3 LUK)·스킬 ID <input data-cash-value type="number" min="0" value="0"></label><label>내릴 AP·스킬 ID <input data-cash-target type="number" min="0" value="0"></label><details><summary>캐시 상품</summary><div data-cash-products></div></details><h4>계정 보관함</h4><div data-cash-locker></div><h4>내 가방의 펫·캐시 아이템</h4><div data-cash-held></div><button data-cash-query hidden>원래 작업 결과 확인</button><button data-cash-retry hidden>원래 작업 다시 보내기</button>';
    host.append(this.panel);this.status=this.panel.querySelector("[role=status]")!;this.balance=this.panel.querySelector("[data-cash-balance]")!;
    this.rows=this.panel.querySelector("[data-cash-products]")!;this.locker=this.panel.querySelector("[data-cash-locker]")!;this.held=this.panel.querySelector("[data-cash-held]")!;
    this.text=this.panel.querySelector("[data-cash-text]")!;this.value=this.panel.querySelector("[data-cash-value]")!;this.target=this.panel.querySelector("[data-cash-target]")!;this.currency=this.panel.querySelector("[data-cash-currency]")!;
    this.teleportLists=document.createElement("section");this.teleportLists.dataset.teleportLists="";this.panel.append(this.teleportLists);
    this.panel.querySelector("[data-cash-query]")!.addEventListener("click",()=>this.query());
    this.panel.querySelector("[data-cash-retry]")!.addEventListener("click",()=>{if(this.pending?.notFound)this.transmit(this.pending.input,false);});
  }
  session(generation:bigint,characterId:string):void{this.clear();this.generation=generation;this.characterId=characterId;this.pending=this.unresolved.get(characterId);this.conflict();}
  assets(inventory:InventorySnapshot|undefined):void{this.inventory=inventory;this.refresh();}
  project(baseline:MapBaseline|undefined,actors:ActorProjection[],loading:boolean):void {
    if(!baseline||loading){this.baseline=undefined;this.state=undefined;this.actors=[];this.changed([],[]);this.render();return;}
    if(this.baseline?.baselineId!==baseline.baselineId||this.baseline.ownerEpoch!==baseline.ownerEpoch)this.state=undefined;
    this.baseline=baseline;this.actors=actors;this.visuals();this.refresh();
  }
  full(value:CashPetFull):void {
    const b=this.baseline;
    if(!b||value.sessionGeneration!==this.generation||value.baselineId!==b.baselineId||value.ownerEpoch!==b.ownerEpoch||value.mapId!==b.mapId||value.instanceId!==b.instanceId||value.serverTick<(this.state?.serverTick??-1n))return;
    if(!value.productVersion||!Array.isArray(value.products)||value.products.length>100||!Array.isArray(value.locker)||value.locker.length>100||!Array.isArray(value.pets)||value.pets.length>128||!Array.isArray(value.effects)||value.effects.length>1)throw new Error("펫·캐시 Full 배열이 유효하지 않다.");
    if(value.teleportRevision!==undefined&&(value.teleportRevision<0n||!Array.isArray(value.regularTeleportMaps)||value.regularTeleportMaps.length!==5||!Array.isArray(value.vipTeleportMaps)||value.vipTeleportMaps.length!==10||[...value.regularTeleportMaps,...value.vipTeleportMaps].some(map=>!Number.isSafeInteger(map)||map<1||map>2147483647)))throw new Error("순간이동 저장 목록이 유효하지 않다.");
    const ids=new Set<string>(),sns=new Set<number>();
    for(const p of value.products){if(!p||sns.has(p.sn)||p.price<1||!Array.isArray(p.packageItems))throw new Error("캐시 상품이 유효하지 않다.");sns.add(p.sn);}
    for(const i of value.locker){if(!i||ids.has(i.instanceId)||i.quantity<1)throw new Error("캐시 보관함이 유효하지 않다.");ids.add(i.instanceId);}
    ids.clear();for(const p of value.pets){if(!p||ids.has(p.instanceId)||p.generation<1n||p.ownerGeneration<1n||p.fullness<0||p.fullness>100)throw new Error("펫 generation·상태가 유효하지 않다.");ids.add(p.instanceId);}
    for(const effect of value.effects)if(!effect||effect.itemId<5120000||effect.itemId>5120009||effect.expiresAt<1n)throw new Error("캐시 효과가 유효하지 않다.");
    this.state=value;this.visuals();this.refresh();
  }
  result(value:CashPetResult):void {
    if(value.sessionGeneration!==this.generation||value.operationId!==this.pending?.input.operationId||value.status==="Pending")return;
    this.pending.result=value;this.pending.notFound=value.status==="NotFound";
    this.status.textContent=value.accepted?"캐시·펫 작업을 확정했다.":value.status==="NotFound"?"아직 영수증이 없다. 원래 작업을 확인한다.":`작업을 거절했다. ${value.code??""}`;
    this.refresh();
  }
  clear():void{this.baseline=undefined;this.state=undefined;this.actors=[];this.inventory=undefined;this.pending=undefined;this.characterId="";this.recoveryBaseline=-1n;this.changed([],[]);this.render();this.conflict();}
  refresh():void {
    const result=this.pending?.result;
    if(result&&result.status!=="NotFound"&&this.state&&this.inventory&&this.state.serverTick>=result.serverTick&&this.state.inventoryRevision===this.inventory.revision){this.pending=undefined;this.unresolved.delete(this.characterId);this.conflict();}
    this.render();
    if(this.pending&&this.baseline&&this.available()&&this.recoveryBaseline!==this.baseline.baselineId){this.recoveryBaseline=this.baseline.baselineId;this.query();}
  }
  private visuals():void {
    const b=this.baseline;if(!b||!this.state){this.changed([],[]);return;}
    const pets=(this.state.pets??[]).filter((pet):pet is PetActor=>Boolean(pet&&this.actors.some(actor=>actor.slot===pet.ownerSlot&&BigInt(actor.generation)===pet.ownerGeneration)));
    this.changed(pets,(this.state.effects??[]).filter((effect):effect is CashEffect=>Boolean(effect)));
  }
  private query():void{if(this.pending)this.transmit(this.pending.input,true);}
  private transmit(input:CashPetInput,query:boolean):void{
    const b=this.baseline;if(!b||!this.available())return;
    this.send({...input,query,mapId:b.mapId,baselineId:b.baselineId,ownerEpoch:b.ownerEpoch,sessionGeneration:this.generation});
  }
  private submit(action:number,instanceId=empty,sn=0,value?:number,targetValue?:number,text?:string):void {
    const b=this.baseline,s=this.state;if(!b||!s||!this.inventory||!this.available()||this.pending||s.inventoryRevision!==this.inventory.revision)return;
    const input:CashPetInput={operationId:crypto.randomUUID(),query:false,action,accountRevision:s.accountRevision,petRevision:s.petRevision,inventoryRevision:this.inventory.revision,teleportRevision:s.teleportRevision??0n,productVersion:s.productVersion!,sn,currency:Number(this.currency.value),instanceId,text:text??this.text.value,value:value??Number(this.value.value),targetValue:targetValue??Number(this.target.value),mapId:b.mapId,baselineId:b.baselineId,sessionGeneration:this.generation,ownerEpoch:b.ownerEpoch};
    if(!Number.isSafeInteger(input.value)||input.value<0||input.value>2147483647||!Number.isSafeInteger(input.targetValue)||input.targetValue<0||input.targetValue>2147483647)return;
    this.pending={input};this.unresolved.set(this.characterId,this.pending);this.recoveryBaseline=b.baselineId;this.conflict();this.transmit(input,false);this.render();
  }
  private render():void {
    const s=this.state,busy=!this.available()||Boolean(this.pending)||!s||!this.inventory||s.inventoryRevision!==this.inventory.revision;
    Object.assign(window,{sirupSagaCashPet:{full:s,pending:this.pending}});
    const ownPet=s?.pets?.find(p=>p?.ownerCharacterId===this.characterId);
    const key=[busy,this.pending?.notFound,s?.productVersion,s?.accountRevision,s?.petRevision,s?.inventoryRevision,s?.teleportRevision,this.inventory?.revision,s?.nx,s?.syrupPoints,s?.equippedPetId,ownPet?.instanceId,ownPet?.generation,ownPet?.name,ownPet?.level,ownPet?.closeness,ownPet?.fullness].join("|");
    if(key===this.renderKey)return;this.renderKey=key;
    this.balance.textContent=s?`NX ${s.nx} · 시럽 포인트 ${s.syrupPoints}`:"잔액을 기다린다.";
    const button=(label:string,action:()=>void,testId?:string)=>{const element=document.createElement("button");element.textContent=label;element.disabled=busy;if(testId)element.dataset.cashAction=testId;element.addEventListener("click",action);return element;};
    this.rows.replaceChildren(...(s?.products??[]).filter((p):p is CashProduct=>Boolean(p)).map(p=>button(`${p.name} · ${p.price}${p.packageItems?.length?` · 묶음 ${p.packageItems.length}개`:""}`,()=>this.submit(2,empty,p.sn),"buy-"+p.sn)));
    this.locker.replaceChildren(...(s?.locker??[]).filter((i):i is CashLocker=>Boolean(i)).map(i=>button(`${i.itemId} · ${i.quantity}개 가방으로 꺼내기`,()=>this.submit(3,i.instanceId),"withdraw-"+i.instanceId)));
    const rows:HTMLElement[]=[];
    for(const item of this.inventory?.items.filter(i=>i.slot>0&&(i.category===5||i.itemId===2120000||i.itemId===1812000||i.itemId===1812001))??[]){
      const row=document.createElement("div");row.dataset.cashInstance=item.instanceId;
      row.append(button(`${item.itemId} 계정 보관함으로 넣기`,()=>this.submit(4,item.instanceId),"deposit-"+item.instanceId));
      if(Math.floor(item.itemId/10000)===500){row.append(button("펫 선택·장착",()=>this.submit(5,item.instanceId),"equip-pet"));if(s?.pets?.some(p=>p?.instanceId===item.instanceId))row.append(button("펫 해제",()=>this.submit(6,item.instanceId),"unequip-pet"));}
      else if(item.itemId===5170000)row.append(button("이름표 사용",()=>this.submit(7,item.instanceId),"rename-pet"));
      else if(item.itemId===2120000)row.append(button("먹이 주기",()=>this.submit(8,item.instanceId),"feed-pet"));
      else if(item.itemId===5040000||item.itemId===5041000){
        row.append(button("입력한 맵 번호로 이동",()=>this.submit(10,item.instanceId,0,undefined,0,""),"use-cash"));
        const named=button("입력한 이름의 같은 채널로 이동",()=>this.submit(10,item.instanceId,0,0,1),"teleport-name");named.disabled||=s?.teleportRevision===undefined;row.append(named);
      }
      else if(item.itemId>=5150000&&item.itemId<5160000){const hint=document.createElement("span");hint.textContent=" 외형 변경 NPC에게 제시한다.";row.append(hint);}
      else if(item.itemId===5220000||item.itemId===5451000){const hint=document.createElement("span");hint.textContent=" Gachapon NPC에게 제시한다.";row.append(hint);}
      else if(item.category===5)row.append(button("캐시 효과 사용",()=>this.submit(10,item.instanceId),"use-cash"));
      rows.push(row);
    }
    if(ownPet){const row=document.createElement("p");row.textContent=`${ownPet.name} · 레벨 ${ownPet.level} · 친밀도 ${ownPet.closeness} · 포만감 ${ownPet.fullness}`;row.append(button("펫과 상호작용",()=>this.submit(9,ownPet.instanceId,0,0),"interact-pet"));rows.push(row);}
    const slots=document.createElement("div");for(let category=1;category<=5;category++)slots.append(button(`가방 ${category} 칸 4개 확장 · 4000`,()=>this.submit(11,empty,0,category),"slots-"+category));rows.push(slots);this.held.replaceChildren(...rows);
    const lists:HTMLElement[]=[];
    if(s?.teleportRevision!==undefined)for(const [kind,maps] of [[0,s.regularTeleportMaps??[]],[1,s.vipTeleportMaps??[]]] as const){
      const group=document.createElement("div"),title=document.createElement("h4");title.textContent=`${kind===0?"일반":"VIP"} 순간이동 저장 맵 · ${maps.filter(map=>map!==999999999).length}/${maps.length}`;
      group.append(title,button("현재 맵 저장",()=>this.submit(12,empty,0,kind,0,""),"teleport-save-"+kind));
      const rock=this.inventory?.items.find(item=>item.slot>0&&item.itemId===(kind===0?5040000:5041000));
      maps.forEach((map,index)=>{const row=document.createElement("div");row.dataset.teleportSlot=`${kind}:${index}`;
        if(map===999999999)row.textContent=`${index+1}. 빈 슬롯`;
        else{const label=document.createElement("span");label.textContent=`${index+1}. ${map} `;const use=button("이동",()=>this.submit(10,rock!.instanceId,0,map,0,""),"teleport-use-"+kind+"-"+index);use.disabled||=!rock;row.append(label,use,button("첫 일치 맵 삭제",()=>this.submit(13,empty,0,kind,map,""),"teleport-delete-"+kind+"-"+index));}
        group.append(row);
      });lists.push(group);
    }
    this.teleportLists.replaceChildren(...lists);
    this.panel.querySelector<HTMLButtonElement>("[data-cash-query]")!.hidden=!this.pending;this.panel.querySelector<HTMLButtonElement>("[data-cash-retry]")!.hidden=!this.pending?.notFound;
  }
}
