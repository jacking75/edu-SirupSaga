import {readFile,writeFile,cp,mkdir,access} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {inspectLudiPrizes} from './inspect-ludi-prizes.mjs';

const input=resolve(process.argv[2]??'.runtime/p16-npc-access-candidate-final');
const eventInput=resolve(process.argv[3]??'.runtime/p12-box-source-review/maps.json');
const output=resolve(process.argv[4]??'.runtime/p16-integrated-candidate-final');
const child=relative(resolve('.runtime'),output);
if(!child||child.startsWith('..')||isAbsolute(child)||input===output)throw Error('출력은 새 .runtime 후보 경로여야 한다.');
try{await access(output);throw Error('기존 후보를 덮어쓰지 않는다.');}catch(error){if(error.code!=='ENOENT')throw error;}
const encode=value=>JSON.stringify(value,null,2)+'\n';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=async path=>JSON.parse(await readFile(resolve(input,path),'utf8'));
const manifest=await read('manifest.json');
for(const pack of manifest.packs)if(sha(await readFile(resolve(input,pack.path)))!==pack.sha256)throw Error('입력 SHA 불일치: '+pack.path);
const generated=JSON.parse(await readFile(eventInput,'utf8'));
const source=generated.maps.find(map=>map.mapId===922010600);
if(!source||source.portals.filter(portal=>portal.kind==='event-box').length!==45||source.portals.some(portal=>portal.id==='next'))
 throw Error('루디 번호상자 원본 대조 후보가 필요하다.');
const maps=await read('rules/maps.json'),eventMaps=await read('rules/event-maps.json'),visuals=await read('visuals/actors.json');
const old=maps.maps.find(map=>map.mapId===source.mapId);
if(!old)throw Error('입력에 루디6단계 지도가 없다.');
const replacement=structuredClone(source);
// 접근성 배치 등 다른 기능의 추가 참조는 보존하며 잘못된6단계 pass 리액터만 제거한다.
for(const spawn of old.spawns)if(!replacement.spawns.some(value=>value.id===spawn.id)&&!spawn.contentId.startsWith('reactor:')){
 if(!replacement.footholds.some(foothold=>foothold.id===spawn.footholdId))throw Error('보존 spawn의 발판이 없다: '+spawn.id);
 replacement.spawns.push(spawn);
}
for(const portal of old.portals)if(portal.id!=='next'&&!replacement.portals.some(value=>value.id===portal.id))replacement.portals.push(portal);
maps.maps=maps.maps.map(map=>map.mapId===source.mapId?replacement:map);
eventMaps.maps=eventMaps.maps.map(map=>map.mapId===source.mapId?replacement:map);
const removed=(eventMaps.reactorPlacements??[]).filter(placement=>placement.mapId===source.mapId);
eventMaps.reactorPlacements=(eventMaps.reactorPlacements??[]).filter(placement=>placement.mapId!==source.mapId);
for(const map of maps.maps)for(const portal of map.portals)
 if(!maps.maps.some(target=>target.mapId===portal.targetMapId&&target.portals.some(value=>value.id===portal.targetPortal)))
  throw Error('포탈 참조 누락: '+map.mapId+'/'+portal.id);
const collision=await read('collision/world.json');
collision.maps=maps.maps.map(({mapId,bounds,footholds,ladders})=>({mapId,bounds,footholds,ladders}));
const evidencePath='evidence/integrated-implementation.json';
const evidence={schemaVersion:1,inputContentHash:manifest.contentHash,
 scope:'남은 구현의 운영 콘텐츠 통합과 정적 참조 검사다. E2E와 P17은 수행하지 않는다.',
 ludiBox:{mapId:source.mapId,boxCount:45,removedFreeNext:true,removedReactorPlacements:removed,
  originalClues:[1,3,3,2,2,1,3,3,3,1,2,3,1,1],
  authored:'NX 누락으로15층·각3상자·좌표와 마지막 선택1은Q03 자체 정책이다.'},
 ludiPrize:await inspectLudiPrizes(),assets:'temporary',acceptanceVerified:false};
const items=await read('rules/items.json');
for(const id of evidence.ludiPrize.itemIds)if(!items.items.some(item=>item.itemId===id))throw Error('루디 보상 아이템 정의 누락: '+id);
await mkdir(dirname(output),{recursive:true});await cp(input,output,{recursive:true,force:false,errorOnExist:true});
for(const[path,value]of [['rules/maps.json',maps],['rules/event-maps.json',eventMaps],['collision/world.json',collision],[evidencePath,evidence]])
 await writeFile(resolve(output,path),encode(value));
if(!manifest.packs.some(pack=>pack.path===evidencePath))manifest.packs.push({path:evidencePath,sha256:''});
for(const pack of manifest.packs.filter(pack=>pack.path!=='preview.json'))pack.sha256=sha(await readFile(resolve(output,pack.path)));
manifest.contentHash=sha(encode(manifest.packs.filter(pack=>pack.path!=='preview.json')));
const preview=await read('preview.json');preview.contentHash=manifest.contentHash;preview.maps=maps.maps;preview.actors=visuals.actors;
await writeFile(resolve(output,'preview.json'),encode(preview));manifest.packs.find(pack=>pack.path==='preview.json').sha256=sha(encode(preview));
await writeFile(resolve(output,'manifest.json'),encode(manifest));
console.log(JSON.stringify({status:'STATIC_INTEGRATED_CANDIDATE',output,contentHash:manifest.contentHash,maps:maps.maps.length,
 actors:visuals.actors.length,ludiBoxes:45,acceptanceVerified:false}));
