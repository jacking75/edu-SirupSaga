import {readFile,writeFile,cp,mkdir,access} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {createHash} from 'node:crypto';

const input=resolve(process.argv[2]??'.runtime/p16-npc-slot-safe-candidate-v22');
const output=resolve(process.argv[3]??'.runtime/p16-npc-exchange-items-candidate-v23');
const report=JSON.parse(await readFile(resolve(process.argv[4]??'.runtime/p16-npc-exchange-contracts.json'),'utf8'));
const child=relative(resolve('.runtime'),output);
if(!child||child.startsWith('..')||isAbsolute(child)||input===output)throw new Error('새 .runtime 후보만 출력한다.');
try{await access(output);throw new Error('기존 후보를 덮어쓰지 않는다.');}catch(error){if(error.code!=='ENOENT')throw error;}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),encode=value=>JSON.stringify(value,null,2)+'\n';
const read=async(root,path)=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const manifest=await read(input,'manifest.json');
for(const pack of manifest.packs)if(sha(await readFile(resolve(input,pack.path)))!==pack.sha256)throw new Error('입력 pack SHA 불일치: '+pack.path);
const items=await read(input,'rules/items.json'),template=items.items.find(item=>item.itemId===2000000);
if(!template||report.cards.length<20)throw new Error('교환20개와 후속 원본 조사 및 item template이 필요하다.');
const slots=new Map([[100,-1],[101,-2],[102,-3],[103,-4],[104,-5],[105,-5],[106,-6],[107,-7],[108,-8],[109,-10],[110,-9],[111,-12]]);
const refs=new Map(),cards=[];
for(const card of report.cards){
  if(sha(await readFile(resolve(report.source,card.source.path)))!==card.source.sha256)throw new Error('원본 NPC SHA 변경: '+card.npcId);
  for(const itemId of card.referencedIds){
    if(!Number.isSafeInteger(itemId)||itemId<1000000||itemId>=6000000)throw new Error('원본 item ID 범위 오류');
    if(!refs.has(itemId))refs.set(itemId,[]);
    refs.get(itemId).push({...card.source,npcId:card.npcId});
  }
}
for(const[itemId,sourceEvidence]of refs){
  const previous=items.items.find(item=>item.itemId===itemId);
  if(!previous){
    const family=Math.floor(itemId/10000),category=Math.floor(itemId/1000000),weapon=family>=130&&family<=149;
    const slot=category===1?(slots.get(family)??(weapon?-11:undefined)):undefined;
    const item={...structuredClone(template),itemId,name:`NPC 원본 보상 임시 아이템 ${itemId}`,category,stackMax:category===1?1:200,
      equipSlots:slot?[slot]:[],stats:Object.fromEntries(Object.keys(template.stats).map(key=>[key,0])),
      requirements:{level:1,jobFamily:-1,strength:0,dexterity:0,intelligence:0,luck:0},upgradeSlots:category===1?7:0,
      randomizeStats:false,hp:family===200?50:0,mp:family===200?50:0,hpPercent:0,mpPercent:0,
      scrollSuccess:family===204?10:0,scrollCurse:0,scrollStats:null,canDrop:category!==5,
      definitionStatus:'provisional',sourceEvidence,missing:['원본 NX 이름·능력치·슬롯·최대중첩·요구조건·개별 사용효과·가격·이미지'],
      reconstructionPolicy:{status:'inferred',decision:'Q03',
        inventory:'원본 NPC 보상/재료 ID와 배열 순서·중복 가중치를 보존한다. 장비stack1·기타stack200·level1·upgrade7은 자체 정책이다.',
        use:family===200?'HP/MP 각각50 회복은 자체 정책이다.':family===204?'강화 성공10%·물리방어1은 자체 정책이다.':'기본 보유·거래·NPC 지급/소모만 구성한다. 특수 사용효과는 별도 구현 여부와 구분한다.'}};
    if(weapon){item.stats.weaponAttack=family===137||family===138?5:10;if(family===137||family===138)item.stats.magicAttack=5;}
    if(category===1&&!weapon)item.stats.physicalDefense=1;
    if(family===204)item.scrollStats={...item.stats,physicalDefense:1};
    if(category===1&&!slot)item.missing.push('원본 착용위치 누락으로 착용을 구성하지 않았다.');
    items.items.push(item);
  }
  cards.push({itemId,sourceEvidence,definitionOrigin:previous?'preserved':'Q03-created',acceptanceVerified:false});
}
items.items.sort((a,b)=>a.itemId-b.itemId);
await mkdir(dirname(output),{recursive:true});await cp(input,output,{recursive:true,force:false,errorOnExist:true});
await writeFile(resolve(output,'rules/items.json'),encode(items));
const path='evidence/npc-exchange-items.json';
await writeFile(resolve(output,path),encode({schemaVersion:1,cards,sourceContracts:report.cards,
  note:'원본 배열·ID 정의 통합이다. NPC RNG/소모/슬롯·실패/안전교정 실행과 수용을 등록으로 대체하지 않는다.',acceptanceVerified:false}));
if(!manifest.packs.some(pack=>pack.path===path))manifest.packs.push({path,sha256:''});
for(const pack of manifest.packs.filter(pack=>pack.path!=='preview.json'))pack.sha256=sha(await readFile(resolve(output,pack.path)));
manifest.contentHash=sha(encode(manifest.packs.filter(pack=>pack.path!=='preview.json')));
const preview=await read(input,'preview.json');preview.contentHash=manifest.contentHash;await writeFile(resolve(output,'preview.json'),encode(preview));
manifest.packs.find(pack=>pack.path==='preview.json').sha256=sha(encode(preview));await writeFile(resolve(output,'manifest.json'),encode(manifest));
console.log(JSON.stringify({status:'PREPARED',output,items:items.items.length,added:cards.filter(card=>card.definitionOrigin==='Q03-created').length,
  contentHash:manifest.contentHash,acceptanceVerified:false}));
