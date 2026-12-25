import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import ts from '../../client/node_modules/typescript/lib/typescript.js';

// 외형 script의 정확한 ID·배열·분기·API를 추출한다. 원본 JS를 실행하지 않는다.
const source=resolve(process.argv[2]??'C:/WorkingDev/Valhalla-master');
const output=resolve(process.argv[3]??'.runtime/p16-npc-appearance-source.json');
const audit=JSON.parse(await readFile('.runtime/p16-unported-script-branches.json','utf8'));
const cards=[];
for(const entry of audit.cards.filter(card=>card.family==='appearance')){
  const bytes=await readFile(resolve(source,entry.sourcePath));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  if(sha256!==entry.sourceSha256)throw new Error(`원본 외형 script SHA 변경: ${entry.npcId}`);
  const text=bytes.toString('utf8'),tree=ts.createSourceFile(entry.sourcePath,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const declarations=[],arrayAssignments=[],calls=[],conditions=[],couponIds=new Set();
  const line=node=>tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1;
  function visit(node){
    if(ts.isVariableDeclaration(node)&&node.initializer){
      const value=node.initializer;
      declarations.push({name:node.name.getText(tree),line:line(node),expression:value.getText(tree),
        numericValue:ts.isNumericLiteral(value)?Number(value.text):undefined,
        numericArray:ts.isArrayLiteralExpression(value)&&value.elements.every(ts.isNumericLiteral)?value.elements.map(item=>Number(item.text)):undefined});
    }
    if(ts.isNumericLiteral(node)&&Number(node.text)>=5150000&&Number(node.text)<5160000)couponIds.add(Number(node.text));
    if(ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isArrayLiteralExpression(node.right))
      arrayAssignments.push({name:node.left.getText(tree),line:line(node),expression:node.right.getText(tree),
        numericArray:node.right.elements.every(ts.isNumericLiteral)?node.right.elements.map(item=>Number(item.text)):undefined});
    if(ts.isCallExpression(node))calls.push({api:node.expression.getText(tree),line:line(node),arguments:node.arguments.map(argument=>argument.getText(tree))});
    if(ts.isIfStatement(node)||ts.isConditionalExpression(node))conditions.push({line:line(node),expression:node.condition?node.condition.getText(tree):node.expression.getText(tree)});
    ts.forEachChild(node,visit);
  }
  visit(tree);
  const fields=[...new Set(calls.filter(call=>/^plr\.set(SkinColor|Hair|Face)$/.test(call.api)).map(call=>call.api==='plr.setSkinColor'?'skin':call.api.slice(7).toLowerCase()))];
  cards.push({npcId:entry.npcId,path:entry.sourcePath,sha256,couponIds:[...couponIds].sort((a,b)=>a-b),fields,
    declarations,arrayAssignments,calls,conditions,randomCalls:calls.filter(call=>call.api==='Math.random').length,
    sourceAppliesAppearance:fields.length>0,
    status:'source-extracted',acceptanceVerified:false,
    missing:['원본 NX 쿠폰 이름·상품SN·가격·이미지와 스타일 이미지이다. script에 있는 스타일 ID 목록은 원본으로 보존한다.'],
    policy:'현재 피부3개 정적 handler는 재사용한다. haircut 색 유지·dye 기본값·face 변형·lens 색과 gender/job 조건·무작위 선택을 개별 typed 계약으로 연결한다.'});
}
await mkdir(dirname(output),{recursive:true});
await writeFile(output,JSON.stringify({schemaVersion:1,sourceRoot:source,cards,acceptanceVerified:false},null,2)+'\n');
console.log(JSON.stringify({output,cards:cards.length,coupons:[...new Set(cards.flatMap(card=>card.couponIds))].sort((a,b)=>a-b),
  random:cards.filter(card=>card.randomCalls>0).map(card=>card.npcId),acceptanceVerified:false}));
