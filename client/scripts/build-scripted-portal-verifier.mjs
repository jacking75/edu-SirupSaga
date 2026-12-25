import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const output=resolve(process.argv[2]??'.runtime/p16-scripted-portal-browser-scripts');
const support=await readFile(new URL('scripted-portals-support.js',import.meta.url),'utf8');await mkdir(output,{recursive:true});
for(const name of ['verify-scripted-portals.js','verify-scripted-portals-step.js','verify-scripted-portals-restart.js']){
  const source=await readFile(new URL(name,import.meta.url),'utf8');if(!source.startsWith('async page=>{'))throw new Error('검증 함수 주입 위치가 다르다.');
  await writeFile(resolve(output,name),source.replace('async page=>{','async page=>{\n'+support+'\n'),'utf8');
  if(name==='verify-scripted-portals-step.js')for(const phase of ['pap','zakum','pianus']){
    const expression='phase=await page.evaluate(()=>window.__sirupScriptPortalPhase)';
    if(!source.includes(expression))throw new Error('포탈 단계 주입 위치가 다르다.');
    const fixed=source.replace(expression,`phase='${phase}'`).replace('async page=>{','async page=>{\n'+support+'\n');
    await writeFile(resolve(output,`verify-scripted-portals-${phase}.js`),fixed,'utf8');
  }
}
console.log('포탈 실제 키보드·선택·원래ID·재시작 검증 함수를 준비했다.');
