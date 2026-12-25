import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import ts from '../../client/node_modules/typescript/lib/typescript.js';

const packRoot=resolve(process.argv[2]??'.runtime/p16-sack-candidate');
const sourceRoot=resolve(process.argv[3]??'C:/WorkingDev/Valhalla-master');
const target=resolve(process.argv[4]??'.runtime/p16-unported-script-branches.json');
const document=resolve(process.argv[5]??'docs_working/verification/P16-script-branches.md');
const rules=JSON.parse(await readFile(resolve(packRoot,'rules/npcs.json'),'utf8'));
const families=[
 ['dialogue','원문 대화·선택·Back'],['travel','맵 이동·요금·레벨/직업/퀘스트 제한'],
 ['appearance','머리·얼굴·피부·쿠폰'],['exchange','아이템 교환·재료·메소·정원'],
 ['quest','퀘스트 상태·기록·보상'],['buddy','친구 목록 정원 확장'],
 ['pet','펫 훈련·편지·친밀도'],['guild','길드 생성·권한·해산'],
 ['instance','PQ·instance·timer·파티 조건'],['specialized-ui','상점·창고·수리 전용 분기']
];
const classify=apis=>{
 const text=apis.join(' ');
 if(/Guild|guild/.test(text))return 'guild';
 if(/Buddy|buddy/.test(text))return 'buddy';
 if(/Pet|pet|Closeness|closeness/.test(text))return 'pet';
 if(/Event|event|Party|party|instance|MapTimeLimit/.test(text))return 'instance';
 if(/setHair|setFace|setSkin|sendAvatar|askAvatar/.test(text))return 'appearance';
 if(/Quest|quest|QuestData/.test(text))return 'quest';
 if(/Repair|repair|sendShop|sendStorage/.test(text))return 'specialized-ui';
 if(/warp|changeMap/.test(text))return 'travel';
 if(/giveItem|takeItem|removeItem|giveMesos|takeMesos/.test(text))return 'exchange';
 return 'dialogue';
};
const cards=[];
for(const definition of rules.scripts.filter(script=>script.kind==='unported').sort((a,b)=>a.npcId-b.npcId)){
 const bytes=await readFile(resolve(sourceRoot,definition.sourcePath));
 const sha=createHash('sha256').update(bytes).digest('hex');
 if(sha!==definition.sourceSha256)throw new Error('원본 SHA 불일치: '+definition.sourcePath);
 const source=bytes.toString('utf8'),tree=ts.createSourceFile(definition.sourcePath,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const calls=[],branches=[];
 const line=node=>tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1;
 const visit=node=>{
  if(ts.isCallExpression(node)){
   const expression=node.expression.getText(tree);
   if(/^(?:npc|plr|map|cm)\./.test(expression))calls.push({line:line(node),api:expression,arguments:node.arguments.map(argument=>argument.getText(tree))});
  }
  if(ts.isIfStatement(node)||ts.isSwitchStatement(node)||ts.isForStatement(node)||ts.isWhileStatement(node))
   branches.push({line:line(node),kind:ts.SyntaxKind[node.kind],condition:node.expression?.getText(tree)??node.condition?.getText(tree)??'',
    source:node.getText(tree)});
  ts.forEachChild(node,visit);
 };visit(tree);
 const apis=[...new Set(calls.map(call=>call.api))].sort();
 cards.push({npcId:definition.npcId,sourcePath:definition.sourcePath,sourceSha256:sha,family:classify(apis),apis,calls,branches,
  parserDiagnostics:tree.parseDiagnostics.map(error=>({line:tree.getLineAndCharacterOfPosition(error.start??0).line+1,message:ts.flattenDiagnosticMessageText(error.messageText,' ')})),
  runtimeStatus:'not-started',acceptanceVerified:false,required:['원문 조건/보상/목적지 보존','typed next state/효과','SQL 현재 context/owner/revision','prefix 효과 재적용0','original operation/Query','분기별 실제 실행']});
}
const result={schemaVersion:1,classification:'AST 원본 조사이며 실행 완료가 아니다.',sourceNpcCount:rules.scripts.length,unportedCount:cards.length,
 families:families.map(([id,name])=>({id,name,count:cards.filter(card=>card.family===id).length})),cards};
await mkdir(dirname(target),{recursive:true});await writeFile(target,JSON.stringify(result,null,2)+'\n');
let previous='';try{previous=await readFile(document,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
const completion=new Map([...previous.matchAll(/^- \[([ x])\] S6-NPC-(\d+) .*sha=([a-f0-9]{64})$/gm)].map(match=>[Number(match[2]),{done:match[1]==='x',sha:match[3]}]));
const labels=new Map(families);
const tasks=cards.map(card=>`- [${completion.get(card.npcId)?.done&&completion.get(card.npcId)?.sha===card.sourceSha256?'x':' '}] S6-NPC-${card.npcId} ${labels.get(card.family)}의 원본 분기·효과·재생·현재 Query를 구현하고 실제 검증한다. sha=${card.sourceSha256}`);
const lines=['# P16 미이전 NPC 스크립트의 분기별 구현', '',...tasks,'',
 '각 체크는 해당 script의 실제 구현·SQL·프레임·복구·브라우저 근거를 확인한 뒤 변경한다. 이 문서는 source AST 목록이며 checkbox는 실행 전에 완료로 바꾸지 않는다.', '',
 `입력 후보는 \`${packRoot}\`다. NPC 정의 ${rules.scripts.length}개 중 현재 unported ${cards.length}개를 원본 SHA로 대조했다. 원본 event3개는 별도 EventRules 범위이며 이 NPC 작업 목록에 섞지 않는다.`, '',
 '| 기능군 | 현재 미이전 NPC 수 |', '|---|---:|',...result.families.map(family=>`| ${family.name} | ${family.count} |`),'',
 `원본 각 API 호출의 line·인자·if/switch/loop 전체 본문·parser 진단은 \`${target}\`에 기록했다. TypeScript parser는 원본 JS를 읽기만 하며 실행하지 않는다. 원문 분기를 그룹화해 기존 NpcRules의 명시 C# 상태 머신/declarative content에 옮긴다. 거대한 Goja/Jint API 모방 엔진을 추가하지 않는다.`, '',
 '이전 단계와 미이전 단계의 효과를 분리한다. 과거 transcript를 복구하더라도 이미 확정한 GiveItem/GiveMesos/quest/warp는 다시 적용하지 않는다. 동일 operation ID는 영수증으로 수렴하며 Query는 현재 자산을 읽는다. 각 script의 필요한 party/guild/buddy/pet/event context는 SQL owner·membership revision을 검사하고 같은 자산 TX 또는 명시 영수증 인계로 확정한다.', '',
 '원본에 있는 가격·수량·조건·목적지·문구는 보존한다. NX 아이템 수치·맵 좌표·외형의 누락만 개별 Q03 정책으로 표시한다. 지원하지 않는 API나 구문을 generic dialogue로 대체해 완료로 표시하지 않는다. 목록을 재생성해도 같은 SHA의 완료 체크만 보존하고 원본 변경은 미완료로 되돌린다.',''];
await mkdir(dirname(document),{recursive:true});await writeFile(document,lines.join('\n'));
console.log(JSON.stringify({status:'AUDIT',npcDefinitions:rules.scripts.length,unported:cards.length,families:result.families,parserIssues:cards.filter(card=>card.parserDiagnostics.length).length,output:target,document}));
