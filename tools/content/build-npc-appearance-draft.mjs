import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {compileAppearance} from './compile-npc-appearance.mjs';

const source=resolve(process.argv[2]??'C:/WorkingDev/Valhalla-master');
const output=resolve(process.argv[3]??'.runtime/p16-npc-appearance-draft.json');
const index=JSON.parse(await readFile('.runtime/p16-npc-appearance-source.json','utf8'));
const cards=[];
for(const card of index.cards){
  const result=compileAppearance(await readFile(resolve(source,card.path),'utf8'),card.path);
  if(result){if(result.appearanceEvidence.sourceSha256!==card.sha256)throw new Error(`원본 SHA 불일치 ${card.npcId}`);cards.push(result);}
}
await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify({schemaVersion:1,cards,acceptanceVerified:false},null,2)+'\n');
console.log(JSON.stringify({output,graphs:cards.length,coupons:[...new Set(cards.flatMap(card=>card.requiredItemIds))].length,
  maximumNodes:Math.max(...cards.map(card=>card.graph.nodes.length)),status:'DRAFT',acceptanceVerified:false}));
