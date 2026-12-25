import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

// 공개 콘텐츠를 덮어쓰지 않고 기존 정의를 보존하는 S6 편입 후보를 만든다.
const base=resolve(process.argv[2]??'.runtime/p14-gm-fmrooms-candidate');
const output=resolve(process.argv[3]??'.runtime/p16-structured-data-candidate');
const source=resolve(process.argv[4]??'C:/WorkingDev/Valhalla-master');
assert.notEqual(base,output,'입력 콘텐츠를 덮어쓰지 않는다.');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';
const read=async(root,path)=>JSON.parse(await readFile(join(root,path),'utf8'));
const sourceBytes=await readFile(join(source,'drops.json'));
const reactorBytes=await readFile(join(source,'reactor_drops.json'));
const sourceDrops=JSON.parse(sourceBytes),reactorDrops=JSON.parse(reactorBytes);
const items=await read(base,'rules/items.json'),combat=await read(base,'rules/combat.json');
const originalItems=new Map(items.items.map(item=>[item.itemId,structuredClone(item)]));
const originalMobs=new Map(combat.mobs.map(mob=>[mob.mobId,structuredClone(mob)]));
const itemRefs=new Map();
function reference(id,entry){assert(Number.isSafeInteger(id)&&id>=1_000_000&&id<6_000_000,`잘못된 item ID ${id}`);if(!itemRefs.has(id))itemRefs.set(id,[]);itemRefs.get(id).push(entry);}
for(const [mobId,rows] of Object.entries(sourceDrops)){
  assert(Number.isSafeInteger(Number(mobId))&&Number(mobId)>0&&Array.isArray(rows)&&rows.length<=128,`mob drop schema ${mobId}`);
  rows.forEach((row,index)=>{
    assert.equal(typeof row.isMesos,'boolean');
    assert([row.itemId,row.min,row.max,row.questId,row.chance].every(Number.isSafeInteger));
    assert(row.min>=0&&row.max>=row.min&&row.chance>=0&&row.chance<=1_000_000&&row.questId>=0);
    if(!row.isMesos)reference(row.itemId,{path:'drops.json',sha256:hash(sourceBytes),mobId:Number(mobId),index,questId:row.questId});
  });
}
function reactorReferences(value,location){if(!value||typeof value!=='object')return;for(const [key,child]of Object.entries(value)){if(key==='item'||key==='itemId')reference(Number(child),{path:'reactor_drops.json',sha256:hash(reactorBytes),location});else if(child&&typeof child==='object')reactorReferences(child,location+'/'+key);}}
reactorReferences(reactorDrops,'');
for(const [itemId,npcIds]of [[5153000,[1012105]],[5153015,[2012008,2041013]]]){
  for(const npcId of npcIds){const path=`scripts/npc/${npcId}.js`,bytes=await readFile(join(source,path));
    assert(bytes.toString('utf8').includes(String(itemId)),`원본 skin coupon ID 변경 ${npcId}`);
    reference(itemId,{path,sha256:hash(bytes),npcId,policy:'typed NPC 피부변경에 소비1·원본목록을 연결하며 쿠폰 NX 이름/수치/이미지는 누락이다.'});
  }
}
for(const [npcId,itemIds,effect]of [[1092010,[4032094,4032095],'소비1'],[1102002,[4220137],'소비1·quest20522/20526 상태 조건'],[2040032,[4031128],'지급1']]){
  const path=`scripts/npc/${npcId}.js`,bytes=await readFile(join(source,path));
  for(const itemId of itemIds){assert(bytes.toString('utf8').includes(String(itemId)),`원본 item 참조 변경 ${npcId}/${itemId}`);
    reference(itemId,{path,sha256:hash(bytes),npcId,policy:`원본 NPC ${effect} 계약이며 typed 조건·효과는 NPC 규칙이 소유한다. NX 개별 수치·이미지는 누락이다.`});}
}
const appearanceCards=JSON.parse(await readFile('.runtime/p16-npc-appearance-source.json','utf8'));
for(const card of appearanceCards.cards){
  const bytes=await readFile(join(source,card.path));assert.equal(hash(bytes),card.sha256,`외형 쿠폰 원본 SHA 변경 ${card.npcId}`);
  for(const itemId of card.couponIds)reference(itemId,{path:card.path,sha256:card.sha256,npcId:card.npcId,appearanceCoupon:true,
    policy:'원본 쿠폰 ID·소비1과 외형 분기는 NPC typed TX가 소유한다. 상품 SN/가격/기간·임시 표시는 Q03이며 등록만으로 실제 사용 완료를 뜻하지 않는다.'});
}
const slots=new Map([[100,-1],[101,-2],[102,-3],[103,-4],[104,-5],[105,-5],[106,-6],[107,-7],[108,-8],[109,-10],[110,-9],[111,-12]]);
const template=items.items.find(item=>item.itemId===2000000);
assert(template,'아이템 정책 template이 없다.');
const itemCards=[];
for(const [itemId,refs]of [...itemRefs].sort((a,b)=>a[0]-b[0])){
  let item=originalItems.get(itemId);const existing=Boolean(item);
  if(!existing){
    const family=Math.floor(itemId/10000),category=Math.floor(itemId/1e6),weapon=family>=130&&family<=149;
    const equipmentSlot=category===1?(slots.get(family)??(weapon?-11:undefined)):undefined;
    item=structuredClone(template);
    Object.assign(item,{itemId,name:`구조화 원본 ID ${itemId} 임시 아이템`,category,stackMax:category===1?1:200,equipSlots:equipmentSlot?[equipmentSlot]:[],
      stats:Object.fromEntries(Object.keys(template.stats).map(key=>[key,0])),requirements:{level:1,jobFamily:-1,strength:0,dexterity:0,intelligence:0,luck:0},
      upgradeSlots:category===1?7:0,randomizeStats:false,hp:family===200?50:0,mp:family===200?50:0,hpPercent:0,mpPercent:0,
      scrollSuccess:family===204?10:0,scrollCurse:0,scrollStats:null,canDrop:category!==5,definitionStatus:'provisional',
      missing:['원본 NX 이름·개별 능력치·요구 조건·ISlot·SlotMax·효과·가격·이미지'],
      sourceEvidence:refs,reconstructionPolicy:{status:'inferred',decision:'Q03',
        inventory:'원본 ID/범주·drop 조건을 보존한다. 장비stack1/기타stack200·level1·upgrade7은 자체 정책이다.',
        use:refs.some(ref=>ref.appearanceCoupon)?'NPC 외형 변경 쿠폰이다. 일반 CashUse에서 실행하지 않으며 원본 쿠폰 소비1/스타일 변경은 별도 NPC TX와 검증이 소유한다.':family===200?'현재 HP/MP 물약으로 각각50을 회복한다. 원본 NX 회복량과 다르다.':family===204?'현재 장비 강화10%·물리방어1 정책이다. 원본 NX 옵션과 다르다.':'기본 보유·양도·drop/pickup만 구성한다. 특수 원본 효과의 실행 완료를 뜻하지 않는다.'}});
    if(weapon){item.stats.weaponAttack=family===137||family===138?5:10;if(family===137||family===138)item.stats.magicAttack=5;}
    if(category===1&&!weapon)item.stats.physicalDefense=1;
    if(family===204)item.scrollStats={...item.stats,physicalDefense:1};
    if(category===1&&!equipmentSlot)item.missing.push('원본 착용 위치가 없으므로 착용은 구성하지 않는다.');
    items.items.push(item);
  }
  itemCards.push({itemId,sourceReferences:refs,definitionOrigin:existing?'preserved':'Q03-created',
    definitionPath:'rules/items.json',inventoryConnected:true,specialEffectAcceptanceVerified:false,
    note:'정의·가방 처리와 특수 아이템 효과·실제 수용은 구분한다.'});
}
items.items.sort((a,b)=>a.itemId-b.itemId);
items.structuredSource={path:'drops.json',sha256:hash(sourceBytes),reactorSha256:hash(reactorBytes),referencedItems:itemCards.length,
  note:'기존 정의를 보존하며 원본 드롭 참조 ID의 기본 자산 처리를 추가한다. 원본 NX 전체 복원이 아니다.'};
const drops=new Map(combat.drops.mobs.map(row=>[row.mobId,row]));
const mobCards=[];
const signature=row=>['isMesos','itemId','min','max','questId','chance'].map(field=>String(row[field])).join('|');
const completedSubsetRows=[];
for(const [textId,rows]of Object.entries(sourceDrops).sort((a,b)=>Number(a[0])-Number(b[0]))){
  const mobId=Number(textId),previousDrop=drops.get(mobId),existing=originalMobs.has(mobId);
  const dropConflict=Boolean(previousDrop&&JSON.stringify(previousDrop.entries)!==JSON.stringify(rows));
  if(dropConflict){
    // 기존 knownItems filter는 원본 행의 부분집합이다. 별도 자체 정책을 조용히 지우지 않는다.
    const counts=new Map();for(const row of rows)counts.set(signature(row),(counts.get(signature(row))??0)+1);
    for(const row of previousDrop.entries){const key=signature(row),count=counts.get(key)??0;assert(count>0,`기존 자체 drop 정책의 별도 검토가 필요하다: ${mobId}`);counts.set(key,count-1);}
    assert.equal(signature(rows.filter(row=>row.isMesos).at(-1)??{}),signature(previousDrop.entries.filter(row=>row.isMesos).at(-1)??{}),`최종 mesos 정책 변경 ${mobId}`);
    completedSubsetRows.push({mobId,addedRows:rows.length-previousDrop.entries.length});
  }
  drops.set(mobId,{...previousDrop,mobId,entries:structuredClone(rows),source:`drops.json:${mobId}`,selectionStatus:'원본 전체 행이다. 일반 drop과 별도 event reward TX를 구분한다.'});
  if(!existing){
    const mesoMaximum=Math.max(0,...rows.filter(row=>row.isMesos).map(row=>row.max));
    const level=Math.max(1,Math.min(200,Math.ceil(mesoMaximum/5)));
    combat.mobs.push({mobId,name:`구조화 원본 ID ${mobId} 임시 몬스터`,level,maxHp:20*level,exp:5*level,physicalAttack:2*level,physicalDefense:Math.floor(level/4),
      magicDefense:0,avoidability:0,maxMp:0,isBoss:false,magicAttack:0,attackElement:0,elementResistances:[],ailmentSkills:[],status:'inferred',
      evidenceIds:[`drops:${mobId}`],provisional:{walkPixelsPerSecond:35,contactCooldownMilliseconds:1000,respawnMilliseconds:5000},
      missing:['원본 NX 이름·레벨·HP/MP·EXP·공격/방어·boss·속성·스킬·배치·이미지'],
      reconstructionPolicy:{decision:'Q03',level:'clamp(ceil(원본 mesos max/5),1,200)',maxHp:'level*20',exp:'level*5',physicalAttack:'level*2',
        physicalDefense:'floor(level/4)',other:'마법방어/회피/MP0·비보스·속성/상태공격없음·이동35·접촉1000ms·재생성5000ms는 자체 정책이다.'}});
  }
  mobCards.push({mobId,source:{path:'drops.json',sha256:hash(sourceBytes)},sourceDropRows:rows.length,definitionPath:'rules/combat.json',
    definitionOrigin:existing?'preserved':'Q03-created',dropPolicy:dropConflict?'source-completed-known-item-subset':'source-copied',dropConflictResolved:dropConflict,
    previousEntries:dropConflict?previousDrop.entries:undefined,sourceEntries:rows,originalPlacementMissing:true,acceptanceVerified:false});
}
combat.mobs.sort((a,b)=>a.mobId-b.mobId);combat.drops.mobs=[...drops.values()].sort((a,b)=>a.mobId-b.mobId);
combat.structuredSource={path:'drops.json',sha256:hash(sourceBytes),mobs:mobCards.length,note:'Q03 임시 수치·원본 drop 행·기존 event 정책을 개별 카드로 구분한다.'};
for(const [id,value]of originalItems)assert.deepEqual(items.items.find(item=>item.itemId===id),value,`기존 item ${id} 변경`);
for(const [id,value]of originalMobs)assert.deepEqual(combat.mobs.find(mob=>mob.mobId===id),value,`기존 mob ${id} 변경`);
const preview=await read(base,'preview.json'),visuals=await read(base,'visuals/actors.json'),collision=await read(base,'collision/world.json');
const originalActors=structuredClone(preview.actors);
const actorTemplate=preview.actors.find(actor=>actor.contentId==='mob:100100');
const collisionTemplate=collision.actors.find(actor=>actor.contentId==='mob:100100');
assert(actorTemplate&&collisionTemplate,'몬스터 임시 bounds template이 없다.');
for(const mob of combat.mobs){
  const contentId=`mob:${mob.mobId}`;
  if(!preview.actors.some(actor=>actor.contentId===contentId)){
    const actor={...structuredClone(actorTemplate),contentId,name:mob.name,evidenceIds:[`drops:${mob.mobId}`],assetStatus:'temporary',reconstructionStatus:'provisional'};
    preview.actors.push(actor);visuals.actors.push(structuredClone(actor));
    collision.actors.push({...structuredClone(collisionTemplate),contentId});
  }
}
for(const actor of originalActors)assert.deepEqual(preview.actors.find(current=>current.contentId===actor.contentId),actor,`기존 actor 손상 ${actor.contentId}`);
assert.deepEqual(preview.maps,(await read(base,'preview.json')).maps,'기존 P12/일반 맵 손상');
await cp(base,output,{recursive:true});await mkdir(join(output,'evidence'),{recursive:true});
await writeFile(join(output,'rules/items.json'),json(items));await writeFile(join(output,'rules/combat.json'),json(combat));
await writeFile(join(output,'visuals/actors.json'),json(visuals));await writeFile(join(output,'collision/world.json'),json(collision));
const cards={schemaVersion:1,sourceRoot:source,items:itemCards,mobs:mobCards,acceptanceVerified:false};
await writeFile(join(output,'evidence/structured-data-cards.json'),json(cards));
const manifest=await read(output,'manifest.json');
const preservedPackHashes={};
for(const pack of manifest.packs.filter(pack=>!['rules/items.json','rules/combat.json','preview.json','visuals/actors.json','collision/world.json'].includes(pack.path))){
  assert.equal(hash(await readFile(join(output,pack.path))),hash(await readFile(join(base,pack.path))),`기존 pack 손상 ${pack.path}`);
  preservedPackHashes[pack.path]=hash(await readFile(join(output,pack.path)));
}
await writeFile(join(output,'evidence/structured-data-integration.json'),json({schemaVersion:1,base,sourceDropsSha256:hash(sourceBytes),
  completedSubsetRows,preservedPackHashes,existingActorsSha256:hash(json(originalActors)),existingMapsSha256:hash(json(preview.maps)),
  actorTemplatePolicy:'새 mob은 달팽이의 임시 bounds/anchor를 복제한다. 기존 actor와 map을 보존하며 원본 배치를 복원했다고 표시하지 않는다.',
  acceptanceVerified:false,note:'기존 P12/event/149 skill pack·actor·맵 정의를 보존한다. actor/collision pack은 신규 정의 추가로 hash가 변경된다.'}));
for(const pack of manifest.packs.filter(pack=>pack.path!=='preview.json'))pack.sha256=hash(await readFile(join(output,pack.path)));
manifest.contentHash=hash(json(manifest.packs.filter(pack=>pack.path!=='preview.json')));preview.contentHash=manifest.contentHash;
await writeFile(join(output,'preview.json'),json(preview));manifest.packs.find(pack=>pack.path==='preview.json').sha256=hash(await readFile(join(output,'preview.json')));
await writeFile(join(output,'manifest.json'),json(manifest));
console.log(JSON.stringify({status:'PREPARED',output,items:items.items.length,mobs:combat.mobs.length,sourceItems:itemCards.length,sourceMobs:mobCards.length,
  missingItems:itemCards.filter(card=>card.definitionOrigin==='Q03-created').length,missingMobs:mobCards.filter(card=>card.definitionOrigin==='Q03-created').length,
  completedSubsetRows,contentHash:manifest.contentHash,acceptanceVerified:false}));
