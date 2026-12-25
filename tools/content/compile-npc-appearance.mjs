import ts from '../../client/node_modules/typescript/lib/typescript.js';
import {createHash} from 'node:crypto';

const faces=new Set([1052004,1052005,2010002,2012009,2040019,2041010]);
const hairs=new Set([1052100,1052101,2010001,2012007,2041007,2041009]);
const randomNpcs=new Set([1052005,1052101,2012007,2012009,2041009,2041010,9120101,9120103]);
const known=new Set([...faces,...hairs,9120100,9120101,9120102,9120103,9200100,9200101,9200102]);
const allowedFaces=[20000,20001,20002,21000,21001,21002,20100,20401,20402,21700,21201];

// 19개 외형 script 전용 변환이다. 미지의 script를 근사하지 않고 거절한다.
// 피부3개는 기존 compiler가 소유한다. JS를 실행하지 않는다.
export function compileAppearance(source,path){
  const npcId=Number(path.match(/(\d+)\.js$/)?.[1]);if(!known.has(npcId))return null;
  const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const arrays=[],variables=new Map(),calls=[];
  function number(expression,allowBase=false){
    if(ts.isNumericLiteral(expression))return Number(expression.text);
    if(ts.isIdentifier(expression)){if(allowBase&&expression.text==='base')return 0;return variables.get(expression.text);}
    if(ts.isBinaryExpression(expression)&&expression.operatorToken.kind===ts.SyntaxKind.PlusToken){const a=number(expression.left,allowBase),b=number(expression.right,allowBase);return a!==undefined&&b!==undefined?a+b:undefined;}
    return undefined;
  }
  function visit(node){
    if(ts.isVariableDeclaration(node)&&node.initializer&&ts.isNumericLiteral(node.initializer))variables.set(node.name.getText(tree),Number(node.initializer.text));
    if(ts.isArrayLiteralExpression(node)){
      const values=node.elements.map(value=>number(value,true));
      if(values.length&&values.every(value=>Number.isSafeInteger(value)))arrays.push({values,position:node.getStart(tree)});
    }
    if(ts.isCallExpression(node))calls.push({api:node.expression.getText(tree),arguments:node.arguments});
    ts.forEachChild(node,visit);
  }
  visit(tree);
  const couponIds=[...new Set([...variables.values(),...calls.flatMap(call=>call.arguments.map(value=>number(value)))].filter(value=>value>=5150000&&value<5160000))];
  const sourceFields=calls.filter(call=>/^plr\.set(Hair|Face)$/.test(call.api)).map(call=>call.api.slice(7).toLowerCase());
  if(npcId!==9200101&&!sourceFields.length)throw new Error(`원본 외형 setter 변경: ${path}`);
  const nodes=[];let ordinal=0;
  const node=(kind,properties={})=>{const value={key:`appearance-${ordinal++}`,text:'',kind,next:null,choices:[],canBack:false,...properties};nodes.push(value);return value.key;};
  const ok=node('message',{text:'외형 변경을 적용했다.',canNext:false});
  const missing=node('message',{text:'해당 쿠폰이 필요하다.',canNext:false});
  function style(couponId,field,value,transform,randomValues){
    if(!couponIds.includes(couponId))throw new Error(`원본 쿠폰 ID 변경: ${path}/${couponId}`);
    return node('style',{style:{couponId,field,value,success:ok,failure:missing,transform,
      ...(randomValues?{randomValues}:{} )}});
  }
  function choose(couponId,field,values,transform,random){
    if(!values?.length||values.length>64||values.some(value=>value<0||value>99999))throw new Error(`원본 스타일 목록 변경: ${path}`);
    if(random)return style(couponId,field,0,transform,values);
    return node('selection',{text:'원본 목록에서 외형을 선택한다.',choices:values.map((value,id)=>({id,label:`${field} ${value}`,next:style(couponId,field,value,transform)}))});
  }
  function gender(couponId,field,male,female,transform,random,selector='gender'){
    const maleNext=choose(couponId,field,male,transform,random),femaleNext=choose(couponId,field,female,transform,random);
    if(selector==='always-male')return maleNext;
    return node('branch',{predicate:{kind:selector,comparison:'less',value:selector==='job'?1000:1,subjectId:0},true:maleNext,false:femaleNext});
  }
  const confirm=next=>node('confirm',{text:'쿠폰1개를 소비해 외형을 변경한다.',choices:[{id:0,label:'아니오',next:null},{id:1,label:'예',next}]});
  const menu=choices=>node('selection',{text:'외형 변경을 선택한다.',choices:choices.map((choice,id)=>({id,label:choice.label,next:choice.next}))});
  const sourceLists=(minimum,maximum)=>arrays.filter(array=>array.values.every(value=>value>=minimum&&value<maximum)).map(array=>array.values);
  let start;
  if(faces.has(npcId)){
    const [male,female]=sourceLists(20000,22000),couponId=couponIds.find(id=>id>=5152000&&id<5153000);
    const next=gender(couponId,'face',male,female,'keep-face-variant',randomNpcs.has(npcId));
    start=randomNpcs.has(npcId)?node('message',{text:'얼굴 변경을 진행한다.',next}):menu([{label:'쿠폰으로 얼굴 변경',next}]);
  }else if(hairs.has(npcId)||npcId===9120100||npcId===9120101){
    const [male,female]=sourceLists(30000,35000),cut=couponIds.find(id=>id>=5150000&&id<5151000),dye=couponIds.find(id=>id>=5151000&&id<5152000);
    const colors=sourceLists(0,10).find(values=>values.length>=5);
    let cutNext=gender(cut,'hair',male,female,'keep-hair-color',randomNpcs.has(npcId),npcId===9120100?'job':'gender');
    let dyeNext=choose(dye,'hair',colors,'hair-color-base',randomNpcs.has(npcId));
    if(npcId===9120101){cutNext=confirm(cutNext);dyeNext=confirm(dyeNext);}
    start=menu([{label:'머리 모양 변경',next:cutNext},{label:'머리 색 변경',next:dyeNext}]);
  }else if(npcId===9120102||npcId===9120103){
    const [male,female]=sourceLists(20000,22000),colors=sourceLists(100,800).find(values=>values.length===7);
    const surgery=npcId===9120102?5152057:5152056,lens=npcId===9120102?5152045:5152046,random=npcId===9120103;
    const surgeryNext=gender(surgery,'face',male,female,'keep-face-color',random,random?'always-male':'gender');
    const lensNext=choose(lens,'face',colors,random?'lens-base-male':'lens-base',random);
    start=menu([{label:'얼굴 모양 변경',next:surgeryNext},{label:'렌즈 색 변경',next:lensNext}]);
  }else{
    const reg=npcId===9200100?5152010:npcId===9200101?5152011:5152012,vip=npcId===9200100?5152013:npcId===9200101?5152014:5152015;
    const values=npcId===9200101?allowedFaces:sourceLists(100,800).find(values=>values.length===7);
    const transform=npcId===9200101?'fixed':'lens-base';
    start=menu([{label:'일반 렌즈 쿠폰',next:confirm(choose(reg,'face',values,transform,true))},{label:'VIP 렌즈 쿠폰',next:choose(vip,'face',values,transform,false)}]);
  }
  return {graph:{start,nodes},requiredItemIds:couponIds,appearanceEvidence:{npcId,path,
    sourceSha256:createHash('sha256').update(source).digest('hex'),sourceAppliesAppearance:sourceFields.length>0,
    originalLists:arrays.map(array=>array.values),acceptanceVerified:false,
    policy:'원본 배열/쿠폰/분기와 typed modifier를 분리한다. 표시 문구·스타일ID 라벨은 Q03 임시 UI다. Math.random은 원래 operation seed의 권위 RNG로 대체한다.',
    ...(npcId===9200101?{q03:{missingSetter:'원본 setter 없음에 실제 setFace를 보완한다.',noFallthrough:'원본 No 이후 소비 결함을 교정하여 명시 Yes/선택 확정에서만 쿠폰을 소비한다.',allowedFaces}}:{}),
    ...(npcId===9120103?{conditionProof:'현재 허용 job>=0에서(job%1000)<1000은 항상 참이다. 원본 male proxy를 보존한다.'}:{})}};
}
