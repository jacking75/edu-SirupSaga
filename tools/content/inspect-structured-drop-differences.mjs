import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const base=resolve(process.argv[2]??'.runtime/p14-gm-fmrooms-candidate');
const source=JSON.parse(await readFile('C:/WorkingDev/Valhalla-master/drops.json','utf8'));
const runtime=JSON.parse(await readFile(resolve(base,'rules/combat.json'),'utf8'));
const signature=row=>['isMesos','itemId','min','max','questId','chance'].map(field=>String(row[field])).join('|');
const differences=[];
for(const definition of runtime.drops.mobs){
  const rows=source[definition.mobId];if(!rows||JSON.stringify(rows)===JSON.stringify(definition.entries))continue;
  const counts=new Map();for(const row of rows)counts.set(signature(row),(counts.get(signature(row))??0)+1);
  const foreignRows=[];for(const row of definition.entries){const key=signature(row),count=counts.get(key)??0;if(!count)foreignRows.push(row);else counts.set(key,count-1);}
  differences.push({mobId:definition.mobId,sourceRows:rows.length,runtimeRows:definition.entries.length,foreignRows,
    sourceSubset:foreignRows.length===0,missingRows:[...counts.values()].reduce((sum,count)=>sum+count,0),
    sourceFinalMesos:rows.filter(row=>row.isMesos).at(-1),runtimeFinalMesos:definition.entries.filter(row=>row.isMesos).at(-1),
    sourceQuestRows:rows.filter(row=>row.questId!==0),previousSelectionStatus:definition.selectionStatus??null});
}
await writeFile('.runtime/p16-structured-drop-differences.json',JSON.stringify({base,differences,acceptanceVerified:false},null,2)+'\n');
console.log(JSON.stringify({differences: differences.map(({mobId,sourceRows,runtimeRows,sourceSubset,missingRows,sourceFinalMesos,runtimeFinalMesos})=>({mobId,sourceRows,runtimeRows,sourceSubset,missingRows,
  finalMesosSame:signature(sourceFinalMesos??{})===signature(runtimeFinalMesos??{})})),acceptanceVerified:false}));
