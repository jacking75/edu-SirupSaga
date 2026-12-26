import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const source = resolve(process.argv[2] ?? 'C:/WorkingDev/Valhalla-master');
const output = resolve(process.argv[3] ?? 'content/rules/npcs.json');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const representatives = new Map([[2000,'roger'],[1001000,'shop'],[1002005,'storage'],
  [1012103,'stylist-vip'],[1012104,'stylist-random'],[1032000,'taxi'],[1002004,'taxi-vip'],[1022004,'craft'],
  [1022000,'job-advancement'],[1032001,'job-advancement'],[1012100,'job-advancement'],[1052001,'job-advancement']]);
for(const npcId of [9020000,9020001,2030008,2032002,2032003,2041024,2040034,1032007,1032008,2012000,2012001,2012013,2040000,2041000,...Array.from({length:10},(_,index)=>2040036+index)])representatives.set(npcId,'event');
const migration = JSON.parse(await readFile(resolve(dirname(output),'../evidence/migration-cards.json'),'utf8'));
let prior = {scripts:[]};
try { prior = JSON.parse(await readFile(output,'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const runtimeOutput = resolve(dirname(output),'../evidence/runtime-npc-cards.json');
let priorRuntime = {cards:[]};
try { priorRuntime = JSON.parse(await readFile(runtimeOutput,'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const scripts = [];
const runtimeCards = [];
for (const file of (await readdir(resolve(source,'scripts/npc'))).filter(v => /^(?:\d+|default)\.js$/.test(v)).sort()) {
  const path = `scripts/npc/${file}`;
  const bytes = await readFile(resolve(source,path));
  const text = bytes.toString('utf8');
  const npcId = file === 'default.js' ? 0 : Number(file.slice(0,-3));
  const card = migration.cards.find(v => v.category === 'npc' && v.sourcePaths.includes(path));
  if (!card || card.sourceSha256 !== hash(bytes)) throw new Error(`원본 NPC 이전 카드와 SHA가 일치하지 않는다: ${path}`);
  const calls = [...text.matchAll(/\b(npc|plr|map|cm)\.(\w+)(?:\.(?:apply|call))?\s*\(/g)];
  const apis = [...new Set(calls.map(m => `${m[1]}.${m[2]}`))].sort();
  const executableText = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,'').trim();
  const plainStorage = /^npc\.sendStorage\(\s*\d*\s*\)\s*;?$/.test(executableText);
  const literalShop = text.match(/(?:var|let|const)\s+items\s*=\s*(\[\s*\[(?:[\s\d,\[\]])+\])/);
  let shop = [];
  if (literalShop && apis.includes('npc.sendShop')) {
    shop = JSON.parse(literalShop[1]).map(([itemId,price]) => ({itemId,price,priceStatus:'verified',unitPrice:null}));
    if (shop.some(row => !Number.isSafeInteger(row.itemId) || !Number.isSafeInteger(row.price) || row.price < 0)) throw new Error(`상점 가격이 잘못되었다: ${path}`);
  }
  const kind = representatives.get(npcId) ?? (shop.length && apis.length === 1 && apis[0] === 'npc.sendShop' ? 'shop' : plainStorage ? 'storage' : 'unported');
  const old = priorRuntime.cards.find(v => v.sourcePath === path) ?? prior.scripts.find(v => v.sourcePath === path);
  const retained = old?.sourceSha256 === hash(bytes) && old.runtimeStatus !== undefined
    ? {runtimeStatus:old.runtimeStatus,verificationEvidence:old.verificationEvidence} : {};
  if (retained.runtimeStatus && !['not-started','in-progress','complete'].includes(retained.runtimeStatus)) throw new Error(`NPC 실행 상태가 잘못되었다: ${path}`);
  if (retained.verificationEvidence !== undefined && !Array.isArray(retained.verificationEvidence)) throw new Error(`NPC 실행 근거가 잘못되었다: ${path}`);
  runtimeCards.push({contentId:card.contentId,npcId,sourcePath:path,sourceSha256:hash(bytes),kind,
    runtimeStatus:'not-started',verificationEvidence:[],...retained,
    reconstructionStatus:'missing',missingProperties:['원본 NX의 이름·위치·외형·판매가·충전가·퀘스트 조건'],
    note:'실행 분기 완료와 원본 콘텐츠 전체 복원 상태를 구분한다.'});
  scripts.push({npcId,migrationCardId:card.contentId,sourcePath:path,sourceSha256:hash(bytes),kind,
    apis,branches:[...text.matchAll(/\b(if|else\s+if|switch|for|while)\s*\(/g)].map(m => ({kind:m[1],line:text.slice(0,m.index).split('\n').length})),
    dynamicDependencies:[...new Set([...text.matchAll(/\b(?:startQuest|completeQuest|warp|sendShop|sendStorage|startInstance|setJob)\s*\(([^\n;]*)/g)].map(m => m[0].trim()))],
    random:text.includes('Math.random'),shop,
    missing:['원본 NX의 이름·위치·외형·가격·퀘스트 조건',...(kind !== 'unported'?[]:['해당 script의 실행 상태 머신과 분기별 검증'])]});
}
const sources = await Promise.all(['channel/script.go','channel/npc.go','channel/storage.go','channel/quests.go','channel/handlers_client.go','nx/quest.go'].map(async path => ({path,sha256:hash(await readFile(resolve(source,path)))})));
const smith = (await readFile(resolve(source,'scripts/npc/1022004.js'),'utf8')).replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,'');
function numericArray(name) {
  const match = new RegExp(`const\\s+${name}\\s*=\\s*\\[`).exec(smith);
  if (!match) throw new Error(`원본 제작 배열이 없다: ${name}`);
  const start = smith.indexOf('[',match.index); let depth=0;
  for (let i=start;i<smith.length;i++) {
    if (smith[i]==='[') depth++;
    if (smith[i]===']' && --depth===0) return JSON.parse(smith.slice(start,i+1));
  }
  throw new Error(`원본 제작 배열이 끝나지 않았다: ${name}`);
}
const crafts = [];
for (const [group, names] of [[0,['gloves','mats','counts','prices']],[1,['upGloves','upMats','upCounts','upCost']],[2,['materialItem','materialMat','materialQty','materialP']]]) {
  const [outputs,materials,quantities,prices] = names.map(numericArray);
  if (![materials,quantities,prices].every(v=>v.length===outputs.length)) throw new Error('제작 배열의 길이가 다르다.');
  for (let index=0;index<outputs.length;index++) {
    const ids=Array.isArray(materials[index])?materials[index]:[materials[index]];
    const counts=Array.isArray(quantities[index])?quantities[index]:[quantities[index]];
    if (ids.length!==counts.length) throw new Error('재료와 수량 배열이 다르다.');
    crafts.push({group,index,itemId:outputs[index],outputQuantity:outputs[index]===4003000?15:1,price:prices[index],
      materials:ids.map((itemId,i)=>({itemId,quantity:counts[i]})),minimumQuantity:1,maximumQuantity:group===2?100:1,evidenceStatus:'verified'});
  }
}
const jobAdvancements = [
  [1022000,100,'전사',10,1302000,[[110,'파이터'],[120,'페이지'],[130,'스피어맨']]],
  [1032001,200,'마법사',8,1372000,[[210,'불·독 위자드'],[220,'얼음·번개 위자드'],[230,'클레릭']]],
  [1012100,300,'궁수',10,1452002,[[310,'헌터'],[320,'사수']]],
  [1052001,400,'도적',10,1332063,[[410,'어쌔신'],[420,'시프']]],
].map(([npcId,firstJob,name,firstMinimumLevel,firstWeapon,branches]) => {
  const script = scripts.find(v => v.npcId === npcId);
  return {npcId,firstJob,name,firstMinimumLevel,firstWeapon,
    secondJobs:branches.map(([jobId,name])=>({jobId,name})),sourcePath:script.sourcePath,sourceSha:script.sourceSha256,
    thirdMinimumLevel:70,thirdEvidenceStatus:'provisional',
    thirdAdvancementPolicy:'Q03 자체제작: 동일 NPC에서 70레벨·현재 2차 직업을 확인하고 Job+1을 확정한다.',
    thirdOriginalStatus:'missing',thirdMissing:['원본 세 번째 전직 시험·퀘스트·NPC script가 없다.']};
});
const pack = {schemaVersion:1,ruleVersion:'sirupsaga-npcs-3-collection',sources,jobAdvancements,
  policies:{conversationLifetimeMs:120000,interactionDistancePixels:100,storageBaseCapacity:20,storageMaxCapacity:255,
    storageScope:'account',storageFee:0,shopSellPrice:'items.json의 아이템 sellPrice(CL33 자체 산식, items.sellPolicy). 어느 상점에서나 판매하고 null은 판매를 거절한다.',
    rechargePrice:'ceil(NX.UnitPrice*(NX.SlotMax-current)). 누락 값은 충전을 거절한다.',
    markup:'typed AST만 표시하며 raw HTML을 삽입하지 않는다.',appearance:'temporary',placement:'provisional'},
  roger:{questId:2,appleId:2010000,startHpCost:25,startApple:1,rewardApples:3,rewardExperience:10,startedRecord:'1',completedRecord:'end'},
  stylist:{vipNpcId:1012103,randomNpcId:1012104,vipCutCoupon:5150001,vipDyeCoupon:5151001,randomCutCoupon:5150000,randomDyeCoupon:5151000,
    vipMale:[30030,30020,30000,30480,30310,30330,30060,30150,30410,30210,30140,30120,30200],
    vipFemale:[31050,31040,31000,31700,31150,31310,31300,31160,31100,31410,31030,31080,31070],
    randomMale:[30000,30020,30030,30060,30120,30140,30150,30200,30210,30310,30330,30410],
    randomFemale:[31000,31030,31040,31050,31080,31070,31100,31150,31160,31300,31310,31410]},
  taxi:{npcId:1032000,destinations:[104000000,102000000,100000000,103000000],prices:[800,1000,1000,1200],beginnerDiscountPercent:10,
    vipNpcId:1002004,vipDestination:105070001,vipPrice:10000,vipBeginnerPrice:1000},
  crafts,quests:[{questId:2,minimumLevel:1,requiredKills:[],evidenceStatus:'verified',missing:['NX의 공식 퀘스트 조건·이름·클라이언트 표시']},
    // 교육판 자체 의뢰다. 수락 전 소지품도 센다.
    {"questId": 900001, "minimumLevel": 1, "requiredKills": [], "evidenceStatus": "original", "missing": [], "name": "숲 마을의 작은 부탁", "collection": {"npcId": 1022004, "itemId": 4000019, "quantity": 2, "rewardItemId": 2000000, "rewardQuantity": 1}}],
  scripts,remaining:{sourceScripts:scripts.length,runtimeCards:'evidence/runtime-npc-cards.json',classification:'실행 증거는 별도 카드로 관리한다. 규칙 분석과 원본 전체 복원은 구분한다.'}};
await mkdir(dirname(output),{recursive:true});
await writeFile(output,JSON.stringify(pack,null,2)+'\n');
await mkdir(dirname(runtimeOutput),{recursive:true});
const completed = runtimeCards.filter(card=>card.runtimeStatus==='complete').length;
await writeFile(runtimeOutput,JSON.stringify({schemaVersion:1,sourceScriptCount:runtimeCards.length,
  implementedRuntimeScriptCount:completed,incompleteRuntimeScriptCount:runtimeCards.length-completed,
  classification:'개별 script의 실제 분기·자산·복구 증거다. NX·원본 시각 콘텐츠 복원 완료를 뜻하지 않는다.',cards:runtimeCards},null,2)+'\n');
console.log(JSON.stringify({result:'PASS',scripts:scripts.length,literalShops:scripts.filter(v=>v.shop.length).length,sha256:hash(await readFile(output))}));
