import {createHash} from 'node:crypto';
import ts from '../../client/node_modules/typescript/lib/typescript.js';

// 별도 C# 상태 머신의 원본 계약을 빌드 때 고정한다. 원본 JS를 실행하지 않는다.
export function compileGuild(source,path,npcId){
 if(![2010007,2010008,9040004,9040008].includes(npcId))return null;
 const tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 if(tree.parseDiagnostics.length)throw new Error('guild_source_parse_error');
 const calls=[],messages=[];
 const visit=node=>{
  if(ts.isCallExpression(node)){
   const api=node.expression.getText(tree);calls.push(api);
   if(api.startsWith('npc.send')&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0]))messages.push(node.arguments[0].text);
  }
  ts.forEachChild(node,visit);
 };visit(tree);
 const allowed=new Set(['plr.inGuild','plr.guildRank','npc.sendSelection','npc.selection','npc.sendYesNo','npc.sendOk',
  'npc.sendNext','npc.sendBack','plr.disbandGuild','plr.inParty','plr.isPartyLeader','plr.partyMembersOnMapCount',
  'plr.mesos','npc.sendGuildCreation','npc.sendGuildEmblemEditor','npc.sendGuildRanks']);
 if(calls.some(api=>!allowed.has(api)))throw new Error('unsupported_guild_source_api');
 if(npcId===2010007&&(!/partyMembersOnMapCount\(\)\s*<\s*5/.test(source)||
  !/mesos\(\)\s*<\s*5e6/.test(source)||!calls.includes('plr.disbandGuild')))throw new Error('guild_creation_source_contract_changed');
 if(npcId===2010008&&(!/mesos\(\)\s*<\s*1e6/.test(source)||!calls.includes('npc.sendGuildEmblemEditor')))
  throw new Error('guild_emblem_source_contract_changed');
 if(npcId===9040004&&source.trim()!=='npc.sendGuildCreation()')throw new Error('guild_bare_creation_source_changed');
 if(npcId===9040008&&source.trim()!=='npc.sendGuildRanks();')throw new Error('guild_ranks_source_changed');
 return{kind:'guild',guildEvidence:{sourceSha256:createHash('sha256').update(source).digest('hex'),calls,messages,
  creationFee:5_000_000,emblemFee:1_000_000,creationCommit:'원래 계약의 같은 맵 파티원 서명 완료 후 비용과 전체 가입을 원자 확정한다.',
  originalMissing:npcId===2010007?['정원 확장 선택 분기는 원본 TODO이며 효과가 없다.']:
   npcId===9040008?['npc.sendGuildRanks API는 원본 script.go에 구현이 없다.']:[],
  authored:npcId===9040008?['Q03 기존 SQL 길드 직급 이름 편집기로 보완한다. 원본 정상 기능 복원이라고 표시하지 않는다.']:[],
  acceptanceVerified:false}};
}
