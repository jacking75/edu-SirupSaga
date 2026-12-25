import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import ts from '../../client/node_modules/typescript/lib/typescript.js';

const source=resolve(process.argv[2]??'C:/WorkingDev/Valhalla-master');
const candidate=resolve(process.argv[3]??'.runtime/p16-npc-grant-items-candidate-v20');
const output=resolve(process.argv[4]??'.runtime/p16-npc-exchange-contracts.json');
const audit=JSON.parse(await readFile('.runtime/p16-unported-script-branches.json','utf8'));
const items=new Set(JSON.parse(await readFile(resolve(candidate,'rules/items.json'),'utf8')).items.map(item=>item.itemId));
const rules=JSON.parse(await readFile(resolve(candidate,'rules/npcs.json'),'utf8'));
const definitions=rules.scripts;
if(!Array.isArray(definitions))throw new Error('NPC 정의 배열이 없다.');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const cards=[];
const additional=new Set([2030006,2040022,2040026,2040028,2040035,2040047,2060009,1043000,1043001,1022003,
  1002002,1052007,1052008,1052009,1052010,9120013,1063000,1063001,1063002,22000,1072000,1072001,1072002,1072003,1072004,1072005,1072006,1072007,9103003]);
for(const entry of audit.cards.filter(card=>card.family==='exchange'||additional.has(card.npcId))){
  const bytes=await readFile(resolve(source,entry.sourcePath));
  if(sha(bytes)!==entry.sourceSha256)throw new Error('원본 SHA 변경: '+entry.sourcePath);
  const tree=ts.createSourceFile(entry.sourcePath,bytes.toString('utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const variables=new Map(),calls=[],branches=[];
  function variable(name,value){if(!variables.has(name))variables.set(name,[]);variables.get(name).push(value);}
  function discover(node){
    if(ts.isVariableDeclaration(node)&&node.initializer&&ts.isIdentifier(node.name))variable(node.name.text,node.initializer);
    if(ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isIdentifier(node.left))variable(node.left.text,node.right);
    ts.forEachChild(node,discover);
  }
  discover(tree);
  function ids(node,visited=new Set()){
    if(!node)return [];
    if(ts.isNumericLiteral(node)){const value=Number(node.text);return value>=1000000&&value<6000000?[value]:[];}
    if(ts.isIdentifier(node)&&!visited.has(node.text))return (variables.get(node.text)??[]).flatMap(value=>ids(value,new Set([...visited,node.text])));
    if(ts.isElementAccessExpression(node))return ids(node.expression,visited);
    if(ts.isArrayLiteralExpression(node))return node.elements.flatMap(value=>ids(value,visited));
    if(ts.isConditionalExpression(node))return [...ids(node.whenTrue,visited),...ids(node.whenFalse,visited)];
    return [];
  }
  const line=node=>tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1;
  function inspect(node){
    if(ts.isIfStatement(node))branches.push({line:line(node),condition:node.expression.getText(tree),
      hasElse:!!node.elseStatement});
    if(ts.isCallExpression(node)&&(/^(plr\.(giveItem|takeItem|removeItemsByID|itemCount|giveMesos|takeMesos)|npc\.sendShop)$/.test(node.expression.getText(tree)))){
      const api=node.expression.getText(tree),itemApi=!api.endsWith('Mesos');
      const conditions=[];
      for(let parent=node.parent;parent;parent=parent.parent){
        if(ts.isIfStatement(parent))conditions.push(parent.expression.getText(tree));
        if(ts.isBinaryExpression(parent)&&[ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken].includes(parent.operatorToken.kind))
          conditions.push(parent.getText(tree));
      }
      calls.push({api,line:line(node),arguments:node.arguments.map(argument=>argument.getText(tree)),
        possibleItemIds:itemApi?[...new Set(ids(node.arguments[0]))]:[],conditions,
        ...(api==='plr.takeItem'?{argumentContract:'원본 wrapper는(id,slot,amount,invID)4개다. 인수2개를 ID/수량으로 해석하지 않는다.',
          exactArity:node.arguments.length===4}:{}),
        resultUse:ts.isExpressionStatement(node.parent)?'ignored':'conditional-or-value'});
    }
    ts.forEachChild(node,inspect);
  }
  inspect(tree);
  const referencedIds=[...new Set(calls.flatMap(call=>call.possibleItemIds))].sort((a,b)=>a-b);
  const definition=definitions.find(value=>value.npcId===entry.npcId);
  cards.push({npcId:entry.npcId,source:{path:entry.sourcePath,sha256:entry.sourceSha256},
    currentKind:definition?.kind??'missing',calls,branches,referencedIds,missingItemIds:referencedIds.filter(id=>!items.has(id)),
    acceptanceVerified:false,
    ...(entry.npcId===9120010?{sourceDefects:['No 문구 후 return이 없어 선택/교환으로 계속 진행한다.','재료100 미만 실패 문구 뒤 지급을 계속 진행한다.','giveItem false 뒤 removeItemsByID100을 계속 진행한다.'],
      q03Required:['No/Cancel 자산 불변','재료100 확인·보상 지급·원료100 소모를 한 TX로 처리한다.','가방 실패는 지급/소모/영수증 효과가 모두0이다.']}:{}),
    ...(entry.npcId===2040014?{sourceDefects:['takeItem3인수는 원본4인수 signature와 맞지 않는다. slot0은 현재 ID 기반 소모를 보증하지 않는다.']}:{}),
    ...(entry.npcId===9100102?{sourceDefects:['takeItem의 invID4는 원본5220000/5451000 cash category5와 맞지 않는다. 지급 후 소모 실패 반환값을 무시한다.']}:{}),
    ...(entry.npcId===9100100?{sourceDefects:['itemCount 전역 함수는 script wrapper에 정의되지 않았다.','sendYesNo 반환 go를 사용하지 않아 No 이후에도 진행한다.','giveItem(ticket,-1)은 원본 GiveItem 지급 signature이며 ID 소비 API가 아니다.'],
      q03Required:['plr.itemCount 권위 상태를 사용한다.','Yes만 추첨하며 No/Cancel은 자산 불변이다.','티켓1 소모와 보상1 지급을 같은 TX로 확정한다.']}:{}),
    ...(entry.npcId===9100103?{sourceDefects:['No 이후 소비/추첨으로 계속 진행한다.','티켓을 먼저 소비하므로 보상 가방 실패에 원본 rollback이 없다.'],
      q03Required:['No/Cancel 자산 불변','103000000에서5220000 보유 시 우선 선택하는 원본 map조건 보존','가방 실패에 티켓도 보존하는 동일 TX']}:{}),
    ...(entry.npcId===9100104?{sourceDefects:['takeItem(ticket,-1,1,-1)은 유효한 slot/invID를 지정하지 않는다. 지급 후 소모 실패를 무시한다.'],
      q03Required:['105000000에서5220000 보유 시 우선 선택하는 원본 map조건 보존','ID 기반 티켓1 소모와 보상1 지급을 동일 TX로 확정한다.']}:{}),
  });
}
const evidence=[];
for(const path of ['channel/script.go','channel/player.go'])evidence.push({path,sha256:sha(await readFile(resolve(source,path)))});
await mkdir(dirname(output),{recursive:true});
await writeFile(output,JSON.stringify({schemaVersion:1,source,candidate,evidence,cards,
  missingIds:[...new Set(cards.flatMap(card=>card.missingItemIds))].sort((a,b)=>a-b),
  note:'원본 AST·호출 인수·반환값 사용 대조다. JS를 실행하지 않으며 candidate 등록이나 정적 대조를 실행 수용으로 표시하지 않는다.',
  acceptanceVerified:false},null,2)+'\n');
console.log(JSON.stringify({status:'SOURCE_REVIEWED',scripts:cards.length,missingItemCount:new Set(cards.flatMap(card=>card.missingItemIds)).size,output}));
