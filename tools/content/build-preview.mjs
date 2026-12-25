import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const root = resolve(process.argv[2] ?? 'content');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value,null,2)+'\n';
const coordinateSystem = 'x-right-y-down-anchor-local-rect';
const map = {mapId:100000000,name:'숲 마을 흐름 테스트 맵',bounds:{x:-500,y:-300,width:1400,height:700},
  footholds:[{id:1,x1:-480,y1:300,x2:860,y2:300,previous:0,next:0,oneWay:true},{id:2,x1:-200,y1:250,x2:150,y2:200,previous:0,next:0,oneWay:true},{id:3,x1:350,y1:100,x2:650,y2:100,previous:0,next:0,oneWay:true}],
  portals:[{id:'west',x:-400,y:300,targetMapId:100000001,targetPortal:'east',kind:'normal'}],
  ladders:[{id:'ladder-1',x:450,y1:100,y2:300,kind:'ladder'},{id:'rope-1',x:0,y1:222,y2:300,kind:'rope'}],
  spawns:[{id:'player-start',contentId:'character:test',x:0,y:300,footholdId:1},{id:'npc-1',contentId:'npc:1001000',x:250,y:300,footholdId:1},{id:'mob-1',contentId:'mob:100100',x:600,y:300,footholdId:1}],
  rules:{swim:false,jumpAllowed:true,fieldLimitRaw:null,reconstructionStatus:'provisional'},
  reconstructionStatus:'provisional',evidenceIds:['local-nx-map-contract','inven-henesys-mixed-version']};
const map2={...structuredClone(map),mapId:100000001,name:'물속·포탈 왕복 테스트 맵',rules:{swim:true,jumpAllowed:false,fieldLimitRaw:null,reconstructionStatus:'provisional'},portals:[{id:'east',x:700,y:300,targetMapId:100000000,targetPortal:'west',kind:'normal'}]};
const actor=(contentId,category,name,width,height,collisionWidth,collisionHeight,layer)=>({contentId,category,name,
  visualBounds:{x:-width/2,y:-height,width,height},collisionBounds:{x:-collisionWidth/2,y:-collisionHeight,width:collisionWidth,height:collisionHeight},hitbox:{x:-collisionWidth/2,y:-collisionHeight,width:collisionWidth,height:collisionHeight},
  anchor:{x:width/2,y:height},attachmentPoints:{feet:{x:0,y:0},head:{x:0,y:-height+8},body:{x:0,y:Math.round(-height/2)},waist:{x:0,y:Math.round(-height/3)},hand:{x:width/2-4,y:Math.round(-height/2)},back:{x:0,y:Math.round(-height/2)}},layer,
  animationActions:['idle','walk','jump','attack','hit','dead'],assetStatus:'temporary',reconstructionStatus:'provisional',evidenceIds:['inven-henesys-mixed-version']});
const combatBytes=await readFile(resolve(root,'rules/combat.json'));
const combat=JSON.parse(combatBytes);
const npcBytes=await readFile(resolve(root,'rules/npcs.json'));
const npcPack=JSON.parse(npcBytes);
const npcRepresentatives=[
  [1001000,'상점 주인'],[1002005,'창고지기'],[1022004,'제작 장인'],[2000,'초보 길잡이'],
  [1012103,'미용사'],[1012104,'랜덤 미용사'],[1032000,'택시 기사'],[1002004,'VIP 택시 기사']
];
const jobRepresentatives=[[1022000,'전사 전직 교관'],[1032001,'마법사 전직 교관'],[1012100,'궁수 전직 교관'],[1052001,'도적 전직 교관']];
for(const [npcId] of [...npcRepresentatives,...jobRepresentatives])if(!npcPack.scripts.some(script=>script.npcId===npcId&&script.kind!=='unported'))throw new Error(`대표 NPC 정의가 없다: ${npcId}`);
// 좌표와 외형은 조작용 임시 지형이다. 긴 대화는 몹과 y가 분리된
// 접근 가능한 발판에서 진행하며 원본 배치 복원으로 표시하지 않는다.
const npcSpawns=npcRepresentatives.map(([npcId],index)=>({id:`npc-${npcId}`,contentId:`npc:${npcId}`,x:360+index*40,y:100,footholdId:3}));
npcSpawns.push(...jobRepresentatives.map(([npcId],index)=>({id:`npc-${npcId}`,contentId:`npc:${npcId}`,x:400+index*50,y:100,footholdId:3})));
map.spawns=[map.spawns[0],...npcSpawns,map.spawns.find(spawn=>spawn.contentId==='mob:100100')];
map2.spawns=structuredClone(map.spawns);
const actors=[actor('character:test','character','테스트 캐릭터',32,58,22,46,20),
  ...[...npcRepresentatives,...jobRepresentatives].map(([npcId,name])=>({...actor(`npc:${npcId}`,'npc',name,32,58,22,46,20),evidenceIds:[`npc:${npcId}`]})),
  actor('mob:100100','monster',combat.mobs.find(mob=>mob.mobId===100100).name,38,32,30,26,20),
  {...actor('ability:summon','summon','임시 소환수',40,48,24,36,21),evidenceIds:['ability:2311006']},
  {...actor('ability:mist','mist','임시 미스트',120,80,120,80,10),evidenceIds:['ability:2111003']}];
const taxiNames=new Map([[104000000,'리스항구'],[102000000,'페리온'],[100000000,'헤네시스'],[103000000,'커닝시티'],[105070001,'개미굴 광장']]);
const taxiDestinations=[...new Set([...npcPack.taxi.destinations,npcPack.taxi.vipDestination])];
const taxiMaps=taxiDestinations.filter(id=>id!==map.mapId).map(mapId=>({...structuredClone(map),mapId,
  name:`${taxiNames.get(mapId)??mapId} 택시 목적지 테스트 맵`,
  spawns:[{id:'player-start',contentId:'character:test',x:0,y:300,footholdId:1},...structuredClone(npcSpawns)],
  portals:[{id:'return',x:-400,y:300,targetMapId:map.mapId,targetPortal:'west',kind:'normal'}],
  evidenceIds:['local-nx-map-contract',`npc:${npcPack.taxi.npcId}`,`npc:${npcPack.taxi.vipNpcId}`]}));
const rules={schemaVersion:1,contentVersion:'sirupsaga-test-1',coordinateSystem,unitsPerPixel:1,maps:[map,map2,...taxiMaps]};
let eventBytes, eventMapBytes;
try { eventBytes=await readFile(resolve(root,'rules/events.json')); }
catch(error) { if(error.code!=='ENOENT')throw error; }
if(eventBytes){
  eventMapBytes=await readFile(resolve(root,'rules/event-maps.json'));
  const events=JSON.parse(eventBytes),eventMaps=JSON.parse(eventMapBytes);
  if(events.ruleVersion!==eventMaps.ruleVersion)throw new Error('이벤트 규칙/지형 version이 다르다.');
  for(const definition of eventMaps.maps){
    const existing=rules.maps.find(map=>map.mapId===definition.mapId);
    if(existing){for(const spawn of definition.spawns.filter(spawn=>spawn.contentId.startsWith('npc:')))
      if(!existing.spawns.some(current=>current.contentId===spawn.contentId))existing.spawns.push(spawn);}
    else rules.maps.push(definition);
  }
  for(const actor of eventMaps.actors)if(!actors.some(current=>current.contentId===actor.contentId))actors.push(actor);
}
const collision={schemaVersion:1,contentVersion:rules.contentVersion,actors:actors.map(({contentId,collisionBounds,hitbox})=>({contentId,collisionBounds,hitbox})),maps:rules.maps.map(({mapId,bounds,footholds,ladders})=>({mapId,bounds,footholds,ladders}))};
const visuals={schemaVersion:1,contentVersion:rules.contentVersion,actors,assetStatus:'temporary',generation:'코드 기반 단색 도형이다. 정식 이미지는 P17에서 제작한다.'};
const packs=[];
for(const [path,value] of [['rules/maps.json',rules],['collision/world.json',collision],['visuals/actors.json',visuals]]){
  await mkdir(resolve(root,path.slice(0,path.lastIndexOf('/'))),{recursive:true});
  const bytes=json(value);await writeFile(resolve(root,path),bytes);packs.push({path,sha256:hash(bytes)});
}
packs.push({path:'rules/combat.json',sha256:hash(combatBytes)});
packs.push({path:'rules/items.json',sha256:hash(await readFile(resolve(root,'rules/items.json')))});
packs.push({path:'rules/npcs.json',sha256:hash(npcBytes)});
packs.push({path:'rules/abilities.json',sha256:hash(await readFile(resolve(root,'rules/abilities.json')))});
if(eventBytes){packs.push({path:'rules/events.json',sha256:hash(eventBytes)});packs.push({path:'rules/event-maps.json',sha256:hash(eventMapBytes)});}
const contentHash=hash(json(packs));
const missing=[{contentId:'all-original-data',category:'source-data',properties:['원본 Data.nx/Data.wz','전체 지형 좌표','모든 몹/스킬/아이템 수치','원본 이미지/사운드'],reason:'사용자가 제공한 원본에 없다. 테스트 pack은 원본 복원 완료가 아니다.'},{contentId:'test-pack-dimensions',category:'geometry',properties:['GMS v28 정확한 크기','맵 좌표','정확한 애니메이션 시간'],reason:'테스트 조작용 임시 정수다. 웹 자료는 형태 비교만 지원한다.'}];
const preview={schemaVersion:1,contentVersion:rules.contentVersion,contentHash,coordinateSystem,unitsPerPixel:1,maps:rules.maps,actors,missing};
await writeFile(resolve(root,'preview.json'),json(preview));
packs.push({path:'preview.json',sha256:hash(json(preview))});
await writeFile(resolve(root,'manifest.json'),json({schemaVersion:1,contentVersion:rules.contentVersion,contentHash,packs,assetStatus:'temporary',reconstructionStatus:'provisional',missing}));
console.log(JSON.stringify({contentHash,maps:rules.maps.length,actors:actors.length,packs:packs.length}));
