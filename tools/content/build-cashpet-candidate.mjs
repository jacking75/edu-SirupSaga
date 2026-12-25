import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const source=resolve('content'),target=resolve(process.argv[2]??'.runtime/p13-candidate');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest=JSON.parse(await readFile(resolve(source,'manifest.json'),'utf8'));
for(const pack of manifest.packs){const file=resolve(target,pack.path);await mkdir(dirname(file),{recursive:true});await copyFile(resolve(source,pack.path),file);}
const preview=JSON.parse(await readFile(resolve(source,'preview.json'),'utf8'));
const run=spawnSync(process.execPath,['tools/content/build-item-rules.mjs','C:/WorkingDev/Valhalla-master',resolve(target,'rules/items.json'),resolve(source,'rules/items.json')],{stdio:'pipe',encoding:'utf8'});
if(run.status!==0)throw new Error(run.stderr||'P13 후보 아이템 생성 실패');
for(const pack of manifest.packs)if(pack.path!=='preview.json')pack.sha256=hash(await readFile(resolve(target,pack.path)));
manifest.contentHash=hash(Buffer.from(JSON.stringify(manifest)));preview.contentHash=manifest.contentHash;
await writeFile(resolve(target,'preview.json'),JSON.stringify(preview,null,2)+'\n');
for(const pack of manifest.packs)if(pack.path==='preview.json')pack.sha256=hash(await readFile(resolve(target,pack.path)));
await writeFile(resolve(target,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({status:'PASS',target,contentHash:manifest.contentHash}));
