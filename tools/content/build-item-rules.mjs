import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {ITEM_NAMES} from './display-names.mjs';
const source=resolve(process.argv[2]??'C:/WorkingDev/Valhalla-master');
const target=resolve(process.argv[3]??'content/rules/items.json');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sourceFiles=['channel/item.go','channel/player.go','channel/handlers_client.go','login/handlers.go','login/models.go','nx/item.go','constant/constants.go','drops.json','scripts/npc/1011000.js','scripts/npc/1001001.js','scripts/npc/9100104.js',
  'scripts/event/kerning_pq.js','scripts/event/ludibrium_pq.js','scripts/event/zakum_pq.js','scripts/npc/9020001.js','scripts/npc/2032002.js','scripts/npc/2030008.js','scripts/npc/2041024.js'];
sourceFiles.push(...[2032003,1032007,1032008,2012000,2012001,2012013,2040000,2041000].map(id=>`scripts/npc/${id}.js`));
sourceFiles.push('channel/pets.go','cashshop/handle_client.go','cashshop/storage.go','nx/commodity.go','nx/packages.go');
sourceFiles.push('channel/commands.go');
const sources=await Promise.all(sourceFiles.map(async path=>({path,sha256:hash(await readFile(resolve(source,path)))})));
const zero={strength:0,dexterity:0,intelligence:0,luck:0,maxHp:0,maxMp:0,weaponAttack:0,magicAttack:0,physicalDefense:0,magicDefense:0,accuracy:0,avoidability:0,hands:0,speed:0,jump:0};
const items=[];
const add=(itemId,name,properties={})=>items.push({itemId,name,category:Math.floor(itemId/1e6),stackMax:Math.floor(itemId/1e6)===1?1:200,equipSlots:[],stats:{...zero},requirements:{level:1,jobFamily:-1,strength:0,dexterity:0,intelligence:0,luck:0},upgradeSlots:0,randomizeStats:false,hp:0,mp:0,hpPercent:0,mpPercent:0,scrollSuccess:0,scrollCurse:0,scrollStats:null,canDrop:true,definitionStatus:'provisional',missing:['원본 NX의 이름·수치·착용 조건·ISlot·SlotMax·이미지'],...properties});
add(1002067,'테스트 모자',{equipSlots:[-1],stats:{...zero,physicalDefense:2},upgradeSlots:5});
add(1040002,'테스트 상의',{equipSlots:[-5],stats:{...zero,physicalDefense:2},upgradeSlots:7});
add(1060002,'테스트 하의',{equipSlots:[-6],stats:{...zero,physicalDefense:1},upgradeSlots:7});
add(1072001,'테스트 신발',{equipSlots:[-7],stats:{...zero,physicalDefense:1},upgradeSlots:5});
add(1302000,'테스트 검',{equipSlots:[-11],stats:{...zero,weaponAttack:15},upgradeSlots:7});
add(1452000,'테스트 활',{equipSlots:[-11],stats:{...zero,weaponAttack:20},upgradeSlots:7});
add(1102054,'테스트 망토',{equipSlots:[-9],stats:{...zero,physicalDefense:1},upgradeSlots:5});
add(2000000,'테스트 HP 포션',{hp:50});
add(2040002,'테스트 모자 강화 주문서',{scrollSuccess:60,scrollCurse:0,scrollStats:{...zero,physicalDefense:2}});
add(2041001,'테스트 망토 강화 주문서',{scrollSuccess:60,scrollCurse:10,scrollStats:{...zero,physicalDefense:2,maxHp:5}});
add(2060000,'테스트 활 화살'); add(2061000,'테스트 석궁 화살');
add(3010001,'테스트 설치 아이템'); add(4000019,'테스트 달팽이 껍질');
add(4010000,'테스트 광물 A'); add(4020000,'테스트 광물 B'); add(5220000,'테스트 캐시 티켓');
// P13 원본 cash handler ID와 자체 SN/가격을 분리한다. CashPetRules가 상품 정책을 소유한다.
add(5000000,'갈색 강아지 임시 펫',{stackMax:1,canDrop:false,purpose:'펫 ID·외형은 Q03 자체 정책이며 상태 생성 계약은 channel/pets.go 근거이다.'});
for(const id of [5040000,5041000,5050000,5050001,5050002,5050003,5071000,5072000,...Array.from({length:10},(_,i)=>5120000+i),5130000,5170000,5180000])
  add(id,`캐시 효과 ${id}`,{stackMax:1,canDrop:false,purpose:'constant/constants.go와 playerUseCash의 원본 ID, NX 이름/가격/기간/외형은 누락이며 Q03 자체 정의이다.'});
add(1812000,'임시 메소 자석',{equipSlots:[-18],canDrop:false,purpose:'원본 ItemMesoMagnet ID/펫 메소 pickup권한, slot-18은 Q03 정책이다.'});
add(1812001,'임시 아이템 주머니',{equipSlots:[-19],canDrop:false,purpose:'원본 ItemItemPouch ID/펫 아이템 pickup권한, slot-19는 Q03 정책이다.'});
add(2120000,'펫 먹이',{stackMax:1,canDrop:false,purpose:'ID/회복20·효과는 Q03 자체 정책이다.'});
for(const id of [4001007,4001008,4001015,4001016,4001022,4001023])
  add(id,ITEM_NAMES[id],{missing:['원본 NX의 이름·수치·SlotMax·이미지'],purpose:'원본 PQ 아이템 ID이며 이름·stack200·외형은 Q03 자체 제작이다.'});
const kerningText=await readFile(resolve(source,'scripts/npc/9020001.js'),'utf8');
const rewardText=kerningText.match(/var\s+rewards\s*=\s*\[([\s\S]*?)\];/)?.[1];
if(!rewardText)throw new Error('원본 Kerning 보상 목록이 없다.');
const prizeIds=[...rewardText.matchAll(/\{\s*"id"\s*:\s*(\d+)\s*,\s*"amount"\s*:\s*(\d+)\s*\}/g)].map(match=>Number(match[1]));
if(prizeIds.length!==44)throw new Error('원본 Kerning 보상 후보 수가 바뀌었다.');
for(const itemId of [...prizeIds,4031061,2030007,4031062,4000082,4001017,4031179,4031045,4031047,4031074]){
  if(items.some(item=>item.itemId===itemId))continue;
  const properties={purpose:'원본 NPC의 보상 ID이며 이름·능력치·효과·stack은 Q03 자체 제작이다.'};
  if(Math.floor(itemId/1e6)===1){properties.equipSlots=[Math.floor(itemId/10000)===103?-4:-1];properties.stats={...zero,physicalDefense:1};properties.upgradeSlots=5;}
  if(Math.floor(itemId/10000)===204){properties.scrollSuccess=10;properties.scrollStats={...zero,physicalDefense:1};}
  if(Math.floor(itemId/10000)===200){properties.hp=50;properties.mp=50;}
  add(itemId,`PQ 보상 ${itemId} 임시 아이템`,properties);
}
// GM loadout의 원본 ID/수량만 보존한다. NX perfect 옵션은 없으므로 고정 자체 수치를 사용한다.
for(const itemId of [1372010,1402005,1422013,1412021,1382016,1432030,1442002,1302023,1322045,1312015,1332027,1332026,1462017,1472033,1452020,1092029,1092025,4006001,4006000,4031059]){
  if(items.some(item=>item.itemId===itemId))continue;
  const equipment=Math.floor(itemId/1e6)===1,shield=Math.floor(itemId/10000)===109,magic=[137,138].includes(Math.floor(itemId/10000));
  add(itemId,`GM loadout 임시 아이템 ${itemId}`,{equipSlots:equipment?[shield?-10:-11]:[],upgradeSlots:equipment?7:0,
    stats:{...zero,weaponAttack:equipment&&!shield?10:0,magicAttack:magic?5:0,physicalDefense:shield?2:0},
    purpose:'channel/commands.go loadout의 ID와 장비1/기타100 수량은 원본 근거이며 능력치·perfect 상한·외형은 Q03 자체 정의이다.'});
}
const pack={schemaVersion:1,ruleVersion:'valhalla-v28-items-test-1',sources,
  verifiedRules:{category:'floor(itemId/1000000), 1 장비/2 소비/3 설치/4 기타/5 캐시',baseCapacity:24,maxCapacity:255,fallbackStackMax:200,
    sourceStackPolicy:'NX SlotMax 우선이며 fallback200이다. item별 원본 stack은 누락이다.',
    creationSlots:{1040002:-5,1060002:-6,1072001:-7,1302000:-11},
    potionPolicy:'alive HP>0, flat HP/MP와 floor(effectiveMax*percent/100)의 최소1을 더하고 effectiveMax까지 제한한다.',
    scrollCompatibility:'floor(equipId/10000)%100*100 == scrollId%10000-scrollId%100',
    scrollConsumption:'scroll1개와장비upgradeSlot1개를소비한다. 성공시stats/count를증가하고실패curse이면장비를파괴한다.'},
  testPolicy:{status:'provisional',equipmentRequirements:'NX가없어대표장비는level1·직업제한없음이다.',equipmentStats:'위능력치와upgradeSlots는기능검증용임시값이다.',
    potionHp:50,scrollRates:'성공60퍼센트와망토저주10퍼센트는기능검증용임시값이다.',starterIds:[1040002,1060002,1072001,1302000],
    contactDamageFormula:'max(1,physicalAttack-floor(effectiveSTR/8)-floor(equipmentPhysicalDefense/2))',contactDamageStatus:'provisional',
    starterNote:'원본시작장비ID와위치는확인했으나이름·수치·이미지는누락이다. 소비·강화·활·망토를제품계정에임의자동지급하지않는다.',
    projectiles:'P06은분류·저장·장비연결이다. 탄환소비와SoulArrow는P08의명시적자원계약에서구현한다.'},
  cashPetPolicy:{status:'Q03-self-authored-provisional',catalog:'CashPetRules.Products의 자체 SN·가격·구성을 사용하며 원본 Commodity NX 상품 전체 복원이 아니다.',
    verified:'원본 캐시 효과 ID/AP4최소/SP단계/부적EXP보호/펫이름표·장착·interaction15초/친밀도임계/자석·주머니착용pickup권한이다.',
    policy:'계정 초기 잔액0·locker100·펫90일·online60초fullness1/누적0·food20·interaction50%/+10·12자letter/digit이름·날씨60초/map1은 명시적 자체 정책이다.',
    excluded:'실제 결제는 범위외이며 원본 빈 gift/wishlist handler는 실행 기능으로 표시하지 않는다. 원본 미구현 WaterOfLife는 Q03 90일 수명 복원이다.'},
  visuals:{assetStatus:'temporary',status:'provisional',collisionIndependent:true,
    attachments:[{slot:-1,anchor:'head',shape:'band',width:28,height:10,layer:1},{slot:-5,anchor:'body',shape:'rect',width:26,height:20,layer:1},{slot:-6,anchor:'body',shape:'rect',width:24,height:14,offsetY:14,layer:1},{slot:-7,anchor:'feet',shape:'bar',width:26,height:6,layer:1},{slot:-9,anchor:'body',shape:'rect',width:28,height:28,layer:-1},{slot:-11,anchor:'hand',shape:'weapon',width:7,height:30,layer:2}]},
  items:items.sort((a,b)=>a.itemId-b.itemId),remaining:{note:'대표 아이템과 원본 PQ 계약의 아이템 ID이다. 전체 원본 아이템/NX 수치 복원 완료가 아니다. 설치·캐시·탄환의 고유 기능은 개별 검증한다.'}};
if(process.argv[4]){
  const baseline=JSON.parse(await readFile(resolve(process.argv[4]),'utf8'));
  const merged=new Map(baseline.items.map(item=>[item.itemId,item]));
  for(const item of pack.items)if(!merged.has(item.itemId))merged.set(item.itemId,item);
  pack.items=[...merged.values()].sort((left,right)=>left.itemId-right.itemId);
  pack.sources=[...new Map([...baseline.sources,...pack.sources].map(value=>[value.path,value])).values()];
  pack.remaining.note='기존 검증용 아이템 정의를 보존하고 원본 이벤트 아이템 ID를 추가한 pack이다. NX 수치·정식 이미지 복원 상태와 구분한다.';
}
await mkdir(dirname(target),{recursive:true}); await writeFile(target,JSON.stringify(pack,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',items:pack.items.length,sourceFiles:sources.length,sha256:hash(await readFile(target))}));
