import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const source=resolve('content'),target=resolve(process.argv[2]??'.runtime/p08-browser-extended-candidate');
const worldEffects=process.argv.includes('--world-effects');
const hash=value=>createHash('sha256').update(value).digest('hex'),json=value=>JSON.stringify(value,null,2)+'\n';
const manifest=JSON.parse(await readFile(resolve(source,'manifest.json'),'utf8'));
for(const pack of manifest.packs){const path=resolve(target,pack.path);await mkdir(dirname(path),{recursive:true});await copyFile(resolve(source,pack.path),path);}
const preview=JSON.parse(await readFile(resolve(source,'preview.json'),'utf8'));
const combat=JSON.parse(await readFile(resolve(target,'rules/combat.json'),'utf8'));
const originalMob=combat.mobs.find(m=>m.mobId===100100);
Object.assign(originalMob,{maxHp:10000,physicalAttack:1,ailmentSkills:[120,121,122,124,125].map(skillId=>({skillId,level:1,durationMs:30000,probability:100,amount:skillId===125?1:skillId===121||skillId===124?50:0}))});
originalMob.provisional.walkPixelsPerSecond=0;
combat.browserFixturePolicy='질병 배치·30초/100%·정지몹·별도 사망 몹은 검증 전용 Q03 수치이며 운영 몬스터/스킬 표를 변경하지 않는다.';
const lethal={...structuredClone(originalMob),mobId:100101,name:'검증 전용 사망 접촉 몬스터',physicalAttack:1000,ailmentSkills:[]};combat.mobs.push(lethal);
for(const map of preview.maps){
  if(map.mapId!==100000000)continue;
  map.rules.returnMapId=100000001;
  const spawn=map.spawns.find(s=>s.contentId==='mob:100100');Object.assign(spawn,{x:600,y:100,footholdId:3});
  map.spawns.push({id:'browser-resurrection-contact',contentId:'mob:100101',x:750,y:300,footholdId:1});
}
const mobActor=preview.actors.find(a=>a.contentId==='mob:100100');preview.actors.push({...structuredClone(mobActor),contentId:'mob:100101',name:lethal.name,assetStatus:'temporary'});
await writeFile(resolve(target,'rules/combat.json'),json(combat));
if(worldEffects){
  const abilities=JSON.parse(await readFile(resolve(target,'rules/abilities.json'),'utf8'));
  for(const level of abilities.skills.find(skill=>skill.skillId===2311002).levels)level.durationMs=180000;
  abilities.browserFixturePolicy='검증 전용: crash 새 owner 거절이 단순 시간 만료와 겹치지 않도록 Door 지속 시간만 180초로 늘린다. 비용·범위·실제 효과·권한·영수증 생산 코드는 유지한다.';
  abilities.ruleVersion=hash(json(abilities.skills));await writeFile(resolve(target,'rules/abilities.json'),json(abilities));
}
for(const pack of manifest.packs)if(pack.path!=='preview.json')pack.sha256=hash(await readFile(resolve(target,pack.path)));
manifest.contentHash=hash(json(manifest.packs.filter(p=>p.path!=='preview.json')));preview.contentHash=manifest.contentHash;
await writeFile(resolve(target,'preview.json'),json(preview));
for(const pack of manifest.packs)if(pack.path==='preview.json')pack.sha256=hash(await readFile(resolve(target,pack.path)));
await writeFile(resolve(target,'manifest.json'),json(manifest));
console.log(JSON.stringify({status:'PASS',target,contentHash:manifest.contentHash,originalAbilityPackUnchanged:!worldEffects,doorFixtureDurationMs:worldEffects?180000:10000,fixtureOnly:true}));
