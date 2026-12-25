import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export async function inspectLudiPrizes(sourceRoot='C:/WorkingDev/Valhalla-master'){
 const sourcePath='scripts/npc/9103003.js';
 const bytes=await readFile(resolve(sourceRoot,sourcePath));const source=bytes.toString('utf8');
 const rows=[...source.matchAll(/(?:if|else if)\s*\(rand\s*==\s*(\d+)\)\s*\{\s*rewardID\s*=\s*(\d+);\s*rewardAmount\s*=\s*(\d+);\s*\}/g)]
  .map(match=>({roll:Number(match[1]),itemId:Number(match[2]),quantity:Number(match[3])}));
 if(rows.length!==52||rows.some((row,index)=>row.roll!==index)||!source.includes('Math.random() * 251')||
  !source.includes('rand >= 96 && rand <= 150')||!source.includes('rand >= 151 && rand <= 200')||
  !source.includes('plr.warp(221024500)'))throw Error('루디 보상 원본 조건이 달라졌다.');
 const cs=await readFile(resolve('src/Shared/SirupSaga.Content/LudiPrizeRules.cs'),'utf8');
 const table=cs.slice(cs.indexOf('Prizes=['),cs.indexOf('];',cs.indexOf('Prizes=[')));
 const coded=[...table.matchAll(/\((\d+),(\d+)\)/g)].map(match=>({itemId:Number(match[1]),quantity:Number(match[2])}));
 if(JSON.stringify(coded)!==JSON.stringify(rows.map(({itemId,quantity})=>({itemId,quantity}))))throw Error('루디 보상 구현의 원본 순서가 다르다.');
 if(!cs.includes('>=96 and <=150?(2000004,10)')||!cs.includes('>=151 and <=200?(2000002,100):(2000003,100)'))
  throw Error('루디 보상 추첨 가중치가 다르다.');
 const draws=Array.from({length:251},(_,roll)=>roll<52?rows[roll]:{roll,itemId:roll>=96&&roll<=150?2000004:roll>=151&&roll<=200?2000002:2000003,
  quantity:roll>=96&&roll<=150?10:100});
 return {sourcePath,sourceSha256:createHash('sha256').update(bytes).digest('hex'),rollCount:251,individualBranches:52,
  drawsSha256:createHash('sha256').update(JSON.stringify(draws)).digest('hex'),itemIds:[...new Set(draws.map(row=>row.itemId))],
  completionPolicy:'최신Ludibrium generation·최종단계완료·bonus timeout·922011100 정상맵ExitAck와SQL 개인보상1회를검사한다.',
  authored:'원본의없는슬롯API를현재InventoryCapacity/ItemRules로대체하고전체자산rollback과완료영수증을보완한다.',acceptanceVerified:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
 console.log(JSON.stringify(await inspectLudiPrizes(process.argv[2])));
