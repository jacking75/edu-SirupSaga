import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { findOriginalName } from './display-names.mjs';
import { englishWords } from './npc-dialogue-ko.mjs';
import { DISPLAY_KEYS } from './npc-display-keys.mjs';
const root=resolve(process.argv[2]??'content');
// 원본 Valhalla 트리는 저장소에 없다. 있으면 원본과 대조하고, 없으면 저장소 내부 정합성만 검사해 결과에 그 사실을 남긴다.
const source=resolve(process.argv[3]??process.env.VALHALLA_ROOT??'C:/WorkingDev/Valhalla-master');
const sourceAvailable=existsSync(source);
if(process.argv[3]&&!sourceAvailable)throw new Error(`지정한 원본 폴더가 없다: ${source}`);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=async path=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const manifest=await read('manifest.json');
for(const pack of manifest.packs)assert.equal(hash(await readFile(resolve(root,pack.path))),pack.sha256,`pack hash ${pack.path}`);
assert.equal(hash(JSON.stringify(manifest.packs.filter(pack=>pack.path!=='preview.json'),null,2)+'\n'),manifest.contentHash);
const preview=await read('preview.json');
assert(manifest.packs.some(pack=>pack.path==='rules/combat.json'),'전투 rule pack hash가 누락되었다.');
const combat=await read('rules/combat.json');
assert(manifest.packs.some(pack=>pack.path==='rules/items.json'),'아이템 rule pack hash가 누락되었다.');
const items=await read('rules/items.json');
assert(manifest.packs.some(pack=>pack.path==='rules/npcs.json'),'NPC rule pack hash가 누락되었다.');
const npcs=await read('rules/npcs.json');
assert(manifest.packs.some(pack=>pack.path==='rules/abilities.json'),'능력 rule pack의 hash가 누락되었다.');
const abilities=await read('rules/abilities.json'), skillCards=await read('evidence/skill-cards.json');
assert.equal(abilities.schemaVersion,1);
// 실습 스킬(origin 'exercise')은 .runtime 아래 콘텐츠 후보에서만 받는다. 운영 content에 섞이면 원본 카드 수 검사가 실패한다.
const underRuntime=relative(resolve('.runtime'),root),candidate=Boolean(underRuntime)&&!underRuntime.startsWith('..')&&!isAbsolute(underRuntime);
const originalSkills=abilities.skills.filter(skill=>skill.origin!=='Q03-self-authored-supplemental'&&!(candidate&&skill.origin==='exercise'));
const supplementalSkills=abilities.skills.filter(skill=>skill.origin==='Q03-self-authored-supplemental');
assert.equal(originalSkills.length,skillCards.cards.length);
assert.deepEqual(new Set(originalSkills.map(skill=>skill.skillId)),new Set(skillCards.cards.map(card=>card.skillId)));
assert.deepEqual(supplementalSkills.map(skill=>skill.skillId),[2101002,2201002,2301001]);
assert.equal(new Set(abilities.skills.map(skill=>skill.skillId)).size,abilities.skills.length);
for(const [id,effect,contract] of [[2311002,12,'mystic-door'],[2311004,11,'party-resurrection'],[2311005,10,'doom-transformation'],
  [5001000,4,'gm-self-haste'],[5001001,1,'gm-roar'],[5001002,9,'gm-teleport'],[5101000,6,'gm-heal-dispel'],
  [5101001,4,'gm-map-haste'],[5101002,4,'gm-map-holy-symbol'],[5101003,4,'gm-map-bless'],[5101004,4,'gm-hide'],[5101005,11,'gm-map-resurrection']]){
  const skill=abilities.skills.find(skill=>skill.skillId===id);assert(skill,`후기 스킬 ${id}`);assert.equal(skill.effect,effect);assert.equal(skill.effectContract,contract);
  if(id>=5001000)assert(skill.runtimePolicy.includes('020 AccountSkillAuthorities'),'GM 권한 영속계약이 없다.');
}
if(sourceAvailable)for(const file of abilities.sourceFiles)assert.equal(hash(await readFile(resolve(source,file.path))),file.sha256,`능력 원본 SHA ${file.path}`);
for(const skill of abilities.skills){
  const card=skillCards.cards.find(card=>card.skillId===skill.skillId);
  if(card){assert.equal(skill.sourcePath,card.numericIdEvidence.path);assert.equal(skill.sourceSha,card.numericIdEvidence.sha256);}
  else assert(skill.origin==='Q03-self-authored-supplemental'||candidate&&skill.origin==='exercise',`카드 없는 스킬 ${skill.skillId}`);
  assert(skill.effectContract.length>0);assert.equal(typeof skill.runtimeSupported,'boolean');
  assert(Number.isInteger(skill.effect)&&skill.effect>=0&&skill.effect<=12,'스킬 효과 분류가 잘못됐다.');
  assert.equal(skill.originalNumericStatus,'missing');assert.equal(skill.originalPrerequisiteStatus,'missing');
  assert.equal(skill.numericalStatus,'provisional');assert.equal(skill.prerequisiteStatus,'provisional');
  assert.equal(skill.levels.length,skill.maximumLevel);assert(skill.maximumLevel>0);
  assert(skill.missing.length>0);assert.equal(abilities.jobLineage[skill.jobId].includes(skill.jobId),true);
}
for(const id of [1022000,1032001,1012100,1052001]){assert(npcs.scripts.some(script=>script.npcId===id&&script.kind==='job-advancement'));assert(preview.actors.some(actor=>actor.contentId===`npc:${id}`));}
for(const id of ['ability:summon','ability:mist'])assert(preview.actors.some(actor=>actor.contentId===id&&actor.reconstructionStatus==='provisional'&&actor.assetStatus==='temporary'),'능력 임시 actor 계약');
assert.equal(npcs.schemaVersion,1);
assert.equal(npcs.policies.placement,'provisional');
assert.equal(npcs.policies.appearance,'temporary');
assert(npcs.policies.interactionDistancePixels>0&&npcs.policies.interactionDistancePixels<=200);
for(const target of [...npcs.taxi.destinations,npcs.taxi.vipDestination]){
  const map=preview.maps.find(map=>map.mapId===target);
  assert(map,`원본 택시 목적지 ${target}`);
  assert(map.spawns.some(spawn=>spawn.contentId==='character:test'&&spawn.x===0&&spawn.y===300),'택시 도착 spawn');
  assert(map.footholds.some(f=>f.x1<=0&&f.x2>=0&&f.y1===300&&f.y2===300),'택시 도착 충돌 발판');
}
assert.equal(items.schemaVersion,1);
assert.equal(items.testPolicy.status,'provisional');
assert.equal(items.visuals.assetStatus,'temporary');
assert.equal(items.visuals.collisionIndependent,true);
assert.equal(new Set(items.items.map(item=>item.itemId)).size,items.items.length);
for(const item of items.items){assert.equal(item.category,Math.floor(item.itemId/1000000));assert(item.stackMax>0);for(const slot of item.equipSlots)assert(slot>=-20&&slot<=-1);}
for(const attachment of items.visuals.attachments){assert(attachment.width>0&&attachment.height>0);assert(preview.actors.find(actor=>actor.contentId==='character:test').attachmentPoints[attachment.anchor],`장비 anchor ${attachment.anchor}`);}
assert.equal(combat.growth.expToNext.length,199);
assert.equal(combat.testPolicy.dropOwnerMilliseconds,30000);
assert.equal(combat.testPolicy.dropExpiryMilliseconds,120000);
assert.equal(preview.actors.find(actor=>actor.contentId==='mob:100100').name,combat.mobs.find(mob=>mob.mobId===100100).name);
assert.equal(preview.contentHash,manifest.contentHash);
assert.equal(preview.unitsPerPixel,1);
assert.deepEqual((await read('rules/maps.json')).maps,preview.maps,'규칙과 preview 지형이 다르다.');
assert.deepEqual((await read('visuals/actors.json')).actors,preview.actors,'visual과 preview actor가 다르다.');
const actorIds=new Set(preview.actors.map(actor=>actor.contentId));
assert.equal(actorIds.size,preview.actors.length);
for(const actor of preview.actors){
  assert.equal(actor.assetStatus,'temporary');
  assert.equal(actor.reconstructionStatus,'provisional');
  for(const point of [actor.anchor,...Object.values(actor.attachmentPoints)])assert(Number.isInteger(point.x)&&Number.isInteger(point.y),'anchor/attachment은 정수 px 계약이다.');
  for(const key of ['visualBounds','collisionBounds','hitbox'])assert(actor[key].width>0&&actor[key].height>0);
  assert.equal(actor.visualBounds.x,-actor.anchor.x);
  assert.equal(actor.visualBounds.y,-actor.anchor.y);
}
for(const map of preview.maps){
  if(map.rules){assert.equal(typeof map.rules.swim,'boolean');assert.equal(typeof map.rules.jumpAllowed,'boolean');assert.equal(map.rules.reconstructionStatus,'provisional');assert.equal(map.rules.fieldLimitRaw,null,'원본 fieldLimit bit 의미를 임시 bool에 혼합하지 않는다.');}
  const footholds=new Set(map.footholds.map(foothold=>foothold.id));
  assert.equal(footholds.size,map.footholds.length);
  for(const foothold of map.footholds){assert(foothold.x1<foothold.x2);for(const id of [foothold.previous,foothold.next])assert(id===0||footholds.has(id));}
  for(const spawn of map.spawns){assert(actorIds.has(spawn.contentId));assert(footholds.has(spawn.footholdId));}
  for(const portal of map.portals)assert(preview.maps.some(target=>target.mapId===portal.targetMapId&&target.portals.some(p=>p.id===portal.targetPortal)));
}
const sourceManifest=await read('evidence/source-manifest.json');
for(const reference of combat.sources)assert.equal(reference.sha256,sourceManifest.files.find(file=>file.path===reference.path)?.sha256,`combat source hash ${reference.path}`);
for(const reference of items.sources)assert.equal(reference.sha256,sourceManifest.files.find(file=>file.path===reference.path)?.sha256,`item source hash ${reference.path}`);
for(const reference of npcs.sources)assert.equal(reference.sha256,sourceManifest.files.find(file=>file.path===reference.path)?.sha256,`npc source hash ${reference.path}`);
for(const script of npcs.scripts)assert.equal(script.sourceSha256,sourceManifest.files.find(file=>file.path===script.sourcePath)?.sha256,`npc script hash ${script.sourcePath}`);
assert.equal(npcs.remaining.implemented,undefined,'NPC 규칙 hash에 실행 집계를 혼합하지 않는다.');
assert(npcs.scripts.every(script=>script.runtimeStatus===undefined&&script.verificationEvidence===undefined),'NPC 규칙 hash에 실행 증거를 혼합하지 않는다.');
const npcRuntimeCards=await read('evidence/runtime-npc-cards.json');
assert.equal(npcRuntimeCards.sourceScriptCount,npcs.scripts.length);
assert.equal(npcRuntimeCards.cards.length,npcs.scripts.length);
assert.equal(new Set(npcRuntimeCards.cards.map(card=>card.contentId)).size,npcs.scripts.length);
assert.equal(npcRuntimeCards.implementedRuntimeScriptCount,npcRuntimeCards.cards.filter(card=>card.runtimeStatus==='complete').length);
assert.equal(npcRuntimeCards.incompleteRuntimeScriptCount,npcRuntimeCards.sourceScriptCount-npcRuntimeCards.implementedRuntimeScriptCount);
for(const card of npcRuntimeCards.cards){
  const script=npcs.scripts.find(script=>script.sourcePath===card.sourcePath);
  assert.equal(card.sourceSha256,script.sourceSha256);
  assert(['not-started','in-progress','complete'].includes(card.runtimeStatus));
  if(card.runtimeStatus==='complete'){
    assert(card.verificationEvidence.some(e=>e.kind==='document'));
    assert(card.verificationEvidence.some(e=>e.provider==='Sqlite'&&e.result==='PASS'));
    assert(card.verificationEvidence.some(e=>e.provider==='MySql'&&e.result==='PASS'));
  }
}
for(const actor of preview.actors.filter(actor=>actor.category==='npc'))assert(npcs.scripts.some(script=>`npc:${script.npcId}`===actor.contentId&&script.kind!=='unported'),'NPC actor 정의');
const runtimeCards=await read('evidence/runtime-content-cards.json');
assert.equal(runtimeCards.sourceMobDropCount,528);
assert.equal(runtimeCards.cards.length,runtimeCards.sourceMobDropCount);
assert.equal(new Set(runtimeCards.cards.map(card=>card.contentId)).size,runtimeCards.cards.length);
assert.equal(runtimeCards.implementedRuntimeMobCount,runtimeCards.cards.filter(card=>card.runtimeStatus==='complete').length);
assert.equal(runtimeCards.incompleteRuntimeMobCount,runtimeCards.sourceMobDropCount-runtimeCards.implementedRuntimeMobCount);
assert.equal(combat.remaining.implementedRuntimeMobCount,undefined,'원본 rule pack에 runtime 상태를 혼합하지 않는다.');
for(const card of runtimeCards.cards){assert.equal(card.sourceSha256,sourceManifest.files.find(file=>file.path==='drops.json').sha256);assert(['not-started','in-progress','complete'].includes(card.runtimeStatus));if(card.runtimeStatus==='complete'){assert(card.verificationEvidence.some(e=>e.kind==='document'));assert(card.verificationEvidence.some(e=>e.provider==='Sqlite'&&e.result==='PASS'));assert(card.verificationEvidence.some(e=>e.provider==='MySql'&&e.result==='PASS'));}}
const actual=[];
if(sourceAvailable){
async function walk(dir){for(const entry of await readdir(dir,{withFileTypes:true}))if(entry.name!=='.git'){const path=resolve(dir,entry.name);if(entry.isDirectory())await walk(path);else actual.push(relative(source,path).replaceAll('\\','/'));}}
await walk(source);
assert.deepEqual(actual.sort(),sourceManifest.files.map(file=>file.path).sort(),'원본 파일 추가/누락');
for(const file of sourceManifest.files){const bytes=await readFile(resolve(source,file.path));assert.equal(bytes.length,file.bytes);assert.equal(hash(bytes),file.sha256,`source hash ${file.path}`);}
}
assert.equal(hash(JSON.stringify(sourceManifest.files,null,2)+'\n'),sourceManifest.sourceTreeSha256);
const cards=await read('evidence/migration-cards.json');
assert.equal(cards.counts.npc,286);assert.equal(cards.counts.event,3);
assert.equal(new Set(cards.cards.map(card=>card.contentId)).size,289);
for(const card of cards.cards){const file=sourceManifest.files.find(file=>file.path===card.sourcePaths[0]);assert(file);assert.equal(file.sha256,card.sourceSha256);assert(['not-started','in-progress','complete'].includes(card.implementationStatus));if(card.implementationStatus==='complete'){assert(card.verificationEvidence.length>0);assert.equal(card.missingProperties.length,0);}else assert(card.missingProperties.length>0);}
const index=await read('evidence/source-index.json');
const candidates=await read('evidence/code-reference-cards.json');
assert.equal(new Set(candidates.cards.map(card=>card.contentId)).size,candidates.candidateCount);
for(const reference of [...index.numericIds,...index.explicitIds,...index.markupReferences,...index.references.filter(ref=>ref.dynamic)])
  assert(candidates.cards.some(card=>card.contentId===reference.candidateCardId&&card.sourcePaths[0]===reference.path&&card.sourceLine===reference.line),'코드/동적 참조 후보 이전카드가 누락되었다.');
assert(index.handlers.some(handler=>handler.opcodes.includes('RecvChannelNpcDialogue')));
assert(index.references.some(ref=>ref.dynamic));
assert(index.dataIndexes.some(data=>data.rootIds.includes('100100')));
const refs=await read('evidence/references.json');
assert(refs.references.some(ref=>ref.versionClassification==='mixed-kms-2004-2008'));
assert(preview.missing.length>0);
// CL33: 판매가는 아이템 규칙에만 있고(null=판매 불가), 어떤 상점에서 사서 되팔아도 메소가 늘지 않아야 한다.
assert.equal(items.sellPolicy?.status,'Q03-self-authored','판매가 정책 근거 상태');
for(const item of items.items)assert(item.sellPrice===null||Number.isSafeInteger(item.sellPrice)&&item.sellPrice>=1,`판매가 ${item.itemId}`);
const sellPrices=new Map(items.items.map(item=>[item.itemId,item.sellPrice]));
for(const script of npcs.scripts)for(const row of script.shop){
  assert(!('sellPrice' in row),`상점 행 판매가는 쓰지 않는다: npc ${script.npcId}`);
  if(row.price>0&&sellPrices.get(row.itemId)!==null)assert(sellPrices.get(row.itemId)<=row.price,`되팔기 차익: npc ${script.npcId} item ${row.itemId}`);
}
// CL32: 사용자에게 보이는 이름·문구에 원작 지명·고유명이 없어야 한다(내부 식별자·evidence는 대상이 아니다).
const events=await read('rules/events.json'),eventMaps=await read('rules/event-maps.json');
const displayed=[...preview.maps.map(map=>['map',map.mapId,map.name]),...eventMaps.maps.map(map=>['event-map',map.mapId,map.name]),
  ...[...preview.actors,...eventMaps.actors].map(actor=>['actor',actor.contentId,actor.name]),...combat.mobs.map(mob=>['mob',mob.mobId,mob.name]),
  ...items.items.map(item=>['item',item.itemId,item.name]),...events.reactorActions.flatMap(action=>action.actions.map(a=>['reactor',action.name,a.message??'']))];
(function dialog(node,id){if(Array.isArray(node))return node.forEach(value=>dialog(value,id));if(!node||typeof node!=='object')return;
  for(const [key,value] of Object.entries(node))if(typeof value==='string'){if(DISPLAY_KEYS.has(key))displayed.push(['npc',id,value]);}
  else dialog(value,node.npcId??id);})(npcs.scripts,0);
const originalNames=displayed.map(([kind,id,text])=>({kind,id,pattern:findOriginalName(text)})).filter(hit=>hit.pattern);
assert.equal(originalNames.length,0,`표시 문자열에 원작 이름이 있다: ${JSON.stringify(originalNames.slice(0,5).map(hit=>({...hit,pattern:String(hit.pattern)})))}`);
// CL38: NPC 대화·리액터 안내는 자체 한국어 문장이다. 영문 문장이 남지 않고, 본문의 #Ln# 뒤 문장과 선택지 label이 같아야 한다.
const english=displayed.filter(([kind])=>kind==='npc'||kind==='reactor').map(([kind,id,text])=>({kind,id,words:englishWords(text)})).filter(hit=>hit.words.length);
assert.equal(english.length,0,`NPC 대화·리액터 안내에 영문 문장이 남았다: ${JSON.stringify(english.slice(0,5))}`);
for(const script of npcs.scripts)for(const node of script.dialogue?.nodes??[])for(const choice of node.choices??[])
  if(node.text.includes(`#L${choice.id}#`))assert(node.text.includes(`#L${choice.id}#${choice.label}`),`선택지 label이 본문과 다르다: npc ${script.npcId} ${node.key} #${choice.id}`);
// E04: 원작 영문 문장은 표시 필드뿐 아니라 evidence·compilation에도 두지 않는다. 배포본(content 전체)에 다시 들어오면 실패한다.
const englishSentence=/[A-Za-z][A-Za-z']*(?:[,.!?;:]*[ \r\n]+(?:#[a-z])?[A-Za-z][A-Za-z']*){4,}/;
const sourceSentences=[];
for(const file of (await readdir(root,{recursive:true})).filter(name=>name.endsWith('.json'))){
  (function scan(node,key){
    if(key==='sellPolicy')return; // 자체 영문 설명
    if(typeof node==='string'){if(englishSentence.test(node))sourceSentences.push(`${file}: ${node.slice(0,40)}`);return;}
    if(node&&typeof node==='object')for(const [name,value] of Object.entries(node))scan(value,name);
  })(await read(file),'');
}
assert.equal(sourceSentences.length,0,`content에 영문 문장이 있다(원작 원문은 저장소에 두지 않는다): ${JSON.stringify(sourceSentences.slice(0,5))}`);
console.log(JSON.stringify({result:'PASS',sourceComparison:sourceAvailable?'checked':'NOT_CHECKED(원본 폴더 없음)',sourceFiles:actual.length,scriptCards:cards.cards.length,handlers:index.handlers.length,maps:preview.maps.length,actors:preview.actors.length,contentHash:preview.contentHash}));
