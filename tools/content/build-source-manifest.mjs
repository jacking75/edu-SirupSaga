import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, relative, dirname, extname } from 'node:path';
import { createHash } from 'node:crypto';

const sourceRoot = resolve(process.argv[2] ?? 'C:/WorkingDev/Valhalla-master');
const outputRoot = resolve(process.argv[3] ?? 'content/evidence');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const slash = path => path.replaceAll('\\', '/');
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const paths = [];
  for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name, 'en')))
    if (entry.name !== '.git') paths.push(...(entry.isDirectory() ? await walk(resolve(dir, entry.name)) : [resolve(dir, entry.name)]));
  return paths;
}
const paths = await walk(sourceRoot);
const files = [];
const texts = new Map();
for (const path of paths) {
  const bytes = await readFile(path);
  const name = slash(relative(sourceRoot, path));
  files.push({ path: name, bytes: bytes.length, sha256: hash(bytes) });
  // 설정 파일은 hash만 저장하며 비밀값과 파일 본문을 출력하지 않는다.
  if (['.go', '.js'].includes(extname(path))) texts.set(name, bytes.toString('utf8'));
}
const functions = [];
for (const [path, source] of texts) {
  if (!path.endsWith('.go')) continue;
  const matches = [...source.matchAll(/^func\s+(?:\([^\n]*?\)\s*)?(\w+)\s*\([^\n]*?\)[^{]*\{/gm)];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const body = source.slice(match.index, matches[i + 1]?.index ?? source.length);
    const calls = [...body.matchAll(/\b(?:(\w+)\.)?(\w+)\s*\(/g)]
      .filter(m => m[2] !== match[1]).map(m => ({ receiver: m[1] ?? null, name: m[2] }));
    const uniqueCalls = [...new Map(calls.map(call => [`${call.receiver}.${call.name}`, call])).values()];
    functions.push({ path, name: match[1], line: source.slice(0,match.index).split('\n').length, calls: uniqueCalls });
  }
}
const handlers = [];
for (const [path, source] of texts) {
  if (!path.includes('handlers') || !path.endsWith('.go')) continue;
  for (const match of source.matchAll(/case\s+((?:opcode\.\w+\s*,?\s*)+):([\s\S]*?)(?=\n\s*(?:case |default:)|$)/g)) {
    const entrypoints = [...match[2].matchAll(/server\.(\w+)\s*\(/g)].map(m => m[1]);
    if (entrypoints.length === 0) continue;
    const reached = new Map();
    const queue = functions.filter(fn => dirname(fn.path) === dirname(path) && entrypoints.includes(fn.name));
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const fn = queue[cursor];
      const key = `${fn.path}:${fn.line}`;
      if (reached.has(key)) continue;
      reached.set(key, fn);
      for (const call of fn.calls) {
        const candidates = functions.filter(target => target.name === call.name && (call.receiver === 'nx' ? target.path.startsWith('nx/') : dirname(target.path) === dirname(fn.path)));
        // 이름만 일치하는 Go receiver는 정적 후보이며 실행 경로로 확정하지 않는다.
        queue.push(...candidates);
      }
    }
    handlers.push({ path, line: source.slice(0,match.index).split('\n').length, opcodes: [...match[1].matchAll(/opcode\.(\w+)/g)].map(m => m[1]), entrypoints,
      ruleCandidates: [...reached.values()].map(fn => ({path:fn.path,line:fn.line,name:fn.name})),
      dataCandidates: [...new Set([...reached.values()].filter(fn => fn.path.startsWith('nx/')).map(fn => fn.path))],
      scriptCandidates: [...new Set([...reached.values()].filter(fn => /script|event|npc/.test(fn.path)).map(fn => fn.path))],
      confidence:'inferred', analysis:'문자열 기반 정적 호출 후보이며 Go 타입/분기/동적 실행을 증명하지 않는다.' });
  }
}
const references = [];
const numericIds = [];
const explicitIds = [];
const markupReferences = [];
for (const [path, source] of texts) {
  const lines = source.split('\n');
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line];
    // 4~9자리 숫자를 후보로 남겨 퀘스트/appearance/6자리 몹 ID도 놓치지 않는다.
    // 시간·수량 등 다른 숫자도 섞이므로 실제 콘텐츠 ID로 확정하지 않는다.
    for (const match of text.matchAll(/(?<![\w.])\d{4,9}(?![\w.])/g))
      numericIds.push({ path, line:line+1, value:Number(match[0]), category:'unresolved-id-candidate', confidence:'provisional' });
    for(const match of text.matchAll(/#([tipms])(\d+)#/g))
      markupReferences.push({path,line:line+1,marker:match[1],value:Number(match[2]),category:'markup-id-reference',confidence:'verified-source-literal'});
    for (const match of text.matchAll(/\b(\w*(?:JobID|MapID|MapId|ItemID|ItemId|SkillID|SkillId|QuestID|QuestId|MobID|NpcID))\s*(?::?=|:)\s*(\d+)\b/g))
      explicitIds.push({path,line:line+1,name:match[1],value:Number(match[2]),category:'named-id-literal',confidence:'verified-source-literal'});
    for (const match of text.matchAll(/\b(npc|plr|map|ctrl|nx)\.(\w+)\s*\(([^)]*)\)/g)) {
      const literalIds = [...match[3].matchAll(/\b\d{4,9}\b/g)].map(m => Number(m[0]));
      references.push({path,line:line+1,receiver:match[1],member:match[2],literalIds,dynamic:match[3].trim().length > 0 && !/^\s*(?:-?\d+|"[^"\n]*"|'[^'\n]*')(?:\s*,\s*(?:-?\d+|"[^"\n]*"|'[^'\n]*'))*\s*$/.test(match[3]), confidence:'verified-call-site'});
    }
  }
}
const dataIndexes=[];
for(const file of files.filter(file=>['drops.json','reactors.json','reactor_drops.json'].includes(file.path))){
  const data=JSON.parse(await readFile(resolve(sourceRoot,file.path),'utf8'));
  const literalReferences=[];
  const collect=(value,path)=>{
    if(Array.isArray(value)){value.forEach((child,i)=>collect(child,`${path}[${i}]`));return;}
    if(value && typeof value==='object')for(const [key,child] of Object.entries(value)){
      if(['itemId','questId'].includes(key)&&Number.isInteger(child)&&child>0)literalReferences.push({category:key==='itemId'?'item':'quest',value:child,jsonPath:`${path}.${key}`});
      collect(child,`${path}.${key}`);
    }
  };
  collect(data,'$');
  dataIndexes.push({path:file.path,sha256:file.sha256,rootIds:Object.keys(data),literalReferences,confidence:'verified-source-literal',missing:'대상 NX 데이터의 존재 및 수치는 별도 검증이다.'});
}
const scriptPaths = files.filter(file => /^scripts\/(npc|event)\/[^/]+\.js$/.test(file.path));
let previousCards=[];
try { previousCards=JSON.parse(await readFile(resolve(outputRoot,'migration-cards.json'),'utf8')).cards; }
catch(error) { if(error.code!=='ENOENT')throw error; }
const cards = scriptPaths.map(file => {
  const category = file.path.split('/')[1];
  const source = texts.get(file.path);
  const calls = references.filter(ref => ref.path === file.path);
  const card = { contentId:`${category}:${file.path.split('/').at(-1).slice(0,-3)}`,category,
    sourcePaths:[file.path],sourceSha256:file.sha256,referenceUrls:[],referenceTimestamp:null,
    gameVersionEvidence:'로컬 README의 글로벌 v28 대상이다. 개별 스크립트의 역사적 v28 동일성은 미검증이다.',
    observation:{apiCalls:calls,branchCount:[...source.matchAll(/\b(?:if|switch)\s*\(/g)].length,lifecycleHooks:[...source.matchAll(/function\s+(\w+)\s*\(/g)].map(m=>m[1]),effects:calls.filter(call=>/give|remove|warp|spawn|set|gain|job|quest|shop|store|finished/i.test(call.member)).map(call=>`${call.receiver}.${call.member}`)},
    valueConfidence:'원본 호출 위치는 verified다. NX 의존 수치/지형은 missing이다.',reconstructionStatus:'missing',
    implementationStage:category === 'event' ? 'P12' : 'P07',implementationStatus:'not-started',
    verificationEvidence:[],missingProperties:['C# 대화/이벤트 상태 머신','분기별 브라우저 동작','중복 효과/취소/재접속 검증','NX 의존 데이터'],
    acceptance:['모든 입력·선택 분기와 취소 흐름을 이전한다.','영속 효과의 중복 요청은 한 번만 확정한다.','실제 브라우저와 복구 증거를 연결한다.'] };
  const prior=previousCards.find(previous=>previous.contentId===card.contentId);
  if(prior?.sourceSha256===card.sourceSha256)
    for(const key of ['referenceUrls','referenceTimestamp','reconstructionStatus','implementationStatus','verificationEvidence','missingProperties'])card[key]=prior[key]??card[key];
  else if(prior)card.previousMigration={sourceSha256:prior.sourceSha256,implementationStatus:prior.implementationStatus,verificationEvidence:prior.verificationEvidence};
  return card;
});
const candidateCards=[];
let previousCandidates=[];
try { previousCandidates=JSON.parse(await readFile(resolve(outputRoot,'code-reference-cards.json'),'utf8')).cards; }
catch(error) { if(error.code!=='ENOENT')throw error; }
const occurrences=new Map();
function addCandidate(reference,kind,category,value){
  const identity=`${kind}:${reference.path}:${reference.line}:${value}`;
  const occurrence=occurrences.get(identity)??0;occurrences.set(identity,occurrence+1);
  const contentId=`candidate:${hash(`${identity}:${occurrence}`).slice(0,24)}`;
  reference.candidateCardId=contentId;
  const scriptCategory=reference.path.startsWith('scripts/event/')?'event':reference.path.startsWith('scripts/npc/')?'npc':null;
  const card={contentId,category,referenceKind:kind,sourcePaths:[reference.path],sourceLine:reference.line,
    sourceSha256:files.find(file=>file.path===reference.path).sha256,candidateValue:value,referenceUrls:[],referenceTimestamp:null,
    observation:kind==='dynamic-call'?'동적 인수 호출 위치다. 실행 대상은 아직 결정되지 않았다.':'코드의 숫자/이름 기반 ID 후보다. 데이터 ID와 동일하다고 확정하지 않는다.',
    gameVersionEvidence:'로컬 글로벌 v28 대상 서버 소스의 후보이며 실제 NX 데이터는 없다.',
    valueConfidence:reference.confidence,reconstructionStatus:'missing',implementationStatus:'not-started',
    implementationStage:scriptCategory==='event'?'P12':scriptCategory==='npc'?'P07':'P00-followup',
    relatedScriptCard:scriptCategory?`${scriptCategory}:${reference.path.split('/').at(-1).slice(0,-3)}`:null,
    verificationEvidence:[],missingProperties:['실제 콘텐츠 분류/ID 해석','NX 대상/값','사용 분기 및 런타임 이전 검증']};
  const prior=previousCandidates.find(previous=>previous.contentId===card.contentId);
  if(prior?.sourceSha256===card.sourceSha256)
    for(const key of ['referenceUrls','referenceTimestamp','reconstructionStatus','implementationStatus','verificationEvidence','missingProperties'])card[key]=prior[key]??card[key];
  candidateCards.push(card);
}
for(const reference of numericIds)addCandidate(reference,'numeric-id','unresolved-id-candidate',reference.value);
for(const reference of explicitIds)addCandidate(reference,'named-id','named-id-candidate',`${reference.name}:${reference.value}`);
for(const reference of markupReferences)addCandidate(reference,'markup-id','markup-id-candidate',`${reference.marker}:${reference.value}`);
for(const reference of references.filter(ref=>ref.dynamic))addCandidate(reference,'dynamic-call','dynamic-reference',`${reference.receiver}.${reference.member}`);
await mkdir(outputRoot, {recursive:true});
await writeFile(resolve(outputRoot,'source-manifest.json'),json({schemaVersion:1,source:'Valhalla-master',version:'GMS v28 target',commit:null,sourceTreeSha256:hash(json(files)),fileCount:files.length,files}));
await writeFile(resolve(outputRoot,'source-index.json'),json({schemaVersion:1,analysisMethod:'정적 문자열 후보 추출이다. 실행 및 전체 ID 완전성 검증이 아니다.',handlers,functions,numericIds,explicitIds,markupReferences,dataIndexes,references,
  missing:[{category:'Data.nx/WZ',properties:['전체 맵/NPC/몹/스킬/퀘스트 ID 및 수치','동적 lookup 대상'],reason:'로컬 원본에 데이터 파일이 없다.'}]}));
await writeFile(resolve(outputRoot,'migration-cards.json'),json({schemaVersion:1,counts:{npc:cards.filter(card=>card.category==='npc').length,event:cards.filter(card=>card.category==='event').length,implemented:cards.filter(card=>card.implementationStatus==='complete').length},cards}));
await writeFile(resolve(outputRoot,'code-reference-cards.json'),json({schemaVersion:1,candidateCount:candidateCards.length,interpretation:'후보 이전카드다. 숫자 ID의 실제 콘텐츠 분류와 동적 실행 대상은 미확정이다.',cards:candidateCards}));
console.log(JSON.stringify({files:files.length,handlers:handlers.length,functions:functions.length,numericIdCandidates:numericIds.length,callSites:references.length,npc:cards.filter(card=>card.category==='npc').length,event:cards.filter(card=>card.category==='event').length}));
