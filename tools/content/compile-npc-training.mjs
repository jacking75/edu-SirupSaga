import {createHash} from 'node:crypto';
import ts from '../../client/node_modules/typescript/lib/typescript.js';

// 원본 열 파일을 실행하지 않는다. 검토한 byte SHA가 바뀌면 새 근거 대조를 요구한다.
const reviewed=new Map([
 [1072000,'07c0be66f27117335d9ed14341839a800fd5dc6bec1254bb66db0fdb7863cc95'],
 [1072001,'fe156978d5a1dfc4b2362a9e46acd194118f89b4ed47692e307264583b3c30f5'],
 [1072002,'a9a1d756f43ce6621d27390eefd88c86ad71f0243c39f2d8899d5f6a0c387909'],
 [1072003,'f17f759c260d7282859ae068f9973cb59bf391000c253ba6b3895979b8afc3e1'],
 [1072004,'3371e4ba29853c756cfd921d36277b918264301ef6686befb16f4125116ac284'],
 [1072005,'ed34db0b8ccfe85036c3351ac2cd42489555813b65064a593980ec2fbea88b28'],
 [1072006,'7ea09ebe3aa4b97a05debfdc81cdd97dab81dd27b6a15b108eb177cfbb3c4529'],
 [1072007,'678b5ffba7e75575c1304a200d400d7316bf20bf52ac09e7b8a99e0c134121d7'],
 [1052007,'edcb572e9fd568287958908765d37bdbeba6a19ae48208306856bb9bc08a0f00'],
 [1061014,'ff273f34573589912b01d7b196994fffd227d45b04fa1f13fd1ea8a9a71bf362']
]);
const courses=[
 {jobId:100,letterItemId:4031008,chamberMaps:[108000300,108000301,108000302],returnMapId:102020300},
 {jobId:200,letterItemId:4031009,chamberMaps:[108000200,108000201,108000202],returnMapId:101020000},
 {jobId:300,letterItemId:4031010,chamberMaps:[108000100,108000101,108000102],returnMapId:106010000},
 {jobId:400,letterItemId:4031011,chamberMaps:[108000400,108000401,108000402],returnMapId:102040000}
];
export function compileTraining(source,path,npcId=Number(path.match(/(\d+)\.js$/)?.[1])){
 if(!reviewed.has(npcId))return null;
 const sourceSha256=createHash('sha256').update(source).digest('hex');
 if(sourceSha256!==reviewed.get(npcId))throw new Error('training_source_changed_requires_review');
 const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 if(tree.parseDiagnostics.length)throw new Error('training_source_parse_error');
 const calls=[],messages=[];
 const visit=node=>{
  if(ts.isCallExpression(node)){
   calls.push(node.expression.getText(tree));
   if(/^(npc|cm)\.send/.test(node.expression.getText(tree))&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0]))messages.push(node.arguments[0].text);
  }
  ts.forEachChild(node,visit);
 };visit(tree);
 const entrance=npcId>=1072000&&npcId<=1072003,completion=npcId>=1072004&&npcId<=1072007;
 const course=entrance||completion?courses[(npcId-1072000)%4]:null;
 const originalMissing=entrance?[
  'channel/script.go에 cm/npc/plr.getPlayerCount 및 instanceProperties wrapper 구현이 없다. SQL의 현재 live owner·채널·미완료 NPC 입장 예약 집계로 보완한다.'
 ]:npcId===1052007?[
  '원본 scripts/event에 q1600/Subway script가 없으며 cm/Packages/getMap/getPortal/changeMap/startMapTimeLimitTask wrapper 구현이 없다.',
  'Kerning Square의 원본 타이머 API는 없으므로 SQL 기한·기존 인계·현재 owner 재결합을 Q03으로 구현한다. New Leaf entry/docked 일정은 별도 정책 구현이 필요하다.'
 ]:npcId===1061014?[
  '원본 scripts/event에 BossBalrog_EASY가 없으며 getEventManager/startInstance/party wrapper 구현이 없다.',
  '파티 조건 안내만 제공한다. 다른 보스나 임의 인스턴스로 입장을 대체하지 않는다.'
 ]:[];
 const authored=[
  'Q03 typed 유한 대화 상태 머신과 기존 NPC 영수증·자산·이동 같은 TX를 사용한다.',
  '조건 실패·No·Cancel 및 만실 뒤 이동하지 않는다. 원문 return 누락의 fallthrough를 안전하게 차단한다.',
  '원문 getPortal 숫자 index의 NX 좌표가 없어 목적지 spawn은 Q03 정규화 맵 데이터의 접근 가능한 포털을 사용한다.'
 ];
 if(npcId===1052007)authored.push('Kerning Square는103020010 입장 NPC TX의 SQL 생성 시각에10000ms를 더한 기한으로103020020에 도착한다. 원래 ID의 Query는 이동/기한을 다시 시작하지 않는다.');
 if(completion){
  authored.push('Q03 완료 비용은 해당 직업 편지1개와 Dark Marble 최소30개다. 부족 비용이나 가방 실패는 proof1/이동과 함께 원자 거절한다.');
  if(npcId===1072004)authored.push('원문 takeItem(4031008,slot0,1,inv1)은 ETC inv4/실제 slot과 다르다. ID 기준 현재 편지1개 소비로 보완한다.');
  if(npcId>=1072005)authored.push('원본 Go GiveItem(-1)은 생성 경로에서 amount<1을1로 보정하여 실제 편지1개를 지급한다. Q03에서는 비용 의도를 현재 직업 편지1개 소비로 안전 교정하며 원본 정상 소비 복원이라고 표시하지 않는다.');
  if(npcId===1072005)authored.push('원문 removeItemsByID(4031013,9999)는 Go 구현에서 최대9999개를 먼저 제거하고 부족false를 무시한다. 현재 보유량과9999 중 작은 수를 소모한다.');
  if(npcId===1072006||npcId===1072007)authored.push(`원문 잘못된4031009 소비를 입장 편지${course.letterItemId} 1개로 Q03 교정한다.`);
 }
 return{kind:entrance||completion?'training':npcId===1052007?'training-timed':'training-partial',trainingEvidence:{
  status:entrance||completion?'source-compiled':'source-partial-original-api-missing',sourceSha256,calls,messages,
  course,minimumLevel:entrance?30:npcId===1061014?65:null,
  entranceMarbleCondition:entrance?(npcId===1072003?'equal-zero':'less-than-30'):null,
  proofItemId:entrance||completion?4031012:null,proofQuantity:completion?1:null,
  marbleItemId:entrance||completion?4031013:null,completionMinimumMarbles:completion?30:null,
  originalCompletionLetterId:completion?(npcId===1072004?4031008:4031009):null,
  originalMarbleRemovalQuantity:completion?(npcId===1072005?9999:30):null,
  requiredItemIds:entrance||completion?[course.letterItemId,4031013,4031012]:npcId===1052007?[4031036,4031037,4031038,4031711]:[],
  branches:npcId===1052007?[
   {choice:0,questId:1600,questStatus:'>0',blockedQuestId:1602,blockedQuestStatus:'>=2',status:'original-event-missing'},
   {choice:1,mapId:103020100,portalIndex:2,status:'typed-warp-q03-geometry'},
   {choice:2,mapId:103020010,portalIndex:0,deadlineSeconds:10,exitMapId:103020020,status:'q03-durable-timed-warp'},
   {choice:3,ticketIds:[4031036,4031037,4031038],maps:[910360000,910360100,910360200],quantity:1,status:'typed-ticket-warp-q03-geometry'},
   {choice:4,ticketId:4031711,mapId:600010004,status:'original-subway-manager-missing'}
  ]:npcId===1061014?[{minimumLevel:65,leader:true,partySize:[1,6],allMembersSameMap:true,allMembersMinimumLevel:65,eventName:'BossBalrog_EASY',instanceArgument:200,status:'original-event-missing'}]:[],
  originalMissing,authored,acceptanceVerified:false}};
}
