import {readFile,writeFile,cp,access,mkdir} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {createHash} from 'node:crypto';

const source=resolve(process.argv[2]??'.runtime/p14-gm-complete-candidate');
const target=resolve(process.argv[3]??'.runtime/p16-sack-candidate');
const child=relative(resolve('.runtime'),target);
if(!child||child.startsWith('..')||isAbsolute(child)||source===target)throw new Error('새 .runtime 하위 출력만 허용한다.');
try{await access(target);throw new Error('기존 후보를 덮어쓰지 않는다.');}catch(error){if(error.code!=='ENOENT')throw error;}
const sha=value=>createHash('sha256').update(value).digest('hex');
const encode=value=>JSON.stringify(value,null,2)+'\n';
const read=async path=>JSON.parse(await readFile(resolve(source,path),'utf8'));
const manifest=await read('manifest.json');
for(const pack of manifest.packs)if(sha(await readFile(resolve(source,pack.path)))!==pack.sha256)throw new Error('입력 hash 불일치: '+pack.path);
const items=await read('rules/items.json');
const template=items.items.find(item=>item.itemId===2000000);
if(!template)throw new Error('기존 USE 아이템 정의가 필요하다.');
const definitions=[
 [2100000,'Q03 시험 소환가방', [{mobId:100100,probability:100},{mobId:5100001,probability:1}]],
 [2100001,'Q03 낮은 확률 시험 소환가방', [{mobId:100100,probability:1}]],
 [2100002,'Q03 누락 몹 거절 검증 가방', [{mobId:9999999,probability:100}]]
];
for(const[itemId,name,spawnMobs]of definitions){
 if(items.items.some(item=>item.itemId===itemId))throw new Error('가방 ID 충돌: '+itemId);
 items.items.push({...structuredClone(template),itemId,name,hp:0,mp:0,hpPercent:0,mpPercent:0,spawnMobs,
  reconstructionStatus:'provisional',evidenceIds:['Q03-self-authored-sack-policy'],
  missing:['원본 NX 가방 ID·목록·확률'],note:'ID·목록·확률은 검증용 자체 정책이며 원본 수치 복원으로 표시하지 않는다.'});
}
const evidence={schemaVersion:1,status:'provisional',policy:'Q03-self-authored-sack-policy',definitions,
 missing:['원본 NX 가방 ID·목록·확률'],negativeFixtureItemIds:[2100002],
 behavior:'하나의 0..99 roll에 probability>=roll인 모든 몹을 선택한다. 선택 0마리도 가방 1개를 소비한다.'};
await mkdir(dirname(target),{recursive:true});await cp(source,target,{recursive:true,force:false,errorOnExist:true});
for(const[path,value]of [['rules/items.json',items],['evidence/sacks.json',evidence]]){
 await mkdir(dirname(resolve(target,path)),{recursive:true});await writeFile(resolve(target,path),encode(value));
 if(!manifest.packs.some(pack=>pack.path===path))manifest.packs.push({path,sha256:''});
}
for(const pack of manifest.packs.filter(pack=>pack.path!=='preview.json'))pack.sha256=sha(await readFile(resolve(target,pack.path)));
manifest.contentHash=sha(encode(manifest.packs.filter(pack=>pack.path!=='preview.json')));
const preview=await read('preview.json');preview.contentHash=manifest.contentHash;
await writeFile(resolve(target,'preview.json'),encode(preview));
manifest.packs.find(pack=>pack.path==='preview.json').sha256=sha(encode(preview));
await writeFile(resolve(target,'manifest.json'),encode(manifest));
console.log(JSON.stringify({status:'PASS',target,contentHash:manifest.contentHash,items:items.items.length,policy:evidence.policy}));
