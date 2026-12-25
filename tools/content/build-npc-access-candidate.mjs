import {readFile,writeFile,cp,mkdir,access} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {createHash} from 'node:crypto';

const input=resolve(process.argv[2]??'.runtime/p16-npc-reference-items-candidate-v27');
const output=resolve(process.argv[3]??'.runtime/p16-npc-access-candidate-v28');
const child=relative(resolve('.runtime'),output);
if(!child||child.startsWith('..')||isAbsolute(child)||input===output)throw new Error('새 .runtime 후보만 출력한다.');
try{await access(output);throw new Error('기존 후보를 덮어쓰지 않는다.');}catch(error){if(error.code!=='ENOENT')throw error;}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),encode=value=>JSON.stringify(value,null,2)+'\n';
const read=async(root,path)=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const manifest=await read(input,'manifest.json');
for(const pack of manifest.packs)if(sha(await readFile(resolve(input,pack.path)))!==pack.sha256)throw new Error('입력 pack SHA 불일치: '+pack.path);
const npc=await read(input,'rules/npcs.json'),maps=await read(input,'rules/maps.json'),visuals=await read(input,'visuals/actors.json'),combat=await read(input,'rules/combat.json');
const compilation=await read(input,'npc-dialogue-compilation.json').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
const baseMaps=structuredClone(maps.maps),baseActors=structuredClone(visuals.actors);
const baseCombatMobs=structuredClone(combat.mobs),baseDrops=structuredClone(combat.drops.mobs);
const base=maps.maps.find(map=>map.mapId===100000000),actorTemplate=visuals.actors.find(actor=>actor.category==='npc');
if(!base||!actorTemplate)throw new Error('Q03 허브의 기준 지도와 임시 NPC actor가 필요하다.');
const ingress=[],mapCards=[],npcCards=[],trainingCombatCards=[],eventCombatCards=[];
function authoredMap(mapId,name,y=300,x=0){
  if(maps.maps.some(map=>map.mapId===mapId))throw new Error('신규 Q03 지도 ID 충돌: '+mapId);
  const left=Math.min(-1400,x-300),right=Math.max(1400,x+300),top=Math.min(-300,y-300),bottom=Math.max(600,y+300);
  const map={mapId,name,bounds:{x:left,y:top,width:right-left,height:bottom-top},
    footholds:[{id:1,x1:left+20,y1:y,x2:right-20,y2:y,previous:0,next:0,oneWay:true}],ladders:[],
    portals:[{id:'0',x:left+80,y,targetMapId:100000000,targetPortal:'npc-access',kind:'normal'}],
    spawns:[{id:'player-start',contentId:'character:test',x:Math.max(left+40,Math.min(right-40,x-80)),y,footholdId:1}],
    rules:{swim:false,jumpAllowed:true,fieldLimitRaw:null,reconstructionStatus:'provisional'},
    reconstructionStatus:'provisional',evidenceIds:['Q03:npc-access']};
  maps.maps.push(map);mapCards.push({mapId,policy:'Q03 임시 지형·좌표·포탈·배치다. 원본 NX 지도 복원이 아니다.',acceptanceVerified:false});return map;
}
for(const mapId of [910540000,221020000,221022100,221023200,230030200,251000100]){
  let map=maps.maps.find(value=>value.mapId===mapId);
  if(!map)map=authoredMap(mapId,`원본 NPC 목적지 ${mapId} / Q03 임시 지도`);
  if(mapId===221023200)for(let portal=1;portal<=4;portal++)if(!map.portals.some(value=>value.id===String(portal)))
    map.portals.push({id:String(portal),x:portal*30,y:300,targetMapId:mapId,targetPortal:'0',kind:'normal'});
}
// 실행하는 warp만 지형을 보완한다. 원본 이벤트가 없는 partial 분기의 목적지는 실행 가능으로 승격하지 않는다.
const trainingCourses=[
  {chambers:[108000300,108000301,108000302],returnMap:102020300},
  {chambers:[108000200,108000201,108000202],returnMap:101020000},
  {chambers:[108000100,108000101,108000102],returnMap:106010000},
  {chambers:[108000400,108000401,108000402],returnMap:102040000}
];
function ensureDestination(mapId,portalId=null){
  let map=maps.maps.find(value=>value.mapId===mapId);
  if(!map)map=authoredMap(mapId,`원본 NPC 목적지 ${mapId} / Q03 임시 지도`);
  if(portalId!==null&&!map.portals.some(value=>value.id===String(portalId))){
    const floor=map.footholds[0];if(!floor)throw new Error('NPC 목적지의 foothold가 없다: '+mapId);
    const x=Math.round((floor.x1+floor.x2)/2);
    if(!map.portals.length)throw new Error('NPC 목적지의 기존 귀환 포탈이 없다: '+mapId);
    map.portals.push({id:String(portalId),x,y:floor.y1,targetMapId:mapId,targetPortal:map.portals[0].id,kind:'normal'});
    mapCards.push({mapId,portalId:String(portalId),policy:'원본 portal 인수 ID를 보존하고 좌표는 Q03 접근 가능한 발판으로 작성했다.',acceptanceVerified:false});
  }
}
for(const definition of npc.scripts.filter(value=>value.npcId>0&&value.kind!=='unported')){
  for(const node of definition.dialogue?.nodes??[])if(node.kind==='warp')ensureDestination(node.mapId,node.portalName??node.warpPortalId??null);
  for(const mapId of definition.taxi?.destinations??[])ensureDestination(mapId);
  if(definition.kind==='training'&&definition.npcId>=1072000&&definition.npcId<=1072007){
    const course=trainingCourses[(definition.npcId-1072000)%4];
    for(const mapId of [...course.chambers,course.returnMap])ensureDestination(mapId);
  }
  if(definition.npcId===1052007&&['training-partial','training-timed'].includes(definition.kind)){
    ensureDestination(103020100,2);
    for(const mapId of [910360000,910360100,910360200])ensureDestination(mapId);
  }
}
const timedTrain=compilation?.results.find(result=>result.npcId===1052007)?.trainingEvidence?.branches.find(branch=>branch.choice===2&&branch.status==='q03-durable-timed-warp');
if(timedTrain){
  for(const mapId of [timedTrain.mapId,timedTrain.exitMapId]){
    if(!maps.maps.some(map=>map.mapId===mapId)){
      const map=authoredMap(mapId,`Q03 뒷골목 광장 ${mapId===timedTrain.mapId?'10초 열차':'도착'} 지도`);
      map.portals[0].x=0;map.portals[0].y=300;map.spawns[0].x=0;map.spawns[0].y=300;
      if(mapId===timedTrain.mapId){map.portals[0].targetMapId=mapId;map.portals[0].targetPortal='0';}
    }
  }
  mapCards.push({mapId:timedTrain.mapId,arrivalMap:timedTrain.exitMapId,deadlineMilliseconds:10000,
    policy:'Q03 SQL 기한 자동 이동이다. 신규 열차 지도 포탈0은 같은 지도로만 이어져 수동 외부 출구를 만들지 않는다. 원래 operation 재생으로 기한을 연장하지 않는다.',acceptanceVerified:false});
}
if(npc.scripts.some(value=>value.kind==='training')){
  const item=await read(input,'rules/items.json');
  if(!item.items.some(value=>value.itemId===4031013))throw new Error('Dark Marble 정의가 없다.');
  const mobTemplate=combat.mobs.find(value=>value.mobId===100100),visualTemplate=visuals.actors.find(value=>value.contentId==='mob:100100');
  if(!mobTemplate||!visualTemplate)throw new Error('훈련 몬스터의 검토된 Q03 템플릿이 없다.');
  trainingCourses.forEach((course,index)=>{
    if(!npc.scripts.some(value=>value.npcId===1072000+index&&value.kind==='training'))return;
    const mobId=9901070+index,contentId=`mob:${mobId}`;
    if(combat.mobs.some(value=>value.mobId===mobId)||combat.drops.mobs.some(value=>value.mobId===mobId)||visuals.actors.some(value=>value.contentId===contentId))
      throw new Error('Q03 전직 몬스터 ID 충돌: '+mobId);
    combat.mobs.push({...structuredClone(mobTemplate),mobId,name:`Q03 전직 훈련 몬스터 ${index+1}`,level:30,maxHp:60,exp:0,
      physicalAttack:1,physicalDefense:0,magicDefense:0,avoidability:0,maxMp:0,magicAttack:0,isBoss:false,
      status:'inferred',evidenceIds:['Q03:npc-training-combat'],missing:['원본 NX 전직 시험 몬스터 ID·수치·형상·배치'],
      provisional:{walkPixelsPerSecond:15,contactCooldownMilliseconds:1000,respawnMilliseconds:2000},
      note:'Q03 HP60·접촉공격1·물리/마법방어0·회피0·EXP0이다. Dark Marble만1개 확정 지급한다. 원본 몬스터 복원이 아니다.'});
    combat.drops.mobs.push({mobId,entries:[{isMesos:false,itemId:4031013,min:1,max:1,questId:0,chance:combat.drops.chanceDenominator}],
      source:'Q03:npc-training-combat',selectionStatus:'Q03 별도 훈련 드롭이다. 원본528개 mob의 drops.json 행 집계에 포함하지 않는다.'});
    visuals.actors.push({...structuredClone(visualTemplate),contentId,name:`Q03 전직 훈련 몬스터 ${index+1}`,evidenceIds:['Q03:npc-training-combat']});
    const spawns=[];
    for(const mapId of course.chambers){
      const map=maps.maps.find(value=>value.mapId===mapId),floor=map.footholds[0];
      for(let slot=0;slot<3;slot++){
        const x=Math.round(floor.x1+(floor.x2-floor.x1)*(slot+1)/4),id=`q03-training-${index}-${slot}`;
        map.spawns.push({id,contentId,x,y:floor.y1,footholdId:floor.id});spawns.push({mapId,id,x,y:floor.y1});
      }
    }
    trainingCombatCards.push({mobId,sourceEvidence:[1072000+index,1072004+index].map(npcId=>{
      const definition=npc.scripts.find(value=>value.npcId===npcId);return {npcId,path:definition.sourcePath,sha256:definition.sourceSha256};}),
      authoredPolicy:{decision:'Q03',hp:60,physicalAttack:1,physicalDefense:0,magicDefense:0,exp:0,drop:{itemId:4031013,quantity:1,chancePercent:100},respawnMilliseconds:2000},
      sourceContract:'입장/완료 편지·Dark Marble30 조건은 원본/안전교정 카드에 있다. 몬스터 ID·숫자·배치와 확정 drop은 자체 제작이다.',spawns,acceptanceVerified:false});
  });
}
if(npc.scripts.some(value=>value.npcId===1061014&&value.kind==='event')){
  ensureDestination(105100100);ensureDestination(105100300);
  const battle=maps.maps.find(value=>value.mapId===105100300);
  if(baseMaps.some(value=>value.mapId===battle.mapId)&&battle.portals.length)throw new Error('기존 Balrog 지도에 외부 포탈이 있어 event-only 이동 계약을 확인해야 한다.');
  if(!baseMaps.some(value=>value.mapId===battle.mapId))battle.portals=[];
  const mobId=9901060,contentId=`mob:${mobId}`,template=combat.mobs.find(value=>value.mobId===100100),actor=visuals.actors.find(value=>value.contentId==='mob:100100');
  if(combat.mobs.some(value=>value.mobId===mobId)||visuals.actors.some(value=>value.contentId===contentId))throw new Error('Q03 Balrog 몬스터 ID 충돌');
  combat.mobs.push({...structuredClone(template),mobId,name:'Q03 그림자 마왕 훈련 보스',level:65,maxHp:50000,exp:0,
    physicalAttack:100,physicalDefense:0,magicDefense:0,avoidability:0,maxMp:0,magicAttack:0,isBoss:true,
    status:'inferred',evidenceIds:['Q03:npc-balrog'],missing:['원본 BossBalrog_EASY manager·몬스터 ID·NX 수치·형상·배치'],
    provisional:{walkPixelsPerSecond:15,contactCooldownMilliseconds:1000,respawnMilliseconds:5000},
    note:'Q03 HP50000·접촉100·방어0·EXP0·드롭없음이다. Event0 소유 dynamic spawn만 사용하며 일반 static spawn은 없다.'});
  combat.drops.mobs.push({mobId,entries:[],source:'Q03:npc-balrog',selectionStatus:'Q03 자체 보스이며 원본528drop 집계와 구분한다.'});
  visuals.actors.push({...structuredClone(actor),contentId,name:'Q03 그림자 마왕 훈련 보스',isBoss:true,evidenceIds:['Q03:npc-balrog']});
  ingress.push({id:'npc-balrog-entry',x:0,y:300,targetMapId:105100100,targetPortal:'0',kind:'normal'});
  const definition=npc.scripts.find(value=>value.npcId===1061014);
  eventCombatCards.push({mobId,entryMap:105100100,battleMap:105100300,dynamicSpawn:{x:300,y:300},exit:{x:0,y:300},
    source:{path:definition.sourcePath,sha256:definition.sourceSha256},policy:'Q03 manager 보완·몬스터/지형 자체 작성이다. 파티/원래ID/예약은 기존 event TX를 재사용한다. static spawn0·EXP0·drop0이다.',acceptanceVerified:false});
}
function predicates(node){if(!node)return [];return [node,...(node.children??[]).flatMap(predicates)];}
function requirements(definition){
  const values=(definition.dialogue?.nodes??[]).flatMap(node=>predicates(node.predicate));
  const requiredMaps=values.filter(value=>value.kind==='map-id'&&value.comparison==='equal'&&value.value>0).map(value=>value.value);
  for(const node of definition.dialogue?.nodes??[])if(node.exchange?.primaryTicketMapId)requiredMaps.push(node.exchange.primaryTicketMapId);
  if(definition.kind==='training'&&definition.npcId>=1072004&&definition.npcId<=1072007)
    requiredMaps.push(...trainingCourses[definition.npcId-1072004].chambers);
  return {maps:[...new Set(requiredMaps)],positions:values.filter(value=>value.kind==='position-x'||value.kind==='position-y')};
}
function location(requirement){
  let x=0,y=300;
  for(const condition of requirement.positions){
    const value=condition.value+(condition.comparison==='less'||condition.comparison==='less-equal'?-20:condition.comparison==='equal'?0:20);
    if(condition.kind==='position-x')x=value;else y=value;
  }
  return {x,y};
}
function npcPlacement(map,contentId){
  const existing=map.spawns.find(spawn=>spawn.contentId===contentId);if(existing)return existing;
  for(const floor of map.footholds){
    const left=Math.min(floor.x1,floor.x2),right=Math.max(floor.x1,floor.x2);
    for(let x=left+80;x<=right-80;x+=160){
      const y=Math.round(floor.y1+(floor.y2-floor.y1)*(x-floor.x1)/(floor.x2-floor.x1||1));
      if(!map.spawns.some(spawn=>spawn.contentId.startsWith('npc:')&&Math.abs(spawn.x-x)<120&&Math.abs(spawn.y-y)<80))
        return {x,y,footholdId:floor.id};
    }
  }
  throw new Error('겹치지 않는 NPC 발판 배치 공간이 없다: '+map.mapId+'/'+contentId);
}
const executable=npc.scripts.filter(definition=>definition.npcId>0&&definition.kind!=='unported');
const partial=executable.filter(definition=>definition.kind==='repair-missing');
const trainingPartial=executable.filter(definition=>['training-partial','training-timed'].includes(definition.kind));
const sourcePartialIds=new Set(compilation?.results.filter(result=>result.status==='source-partial-original-api-missing').map(result=>result.npcId)??
  [...partial,...trainingPartial].map(definition=>definition.npcId));
const sourcePartial=executable.filter(definition=>sourcePartialIds.has(definition.npcId));
const bridgeMaps=new Map([[9020002,103000890],[9103003,922011100],...(npc.scripts.some(value=>value.npcId===1061014&&value.kind==='event')?[[1061014,105100100]]:[])]);
const groups=new Map();
for(const definition of executable){
  const requirement=requirements(definition);
  const id=`npc:${definition.npcId}`;
  if(!visuals.actors.some(actor=>actor.contentId===id))visuals.actors.push({...structuredClone(actorTemplate),contentId:id,
    name:`NPC ${definition.npcId} / Q03 임시 표시`,evidenceIds:[id,'Q03:npc-access'],assetStatus:'temporary',reconstructionStatus:'provisional'});
  if(bridgeMaps.has(definition.npcId)){
    const mapId=bridgeMaps.get(definition.npcId),map=maps.maps.find(value=>value.mapId===mapId);
    if(!map||!map.footholds.length)throw new Error('이벤트 bridge 목적지 정의가 없다: '+mapId);
    const placement=npcPlacement(map,id);
    if(!map.spawns.some(spawn=>spawn.contentId===id))map.spawns.push({id:`npc-event-bridge-${definition.npcId}`,contentId:id,...placement});
    npcCards.push({npcId:definition.npcId,source:{path:definition.sourcePath,sha256:definition.sourceSha256},kind:definition.kind,
      requiredMaps:[mapId],positionConditions:[],placements:[{mapId,x:placement.x,y:placement.y,policy:'Q03 이벤트 bridge 전용 배치이며 generic 허브에 추가하지 않는다.'}],
      sourcePlacement:'missing-NX',acceptanceVerified:false});continue;
  }
  const group=requirement.positions.length?`position-${definition.npcId}`:definition.kind;
  if(!groups.has(group))groups.set(group,[]);groups.get(group).push({definition,requirement});
}
let hubIndex=0;
for(const [group,entries]of [...groups].sort((a,b)=>a[0].localeCompare(b[0])))
for(let page=0;page<entries.length;page+=12){
  const members=entries.slice(page,page+12).sort((a,b)=>a.definition.npcId-b.definition.npcId);
  const special=location(members[0].requirement),floor=group.startsWith('position-')?special.y:
    members.some(value=>value.definition.npcId===1012007)?-1600:300;
  const map=authoredMap(910980000+hubIndex++,`Q03 NPC 허브 / ${group} / ${Math.floor(page/12)+1}`,floor,special.x);
  const entranceId=`npc-hub-${map.mapId}`;ingress.push({id:entranceId,x:0,y:300,targetMapId:map.mapId,targetPortal:'0',kind:'normal'});
  members.forEach(({definition,requirement},index)=>{
    const x=group.startsWith('position-')?special.x:-1100+index*200;
    map.spawns.push({id:`npc-${definition.npcId}`,contentId:`npc:${definition.npcId}`,x,y:floor,footholdId:1});
    const placements=[{mapId:map.mapId,x,y:floor,policy:'Q03 그룹 허브·임시 표시다.'}];
    for(const mapId of requirement.maps){
      let target=maps.maps.find(value=>value.mapId===mapId);
      if(!target)target=authoredMap(mapId,`원본 NPC 조건 지도 ${mapId} / Q03 임시 지도`);
      const id=`npc:${definition.npcId}`,placement=npcPlacement(target,id);
      if(!target.spawns.some(spawn=>spawn.contentId===id))target.spawns.push({id:`npc-access-${definition.npcId}`,contentId:id,...placement});
      placements.push({mapId,x:placement.x,y:placement.y,policy:'원본 map 조건을 충족시키는 Q03 추가 배치다. 기존 NPC와 분리하며 NX 좌표 복원이 아니다.'});
    }
    npcCards.push({npcId:definition.npcId,source:{path:definition.sourcePath,sha256:definition.sourceSha256},
      kind:definition.kind,requiredMaps:requirement.maps,positionConditions:requirement.positions,placements,
      sourcePlacement:'missing-NX',policy:'기존 배치를 보존하고 실행가능 NPC의 접근 허브를 별도로 추가했다.',acceptanceVerified:false});
  });
}
const directory=authoredMap(910979999,'Q03 NPC 허브 안내 / 포탈별 카테고리');
const directoryWidth=Math.max(2800,ingress.length*160+600);
directory.bounds.x=-Math.floor(directoryWidth/2);directory.bounds.width=directoryWidth;
directory.footholds[0].x1=directory.bounds.x+20;directory.footholds[0].x2=directory.bounds.x+directoryWidth-20;
directory.portals[0].x=directory.bounds.x+80;
directory.spawns[0].x=directory.bounds.x+240;
ingress.forEach((portal,index)=>directory.portals.push({...portal,x:directory.bounds.x+240+index*160}));
if(base.portals.some(portal=>portal.id==='npc-access'))throw new Error('기존 NPC 안내 포탈을 덮어쓰지 않는다. 최종 후보의 접근성 생성은 한 번만 적용한다.');
base.portals.push({id:'npc-access',x:80,y:300,targetMapId:directory.mapId,targetPortal:'0',kind:'normal'});
// 가까운 포탈 UI로 각각 선택 가능하게160픽셀 이상 분리한다. 기본 지도에는 안내 포탈 하나만 추가한다.
for(const definition of npc.scripts.filter(value=>value.npcId<=0||value.kind==='unported'))npcCards.push({npcId:definition.npcId,
  source:{path:definition.sourcePath,sha256:definition.sourceSha256},kind:definition.kind,placements:[],
  reason:definition.npcId<=0?'원본0번은 utility 정체와 현재 양수 OpenNpc 계약이 미확정이다.':'원본 handler 이전 미완료이므로 실행가능 NPC로 배치하지 않는다.',acceptanceVerified:false});
for(const definition of executable){
  const id=`npc:${definition.npcId}`;
  if(!visuals.actors.some(value=>value.contentId===id)||!maps.maps.some(map=>map.spawns.some(spawn=>spawn.contentId===id)))throw new Error('NPC 정의/actor/spawn 참조 누락: '+id);
}
for(const map of maps.maps)for(const portal of map.portals){
  const target=maps.maps.find(value=>value.mapId===portal.targetMapId);
  if(!target?.portals.some(value=>value.id===portal.targetPortal))throw new Error('목적 포탈 참조 누락: '+map.mapId+'/'+portal.id);
}
for(const before of baseMaps){
  const after=maps.maps.find(map=>map.mapId===before.mapId);
  if(JSON.stringify(before.footholds)!==JSON.stringify(after.footholds)||JSON.stringify(before.bounds)!==JSON.stringify(after.bounds)||
    before.spawns.some(spawn=>!after.spawns.some(value=>JSON.stringify(value)===JSON.stringify(spawn)))||
    before.portals.some(portal=>!after.portals.some(value=>JSON.stringify(value)===JSON.stringify(portal))))throw new Error('기존 지형/배치/포탈 변경: '+before.mapId);
}
for(const before of baseActors)if(!visuals.actors.some(actor=>JSON.stringify(actor)===JSON.stringify(before)))throw new Error('기존 actor 정의 변경: '+before.contentId);
for(const before of baseCombatMobs)if(!combat.mobs.some(mob=>JSON.stringify(mob)===JSON.stringify(before)))throw new Error('기존 combat 정의 변경: '+before.mobId);
for(const before of baseDrops)if(!combat.drops.mobs.some(drop=>JSON.stringify(drop)===JSON.stringify(before)))throw new Error('기존 drop 행 변경: '+before.mobId);
const collision={schemaVersion:1,contentVersion:maps.contentVersion,actors:visuals.actors.map(({contentId,collisionBounds,hitbox})=>({contentId,collisionBounds,hitbox})),
  maps:maps.maps.map(({mapId,bounds,footholds,ladders})=>({mapId,bounds,footholds,ladders}))};
await mkdir(dirname(output),{recursive:true});await cp(input,output,{recursive:true,force:false,errorOnExist:true});
for(const[path,value]of [['rules/maps.json',maps],['rules/combat.json',combat],['visuals/actors.json',visuals],['collision/world.json',collision]])await writeFile(resolve(output,path),encode(value));
const evidencePath='evidence/npc-access.json';await writeFile(resolve(output,evidencePath),encode({schemaVersion:1,npcCards,mapCards,trainingCombatCards,eventCombatCards,
  counts:{dialogueEntryNpcs:executable.length,partialRepairNpcs:partial.length,
    partialTrainingNpcs:trainingPartial.length,sourcePartialNpcs:sourcePartial.length,sourcePartialNpcIds:[...sourcePartialIds],
    positiveNonPartialDefinitions:executable.length-sourcePartial.length,zeroUtilityNpcs:npc.scripts.filter(definition=>definition.npcId===0).length,
    hubs:hubIndex,maps:maps.maps.length,actors:visuals.actors.length,npcSpawns:maps.maps.reduce((total,map)=>total+map.spawns.filter(spawn=>spawn.contentId.startsWith('npc:')).length,0)},
  countPolicy:'dialogueEntryNpcs에는 수리·훈련·원본 Text 누락 등 compilation 카드의 부분 구현을 포함한다. positiveNonPartialDefinitions는 실제 수용 완료 수가 아니다. 0번 유틸리티는 양수 OpenNpc 계약 밖이며 배치하지 않는다.',
  maxHubNpcCount:12,preservedInputHash:manifest.contentHash,scope:'Q03 접근성 구현·정적 참조 검사이며 실제플레이/E2E는 AI 검증 못함이다.',acceptanceVerified:false}));
if(!manifest.packs.some(pack=>pack.path===evidencePath))manifest.packs.push({path:evidencePath,sha256:''});
for(const pack of manifest.packs.filter(pack=>pack.path!=='preview.json'))pack.sha256=sha(await readFile(resolve(output,pack.path)));
manifest.contentHash=sha(encode(manifest.packs.filter(pack=>pack.path!=='preview.json')));
const preview=await read(input,'preview.json');preview.contentHash=manifest.contentHash;preview.maps=maps.maps;preview.actors=visuals.actors;
await writeFile(resolve(output,'preview.json'),encode(preview));manifest.packs.find(pack=>pack.path==='preview.json').sha256=sha(encode(preview));
await writeFile(resolve(output,'manifest.json'),encode(manifest));
console.log(JSON.stringify({status:'STATIC_ACCESS_PREPARED',output,dialogueEntryNpcs:executable.length,partialRepairNpcs:partial.length,
  partialTrainingNpcs:trainingPartial.length,sourcePartialNpcs:sourcePartial.length,positiveNonPartialDefinitions:executable.length-sourcePartial.length,
  zeroUtilityNpcs:npc.scripts.filter(definition=>definition.npcId===0).length,hubs:hubIndex,maps:maps.maps.length,
  actors:visuals.actors.length,contentHash:manifest.contentHash,acceptanceVerified:false}));
