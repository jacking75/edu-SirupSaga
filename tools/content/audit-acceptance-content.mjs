import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';

// 이 도구는 실행 증거를 승격하지 않는다. 카드·운영 pack·구현 접점의 대조 목록을 만든다.
const root=resolve('.'),content=resolve(process.argv[2]??'content'),output=resolve(process.argv[3]??'.runtime/p16-content-audit.json');
const original=resolve(process.env.SIRUP_SOURCE_ROOT??'C:/WorkingDev/Valhalla-master');
const bytes=path=>readFile(resolve(root,path)),json=async path=>JSON.parse(await bytes(path));
const hash=value=>createHash('sha256').update(value).digest('hex');
const exists=async path=>{try{await bytes(path);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}};
const evidence={};
for(const name of ['source-manifest','source-index','migration-cards','code-reference-cards','runtime-npc-cards','runtime-content-cards','skill-cards','job-advancement-cards'])evidence[name]=JSON.parse(await readFile(resolve(content,`evidence/${name}.json`),'utf8'));
const manifest=JSON.parse(await readFile(resolve(content,'manifest.json'),'utf8'));
const packs=[];
for(const pack of manifest.packs){const actual=hash(await readFile(resolve(content,pack.path)));packs.push({...pack,actualSha256:actual,hashMatches:actual===pack.sha256});}
const load=async name=>JSON.parse(await readFile(resolve(content,`rules/${name}.json`),'utf8'));
const abilities=await load('abilities'),npcs=await load('npcs'),combat=await load('combat'),items=await load('items');
const sourceFiles=[];
for(const file of evidence['source-manifest'].files){let actual=null;try{actual=hash(await readFile(resolve(original,file.path)));}catch(error){if(error.code!=='ENOENT')throw error;}sourceFiles.push({path:file.path,expectedSha256:file.sha256,actualSha256:actual,status:actual===file.sha256?'matching':actual===null?'missing':'changed'});}
const references=new Map(sourceFiles.map(file=>[file.path,file]));
const sourceEvidence=(paths,sha)=>paths.map(path=>({path,manifestPresent:references.has(path),currentStatus:references.get(path)?.status??'unindexed',cardShaMatches:sha==null?null:references.get(path)?.expectedSha256===sha}));
const originalText=new Map();
const originalEntrypoint=async(path,name,visited=new Set())=>{
  visited.add(path);
  if(!originalText.has(path)){try{originalText.set(path,(await readFile(resolve(original,path),'utf8')).split(/\r?\n/));}catch(error){if(error.code!=='ENOENT')throw error;originalText.set(path,[]);}}
  const lines=originalText.get(path),start=lines.findIndex(line=>new RegExp(`^func\\s+(?:\\([^)]*\\)\\s*)?${name}\\s*\\(`).test(line));
  if(start<0){const candidate=evidence['source-index'].functions.find(fn=>fn.name===name&&!visited.has(fn.path));return candidate?originalEntrypoint(candidate.path,name,visited):{name,path,status:'declaration-not-found'};}
  const end=lines.findIndex((line,index)=>index>start&&/^}/.test(line));
  if(end<0)return{name,path,line:start+1,status:'body-end-not-found'};
  const body=lines.slice(start+1,end).join('\n').replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/[^\n]*/g,'').trim();
  return{name,path,line:start+1,status:body.length===0?'empty-body-review-required':'nonempty-body'};
};
const groups=[
 ['session','SessionLifecycle.cs',['playerConnect']],
 ['api','src/Server/SirupSaga.Api/Program.cs',['handleLoginRequest','handleSelectCharacter','handleReturnToLoginScreen','handleWorldSelect','handleChannelSelect','handleNameCheck','handleNewCharacter','handleDeleteCharacter','handleEULA','handleGoodLogin','handlePinRegistration','handleNewWorld','handleWorldInfo']],
 ['transfer','FrameTransfer.cs',['playerChangeChannel','playerUsePortal','playerUseReturnScroll']],
 ['scripted-portal-frame','FrameTransfer.cs',['playerUseScriptedPortal']],
 ['scripted-portal-local','FrameLocalPortal.cs',['playerUseScriptedPortal']],
 ['scripted-portal-sql','src/Server/SirupSaga.Persistence/ScriptPortalRepository.cs',['playerUseScriptedPortal']],
 ['chair','FrameChair.cs',['playerUseChair','playerStand','playerChairHeal']],
 ['movement','FrameMovement.cs',['playerMovement']],
 ['combat','FrameCombat.cs',['playerMeleeSkill','playerRangedSkill','playerMagicSkill','playerTakeDamage','playerPickupItem']],
 ['inventory','FrameInventory.cs',['playerMoveInventoryItem','playerUseInventoryItem','playerUseScroll','playerDropMesos']],
 ['sack-frame','FrameSacks.cs',['playerUseSack']],
 ['sack-inventory','FrameInventory.cs',['playerUseSack']],
 ['sack-sql','src/Server/SirupSaga.Persistence/SackRepository.cs',['playerUseSack']],
 ['ability','FrameAbility.cs',['playerMeleeSkill','playerRangedSkill','playerMagicSkill','playerAddStatPoint','playerAddSkillPoint','playerSpecialSkill','playerStopSkill','playerCancelBuff','playerPassiveRegen','playerSummonMove','playerSummonDamage','playerSummonAttack']],
 ['door','FrameDoor.cs',['playerUseMysticDoor']],
 ['npc','FrameNpc.cs',['npcChatStart','npcChatContinue','npcShop','playerUseStorage','playerQuestOperation']],
 ['social','FrameSocial.cs',['chatSendAll','chatGroup','playerPartyInfo','playerBuddyOperation']],
 ['economy','FrameEconomy.cs',['guildManagement','guildInviteResult']],
 ['cashpet','FrameCashPet.cs',['playerUseCash','playerEnterCashShop','playerPetSpawn','playerPetMove','playerPetAction','playerPetInteraction','playerPetLoot']],
 ['teleport-list-frame','FrameCashPet.cs',['playerTeleportRockOperation']],
 ['teleport-list-sql','src/Server/SirupSaga.Persistence/TeleportRockRepository.cs',['playerTeleportRockOperation']],
 ['reactor','FrameReactor.cs',['playerHitReactor']],
 ['rooms','FrameRooms.cs',['roomWindow']],
 ['community','FrameCommunity.cs',['playerEmote','playerRequestAvatarInfoWindow','playerHandleMessenger','playerFame']],
 ['admin','FrameWorldAdmin.cs',['chatSlashCommand','handleChangeRate']],
 ['node-membership','NodeMembership.cs',['handleNewChannelBad','handleNewChannelOK','handleRequestOk','handleRequestBad','handleNewChannel','handleChannelUpdate']],
 ['world-routes','src/Server/SirupSaga.World/Program.cs',['handleChannelConnectionInfo','handleNewCashShop','handleCashShopInfo','sendChannelInfo']],
 ['world-presence','FrameSocial.cs',['handlePlayerConnectedNotifications','handlePlayerDisconnectNotifications','handlePlayerConnect','handlePlayerDisconnect','handleChatEvent','handleBuddyEvent','handlePartyEvent','handleSyncParties','forwardPacketToChannels']],
 ['world-guild','FrameEconomy.cs',['handleGuildEvent']],
 ['world-messenger','FrameCommunity.cs',['handleMessengerEvent']],
 ['auth-revision','src/Server/SirupSaga.Persistence/AuthRepository.cs',['handleUpdateLoginInfo']],
 ['delete-relations','src/Server/SirupSaga.Persistence/LobbyRepository.cs',['handleCharacterDeleted']],
 ['server-mob-authority','CombatSystem.cs',['mobControl','mobDistance']],
 ['server-npc-authority','FrameNpc.cs',['npcMovement']]
];
const symbols={session:['AuthenticateSession'],api:['/api/auth/login','/characters','/admissions'],transfer:['AcceptTransfer','BeginAssetTransfer'],movement:['AcceptMovement'],combat:['AcceptAttack','AcceptPickup'],inventory:['AcceptInventory'],ability:['AcceptAbility','AdminAbility'],door:['AcceptDoor'],npc:['AcceptNpcOpen','AcceptNpcUse'],social:['AcceptSocial'],economy:['AcceptEconomy'],cashpet:['AcceptCashPet'],reactor:['AcceptReactor'],rooms:['AcceptRoom'],community:['AcceptCommunity'],admin:['AcceptWorldAdmin'], 'node-membership':['RegisterNodeAsync','RenewNodeAsync'], 'world-routes':['/internal/routes','/internal/nodes'], 'world-presence':['RefreshSocialAsync'], 'world-guild':['LoadEconomyAsync'], 'world-messenger':['AcceptCommunity'], 'auth-revision':['LoginAsync','AuthRevision'], 'delete-relations':['DeleteCharacterAsync','CleanupDeletedEconomy','CleanupDeletedSocial'], 'server-mob-authority':['StepMob','StepWalk'], 'server-npc-authority':['PublishNpcAppearance']};
symbols['teleport-list-frame']=['AcceptCashPet'];
symbols['teleport-list-sql']=['ChangeTeleportRocks','ReadTeleportRocks'];
symbols['scripted-portal-frame']=['RunTransfer'];
symbols['scripted-portal-local']=['AcceptLocalPortal'];
symbols['scripted-portal-sql']=['ValidateScriptPortal','ExecuteLocalPortalAsync'];
symbols.chair=['AcceptChair','AdminChairs'];
symbols['sack-frame']=['AdminSacks','InstallSackSeed'];
symbols['sack-sql']=['PrepareSackPlan','CommitSackSpawnKill'];
symbols['sack-inventory']=['AcceptInventory'];
const replacementNotes={
 'scripted-portal-frame':'원본 거리·레벨·인원·활성 보스 조건을 분산 prepare/commit 양 시점에서 검사한다. SQL·로컬 frame 증거와 실제 브라우저 수용을 분리한다.',
 'scripted-portal-local':'원래 operation 조회는 현재 상태만 반환하며 새 포탈 이동만 자산 TX에 연결한다. 공개 NX 누락 맵의 형태·입구는 Q03이며 실제 분산/브라우저 수용은 별도다.',
 'scripted-portal-sql':'031의 이전 비FM 맵·포탈 영수증과 현재 owner fence로 FM 복귀·중복 이동을 제어한다. 파일 매핑은 콘텐츠/분기 수용 완료를 뜻하지 않는다.',
 chair:'보유·위치·죽음·이동·만료를 현재 서버 상태로 검사하고 028 영수증으로 주기 회복을 원자 적용한다. HP50/10초는 원본 NX 누락을 표시한 Q03 수치다.',
 'sack-frame':'원본 가방 소비를 일반 inventory 입력과 서버 RNG 소환으로 연결한다. 030 seed는 Frame0에서만 설치하고 죽음·복구·유실 응답 수용은 별도 증거로 검사한다.',
 'sack-inventory':'원본 playerUseSack를 일반 InventoryAction.Use3과 기존 InventoryOperations 영수증에 연결한다. 서버 소환과 처치 보상은 별도 접점에서 확정한다.',
 'sack-sql':'같은 TX에서 가방 소비·원본 확률 비교·durable seed·처치 보상을 기록한다. missing NX 가방 정의와 Q03 수치를 원본 drop 데이터와 분리한다.',
 'teleport-list-frame':'원본 일반5/VIP10 저장 슬롯의 추가·첫삭제를 packet69/70과 서버 권위 맵에 연결한다. UI/분산/재시작 수용은 별도다.',
 'teleport-list-sql':'029의 캐릭터 전용 revision·동일TX 영수증으로 중복 저장과 미압축 삭제를 보존한다. 실제 양DB SQL 및 Single/Graph를 통과했으며 actual브라우저 수용은 별도다.',
 'node-membership':'기존 채널 서버 handshake를 SQL node incarnation, heartbeat, map lease로 대체한다.',
 'world-routes':'전용 channel/cash server 주소 배포를 signed route 조회와 같은 Gateway의 cash UI로 대체한다.',
 'world-presence':'월드 전달·접속·소셜 broadcast를 SQL presence/outbox와 현재 owner의 projection 조회로 대체한다.',
 'world-guild':'월드 guild 메시지를 자산·guild TX와 SQL outbox/projection으로 대체한다.',
 'world-messenger':'월드 messenger 전달을 영속 conversation과 현재 참가자 projection으로 대체한다.',
 'auth-revision':'login 서버 계정 갱신을 SQL AuthRevision에 묶인 인증 session으로 대체한다.',
 'delete-relations':'별도 캐릭터 삭제 notification을 동일 SQL TX의 social/economy 관계 정리로 대체한다.',
 'server-mob-authority':'클라이언트가 계산한 monster 이동·controller/distance를 채택하지 않고 서버 B 페이즈에서 AI·이동·피격을 계산한다.',
 'server-npc-authority':'클라이언트 NPC 위치 입력 대신 content 위치와 서버 NPC 외형 projection을 사용한다.'
};
const implementationText=new Map();
const implementation=async(feature,path)=>{
  const present=await exists(path);if(!present)return{feature,path,present,symbols:[]};
  if(!implementationText.has(path)){const value=await bytes(path);implementationText.set(path,{lines:value.toString('utf8').split(/\r?\n/),sha256:hash(value)});}
  const {lines,sha256}=implementationText.get(path);
  return{feature,path,present,sha256,symbols:(symbols[feature]??[]).map(symbol=>({symbol,line:lines.findIndex(line=>line.includes(symbol))+1})),replacementNote:replacementNotes[feature]??null,acceptanceVerified:false};
};
const handlers=[];
for(const handler of evidence['source-index'].handlers){const matches=groups.filter(([, ,names])=>handler.entrypoints.some(name=>names.includes(name)));const implementations=[];for(const [feature,file]of matches){const path=file.startsWith('src/')?file:`src/Server/SirupSaga.GameNode/${file}`;implementations.push(await implementation(feature,path));}const originalEntrypoints=[];for(const name of handler.entrypoints)originalEntrypoints.push(await originalEntrypoint(handler.path,name));handlers.push({sourcePath:handler.path,sourceLine:handler.line,opcodes:handler.opcodes,entrypoints:handler.entrypoints,sourceEvidence:sourceEvidence([handler.path]),originalEntrypoints,implementations,status:implementations.some(path=>path.present)?'mapped-path-needs-semantic-acceptance':implementations.length?'missing-implementation-path':'unmapped',acceptanceVerified:false});}
const npcById=new Map(npcs.scripts.map(rule=>[rule.npcId,rule])),runtimeNpc=new Map(evidence['runtime-npc-cards'].cards.map(card=>[card.contentId,card]));
const scripts=evidence['migration-cards'].cards.map(card=>{const runtime=runtimeNpc.get(card.contentId),rule=npcById.get(Number(card.contentId.split(':')[1]));return{contentId:card.contentId,category:card.category,sourceEvidence:sourceEvidence(card.sourcePaths,card.sourceSha256),migrationStatus:card.implementationStatus,runtimeCardStatus:runtime?.runtimeStatus??null,ruleKind:rule?.kind??null,ruleSourceShaMatches:rule?rule.sourceSha256===card.sourceSha256:null,verificationEvidence:runtime?.verificationEvidence??card.verificationEvidence??[],status:runtime?.runtimeStatus==='complete'?'card-reported-complete-needs-current-acceptance':rule&&rule.kind!=='unported'?'configured-needs-branch-acceptance':'not-linked-by-card'};});
const originalSkills=new Map(evidence['skill-cards'].cards.map(card=>[card.skillId,card]));
const skills=abilities.skills.map(skill=>({skillId:skill.skillId,name:skill.name,originalCardPresent:originalSkills.has(skill.skillId),sourceEvidence:sourceEvidence([skill.sourcePath],skill.sourceSha),runtimeSupported:skill.runtimeSupported===true,levelTableComplete:skill.levels.length===skill.maximumLevel,effectContract:skill.effectContract,originalNumericStatus:skill.originalNumericStatus,numericalStatus:skill.numericalStatus,originalPrerequisiteStatus:skill.originalPrerequisiteStatus,runtimePolicy:skill.runtimePolicy,missing:skill.missing,implementationPaths:['src/Shared/SirupSaga.Content/AbilityRules.cs','src/Server/SirupSaga.GameNode/FrameAbility.cs','src/Server/SirupSaga.Persistence/AbilityExecutionRepository.cs'],acceptanceVerified:false}));
const mobs=evidence['runtime-content-cards'].cards.map(card=>({contentId:card.contentId,sourceEvidence:sourceEvidence(card.sourcePaths,card.sourceSha256),runtimeCardStatus:card.runtimeStatus,operatingDefinitionPresent:combat.mobs.some(mob=>`mob:${mob.mobId}`===card.contentId),verificationEvidence:card.verificationEvidence,reconstructionStatus:card.reconstructionStatus,missingOriginalProperties:card.missingOriginalProperties}));
const codeReferences=evidence['code-reference-cards'].cards.map(card=>({contentId:card.contentId,category:card.category,referenceKind:card.referenceKind,sourcePaths:card.sourcePaths,sourceLine:card.sourceLine,candidateValue:card.candidateValue,valueConfidence:card.valueConfidence,implementationStatus:card.implementationStatus,relatedScriptCard:card.relatedScriptCard,missingProperties:card.missingProperties}));
const jobs=evidence['job-advancement-cards'].cards.map(card=>({npcId:card.npcId,source:card.source,runtimeCardStatus:card.runtimeStatus,operatingNpcRule:npcs.jobAdvancements?.some(rule=>rule.npcId===card.npcId)??false,verificationEvidence:card.verificationEvidence??[]}));
const dataIndexes=evidence['source-index'].dataIndexes.map(index=>({path:index.path,sha256:index.sha256,sourceEvidence:sourceEvidence([index.path],index.sha256),rootIds:index.rootIds,literalReferences:index.literalReferences,confidence:index.confidence,missing:index.missing,acceptanceVerified:false}));
const itemDefinitions=new Map(items.items.map(item=>[item.itemId,item])),dropItemReferences=new Map();
for(const index of evidence['source-index'].dataIndexes)for(const reference of index.literalReferences.filter(reference=>reference.category==='item')){
  if(!dropItemReferences.has(reference.value))dropItemReferences.set(reference.value,[]);
  dropItemReferences.get(reference.value).push({path:index.path,jsonPath:reference.jsonPath,sha256:index.sha256});
}
const sourceItems=[...dropItemReferences].sort(([a],[b])=>a-b).map(([itemId,references])=>({itemId,sourceReferences:references,operatingDefinitionPresent:itemDefinitions.has(itemId),definitionStatus:itemDefinitions.get(itemId)?.definitionStatus??null,missing:itemDefinitions.get(itemId)?.missing??[],acceptanceVerified:false}));
const counts={sourceFiles:sourceFiles.length,sourceDrift:sourceFiles.filter(file=>file.status!=='matching').length,handlers:handlers.length,unmappedHandlers:handlers.filter(handler=>handler.status==='unmapped').length,scripts:scripts.length,scriptCardComplete:scripts.filter(script=>script.runtimeCardStatus==='complete').length,configuredScripts:scripts.filter(script=>script.ruleKind&&script.ruleKind!=='unported').length,originalSkillCards:originalSkills.size,operatingSkills:skills.length,supportedSkills:skills.filter(skill=>skill.runtimeSupported).length,originalMobCards:mobs.length,operatingMobs:combat.mobs.length,unconfiguredMobCards:mobs.filter(mob=>!mob.operatingDefinitionPresent).length,unresolvedCodeReferences:codeReferences.length,operatingItems:items.items.length,jobCards:jobs.length};
Object.assign(counts,{structuredSourceTables:dataIndexes.length,originalDropItemIds:sourceItems.length,operatingDropItemDefinitions:sourceItems.filter(item=>item.operatingDefinitionPresent).length,unconfiguredDropItemIds:sourceItems.filter(item=>!item.operatingDefinitionPresent).length});
Object.assign(counts,{originalDropQuestIds:new Set(evidence['source-index'].dataIndexes.flatMap(index=>index.literalReferences.filter(reference=>reference.category==='quest').map(reference=>reference.value))).size});
const result={schemaVersion:1,status:packs.every(pack=>pack.hashMatches)?'AUDIT':'PACK_HASH_MISMATCH',contentRoot:content,contentHash:manifest.contentHash,abilityRuleVersion:abilities.ruleVersion,counts,acceptanceVerified:false,policy:'원본 후보 수와 실행 범위는 다르다. 지원 플래그·파일 존재·과거 완료 카드를 실제 수용 완료로 승격하지 않는다. Q03 자체 수치는 원본 missing과 분리한다.',packs,sourceFiles,handlers,scripts,skills,unrepresentedSkillNames:evidence['skill-cards'].unrepresentedNames,genericAttackSourceHandlers:evidence['skill-cards'].genericAttackHandlers,mobs,jobs,codeReferences,dataIndexes,sourceItems,explicitDesignBoundaries:[{feature:'actual-payment',status:'excluded',evidence:'docs_working/verification/P13.md'},{feature:'original-art-assets',status:'deferred-P17',evidence:'e0bd2acf:docs/design-and-implementation-plan.md'},{feature:'original-NX-numeric',status:'missing-original-Q03-authored',evidence:'e0bd2acf:docs/source-analysis.md'}]};
await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,output,counts,acceptanceVerified:false}));if(result.status!=='AUDIT')process.exitCode=1;
