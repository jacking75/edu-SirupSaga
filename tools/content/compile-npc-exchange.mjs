import ts from '../../client/node_modules/typescript/lib/typescript.js';
import {createHash} from 'node:crypto';

const known=new Set([9100100,9100101,9100102,9100103,9100104,9100105,9100106,9100107,9120010,2040014,2040050,1032100,
  2030006,2040026,2040028,2040035,2040047,2060009]);
// 유한 원본 배열과 명시적인 Q03 손상 분기 교정만 지원한다. 원본 JS는 실행하지 않는다.
export function compileExchange(source,path){
  const npcId=Number(path.match(/(\d+)\.js$/)?.[1]);if(!known.has(npcId))return null;
  const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const assignments=new Map(),calls=[];
  function literal(node){
    if(ts.isNumericLiteral(node))return Number(node.text);
    if(ts.isPrefixUnaryExpression(node)&&node.operator===ts.SyntaxKind.MinusToken)return -literal(node.operand);
    if(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))return node.text;
    if(ts.isArrayLiteralExpression(node))return node.elements.map(literal);
    throw new Error('지원하지 않는 교환 원본 배열: '+path);
  }
  function add(name,value){if(!assignments.has(name))assignments.set(name,[]);assignments.get(name).push(value);}
  function visit(node){
    if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer&&ts.isArrayLiteralExpression(node.initializer))add(node.name.text,literal(node.initializer));
    if(ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isIdentifier(node.left)&&ts.isArrayLiteralExpression(node.right))add(node.left.text,literal(node.right));
    if(ts.isCallExpression(node))calls.push(node);
    ts.forEachChild(node,visit);
  }
  visit(tree);
  const array=(name,index=0)=>{const result=assignments.get(name)?.[index];if(!Array.isArray(result))throw new Error('원본 교환 배열 누락: '+path+'/'+name);return result;};
  const nodes=[],required=new Set(),corrections=[];let ordinal=0;
  function node(kind,properties={}){const value={key:`exchange-${ordinal++}`,kind,text:'',next:null,choices:[],canBack:false,...properties};nodes.push(value);return value.key;}
  const message=(text,next=null)=>node('message',{text,next,canNext:next!==null});
  const confirm=next=>node('confirm',{text:'표시한 재료나 티켓을 소비해 교환한다.',choices:[{id:0,label:'아니오',next:null},{id:1,label:'예',next}]});
  const selection=(text,choices)=>node('selection',{text,choices:choices.map((choice,id)=>({id,...choice}))});
  const failed=message('재료·티켓·메소 또는 가방 공간을 확인한다. 교환 실패 시 자산을 보존한다.');
  function exchange(costs,rewards,mesosCost=0,ticketIds=[],primaryTicketMapId=0,success=null){
    for(const row of [...costs,...rewards]){
      if(!Number.isSafeInteger(row.itemId)||row.itemId<1000000||row.itemId>=6000000||!Number.isInteger(row.quantity)||row.quantity<=0||row.quantity>32767)
        throw new Error('원본 교환 ID/수량 범위 변경: '+path);
      required.add(row.itemId);
    }
    if(!rewards.length||rewards.length>1024||mesosCost<0||!Number.isSafeInteger(mesosCost))throw new Error('원본 교환 보상/비용 변경: '+path);
    for(const ticket of ticketIds)required.add(ticket);
    return node('exchange',{exchange:{costs,rewards,mesosCost,ticketIds,primaryTicketMapId,
      success:success??message('교환을 적용했다.'),failure:failed}});
  }
  const row=(itemId,quantity=1)=>({itemId,quantity});
  const predicate=(kind,value,subjectId=0,comparison='equal')=>({kind,value,subjectId,comparison});
  const branch=(condition,yes,no)=>node('branch',{predicate:condition,true:yes,false:no});
  const warp=(mapId,warpPortalId=null)=>node('warp',{mapId,...(warpPortalId===null?{}:{warpPortalId})});
  const assets=(next,mesosDelta=0,items=[],extra={})=>{for(const value of items)required.add(value.itemId);for(const itemId of extra.removeAllItemIds??[])required.add(itemId);
    return node('assets',{next,assets:{mesosDelta,items,...extra}});};
  const paidWarp=(mapId,price)=>confirm(branch(predicate('mesos',price,0,'greater-equal'),assets(warp(mapId),-price),message('메소가 부족하다.')));
  let start;
  if(npcId===2030006){
    const quests=array('quest');if(quests.length!==14||!source.includes('910540000'))throw new Error('원본 냉기석 퀘스트/목적지 변경: '+path);
    start=branch({kind:'any',children:quests.map(value=>predicate('quest-status',1,value))},confirm(warp(910540000)),message('신비로운 차가운 기운이 돌을 감싼다.'));
  }else if(npcId===2040026){
    const destinations=array('maps');if(JSON.stringify(destinations)!=='[221020000,221022100,221023200]'||!source.includes('15000'))throw new Error('원본 Eos 목적지/가격 변경: '+path);
    start=message('Eos Tower 마법석의 원본 목적지와15000메소 요금을 선택한다.',selection('목적지를 선택한다.',destinations.map(mapId=>({label:`${mapId} / 15000메소`,next:paidWarp(mapId,15000)}))));
    corrections.push('Q03 선택 라벨/문구다. 원본 문구의 Eos Rock Scroll은 실행 분기에 없으므로 무료 scroll 경로를 추가하지 않는다.');
  }else if(npcId===2060009){
    for(const value of [230000000,230030200,251000100,1000,10000])if(!source.includes(String(value)))throw new Error('원본 Dolphin 목적지/요금 변경: '+path);
    const aquarium=selection('Dolphin Taxi 목적지를 선택한다.',[{label:'Sharp Unknown / 1000메소',next:paidWarp(230030200,1000)},
      {label:'Herb Town / 10000메소',next:paidWarp(251000100,10000)}]);
    start=branch(predicate('map-id',230000000),aquarium,branch(predicate('map-id',251000100),paidWarp(230000000,10000),message('이 지도에는 원본 Dolphin Taxi 경로가 없다.')));
  }else if(npcId===2040035||npcId===2040047){
    const cleanup=assets(warp(npcId===2040035?221024500:922010000),0,[],{removeAllItemIds:[4001022,4001023]});
    if(!source.includes('4001022')||!source.includes('4001023'))throw new Error('원본 PQ 종료 재료 변경: '+path);
    start=confirm(npcId===2040047?branch(predicate('map-id',922010000),warp(221024500),cleanup):cleanup);
    corrections.push('현재 원본 pass/key 수량 전체를 같은 이동 TX에서 정리한다. No/Cancel은 소모/이동0이다.');
  }else if(npcId===2040028){
    for(const value of [3230,4031094,300000,173035,221023200])if(!source.includes(String(value)))throw new Error('원본 Pendulum 완료 보상/목적지 변경: '+path);
    const destination=()=>warp(221023200,4);
    const thanks=message('시계탑을 복구했다. 밖으로 이동한다.',destination());
    const reward=assets(thanks,300000,[row(4031094,-1)],{experience:173035,questCompletions:[3230]});
    const finish=message('Pendulum을 찾았다. 퀘스트3230 보상을 적용한다.',reward);
    const stay=message('다른 인형의 집에서 Pendulum을 찾아온다.');
    const leave=node('confirm',{text:'포기하고 원본 목적지로 나간다.',choices:[{id:0,label:'계속 진행',next:stay},{id:1,label:'나가기',next:destination()}]});
    const search=selection('인형의 집에서 Pendulum을 찾는다.',[{label:'밖으로 나가기',next:leave}]);
    const active=branch(predicate('item',0,4031094,'greater'),finish,search);
    start=branch(predicate('quest-status',1,3230),active,message('현재 퀘스트3230이 진행 중이 아니므로 밖으로 이동한다.',destination()));
    corrections.push('원본 quest3230 완료·300000메소·173035EXP·Pendulum1 소모는 같은 TX다. EXP는 기존 권위 성장 계산을 사용한다. 포탈4의 정확 ID가 없으면 거절한다.');
  }else if(npcId>=9100100&&npcId<=9100107){
    const name=assignments.has('prize')?'prize':assignments.has('prizes')?'prizes':'prizeList';const prizes=array(name);
    if(!prizes.every(value=>Number.isSafeInteger(value)))throw new Error('원본 추첨 목록 형태 변경: '+path);
    if(calls.filter(call=>call.expression.getText(tree)==='Math.random').length!==1)throw new Error('원본 추첨 RNG 수 변경: '+path);
    const primaryTicketMapId=({9100101:101000000,9100103:103000000,9100104:105000000})[npcId]??0;
    if(primaryTicketMapId&&!source.includes(String(primaryTicketMapId)))throw new Error('원본 티켓 맵 조건 변경: '+path);
    start=confirm(exchange([],prizes.map(value=>row(value)),0,[5220000,5451000],primaryTicketMapId));
    corrections.push('Q03: Yes에만 추첨한다. 티켓 부족은 RNG/자산 효과0이며 지급과 티켓1 소모를 동일 TX로 확정한다.',
      '원본 배열 순서와 중복 가중치를 보존한다. source slot 오류·음수GiveItem 오용·실패/No fallthrough는 ID 기반 원자 교환으로 교정한다.');
  }else if(npcId===1032100){
    const costs=calls.filter(call=>call.expression.getText(tree)==='plr.takeMesos').map(call=>literal(call.arguments[0]));
    const output=calls.filter(call=>call.expression.getText(tree)==='plr.giveItem').map(call=>row(literal(call.arguments[0]),literal(call.arguments[1])));
    if(JSON.stringify(costs)!=='[10000,15000,30000]'||JSON.stringify(output)!=='[{"itemId":4011007,"quantity":1},{"itemId":4021009,"quantity":1},{"itemId":4031042,"quantity":1}]')
      throw new Error('원본 요정 제조법 지급/비용 변경: '+path);
    const materials=[Array.from({length:7},(_,index)=>4011000+index),Array.from({length:9},(_,index)=>4021000+index),[4001006,4011007,4021008]];
    for(const itemId of [...materials[0],...materials[2]])if(!source.includes(String(itemId)))throw new Error('원본 요정 재료 변경: '+path);
    if(!/4021000\s*;\s*\w+\s*<=\s*4021008/.test(source))throw new Error('원본 보석 재료 범위 변경: '+path);
    const menu=selection('원본 요정 제조법을 선택한다.',output.map((reward,index)=>({label:`${reward.itemId} × 1 / ${costs[index]}메소`,
      next:confirm(exchange(materials[index].map(value=>row(value)),[reward],costs[index]))})));
    const intro=calls.find(call=>call.expression.getText(tree)==='npc.sendBackNext');
    start=message(literal(intro.arguments[0]),menu);
    corrections.push('Q03: 재료·메소 선소모 후 giveItem 실패 경로를 같은 TX에서 전체 원복한다. Black Feather의 원본 문구상 거래/폐기 제한과 NX item flag 누락은 별도 정의 정책이다.');
  }else if(npcId===9120010){
    const materials=array('item'),prizes=array('Prizes'),quantities=array('num');
    if(prizes.length!==quantities.length||!source.includes('100')||calls.filter(call=>call.expression.getText(tree)==='Math.random').length!==1)
      throw new Error('원본 재료/보상/무작위 수 변경: '+path);
    const menu=selection('원본 목록의 재료100개를 선택한다.',materials.map(itemId=>({label:`재료 ${itemId} × 100`,next:confirm(exchange([row(itemId,100)],prizes.map((value,index)=>row(value,quantities[index]))))})));
    start=confirm(menu);
    corrections.push('Q03: 첫 No는 종료한다. 재료100 미만·가방 실패는 보상/소모 전체0이며 같은 TX로 원자 교환한다.');
  }else if(npcId===2040050){
    const recipes=[];
    for(let group=0;group<2;group++){
      const output=array('items',group),materials=array('matSet',group),quantities=array('matSetQty',group),prices=array('costSet',group);
      if(output.length!==6||materials.length!==6||quantities.length!==6||prices.length!==6)throw new Error('원본6개 제조법 변경: '+path);
      const choices=output.map((itemId,index)=>{
        if(materials[index].length!==quantities[index].length)throw new Error('원본 재료 수량 변경: '+path);
        const costs=materials[index].map((value,offset)=>row(value,quantities[index][offset]));
        return {label:`${itemId} × 5 / 재료 ${costs.map(value=>`${value.itemId} × ${value.quantity}`).join(', ')} / ${prices[index]}메소`,
          next:confirm(exchange(costs,[row(itemId,5)],prices[index]))};
      });
      recipes.push({label:group===0?'마법의 돌 제조':'소환의 돌 제조',next:selection('원본6개 제조법에서 선택한다.',choices)});
    }
    const menu=selection('제조할 돌을 선택한다.',recipes);
    const intro=calls.find(call=>call.expression.getText(tree)==='npc.sendNext');
    start=message(literal(intro.arguments[0]),menu);
    corrections.push('Q03: 재료·메소 선소모 뒤 지급 실패로 비용을 잃는 원본 경로를 같은 TX의 전체 원복으로 교정한다.');
  }else{
    const outputs=array('omok'),first=array('omok1'),second=array('omok2');
    if(outputs.length!==6||first.length!==6||second.length!==6)throw new Error('원본 Omok 제조법 변경: '+path);
    const omok=selection('원본 Omok Set을 선택한다.',outputs.map((itemId,index)=>({label:`Omok ${itemId}`,
      next:confirm(exchange([row(first[index]),row(second[index]),row(4030009)],[row(itemId)]))})));
    const memory=confirm(exchange([row(4030012,15)],[row(4080100)]));
    const create=selection('원본 미니게임 도구를 선택한다.',[{label:'Omok Set',next:omok},{label:'Memory Set',next:memory}]);
    // 원본 설명 분기는 읽기 전용으로 모두 보존한다.
    const explanations=[];
    for(const branch of [0,1]){
      const texts=[];
      for(const call of calls){
        if(!['npc.sendNext','npc.sendBackNext'].includes(call.expression.getText(tree)))continue;
        let parent=call.parent,inside=false;
        while(parent){if(ts.isIfStatement(parent)&&parent.expression.getText(tree)==='sel2 === 0'){
          inside=branch===0?call.getStart(tree)>=parent.thenStatement.getStart(tree)&&call.end<=parent.thenStatement.end:
            !!parent.elseStatement&&call.getStart(tree)>=parent.elseStatement.getStart(tree)&&call.end<=parent.elseStatement.end;break;}parent=parent.parent;}
        if(inside)texts.push({text:literal(call.arguments[0]),canBack:call.expression.getText(tree)==='npc.sendBackNext'});
      }
      if(!texts.length)throw new Error('원본 미니게임 설명 분기 변경: '+path);
      let next=null;for(const value of texts.reverse())next=node('message',{text:value.text,next,canNext:next!==null,canBack:value.canBack});
      explanations.push({label:branch===0?'Omok 설명':'Memory 설명',next});
    }
    start=selection('미니게임 도구 제조 또는 설명을 선택한다.',[{label:'도구 제조',next:create},{label:'설명',next:selection('미니게임 설명을 선택한다.',explanations)}]);
    corrections.push('Q03: 원본 TakeItem3인수·slot0 대신 정확한 재료ID와 수량을 원자 소모한다. 추가 확인 문구는 자체 UI이며 No/Cancel은 소비하지 않는다.');
  }
  return {graph:{start,nodes},requiredItemIds:[...required],exchangeEvidence:{npcId,path,
    sourceSha256:createHash('sha256').update(source).digest('hex'),corrections,acceptanceVerified:false,
    policy:'원본 배열·수량·map조건과 Q03 손상 분기 교정·임시 표시를 분리한다. Math.random은 권위 operation RNG로 대체하며 공개DTO를 추가하지 않는다.'}};
}
