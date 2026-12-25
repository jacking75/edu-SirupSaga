import {readFile,writeFile,cp,mkdir,access} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {createHash} from 'node:crypto';

const input=resolve(process.argv[2]??'.runtime/p16-npc-appearance-sacks-candidate-v16');
const output=resolve(process.argv[3]??'.runtime/p16-npc-training-items-candidate-v17');
const original=resolve(process.argv[4]??'C:/WorkingDev/Valhalla-master');
const child=relative(resolve('.runtime'),output);
if(!child||child.startsWith('..')||isAbsolute(child)||input===output)throw new Error('새 .runtime 후보 출력만 허용한다.');
try{await access(output);throw new Error('기존 후보를 덮어쓰지 않는다.');}catch(error){if(error.code!=='ENOENT')throw error;}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),encode=value=>JSON.stringify(value,null,2)+'\n';
const read=async(root,path)=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const manifest=await read(input,'manifest.json');
for(const pack of manifest.packs)if(sha(await readFile(resolve(input,pack.path)))!==pack.sha256)throw new Error('입력 pack SHA 불일치: '+pack.path);
const items=await read(input,'rules/items.json'),template=items.items.find(item=>item.itemId===2000000),cards=[];
if(!template)throw new Error('item 정의 template이 없다.');
const references=[
  [1012006,[4031035],'17f9efd899d6824c2290e3926c4871a14326715e778626ac755ac4100e3f6cd9'],
  [1012008,[4030000,4030001,4030009,4080000,4030010,4080001,4030011,4080002,4080003,4080004,4080005,4030012,4080100],'68c881be4a0ff85aae535c5322b3e23766f1d3ce06f8d4faa5a32e53763de718'],
  [1012005,[4160011],'2802484c3a9a3459a3ad3089e0a6ac94370be22d50940e21718ba7044789c600'],
  [1052006,[4031036,4031037,4031038],'fd13cb8b6a9bc9a8a849d54b9930c103880f4449029dbf894e7e81093047a71f']
];
const evidencePath='evidence/npc-reference-items.json';
if(manifest.packs.some(pack=>pack.path===evidencePath))cards.push(...(await read(input,evidencePath)).cards);
for(const[npcId,ids,sourceSha256]of references){
  const path=`scripts/npc/${npcId}.js`,bytes=await readFile(resolve(original,path));
  if(sha(bytes)!==sourceSha256)throw new Error('원본 NPC SHA 변경: '+npcId);
  for(const itemId of ids){
    if(!bytes.toString('utf8').includes(String(itemId))||Math.floor(itemId/1_000_000)!==4)throw new Error('원본 기타 item 참조 변경: '+itemId);
    const previous=items.items.find(item=>item.itemId===itemId);
    if(!previous)items.items.push({...structuredClone(template),itemId,name:`NPC 원본 참조 임시 아이템 ${itemId}`,category:4,stackMax:200,
      equipSlots:[],stats:Object.fromEntries(Object.keys(template.stats).map(key=>[key,0])),upgradeSlots:0,randomizeStats:false,
      hp:0,mp:0,hpPercent:0,mpPercent:0,scrollSuccess:0,scrollCurse:0,scrollStats:null,canDrop:true,
      sourceEvidence:[{path,sha256:sourceSha256,npcId}],definitionStatus:'provisional',
      missing:['원본 NX 이름·개별 슬롯/교환 제한·이미지'],
      reconstructionPolicy:{decision:'Q03',inventory:'기타 item·stack200·가방/양도/drop 처리는 자체 정책이다.',
        use:'원본 NPC typed 분기·수량·재료 소모/지급이 실행을 소유한다. 일반 소비 item 효과를 추가하지 않는다.'}});
    if(!cards.some(card=>card.itemId===itemId&&card.npcId===npcId))cards.push({itemId,npcId,source:{path,sha256:sourceSha256},definitionOrigin:previous?'preserved':'Q03-created',acceptanceVerified:false});
  }
}
items.items.sort((a,b)=>a.itemId-b.itemId);
await mkdir(dirname(output),{recursive:true});await cp(input,output,{recursive:true,force:false,errorOnExist:true});await mkdir(resolve(output,'evidence'),{recursive:true});
await writeFile(resolve(output,'rules/items.json'),encode(items));
const path=evidencePath;await writeFile(resolve(output,path),encode({schemaVersion:1,cards,acceptanceVerified:false,
  note:'원본 참조 정의와 NPC 분기·효과·실제 수용을 분리한다. 기존 source/drop/149skill/appearance/S5 positive 정책을 보존한다.'}));
if(!manifest.packs.some(pack=>pack.path===path))manifest.packs.push({path,sha256:''});
for(const pack of manifest.packs.filter(pack=>pack.path!=='preview.json'))pack.sha256=sha(await readFile(resolve(output,pack.path)));
manifest.contentHash=sha(encode(manifest.packs.filter(pack=>pack.path!=='preview.json')));
const preview=await read(input,'preview.json');preview.contentHash=manifest.contentHash;await writeFile(resolve(output,'preview.json'),encode(preview));
manifest.packs.find(pack=>pack.path==='preview.json').sha256=sha(encode(preview));await writeFile(resolve(output,'manifest.json'),encode(manifest));
console.log(JSON.stringify({status:'PREPARED',output,items:items.items.length,addedRefs:cards.length,contentHash:manifest.contentHash,acceptanceVerified:false}));
