import ts from '../../client/node_modules/typescript/lib/typescript.js';

const missingIds=new Set([1012002,1032002,1052003,1061000,2010003,2020000,2020002,2040016,2040020,2040021,2040022]);
export function compileRepair(source,path,npcId){
 if(!missingIds.has(npcId)&&npcId!==1022003&&npcId!==1052002)return null;
 const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),calls=[];
 if(tree.parseDiagnostics.length)throw new Error('repair_source_parse_error');
 const visit=node=>{if(ts.isCallExpression(node))calls.push(node);ts.forEachChild(node,visit);};visit(tree);
 const allowed=new Set(['npc.sendYesNo','npc.selection','npc.sendRepairWindow','npc.sendRepair','npc.openRepairUI',
  'npc.sendNext','npc.sendOk','npc.sendShop']);
 if(calls.some(call=>!allowed.has(call.expression.getText(tree))))throw new Error('unsupported_repair_source_api');
 const confirms=calls.filter(call=>call.expression.getText(tree)==='npc.sendYesNo');
 const declined=calls.filter(call=>['npc.sendNext','npc.sendOk'].includes(call.expression.getText(tree)));
 const expectedConfirms=npcId===1032002?2:1;
 if(confirms.length!==expectedConfirms||declined.length!==1||
  [...confirms,...declined].some(call=>call.arguments.length!==1||!ts.isStringLiteral(call.arguments[0])))
  throw new Error('repair_source_dialogue_shape_changed');
 if(npcId===1022003&&!/npc\.sendShop\(\[\[1000000,\s*0\]\]\)/.test(source))throw new Error('repair_source_shop_changed');
 if(npcId===1052002&&!/false\)\s*&&\s*npc\.sendRepairWindow\(\)/.test(source))throw new Error('repair_noop_source_changed');
 return{kind:npcId===1022003?'repair-shop':npcId===1052002?'repair-noop':'repair-missing',repair:{prompt:confirms.at(-1).arguments[0].text,
  declined:declined[0].arguments[0].text,...(confirms.length===2?{firstPrompt:confirms[0].arguments[0].text}:{})},
  ...(npcId===1022003?{shop:[{itemId:1000000,price:0}]}:{}),repairEvidence:{
   calls:calls.map(call=>call.expression.getText(tree)),
   status:npcId===1022003||npcId===1052002?'source-compiled':'source-partial-original-api-missing',
   originalMissing:npcId===1022003||npcId===1052002?[]:['수리 창 API와 장비 내구도/수리 handler가 제공된 원본 서버에 없다.'],
   authored:npcId===2040022?['원본은 No 대화 뒤에도 미존재 수리 API를 호출한다. No 이후에는 닫도록 안전 보완한다.']:[],
   behavior:npcId===1022003?'원본의 수리 주석과 실제 무료 모자 상점을 구분한다.':npcId===1052002?'원본 단락 평가로 수리 호출에 도달하지 않는다. Yes는 닫고 No는 원문 표시 뒤 닫는다.':'No 대화와 중복 확인을 보존하고 Yes는 명시적 미지원 거절로 자산을 보존한다.',
   acceptanceVerified:false}};
}
