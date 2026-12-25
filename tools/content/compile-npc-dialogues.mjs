import {readFile,writeFile,mkdir,cp,access} from 'node:fs/promises';
import {resolve,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import ts from '../../client/node_modules/typescript/lib/typescript.js';
import {compileAppearance} from './compile-npc-appearance.mjs';
import {compileGuild} from './compile-npc-guild.mjs';
import {compileExchange} from './compile-npc-exchange.mjs';
import {compileRepair} from './compile-npc-repair.mjs';
import {compilePet} from './compile-npc-pet.mjs';
import {compileTraining} from './compile-npc-training.mjs';
import {localizeText} from './display-names.mjs';
import {loadDialogueTable} from './npc-dialogue-ko.mjs';
const dialogueKo=await loadDialogueTable();
const localizeDialogue=text=>{const named=localizeText(text);return dialogueKo.get(named)??named;};

// 원본의 효과 없는 문구/유한 선택만 build 시점에 명시적 그래프로 변환한다.
// 알 수 없는 호출·조건·값은 변환을 거절한다. JS 실행이나 런타임 API 모방은 하지 않는다.
const input=resolve(process.argv[2]??'.runtime/p14-gm-fmrooms-candidate');
const output=resolve(process.argv[3]??'.runtime/p16-dialogue-candidate');
const original=resolve(process.argv[4]??'C:/WorkingDev/Valhalla-master');
const outputRelative=relative(resolve('.runtime'),output);
if(!outputRelative||outputRelative.startsWith('..')||isAbsolute(outputRelative)||input===output)
 throw new Error('독립 .runtime 후보 출력 경로가 필요하다.');
try{await access(output);throw new Error('기존 후보를 덮어쓰지 않는다.');}catch(error){if(error.code!=='ENOENT')throw error;}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest=JSON.parse(await readFile(resolve(input,'manifest.json'),'utf8'));
for(const entry of manifest.packs)if(sha(await readFile(resolve(input,entry.path)))!==entry.sha256)
 throw new Error('입력 pack SHA 불일치: '+entry.path);
const catalog=JSON.parse(await readFile(resolve(input,'rules/npcs.json'),'utf8'));
const itemIds=new Set(JSON.parse(await readFile(resolve(input,'rules/items.json'),'utf8')).items.map(item=>item.itemId));
const audit=JSON.parse(await readFile(resolve('.runtime/p16-unported-script-branches.json'),'utf8'));
const dialogueIds=new Set(audit.cards.map(card=>card.npcId));

function compileTaxi(source,path){
 const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),variables={},calls=[];
 const literal=expression=>{
  if(ts.isStringLiteral(expression)||ts.isNoSubstitutionTemplateLiteral(expression))return expression.text;
  if(ts.isNumericLiteral(expression))return Number(expression.text);
  if(ts.isTypeOfExpression(expression)&&['plr.mapID','plr.position','plr.getPosition'].includes(expression.expression.getText(tree)))return 'function';
  if(ts.isArrayLiteralExpression(expression))return expression.elements.map(literal);
  if(ts.isBinaryExpression(expression)&&expression.operatorToken.kind===ts.SyntaxKind.PlusToken)return literal(expression.left)+literal(expression.right);
  if(ts.isElementAccessExpression(expression)&&expression.expression.getText(tree)==='towns'&&expression.argumentExpression.getText(tree)==='sel')return '{map}';
  if(ts.isCallExpression(expression)&&expression.expression.getText(tree)==='finalCost.toLocaleString')return '{price}';
  throw new Error('unsupported_taxi_source_literal');
 };
 const visit=node=>{
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer){try{variables[node.name.text]=literal(node.initializer);}catch{}}
  if(ts.isCallExpression(node))calls.push(node);
  ts.forEachChild(node,visit);
 };visit(tree);
 if(!/plr\.job\(\)\s*==\s*0\)\s*\?\s*0\.10\s*:\s*1\.00/.test(source)||
  !/plr\.mesos\(\)\s*<\s*finalCost/.test(source)||
  !/plr\.giveMesos\(-1\s*\*\s*finalCost\)/.test(source)||!source.includes('plr.warp(towns[sel])'))
  throw new Error('taxi_source_cost_or_destination_changed');
 const supported=new Set(['npc.sendNext','npc.sendSelection','npc.selection','npc.sendYesNo','npc.sendOk','plr.job',
  'Math.floor','cost.toLocaleString','finalCost.toLocaleString','plr.mesos','plr.giveMesos','plr.warp']);
 if(calls.some(call=>!supported.has(call.expression.getText(tree))))throw new Error('unsupported_taxi_source_api');
 const messages=calls.filter(call=>call.expression.getText(tree)==='npc.sendNext');
 const confirms=calls.filter(call=>call.expression.getText(tree)==='npc.sendYesNo');
 const denied=calls.filter(call=>call.expression.getText(tree)==='npc.sendOk');
 if(messages.length!==2||confirms.length!==1||denied.length!==1||!variables.towns||!variables.prices_num||typeof variables.text!=='string')
  throw new Error('taxi_source_message_shape_changed');
 return{destinations:variables.towns,prices:variables.prices_num,beginnerPricePercent:10,intro:literal(messages[0].arguments[0]),
  menu:variables.text,confirmation:literal(confirms[0].arguments[0]),missingMesos:literal(denied[0].arguments[0]),declined:literal(messages[1].arguments[0])};
}

function compileSkin(source,path,npcId){
 const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),environment={},calls=[];
 const literal=expression=>{
  if(ts.isStringLiteral(expression)||ts.isNoSubstitutionTemplateLiteral(expression))return expression.text;
  if(ts.isNumericLiteral(expression))return Number(expression.text);
  if(ts.isIdentifier(expression)&&Object.hasOwn(environment,expression.text))return environment[expression.text];
  if(ts.isArrayLiteralExpression(expression))return expression.elements.map(literal);
  if(ts.isBinaryExpression(expression)&&expression.operatorToken.kind===ts.SyntaxKind.PlusToken)return literal(expression.left)+literal(expression.right);
  throw new Error('unsupported_skin_source_literal');
 };
 const visit=node=>{
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer){
   try{environment[node.name.text]=literal(node.initializer);}catch{ /* 선택 응답은 정적 값이 아니다. */ }
  }
  if(ts.isCallExpression(node))calls.push(node);
  ts.forEachChild(node,visit);
 };visit(tree);
 const supported=new Set(['npc.sendBackNext','npc.sendNext','npc.sendOk','npc.sendAvatar.apply','npc.sendAvatar','npc.askAvatar',
  'npc.selection','plr.itemCount','plr.removeItemsByID','plr.giveItem','plr.setSkinColor']);
 for(const call of calls){const api=call.expression.getText(tree);if(!supported.has(api)&&!api.endsWith('.concat'))throw new Error('unsupported_skin_source_api:'+api);}
 const messages=calls.filter(call=>['npc.sendNext','npc.sendBackNext','npc.sendOk'].includes(call.expression.getText(tree)));
 if(messages.length!==(npcId===1012105?4:3))throw new Error('skin_source_message_shape_changed');
 const skin=environment.skin;
 if(!Array.isArray(skin)||skin.length<1||skin.length>128||skin.some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error('skin_source_values_invalid');
 const couponCalls=calls.filter(call=>call.expression.getText(tree)==='plr.itemCount');
 const consumes=calls.filter(call=>['plr.removeItemsByID','plr.giveItem'].includes(call.expression.getText(tree)));
 const setters=calls.filter(call=>call.expression.getText(tree)==='plr.setSkinColor');
 if(couponCalls.length!==1||consumes.length!==1||setters.length!==1)throw new Error('skin_source_effect_shape_changed');
 const couponId=literal(couponCalls[0].arguments[0]),consume=consumes[0];
 const quantity=consume.expression.getText(tree)==='plr.giveItem'&&ts.isPrefixUnaryExpression(consume.arguments[1])
  ?-literal(consume.arguments[1].operand):literal(consume.arguments[1]);
 if(literal(consume.arguments[0])!==couponId||quantity!==(consume.expression.getText(tree)==='plr.giveItem'?-1:1))
  throw new Error('skin_source_consumption_changed');
 const setter=setters[0].arguments[0];
 if(!ts.isElementAccessExpression(setter)||setter.expression.getText(tree)!=='skin'||setter.argumentExpression.getText(tree)!=='sel')
  throw new Error('skin_source_selection_changed');
 const avatars=calls.filter(call=>['npc.sendAvatar.apply','npc.sendAvatar','npc.askAvatar'].includes(call.expression.getText(tree)));
 if(avatars.length!==1)throw new Error('skin_source_avatar_changed');
 const avatar=avatars[0];let text;
 if(avatar.expression.getText(tree)==='npc.sendAvatar.apply'){
  const argument=avatar.arguments[1];
  if(!ts.isCallExpression(argument)||!ts.isPropertyAccessExpression(argument.expression)||!ts.isArrayLiteralExpression(argument.expression.expression)||
   argument.expression.name.text!=='concat'||argument.arguments.length!==1||argument.arguments[0].getText(tree)!=='skin')throw new Error('skin_source_avatar_changed');
  text=literal(argument.expression.expression.elements[0]);
 }else{if(avatar.arguments[1].getText(tree)!=='skin')throw new Error('skin_source_avatar_changed');text=literal(avatar.arguments[0]);}
 const success=messages[npcId===1012105?2:1],failure=messages[npcId===1012105?3:2];
 const message=(key,call,next=null)=>({key,text:literal(call.arguments[0]),kind:'message',next,choices:[],canBack:call.expression.getText(tree)==='npc.sendBackNext',canNext:true});
 return{start:'intro',nodes:[message('intro',messages[0],'skin-menu'),{key:'skin-menu',text,kind:'selection',next:null,
  choices:skin.map((value,id)=>({id,label:'피부 색상 '+value,next:'skin-effect-'+id})),canBack:false},
  ...skin.map((value,id)=>({key:'skin-effect-'+id,text:'',kind:'style',next:null,choices:[],
   style:{couponId,field:'skin',value,success:'skin-success',failure:'skin-missing'}})),
  message('skin-success',success),message('skin-missing',failure)]};
}

function compile(source,path,npcId){
 const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 if(tree.parseDiagnostics.length)throw new Error('source_parser_error');
 const nodes=[];
 const flatten=statement=>ts.isBlock(statement)?Array.from(statement.statements):[statement];
 const value=(expression,environment,pending)=>{
  if(ts.isStringLiteral(expression)||ts.isNoSubstitutionTemplateLiteral(expression))return expression.text;
  if(ts.isNumericLiteral(expression))return Number(expression.text);
  if(expression.kind===ts.SyntaxKind.TrueKeyword)return true;
  if(expression.kind===ts.SyntaxKind.FalseKeyword)return false;
  if(ts.isParenthesizedExpression(expression))return value(expression.expression,environment,pending);
  if(ts.isCallExpression(expression)&&['plr.getGender','plr.gender'].includes(expression.expression.getText(tree))&&Object.hasOwn(environment,'boundGender'))return environment.boundGender;
  if(ts.isArrayLiteralExpression(expression))return expression.elements.map(element=>value(element,environment,pending));
  if(ts.isTypeOfExpression(expression)&&['plr.mapID','plr.getMapId','plr.position','plr.getPosition'].includes(expression.expression.getText(tree)))return 'function';
  if(ts.isPrefixUnaryExpression(expression)){
   const operand=value(expression.operand,environment,pending);
   if(expression.operator===ts.SyntaxKind.MinusToken)return -operand;
   if(expression.operator===ts.SyntaxKind.PlusToken)return +operand;
   if(expression.operator===ts.SyntaxKind.ExclamationToken)return !operand;
   throw new Error('unsupported_source_unary_operator');
  }
  if(ts.isIdentifier(expression)){
   if(!Object.hasOwn(environment,expression.text))throw new Error('undefined_source_value:'+expression.text);
   if(environment[expression.text]===undefined)throw new Error('uninitialized_source_value:'+expression.text);
   if(environment[expression.text]?.symbolicRead||environment[expression.text]?.symbolicPredicate)throw new Error('source_value_needs_current_character');
   return environment[expression.text];
  }
  if(ts.isPropertyAccessExpression(expression)&&expression.name.text==='length'){
   const collection=value(expression.expression,environment,pending);if(Array.isArray(collection)||typeof collection==='string')return collection.length;
   throw new Error('source_length_not_literal');
  }
  if(ts.isConditionalExpression(expression))return value(expression.condition,environment,pending)?value(expression.whenTrue,environment,pending):value(expression.whenFalse,environment,pending);
  if(ts.isElementAccessExpression(expression)){
   const array=value(expression.expression,environment,pending),index=value(expression.argumentExpression,environment,pending);
   if(!Array.isArray(array)||!Number.isInteger(index)||index<0||index>=array.length)throw new Error('invalid_source_array_index');
   return array[index];
  }
  if(ts.isCallExpression(expression)&&expression.expression.getText(tree)==='npc.selection'){
   if(!Number.isInteger(pending))throw new Error('source_selection_without_menu');return pending;
  }
  if(ts.isCallExpression(expression)&&expression.expression.getText(tree)==='Math.floor'&&expression.arguments.length===1)
   return Math.floor(value(expression.arguments[0],environment,pending));
  if(ts.isCallExpression(expression)&&ts.isPropertyAccessExpression(expression.expression)&&expression.expression.name.text==='toLocaleString'&&expression.arguments.length===0){
   const number=value(expression.expression.expression,environment,pending);if(typeof number!=='number')throw new Error('source_format_not_number');return number.toLocaleString('en-US');
  }
  if(ts.isBinaryExpression(expression)){
   const left=value(expression.left,environment,pending),right=value(expression.right,environment,pending);
   switch(expression.operatorToken.kind){
    case ts.SyntaxKind.PlusToken:return left+right;
    case ts.SyntaxKind.MinusToken:return left-right;
    case ts.SyntaxKind.AsteriskToken:return left*right;
    case ts.SyntaxKind.SlashToken:return left/right;
    case ts.SyntaxKind.PercentToken:return left%right;
    case ts.SyntaxKind.EqualsEqualsEqualsToken:case ts.SyntaxKind.EqualsEqualsToken:return left===right;
    case ts.SyntaxKind.ExclamationEqualsEqualsToken:case ts.SyntaxKind.ExclamationEqualsToken:return left!==right;
    case ts.SyntaxKind.LessThanToken:return left<right;
    case ts.SyntaxKind.LessThanEqualsToken:return left<=right;
    case ts.SyntaxKind.GreaterThanToken:return left>right;
    case ts.SyntaxKind.GreaterThanEqualsToken:return left>=right;
    case ts.SyntaxKind.AmpersandAmpersandToken:return left&&right;
    case ts.SyntaxKind.BarBarToken:return left||right;
    default:throw new Error('unsupported_source_operator');
   }
  }
  throw new Error('unsupported_source_expression:'+ts.SyntaxKind[expression.kind]);
 };
 const sourceRead=(expression,environment,pending)=>{
  if(ts.isIdentifier(expression)&&environment[expression.text]?.symbolicRead)return environment[expression.text].symbolicRead;
  if(ts.isParenthesizedExpression(expression))return sourceRead(expression.expression,environment,pending);
  if(ts.isPropertyAccessExpression(expression)&&ts.isIdentifier(expression.expression)&&environment[expression.expression.text]?.positionContext&&['x','y'].includes(expression.name.text))
   return {kind:'position-'+expression.name.text,subjectId:0};
  if(ts.isCallExpression(expression)&&expression.expression.getText(tree)==='Math.floor'&&expression.arguments.length===1&&
     /^plr\.(job|getJob)\(\)\s*\/\s*100\s*%\s*10$/.test(expression.arguments[0].getText(tree)))
   return {kind:'job-family',subjectId:0};
  if(ts.isBinaryExpression(expression)&&expression.operatorToken.kind===ts.SyntaxKind.BarBarToken&&
    ts.isStringLiteral(expression.right)&&expression.right.text===''){
   const read=sourceRead(expression.left,environment,pending);return read?.kind==='quest-record'?read:null;
  }
  if(ts.isPropertyAccessExpression(expression)&&expression.name.text==='data'&&ts.isCallExpression(expression.expression)&&
    expression.expression.expression.getText(tree)==='plr.quest'){
   if(expression.expression.arguments.length!==1)throw new Error('source_quest_record_arity_changed');
   const subjectId=value(expression.expression.arguments[0],environment,pending);
   if(!Number.isInteger(subjectId)||subjectId<=0)throw new Error('source_quest_record_subject_invalid');
   return {kind:'quest-record',subjectId};
  }
  if(!ts.isCallExpression(expression))return null;
  const api=expression.expression.getText(tree);
  if(api==='plr.etcFreeSpace'){
   if(expression.arguments.length)throw new Error('source_predicate_arity_changed');
   return {kind:'inventory-free-slots',subjectId:4};
  }
  if(['plr.getInventoryFree','plr.getFreeSlots','plr.freeSlots'].includes(api)){
   if(expression.arguments.length!==1)throw new Error('source_inventory_arity_changed');
   const subjectId=value(expression.arguments[0],environment,pending);
   if(!Number.isInteger(subjectId)||subjectId<1||subjectId>5)throw new Error('source_inventory_category_invalid');
   return {kind:'inventory-free-slots',subjectId};
  }
  if(ts.isPropertyAccessExpression(expression.expression)&&expression.expression.name.text==='getNumFreeSlot'&&
    ts.isIdentifier(expression.expression.expression)){
   const category=environment[expression.expression.expression.text]?.inventoryCategory;
   if(!category)return null;if(expression.arguments.length)throw new Error('source_predicate_arity_changed');
   return {kind:'inventory-free-slots',subjectId:category};
  }
  const kinds={'plr.job':'job','plr.getJob':'job','plr.level':'level','plr.getLevel':'level','plr.mesos':'mesos',
   'plr.gender':'gender','plr.getGender':'gender','plr.itemCount':'item','plr.itemQuantity':'item','plr.getQuestStatus':'quest-status',
   'plr.mapID':'map-id','plr.mapId':'map-id','plr.getMapId':'map-id','npc.getMapId':'map-id',
   'plr.getX':'position-x','plr.getY':'position-y',
   'plr.buddyCapacity':'buddy-capacity'};
  if(!Object.hasOwn(kinds,api))return null;
  const needsSubject=['item','quest-status'].includes(kinds[api]);
  if(expression.arguments.length!==(needsSubject?1:0))throw new Error('source_predicate_arity_changed');
  const subjectId=needsSubject?value(expression.arguments[0],environment,pending):0;
  if(!Number.isInteger(subjectId)||(needsSubject&&subjectId<=0))throw new Error('source_predicate_subject_not_literal');
  return {kind:kinds[api],subjectId};
 };
 const predicate=(expression,environment,pending)=>{
  if(ts.isIdentifier(expression)&&environment[expression.text]?.positionContext)return true;
  if(ts.isCallExpression(expression)&&expression.expression.getText(tree)==='plr.checkQuestStatus'){
   if(expression.arguments.length!==2)throw new Error('source_quest_status_arity_changed');
   return {kind:'quest-status',subjectId:value(expression.arguments[0],environment,pending),comparison:'equal',value:value(expression.arguments[1],environment,pending)};
  }
  if(ts.isIdentifier(expression)&&environment[expression.text]?.symbolicPredicate)return environment[expression.text].symbolicPredicate;
  try{const constant=value(expression,environment,pending);if(typeof constant==='boolean')return constant;}catch{}
  if(ts.isParenthesizedExpression(expression))return predicate(expression.expression,environment,pending);
  if(ts.isPrefixUnaryExpression(expression)&&expression.operator===ts.SyntaxKind.ExclamationToken){
   const inner=predicate(expression.operand,environment,pending);return typeof inner==='boolean'?!inner:{kind:'not',children:[inner]};
  }
  if(ts.isBinaryExpression(expression)){
   const operator=expression.operatorToken.kind;
   if([ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken].includes(operator)){
    const left=predicate(expression.left,environment,pending),right=predicate(expression.right,environment,pending),and=operator===ts.SyntaxKind.AmpersandAmpersandToken;
    if(typeof left==='boolean')return and?(left?right:false):(left?true:right);
    if(typeof right==='boolean')return and?(right?left:false):(right?true:left);
    return{kind:and?'all':'any',children:[left,right]};
   }
   const comparisons=new Map([[ts.SyntaxKind.EqualsEqualsEqualsToken,'equal'],[ts.SyntaxKind.EqualsEqualsToken,'equal'],
    [ts.SyntaxKind.ExclamationEqualsEqualsToken,'not-equal'],[ts.SyntaxKind.ExclamationEqualsToken,'not-equal'],
    [ts.SyntaxKind.LessThanToken,'less'],[ts.SyntaxKind.LessThanEqualsToken,'less-equal'],
    [ts.SyntaxKind.GreaterThanToken,'greater'],[ts.SyntaxKind.GreaterThanEqualsToken,'greater-equal']]);
   if(!comparisons.has(operator))throw new Error('unsupported_source_predicate_operator');
   let read=sourceRead(expression.left,environment,pending),constant=expression.right,comparison=comparisons.get(operator);
   if(!read){read=sourceRead(expression.right,environment,pending);constant=expression.left;comparison={less:'greater','less-equal':'greater-equal',greater:'less','greater-equal':'less-equal'}[comparison]??comparison;}
   if(!read)throw new Error('unsupported_source_predicate_context');
   if(read.subjectId&& !Number.isInteger(read.subjectId))throw new Error('source_predicate_subject_not_literal');
   const expected=value(constant,environment,pending);
   if(read.kind==='quest-record'){
    if(typeof expected!=='string'||!['equal','not-equal'].includes(comparison))throw new Error('source_quest_record_comparison_invalid');
    return {...read,comparison,text:expected};
   }
   if(!Number.isSafeInteger(expected))throw new Error('source_predicate_value_not_integer');
   return{...read,comparison,value:expected};
  }
  const read=sourceRead(expression,environment,pending);if(read)return{...read,comparison:'not-equal',value:0};
  throw new Error('unsupported_source_predicate_context');
 };
 const menuChoices=(api,args,environment,pending)=>{
  const text=value(args[0],environment,pending);
  if(typeof text!=='string')throw new Error('source_dialogue_not_string');
  if(api==='npc.sendMenu'&&args.length>1)return{text,choices:args.slice(1).map((argument,id)=>({id,label:value(argument,environment,pending)}))};
  if(api==='npc.sendSelection'||api==='npc.sendMenu'){
   const choices=[...text.matchAll(/#L(\d+)#([\s\S]*?)(?:#l|(?=#L\d+#)|$)/g)].map(match=>({id:Number(match[1]),label:match[2]}));
   if(!choices.length)throw new Error('source_selection_labels_missing');return{text,choices};
  }
  // 원본 askMenu는 #L 대신 줄바꿈 문구를 받는다. 이 두 source 메뉴의 label을 보존한다.
  if(npcId===9000000&&api==='npc.askMenu'){
   let choices=[...text.matchAll(/#e\d+\.#n([\s\S]*?)(?=\r?\n|$)/g)].map((match,id)=>({id,label:match[1]}));
   if(!choices.length){const lines=text.split(/\r?\n/).slice(1);choices=lines.map((label,id)=>({id,label}));}
   if(choices.length!==3&&choices.length!==6)throw new Error('source_menu_shape_changed');return{text,choices};
  }
  throw new Error('unsupported_source_menu:'+api);
 };
 const addNode=node=>{
  if(nodes.length>=4096)throw new Error('source_dialogue_build_node_limit');
  const result={key:'dialogue-'+nodes.length,...node};nodes.push(result);return result;
 };
 const confirmation=(call,yes,no,environment,pending)=>{
  const text=value(call.arguments[0],environment,pending);
  if(typeof text!=='string'||call.arguments.length!==1)throw new Error('source_confirmation_shape');
  const node=addNode({text,kind:'confirm',next:null,choices:[],canBack:false});
  node.choices=[{id:0,label:'No',next:walk(no,{...environment},0)},
   {id:1,label:'Yes',next:walk(yes,{...environment},1)}];return node.key;
 };
 const containsGrant=expression=>{
  let found=false;const visit=node=>{if(ts.isCallExpression(node)&&['plr.giveItem','plr.removeItemsByID'].includes(node.expression.getText(tree)))found=true;ts.forEachChild(node,visit);};
  visit(expression);return found;
 };
 const grantCondition=(expression,environment,pending,yes,no)=>{
  if(ts.isParenthesizedExpression(expression))return grantCondition(expression.expression,environment,pending,yes,no);
  if(ts.isPrefixUnaryExpression(expression)&&expression.operator===ts.SyntaxKind.ExclamationToken)
   return grantCondition(expression.operand,environment,pending,no,yes);
  if(ts.isBinaryExpression(expression)&&expression.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken)
   return grantCondition(expression.left,environment,pending,()=>grantCondition(expression.right,environment,pending,yes,no),no);
  if(ts.isBinaryExpression(expression)&&expression.operatorToken.kind===ts.SyntaxKind.BarBarToken)
   return grantCondition(expression.left,environment,pending,yes,()=>grantCondition(expression.right,environment,pending,yes,no));
  if(ts.isCallExpression(expression)&&['plr.giveItem','plr.removeItemsByID'].includes(expression.expression.getText(tree))){
   if(expression.arguments.length!==2)throw new Error('source_conditional_grant_arity_changed');
   const itemId=value(expression.arguments[0],environment,pending),quantity=value(expression.arguments[1],environment,pending);
   if(!Number.isInteger(itemId)||itemId<=0||!Number.isInteger(quantity)||quantity<1||quantity>32767)throw new Error('source_conditional_grant_value_invalid');
   const node=addNode({text:'',kind:'grant',next:null,choices:[],grant:{itemId,quantity,success:null,failure:null,
    ...(expression.expression.getText(tree)==='plr.removeItemsByID'?{consume:true}:{})}});
   node.grant.success=yes();node.grant.failure=no();return node.key;
  }
  const test=predicate(expression,environment,pending);
  if(typeof test==='boolean')return test?yes():no();
  const node=addNode({text:'',kind:'branch',next:null,choices:[],predicate:test,true:null,false:null});
  node.true=yes();node.false=no();return node.key;
 };
 const walk=(statements,environment={},pending=null)=>{
  if(!statements.length)return null;
  const [statement,...rest]=statements;
  if(ts.isEmptyStatement(statement))return walk(rest,environment,pending);
  if(ts.isBlock(statement))return walk([...statement.statements,...rest],environment,pending);
  if(ts.isIfStatement(statement)){
   if(ts.isCallExpression(statement.expression)&&['npc.sendNext','npc.sendBackNext'].includes(statement.expression.expression.getText(tree))){
    const call=statement.expression,text=value(call.arguments[0],environment,pending);
    if(typeof text!=='string')throw new Error('source_dialogue_text_invalid');
    for(const argument of call.arguments.slice(1))if(typeof value(argument,environment,pending)!=='boolean')throw new Error('source_dialogue_flags_invalid');
    const node=addNode({text,kind:'message',next:null,choices:[],canBack:call.expression.getText(tree)==='npc.sendBackNext',canNext:true});
    node.next=walk([...flatten(statement.thenStatement),...rest],environment,pending);return node.key;
   }
   if(ts.isCallExpression(statement.expression)&&statement.expression.expression.getText(tree)==='npc.sendYesNo')
    return confirmation(statement.expression,[...flatten(statement.thenStatement),...rest],
     [...(statement.elseStatement?flatten(statement.elseStatement):[]),...rest],environment,pending);
   if(containsGrant(statement.expression))return grantCondition(statement.expression,environment,pending,
    ()=>walk([...flatten(statement.thenStatement),...rest],{...environment},pending),
    ()=>walk([...(statement.elseStatement?flatten(statement.elseStatement):[]),...rest],{...environment},pending));
   let condition;
   try{condition=value(statement.expression,environment,pending);}catch{
    const branch=predicate(statement.expression,environment,pending);
    if(typeof branch==='boolean')return walk([...(branch?flatten(statement.thenStatement):statement.elseStatement?flatten(statement.elseStatement):[]),...rest],environment,pending);
    const node=addNode({text:'',kind:'branch',next:null,choices:[],predicate:branch,true:null,false:null});
    node.true=walk([...flatten(statement.thenStatement),...rest],{...environment},pending);
    node.false=walk([...(statement.elseStatement?flatten(statement.elseStatement):[]),...rest],{...environment},pending);
    return node.key;
   }
   if(typeof condition!=='boolean')throw new Error('source_condition_not_boolean');
   return walk([...(condition?flatten(statement.thenStatement):statement.elseStatement?flatten(statement.elseStatement):[]),...rest],environment,pending);
  }
  if(ts.isVariableStatement(statement)){
   const declarations=Array.from(statement.declarationList.declarations);
   if(declarations.length>1)rest.unshift(ts.factory.updateVariableStatement(statement,statement.modifiers,
    ts.factory.updateVariableDeclarationList(statement.declarationList,declarations.slice(1))));
   const declaration=declarations[0];
   if(!ts.isIdentifier(declaration.name))throw new Error('unsupported_source_declaration');
   if(!declaration.initializer)return walk(rest,{...environment,[declaration.name.text]:undefined},pending);
   const expression=declaration.initializer;
   if(ts.isConditionalExpression(expression)&&containsGrant(expression))
    return grantCondition(expression.condition,environment,pending,
     ()=>grantCondition(expression.whenTrue,environment,pending,()=>walk(rest,{...environment,[declaration.name.text]:true},pending),()=>walk(rest,{...environment,[declaration.name.text]:false},pending)),
     ()=>grantCondition(expression.whenFalse,environment,pending,()=>walk(rest,{...environment,[declaration.name.text]:true},pending),()=>walk(rest,{...environment,[declaration.name.text]:false},pending)));
   if(ts.isBinaryExpression(expression)&&expression.operatorToken.kind===ts.SyntaxKind.PlusToken&&
      /plr\.(getGender|gender)\(\)/.test(expression.getText(tree))){
    const first=value(expression,{...environment,boundGender:0},pending),second=value(expression,{...environment,boundGender:1},pending);
    const node=addNode({text:'',kind:'branch',next:null,choices:[],predicate:{kind:'gender',comparison:'equal',value:0},true:null,false:null});
    node.true=walk(rest,{...environment,[declaration.name.text]:first},pending);node.false=walk(rest,{...environment,[declaration.name.text]:second},pending);return node.key;
   }
   if(ts.isCallExpression(expression)&&['plr.position','plr.getPosition'].includes(expression.expression.getText(tree))){
    if(expression.arguments.length)throw new Error('source_position_arity_changed');
    return walk(rest,{...environment,[declaration.name.text]:{positionContext:true}},pending);
   }
   if(ts.isCallExpression(expression)&&expression.expression.getText(tree)==='plr.getInventory'){
    if(expression.arguments.length!==1)throw new Error('source_inventory_arity_changed');
    const category=value(expression.arguments[0],environment,pending);
    if(!Number.isInteger(category)||category<1||category>5)throw new Error('source_inventory_category_invalid');
    return walk(rest,{...environment,[declaration.name.text]:{inventoryCategory:category}},pending);
   }
   if(ts.isCallExpression(expression)&&['npc.sendMenu','npc.askMenu'].includes(expression.expression.getText(tree))){
    const menu=menuChoices(expression.expression.getText(tree),expression.arguments,environment,pending);
    const node=addNode({text:menu.text,kind:'selection',next:null,choices:[],canBack:false});
    node.choices=menu.choices.map(choice=>({...choice,next:walk(rest,{...environment,[declaration.name.text]:choice.id},choice.id)}));
    return node.key;
   }
   let declared;
   try{declared=value(expression,environment,pending);}catch(error){
    const read=sourceRead(expression,environment,pending);
    if(read)declared={symbolicRead:read};else{const test=predicate(expression,environment,pending);declared=typeof test==='boolean'?test:{symbolicPredicate:test};}
   }
   return walk(rest,{...environment,[declaration.name.text]:declared},pending);
  }
  if(ts.isForStatement(statement)){
   if(!statement.initializer||!ts.isVariableDeclarationList(statement.initializer)||statement.initializer.declarations.length!==1||!statement.condition||!statement.incrementor)
    throw new Error('unsupported_source_static_loop');
   const declaration=statement.initializer.declarations[0];
   if(!ts.isIdentifier(declaration.name)||!declaration.initializer||!ts.isPostfixUnaryExpression(statement.incrementor)||
    statement.incrementor.operator!==ts.SyntaxKind.PlusPlusToken||statement.incrementor.operand.getText(tree)!==declaration.name.text)
    throw new Error('unsupported_source_static_loop');
   const loop={...environment,[declaration.name.text]:value(declaration.initializer,environment,pending)};
   const statements=flatten(statement.statement);
   const assign=entry=>{
    if(ts.isVariableStatement(entry)){for(const variable of entry.declarationList.declarations){if(!ts.isIdentifier(variable.name)||!variable.initializer)throw new Error('unsupported_source_static_loop_declaration');loop[variable.name.text]=value(variable.initializer,loop,pending);}return;}
    if(ts.isExpressionStatement(entry)&&ts.isBinaryExpression(entry.expression)&&ts.isIdentifier(entry.expression.left)){
     const assignment=entry.expression,name=assignment.left.text,assigned=value(assignment.right,loop,pending);
     if(assignment.operatorToken.kind===ts.SyntaxKind.PlusEqualsToken)loop[name]=loop[name]+assigned;
     else if(assignment.operatorToken.kind===ts.SyntaxKind.EqualsToken)loop[name]=assigned;
     else throw new Error('unsupported_source_static_loop_assignment');return;
    }
    throw new Error('static_source_loop_has_nonliteral_effect');
   };
   let iterations=0;
   while(value(statement.condition,loop,pending)){if(iterations++>=128)throw new Error('source_static_loop_limit');for(const entry of statements)assign(entry);loop[declaration.name.text]++;}
   return walk(rest,loop,pending);
  }
  if(ts.isExpressionStatement(statement)&&ts.isBinaryExpression(statement.expression)&&ts.isIdentifier(statement.expression.left)){
   const assignment=statement.expression,name=assignment.left.text;let assigned;
   if(assignment.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isCallExpression(assignment.right)&&['npc.sendMenu','npc.sendSelection'].includes(assignment.right.expression.getText(tree))){
    const menu=menuChoices(assignment.right.expression.getText(tree),assignment.right.arguments,environment,pending);
    const node=addNode({text:menu.text,kind:'selection',next:null,choices:[]});
    node.choices=menu.choices.map(choice=>({...choice,next:walk(rest,{...environment,[name]:choice.id},choice.id)}));return node.key;
   }
   try{assigned=value(assignment.right,environment,pending);}catch(error){const read=sourceRead(assignment.right,environment,pending);if(!read)throw error;assigned={symbolicRead:read};}
   if(assignment.operatorToken.kind===ts.SyntaxKind.EqualsToken)return walk(rest,{...environment,[name]:assigned},pending);
   if(assignment.operatorToken.kind===ts.SyntaxKind.PlusEqualsToken)return walk(rest,{...environment,[name]:environment[name]+assigned},pending);
  }
  if(ts.isExpressionStatement(statement)&&ts.isCallExpression(statement.expression)){
   const call=statement.expression,api=call.expression.getText(tree);
   if(api==='npc.dispose'){if(rest.length)throw new Error('source_dispose_continuation');return null;}
   if(api==='npc.sendYesNo')return confirmation(call,rest,rest,environment,pending);
   if(api==='plr.warp'||api==='plr.warpToPortalName'){
    const mapId=value(call.arguments[0],environment,pending);
    if(!Number.isInteger(mapId)||mapId<=0||call.arguments.length<1||call.arguments.length>2)
     throw new Error('unsupported_source_warp_continuation_or_portal');
    const extra={};
    if(call.arguments.length===2){const portal=value(call.arguments[1],environment,pending);if(api==='plr.warpToPortalName'){
      if(typeof portal!=='string'||portal.length<1||portal.length>64)throw new Error('source_warp_portal_invalid');extra.portalName=portal;
     }else {if(!Number.isInteger(portal)||portal<0)throw new Error('source_warp_portal_invalid');extra.warpPortalId=portal;}}
    const node=addNode({text:'',kind:'warp',next:null,choices:[],canBack:false,mapId,...extra});node.next=walk(rest,environment,pending);return node.key;
   }
   if(api==='plr.takeItem')throw new Error('source_slot_based_take_item_requires_exact_contract');
   if(['plr.giveMesos','plr.takeMesos','plr.giveItem','plr.removeItemsByID','plr.expandBuddy','plr.setBuddyCapacity'].includes(api)){
    let mesosDelta=0,changes=[],buddyCapacityDelta=0;
    if(api==='plr.expandBuddy'||api==='plr.setBuddyCapacity'){
     if(call.arguments.length!==1)throw new Error('source_buddy_expansion_changed');
     if(api==='plr.expandBuddy'&&value(call.arguments[0],environment,pending)!==5)throw new Error('source_buddy_expansion_changed');
     if(api==='plr.setBuddyCapacity'){
      const addition=call.arguments[0];
      if(!ts.isBinaryExpression(addition)||addition.operatorToken.kind!==ts.SyntaxKind.PlusToken||
         sourceRead(addition.left,environment,pending)?.kind!=='buddy-capacity'||value(addition.right,environment,pending)!==5)
       throw new Error('source_buddy_set_capacity_changed');
     }
     buddyCapacityDelta=5;
    }else if(api.endsWith('Mesos')){
     if(call.arguments.length!==1)throw new Error('unsupported_source_mesos_arguments');
     mesosDelta=value(call.arguments[0],environment,pending)*(api==='plr.takeMesos'?-1:1);
     if(!Number.isSafeInteger(mesosDelta)||Math.abs(mesosDelta)>2147483647)throw new Error('source_mesos_delta_invalid');
    }else{
     if(call.arguments.length!==2)throw new Error('unsupported_source_item_arguments');
     const itemId=value(call.arguments[0],environment,pending),quantity=value(call.arguments[1],environment,pending)*(api==='plr.giveItem'?1:-1);
     if(!Number.isInteger(itemId)||itemId<=0||!Number.isInteger(quantity)||quantity===0||Math.abs(quantity)>32767)throw new Error('source_item_delta_invalid');
     changes=[{itemId,quantity}];
    }
    const node=addNode({text:'',kind:'assets',next:null,choices:[],assets:{mesosDelta,items:changes,buddyCapacityDelta}});
    node.next=walk(rest,environment,pending);return node.key;
   }
   if(api==='npc.sendSelection'){
    const menu=menuChoices(api,call.arguments,environment,pending);
    const node=addNode({text:menu.text,kind:'selection',next:null,choices:[],canBack:false});
    node.choices=menu.choices.map(choice=>({...choice,next:walk(rest,{...environment},choice.id)}));return node.key;
   }
   if(['npc.sendOk','npc.sendNext','npc.sendBackNext','npc.sendBack','npc.sendNextPrev'].includes(api)){
    const text=value(call.arguments[0],environment,pending);
    if(typeof text!=='string'||Buffer.byteLength(text)>16384)throw new Error('source_dialogue_text_invalid');
    // 추가 인수는 원본 back/next flags로 제한하고 알 수 없는 인수를 버리지 않는다.
    for(const argument of call.arguments.slice(1))if(typeof value(argument,environment,pending)!=='boolean')
     throw new Error('unsupported_source_dialogue_flags');
    const node=addNode({text,kind:'message',next:null,choices:[],canBack:['npc.sendBackNext','npc.sendBack','npc.sendNextPrev'].includes(api),canNext:api!=='npc.sendBack'});
    node.next=walk(rest,environment,pending);return node.key;
   }
   throw new Error('unsupported_source_api:'+api);
  }
  if(ts.isExpressionStatement(statement)&&ts.isConditionalExpression(statement.expression)){
   const expression=statement.expression;
   if(ts.isCallExpression(expression.condition)&&expression.condition.expression.getText(tree)==='npc.sendYesNo')
    return confirmation(expression.condition,[ts.factory.createExpressionStatement(expression.whenTrue),...rest],
     [ts.factory.createExpressionStatement(expression.whenFalse),...rest],environment,pending);
  }
  throw new Error('unsupported_source_statement:'+ts.SyntaxKind[statement.kind]);
 };
 const missingInstructions=npcId===9000001?{Text:['Ola Ola','Physical Fitness Test','Snowball','Coconut Harvest','Speed OX Quiz','Treasure Hunt','Sheep Ranch'].map(name=>`${name}: 원본 스크립트의 Text 설명 배열이 누락되어 경기 규칙을 확인할 수 없다. 현재 안내는 참가·보상·입장 효과를 발생시키지 않는다.`)}:{};
 const start=walk(Array.from(tree.statements),missingInstructions);
 // 같은 유한 후속 분기를 하나로 합친다. build 확장과 런타임128개 상한을 분리한다.
 const canonical=[],rewritten=new Map(),unique=new Map();
 function intern(key){
  if(key===null||key===undefined)return null;if(rewritten.has(key))return rewritten.get(key);
  const originalNode=nodes.find(node=>node.key===key),copy={...originalNode};delete copy.key;
  if(copy.next!==undefined)copy.next=intern(copy.next);copy.choices=copy.choices.map(choice=>({...choice,next:intern(choice.next)}));
  for(const name of ['true','false'])if(Object.hasOwn(copy,name))copy[name]=intern(copy[name]);
  for(const name of ['style','grant','exchange'])if(copy[name])copy[name]={...copy[name],success:intern(copy[name].success),failure:intern(copy[name].failure)};
  const signature=JSON.stringify(copy);let target=unique.get(signature);
  if(!target){target='dialogue-'+canonical.length;unique.set(signature,target);canonical.push({key:target,...copy});}
  rewritten.set(key,target);return target;
 }
 const normalizedStart=intern(start);
 if(canonical.length>128)throw new Error('source_dialogue_runtime_node_limit');
 return{start:normalizedStart??'',nodes:canonical};
}

const results=[];
for(const definition of catalog.scripts.filter(script=>dialogueIds.has(script.npcId)&&
 ['unported','dialogue','dialogue-appearance','dialogue-exchange','dialogue-stateful','taxi-custom','guild','repair-missing','repair-shop','repair-noop','pet-training','training','training-partial','training-timed','event-reward','event'].includes(script.kind))){
 const bytes=await readFile(resolve(original,definition.sourcePath));
 if(sha(bytes)!==definition.sourceSha256)throw new Error('원본 script SHA 불일치: '+definition.sourcePath);
 try{
  if(definition.npcId===1061014){const training=compileTraining(bytes.toString('utf8'),definition.sourcePath,definition.npcId);
   if(!training)throw new Error('balrog_source_program_missing');definition.kind='event';delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:'source-compiled',sourceSha256:definition.sourceSha256,family:'balrog-q03-instance',
    originalMissing:['BossBalrog_EASY event manager','보스/맵/시간/보상 NX 정의'],trainingEvidence:training.trainingEvidence,
    authored:'PartyEventKind.ShadowLordEasy: 원문65/1~6/리더/같은맵 조건, Q03 105100300/9901060/30분/멤버별EXP10000. 실제 SQL kill proof 뒤 보상·정리·퇴장을 기존 이벤트 TX로 확정한다.',acceptanceVerified:false});continue;}
  if(definition.npcId===9103003){definition.kind='event-reward';delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:'source-compiled',sourceSha256:definition.sourceSha256,family:'ludibrium-prize',authored:'기존 WorldNpcAction.LudiPrize의 완료 membership/개인보상 영수증에 연결한다.',acceptanceVerified:false});continue;}
  if(definition.npcId===9020002){definition.kind='event-reward';delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:'source-compiled',sourceSha256:definition.sourceSha256,family:'kerning-exit',
    authored:'103000890은 WorldNpcAction.NellaTown 원자 이동, 활성 PQ는 EventUse.Leave의 membership/cleanup/ExitAck 영수증을 사용한다.',acceptanceVerified:false});continue;}
  const training=compileTraining(bytes.toString('utf8'),definition.sourcePath,definition.npcId);
  if(training){if(training.trainingEvidence.requiredItemIds.some(id=>!itemIds.has(id)))throw new Error('missing_training_item_definition');
   definition.kind=training.kind;delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:training.trainingEvidence.status,sourceSha256:definition.sourceSha256,...training,acceptanceVerified:false});continue;}
  const pet=compilePet(bytes.toString('utf8'),definition.sourcePath,definition.npcId);
  if(pet){definition.kind='pet-training';delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:'source-compiled',sourceSha256:definition.sourceSha256,...pet,acceptanceVerified:false});continue;}
  const repair=compileRepair(bytes.toString('utf8'),definition.sourcePath,definition.npcId);
  if(repair){
   if((repair.shop??[]).some(item=>!itemIds.has(item.itemId)))throw new Error('missing_repair_shop_item_definition');
   definition.kind=repair.kind;definition.repair=repair.repair;if(repair.shop)definition.shop=repair.shop;delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:repair.repairEvidence.status,sourceSha256:definition.sourceSha256,...repair,acceptanceVerified:false});continue;
  }
  const guild=compileGuild(bytes.toString('utf8'),definition.sourcePath,definition.npcId);
  if(guild){definition.kind='guild';delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:'source-compiled',sourceSha256:definition.sourceSha256,...guild,acceptanceVerified:false});continue;}
  if([1002000,1012000,1022001,1052016].includes(definition.npcId)){
   definition.taxi=compileTaxi(bytes.toString('utf8'),definition.sourcePath);definition.kind='taxi-custom';
   results.push({npcId:definition.npcId,status:'source-compiled',sourceSha256:definition.sourceSha256,family:'taxi-custom',acceptanceVerified:false});continue;
  }
  const appearance=compileAppearance(bytes.toString('utf8'),definition.sourcePath);
  const exchange=compileExchange(bytes.toString('utf8'),definition.sourcePath);
  definition.dialogue=exchange?.graph??appearance?.graph??([1012105,2012008,2041013].includes(definition.npcId)
   ?compileSkin(bytes.toString('utf8'),definition.sourcePath,definition.npcId):compile(bytes.toString('utf8'),definition.sourcePath,definition.npcId));
  // CL32: 화면에 보이는 대사·선택지의 원작 지명·고유명을 자체 이름으로 바꾼다. CL38: 그 뒤 자체 한국어 문장 표를 적용한다.
  for(const node of definition.dialogue.nodes){node.text=localizeDialogue(node.text);for(const choice of node.choices)choice.label=localizeDialogue(choice.label);}
  const required=new Set();
  const predicateItems=predicate=>{if(!predicate)return;if(predicate.kind==='item')required.add(predicate.subjectId);for(const child of predicate.children??[])predicateItems(child);};
  for(const node of definition.dialogue.nodes){if(node.style)required.add(node.style.couponId);if(node.grant)required.add(node.grant.itemId);for(const item of node.assets?.items??[])required.add(item.itemId);for(const item of [...(node.exchange?.costs??[]),...(node.exchange?.rewards??[])])required.add(item.itemId);for(const id of node.exchange?.ticketIds??[])required.add(id);predicateItems(node.predicate);}
  const missing=[...required].filter(itemId=>!itemIds.has(itemId));
  if(missing.length){const proposedGraph=definition.dialogue;definition.kind='unported';delete definition.dialogue;delete definition.taxi;
   results.push({npcId:definition.npcId,status:'not-ported',sourceSha256:definition.sourceSha256,
    reason:'missing_item_definition:'+missing.join(','),requiredItemIds:missing,proposedGraph,acceptanceVerified:false});continue;}
  const stateful=definition.dialogue.nodes.some(node=>node.portalName!==undefined||node.warpPortalId!==undefined||node.grant?.consume||node.assets?.experience||node.assets?.questCompletions||node.assets?.removeAllItemIds);
  definition.kind=exchange?'dialogue-exchange':appearance?'dialogue-appearance':stateful?'dialogue-stateful':'dialogue';results.push({npcId:definition.npcId,status:definition.npcId===9000001?'source-partial-original-api-missing':'source-compiled',sourceSha256:definition.sourceSha256,
   ...(definition.npcId===9000001?{originalMissing:['Text 설명 배열 7종'],authored:'원본 intro/menu0/menu2를 보존한다. menu1은 누락 배열의 게임명을 포함한 읽기 전용 안내다.'}:{}),
   nodes:definition.dialogue.nodes.length,...(appearance?{appearanceEvidence:appearance.appearanceEvidence}:{}),...(exchange?{exchangeEvidence:exchange.exchangeEvidence}:{}),acceptanceVerified:false});
 }catch(error){definition.kind='unported';delete definition.dialogue;delete definition.taxi;
  results.push({npcId:definition.npcId,status:'not-ported',sourceSha256:definition.sourceSha256,reason:error.message,acceptanceVerified:false});}
}
await mkdir(output,{recursive:false});await cp(input,output,{recursive:true});
const npcBytes=Buffer.from(JSON.stringify(catalog,null,2)+'\n');await writeFile(resolve(output,'rules/npcs.json'),npcBytes);
manifest.packs.find(pack=>pack.path==='rules/npcs.json').sha256=sha(npcBytes);
manifest.contentHash=sha(Buffer.from(JSON.stringify(manifest.packs.filter(pack=>pack.path!=='preview.json'),null,2)+'\n'));
const preview=JSON.parse(await readFile(resolve(output,'preview.json'),'utf8'));
preview.contentHash=manifest.contentHash;
const previewBytes=Buffer.from(JSON.stringify(preview,null,2)+'\n');
await writeFile(resolve(output,'preview.json'),previewBytes);
manifest.packs.find(pack=>pack.path==='preview.json').sha256=sha(previewBytes);
await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
await writeFile(resolve(output,'npc-dialogue-compilation.json'),JSON.stringify({schemaVersion:1,
 source:'정적 원본 변환이며 실제 실행 검증은 아직 수행하지 않았다.',results},null,2)+'\n');
console.log(JSON.stringify({status:'SOURCE_COMPILED',output,contentHash:manifest.contentHash,
 compiled:results.filter(result=>result.status==='source-compiled').length,
 partial:results.filter(result=>result.status==='source-partial-original-api-missing').length,
 notPorted:results.filter(result=>result.status==='not-ported').map(({npcId,reason})=>({npcId,reason}))}));
