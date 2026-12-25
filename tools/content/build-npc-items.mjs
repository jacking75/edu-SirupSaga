import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { ITEM_NAMES } from './display-names.mjs';

// P07 콘텐츠 편입 시 명시적으로 실행한다. 독립 draft 검증은 다른 output 경로를 사용한다.
const basePath = resolve(process.argv[2] ?? 'content/rules/items.json');
const npcPath = resolve(process.argv[3] ?? 'content/rules/npcs.json');
const output = resolve(process.argv[4] ?? basePath);
const base = JSON.parse(await readFile(basePath,'utf8'));
const npcs = JSON.parse(await readFile(npcPath,'utf8'));
const items = new Map(base.items.map(v=>[v.itemId,v]));
const template = base.items.find(v=>v.itemId===2000000);
const slotByFamily = new Map([[100,-1],[101,-2],[102,-3],[103,-4],[104,-5],[105,-5],[106,-6],[107,-7],[108,-8],[109,-10],[110,-9]]);
const used = new Set([2010000,5150000,5150001,5151000,5151001]);
for (const script of npcs.scripts) if (script.kind==='shop') for (const row of script.shop) used.add(row.itemId);
for (const recipe of npcs.crafts ?? []) { used.add(recipe.itemId); for (const material of recipe.materials) used.add(material.itemId); }
for (const job of npcs.jobAdvancements ?? []) used.add(job.firstWeapon);
for (const itemId of [...used].sort((a,b)=>a-b)) {
  if (items.has(itemId)) continue;
  const category = Math.floor(itemId/1000000), family = Math.floor(itemId/10000);
  if (category<1 || category>5) throw new Error(`지원하지 않는 item 분류다: ${itemId}`);
  const equipSlot = category===1 ? slotByFamily.get(family) ?? (family>=130&&family<=149 ? -11 : undefined) : undefined;
  const definition = structuredClone(template);
  Object.assign(definition,{itemId,name:itemId===2010000?ITEM_NAMES[2010000]:`테스트 아이템 ${itemId}`,category,
    stackMax:category===1?1:200,equipSlots:equipSlot?[equipSlot]:[],stats:Object.fromEntries(Object.keys(template.stats).map(k=>[k,0])),
    upgradeSlots:category===1?7:0,hp:itemId===2010000?30:0,mp:0,scrollSuccess:0,scrollCurse:0,scrollStats:null,
    definitionStatus:'provisional',missing:['원본 NX의 이름·수치·착용 조건·ISlot·SlotMax·Price·UnitPrice·이미지'],
    sourceEvidence:npcs.scripts.filter(v=>v.shop.some(r=>r.itemId===itemId)||itemId===2010000&&v.kind==='roger'||itemId>=5150000&&itemId<=5151001&&v.kind.startsWith('stylist')||v.kind==='craft'&&(npcs.crafts??[]).some(r=>r.itemId===itemId||r.materials.some(m=>m.itemId===itemId))||(npcs.jobAdvancements??[]).some(job=>job.npcId===v.npcId&&job.firstWeapon===itemId)).map(v=>({path:v.sourcePath,sha256:v.sourceSha256}))});
  if (category===1 && !equipSlot) definition.missing.push('실제 착용 위치이며 현재 착용을 허용하지 않는다.');
  items.set(itemId,definition);
}
base.items=[...items.values()].sort((a,b)=>a.itemId-b.itemId);
for (const definition of items.values()) {
  const family = Math.floor(definition.itemId / 10000);
  if (definition.definitionStatus === 'provisional' && family >= 130 && family <= 147) {
    definition.stats.weaponAttack ||= family === 137 || family === 138 ? 5 : 10;
    if (family === 137 || family === 138) definition.stats.magicAttack ||= 5;
    definition.missing = [...new Set([...definition.missing,'무기 공격력5/10·마력5는 기능 검증용 재구성 값이다. 원본 NX 수치가 아니다.'])];
  }
}
base.ruleVersion='valhalla-v28-items-test-3-ability';
base.testPolicy.npc={status:'provisional',appleHp:30,note:'원본 Roger는 사과 사용을 요구하지만 NX 회복 수치는 누락이다. HP30은 명시적인 기능 검증값이다. 아이템 ID와 상점 구매 가격만 script 근거를 보존한다.'};
base.remaining.note=`대표 기존 아이템과 NPC script가 참조한 ${base.items.length}개 ID다. NX 수치·가격·이미지 전체 복원 완료가 아니다.`;
await mkdir(dirname(output),{recursive:true});
await writeFile(output,JSON.stringify(base,null,2)+'\n');
console.log(JSON.stringify({result:'PASS',items:base.items.length,sha256:createHash('sha256').update(await readFile(output)).digest('hex')}));
