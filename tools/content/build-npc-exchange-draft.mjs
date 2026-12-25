import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {compileExchange} from './compile-npc-exchange.mjs';
const source=resolve(process.argv[2]??'C:/WorkingDev/Valhalla-master');
const candidate=resolve(process.argv[3]??'.runtime/p16-npc-exchange-items-candidate-v23');
const output=resolve(process.argv[4]??'.runtime/p16-npc-exchange-draft.json');
const audit=JSON.parse(await readFile('.runtime/p16-unported-script-branches.json','utf8'));
const items=new Set(JSON.parse(await readFile(resolve(candidate,'rules/items.json'),'utf8')).items.map(item=>item.itemId));
const cards=[];
for(const card of audit.cards){
  const bytes=await readFile(resolve(source,card.sourcePath));
  if(createHash('sha256').update(bytes).digest('hex')!==card.sourceSha256)throw new Error('원본 교환 SHA 변경: '+card.npcId);
  const result=compileExchange(bytes.toString('utf8'),card.sourcePath);if(!result)continue;
  const missing=result.requiredItemIds.filter(id=>!items.has(id));
  if(missing.length)throw new Error('원본 교환 참조 정의 누락: '+card.npcId+'/'+missing.join(','));
  cards.push({npcId:card.npcId,...result,acceptanceVerified:false});
}
if(cards.length!==18)throw new Error('교환·이동 독립 변환18개가 필요하다.');
await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify({schemaVersion:1,status:'SOURCE_PREPARED',cards,
  note:'독립 compiler와 typed node 계약 준비다. 공통 engine 연결/운영 편입/실행 수용을 의미하지 않는다.',acceptanceVerified:false},null,2)+'\n');
console.log(JSON.stringify({status:'SOURCE_PREPARED',scripts:cards.length,maxNodes:Math.max(...cards.map(card=>card.graph.nodes.length)),output}));
