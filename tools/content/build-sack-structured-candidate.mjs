import {readFile,writeFile,cp,mkdir,access} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {createHash} from 'node:crypto';

// S5의 positive authored 정의만 편입한다. 장애/negative fixture와 운영 정책을 분리한다.
const input=resolve(process.argv[2]??'.runtime/p16-npc-appearance-candidate-v15');
const output=resolve(process.argv[3]??'.runtime/p16-npc-appearance-sacks-candidate-v16');
const sack=resolve(process.argv[4]??'.runtime/p16-sack-candidate');
const child=relative(resolve('.runtime'),output);
if(!child||child.startsWith('..')||isAbsolute(child)||input===output||sack===output)throw new Error('새 .runtime 후보 출력만 허용한다.');
try{await access(output);throw new Error('기존 후보를 덮어쓰지 않는다.');}catch(error){if(error.code!=='ENOENT')throw error;}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const encode=value=>JSON.stringify(value,null,2)+'\n';
const read=async(root,path)=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const manifest=await read(input,'manifest.json');
for(const pack of manifest.packs)if(sha(await readFile(resolve(input,pack.path)))!==pack.sha256)throw new Error('입력 pack SHA 불일치: '+pack.path);
const items=await read(input,'rules/items.json'),originalItems=structuredClone(items.items);
const sackItems=await read(sack,'rules/items.json');
const evidenceBytes=await readFile(resolve(sack,'evidence/sacks.json')),evidence=JSON.parse(evidenceBytes);
const combat=await read(input,'rules/combat.json'),preview=await read(input,'preview.json');
const sourcePath='channel/handlers_client.go';
const sourceSha256=sha(await readFile(resolve('C:/WorkingDev/Valhalla-master',sourcePath)));
const positive=[];
for(const itemId of [2100000,2100001]){
  const definition=sackItems.items.find(item=>item.itemId===itemId),original=items.items.find(item=>item.itemId===itemId);
  if(!definition?.spawnMobs?.length||evidence.negativeFixtureItemIds.includes(itemId))throw new Error('positive bag 근거가 없다: '+itemId);
  for(const spawn of definition.spawnMobs){
    if(!combat.mobs.some(mob=>mob.mobId===spawn.mobId)||!preview.actors.some(actor=>actor.contentId==='mob:'+spawn.mobId))throw new Error('정의 없는 운영 bag mob: '+spawn.mobId);
  }
  const normal={...structuredClone(definition),name:`자체 소환가방 ${itemId}`,
    ...(original?.sourceEvidence?{sourceEvidence:original.sourceEvidence}:{}),
    reconstructionPolicy:{decision:'Q03',use:'S5 positive 목록·확률을 운영 자체 정책으로 편입한다. 원본 NX 가방 목록 복원이 아니다.'},
    note:'원본의 단일0..99 RNG와 Probability>=roll·0spawn 소비1 계약을 보존한다. 목록·확률·표시·가격은 Q03 자체 정책이다.'};
  const index=items.items.findIndex(item=>item.itemId===itemId);if(index<0)items.items.push(normal);else items.items[index]=normal;
  positive.push({itemId,spawnMobs:normal.spawnMobs,previousDefinition:original??null,
    source:{path:sourcePath,sha256:sourceSha256,function:'playerUseSack'},
    authoredEvidence:{path:'evidence/sacks.json',sha256:sha(evidenceBytes),policy:evidence.policy},
    numericOrigin:'Q03-authored',acceptanceVerified:false});
}
if(items.items.some(item=>item.itemId===2100002))throw new Error('negative missing mob fixture는 운영에 편입하지 않는다.');
for(const original of originalItems.filter(item=>![2100000,2100001].includes(item.itemId))){
  if(encode(original)!==encode(items.items.find(item=>item.itemId===original.itemId)))throw new Error('다른 item 정의 손상: '+original.itemId);
}
items.items.sort((a,b)=>a.itemId-b.itemId);
await mkdir(dirname(output),{recursive:true});await cp(input,output,{recursive:true,force:false,errorOnExist:true});await mkdir(resolve(output,'evidence'),{recursive:true});
await writeFile(resolve(output,'rules/items.json'),encode(items));
const path='evidence/sacks.json';
await writeFile(resolve(output,path),encode({schemaVersion:1,policy:'Q03-authored-positive-operational',positive,
  negativeFixtureExcluded:[2100002],acceptanceVerified:false,
  behavior:'권위 oneRoll Next(100) 한 번·각 Probability>=roll 행 모두 생성·0spawn에도 bag1 소비·같은 operation/Query RNG0이다.'}));
if(!manifest.packs.some(pack=>pack.path===path))manifest.packs.push({path,sha256:''});
const preservedPackHashes={};
for(const pack of manifest.packs.filter(pack=>pack.path!=='preview.json')){
  pack.sha256=sha(await readFile(resolve(output,pack.path)));
  if(!['rules/items.json',path].includes(pack.path)){
    if(pack.sha256!==sha(await readFile(resolve(input,pack.path))))throw new Error('기존 pack 손상: '+pack.path);
    preservedPackHashes[pack.path]=pack.sha256;
  }
}
await writeFile(resolve(output,'evidence/sack-structured-integration.json'),encode({schemaVersion:1,input,positive,preservedPackHashes,acceptanceVerified:false}));
manifest.contentHash=sha(encode(manifest.packs.filter(pack=>pack.path!=='preview.json')));preview.contentHash=manifest.contentHash;
await writeFile(resolve(output,'preview.json'),encode(preview));manifest.packs.find(pack=>pack.path==='preview.json').sha256=sha(encode(preview));
await writeFile(resolve(output,'manifest.json'),encode(manifest));
console.log(JSON.stringify({status:'PREPARED',output,items:items.items.length,positive:positive.map(card=>card.itemId),
  negativeFixtureExcluded:[2100002],contentHash:manifest.contentHash,acceptanceVerified:false}));
