import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,mkdir,copyFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// 다른 generator의 잘못된 manifest hash를 정상 수용 목록으로 출력하는 결함을 잡는다.
const owned=await mkdtemp(resolve(tmpdir(),'SirupSagaAcceptanceAudit-')),copied=[],directories=new Set([owned]);
const manifest=JSON.parse(await readFile('content/manifest.json','utf8'));
const target=resolve(owned,'audit.json'),tool=fileURLToPath(new URL('./audit-acceptance-content.mjs',import.meta.url));
try{
  const sourceEvidence=['source-manifest','source-index','migration-cards','code-reference-cards','runtime-npc-cards','runtime-content-cards','skill-cards','job-advancement-cards'].map(name=>`evidence/${name}.json`);
  for(const path of new Set(['manifest.json',...manifest.packs.map(pack=>pack.path),...sourceEvidence])){
    const destination=resolve(owned,path);await mkdir(dirname(destination),{recursive:true});directories.add(dirname(destination));
    await copyFile(resolve('content',path),destination);copied.push(destination);
  }
  const run=()=>spawnSync(process.execPath,[tool,owned,target],{encoding:'utf8',timeout:120000});
  const baseline=run();assert.equal(baseline.status,0,baseline.stderr);const valid=JSON.parse(await readFile(target,'utf8'));
  assert.equal(valid.status,'AUDIT');assert.ok(valid.packs.every(pack=>pack.hashMatches));
  const damaged=resolve(owned,manifest.packs[0].path);await writeFile(damaged,Buffer.concat([await readFile(damaged),Buffer.from('\n')]));
  const rejected=run();assert.equal(rejected.status,1,rejected.stderr);const invalid=JSON.parse(await readFile(target,'utf8'));
  assert.equal(invalid.status,'PACK_HASH_MISMATCH');assert.deepEqual(invalid.packs.filter(pack=>!pack.hashMatches).map(pack=>pack.path),[manifest.packs[0].path]);
  console.log(JSON.stringify({status:'PASS',validPackAccepted:true,changedBytesRejected:true,unchangedPacksPreserved:true}));
}finally{
  for(const file of [...copied,target])await unlink(file).catch(error=>{if(error.code!=='ENOENT')throw error;});
  for(const directory of [...directories].sort((a,b)=>b.length-a.length))await rmdir(directory);
}
