import {createHash} from 'node:crypto';
import ts from '../../client/node_modules/typescript/lib/typescript.js';

// 읽은 JS를 실행하지 않고 두 훈련 script의 유한 조건을 고정한다.
export function compilePet(source,path,npcId=Number(path.match(/(\d+)\.js$/)?.[1])){
  if(![1012007,2040033].includes(npcId))return null;
  const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  if(tree.parseDiagnostics.length)throw new Error('pet_source_parse_error');
  const calls=[],messages=[],arrays=[];let returns=0;
  const visit=node=>{
    if(ts.isReturnStatement(node))returns++;
    if(ts.isArrayLiteralExpression(node)&&node.elements.every(ts.isNumericLiteral))arrays.push(node.elements.map(value=>Number(value.text)));
    if(ts.isCallExpression(node)){
      const api=node.expression.getText(tree);calls.push(api);
      if(/^(npc|cm)\.send/.test(api)&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0]))messages.push(node.arguments[0].text);
    }
    ts.forEachChild(node,visit);
  };visit(tree);
  const allowed=new Set(['plr.getPosition','plr.notice','plr.itemQuantity','plr.getPet','plr.takeItemById','plr.giveClosenessAll',
    'npc.sendOk','npc.sendNext','cm.haveItem','cm.sendOk','cm.sendNext','cm.sendNextPrev','cm.getPlayer','cm.getPlayer().getPet',
    'cm.gainItem','cm.gainClosenessAll','Math.floor','Math.random']);
  if(calls.some(api=>!allowed.has(api))||!arrays.some(values=>JSON.stringify(values)==='[1,2,3,4,5,6,7,8,9]')||returns!==0)
    throw new Error('pet_source_contract_changed');
  const compact=source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,'').replace(/\s+/g,'');
  const checks=npcId===1012007?['plr.getPosition().y>-1586','plr.notice(5,','plr.itemQuantity(4031035)<1','plr.getPet(0)!=null',
    'plr.takeItemById(4031035,1)','plr.giveClosenessAll(close[Math.floor(Math.random()*close.length)])']:
    ['!cm.haveItem(4031128,1)','cm.haveItem(4031128,1)&&cm.getPlayer().getPet(0)!=null','cm.gainItem(4031128,-1)',
      'cm.gainClosenessAll(closeArr[Math.floor(Math.random()*closeArr.length)])','cm.sendNextPrev('];
  if(checks.some(fragment=>!compact.includes(fragment)))throw new Error('pet_source_effect_changed');
  return{kind:'pet-training',petTrainingEvidence:{sourceSha256:createHash('sha256').update(source).digest('hex'),calls,messages,
    letterItemId:npcId===1012007?4031035:4031128,letterQuantity:1,closenessChoices:[1,2,3,4,5,6,7,8,9],requiresCurrentPetIndex:0,
    notice:npcId===1012007?{minimumYExclusive:-1586,noticeType:5,stopsExecution:false}:null,
    originalMissing:npcId===1012007?['script.go에 getPosition/getPet/itemQuantity/takeItemById/giveClosenessAll wrapper 구현이 없다.']:
      ['script.go의 globals는 npc/plr/map이며 cm/getPlayer/gainClosenessAll wrapper 구현이 없다.'],
    authored:['Q03 typed 펫 훈련 API와 계정 cash 잠금·장착 펫 snapshot·NPC 영수증 같은 TX를 제공한다.',
      '원본 Go와 현재 서버의 single 장착 펫 집합 전체를 변경한다. 다중 펫 복원 완료로 보고하지 않는다.',
      '편지 부족 안내 뒤에도 원문은 진행하지만 실제 친밀도 효과에는 편지1 원자 소비를 필수로 한다.',
      '원본2040033 성공 뒤 마지막 안내를 표시한다. 후진으로 효과를 반복하지 않도록 효과 단계 뒤 history를 비운다.'],
    acceptanceVerified:false}};
}
