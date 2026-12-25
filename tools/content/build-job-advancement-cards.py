"""전직 및 직접 numeric skill 조사 초안이며 운영 파일을 수정하지 않는다."""
from pathlib import Path
import hashlib,json,re
root=Path('C:/WorkingDev/Valhalla-master');out=Path('content/evidence')
def read(p):return (root/p).read_text(encoding='utf-8')
def evidence(p,token):
    s=read(p);pos=s.find(token);assert pos>=0,(p,token)
    return {'path':p,'line':s[:pos].count('\n')+1,'sha256':hashlib.sha256((root/p).read_bytes()).hexdigest()}
api={'setJob':evidence('channel/script.go','func (ctrl *scriptPlayerWrapper) SetJob'),
     'baseSetter':evidence('channel/player.go','func (d *Player) setJob'),
     'giveItem':evidence('channel/script.go','func (ctrl *scriptPlayerWrapper) GiveItem'),
     'nonpositiveItemQuantityClamp':evidence('channel/item.go','if amount < 1'),
     'bindings':evidence('channel/script.go','ctrl.vm.SetFieldNameMapper')}
leaders=[(1022000,100,10,1302000,[110,120,130]),(1032001,200,8,1372000,[210,220,230]),(1012100,300,10,1452002,[310,320]),(1052001,400,10,1332063,[410,420])]
cards=[]
for npc,job,level,item,targets in leaders:
    path=f'scripts/npc/{npc}.js';s=read(path)
    calls=[{'expression':m.group(1),'line':s[:m.start()].count('\n')+1} for m in re.finditer(r'plr\.setJob\(([^)]+)\)',s)]
    assertions=[{'text':m.group(1),'line':s[:m.start()].count('\n')+1} for m in re.finditer(r'"([^"\n]*(?:SP|inventor|slots|Max HP|Max MP)[^"\n]*)"',s,re.I)]
    common={'npcId':npc,'source':evidence(path,'plr.setJob'),'runtimeStatus':'unimplemented','sourceSetJobCalls':calls,
            'apiEvidence':api,'claimedRewardEvidence':assertions,'questRecordDependencies':[],
            'requiredKills':[],'requiredKillsStatus':'없음이며 별도 시험은30개 마블 수집이다.'}
    cards.append(common|{'cardId':f'{npc}:first:{job}','kind':'first-advancement','fromJob':0,'toJob':job,'minimumLevel':level,
        'selection':{'required':'첫 제안 뒤 YesNo=true','serverValidation':'Yes/No 외 입력 거절'},
        'actualEffects':[{'kind':'setJob','value':job},{'kind':'giveItem','itemId':item,'quantity':1}],
        'unimplementedDialogueRewards':['SP','inventoryCapacity','baseStatIncrease'],
        'trialMapDependencies':[],'sourceBugCandidates':['setJob 이후 GiveItem 실패 반환을 무시하여 장비bag 포화 때 Job만 변경될 수 있다.']})
    for i,target in enumerate(targets):
        cards.append(common|{'cardId':f'{npc}:second:{target}','kind':'second-advancement-direct-selector','fromJob':job,'toJob':target,'minimumLevel':30,
            'selection':{'menuIndex':i,'confirmation':'YesNo=true','explanationMenu':'설명 선택 후에도 다음 직업 선택 while로 진행한다.','loop':'No면 재선택한다.',
                'sourceBranch':'마지막 else는 범위 밖 선택도 마지막 직업으로 해석할 수 있어 새 서버가 choices를 검증해야 한다.'},
            'actualEffects':[{'kind':'setJob','value':target}],
            'unimplementedDialogueRewards':['SP','inventoryCapacity','baseHpMpIncrease'],
            'trialMapDependencies':[],'trialItemDependencies':[],
            'disconnectedTrialFlow':'별도1072000~1072007 시험 script는 존재하지만 이 setter는 편지/마블/영웅증표를 확인하거나 소비하지 않는다.',
            'sourceBugCandidates':['대사의 시험 통과 언급은 실제 전직 guard가 아니다. 시험과 직접 선택을 서로 완료 증거로 대체하지 않는다.']})
trials=[(1072000,100,4031008,[108000300,108000301,108000302],'cm.getPlayerCount'),
        (1072001,200,4031009,[108000200,108000201,108000202],'instanceProperties().getPlayerCount'),
        (1072002,300,4031010,[108000100,108000101,108000102],'plr.getPlayerCount'),
        (1072003,400,4031011,[108000400,108000401,108000402],'npc.getPlayerCount')]
for npc,job,letter,maps,countapi in trials:
    path=f'scripts/npc/{npc}.js';s=read(path)
    cards.append({'cardId':f'{npc}:trial-entry','kind':'second-advancement-trial-entry','npcId':npc,'source':evidence(path,'plr.'),
        'fromJob':job,'toJob':None,'minimumLevel':30,'runtimeStatus':'unimplemented','actualSetJobCalls':[],
        'letter':{'itemId':letter,'minimumQuantity':1,'sourceGrantingNpc':'전직4개 script에는 이 편지 지급이 없다. NX quest/drop 출처가 누락됐다.'},
        'darkMarble':{'itemId':4031013,'entryCondition':'==0' if job==400 else '<30'},'heroProof':{'itemId':4031012,'entryCondition':'==0'},
        'trialMapDependencies':maps,'countApi':countapi,'apiStatus':'missing','apiBindingEvidence':api['bindings'],
        'apiMismatch':'원본 vm은 npc/plr/map만 바인딩하며 해당 countAPI 메서드 또는 cm/instanceProperties global을 정의하지 않는다.',
        'selection':'설명→Yes→첫 빈 map으로 warp, No는 거절 대화다.','questRecordDependencies':[],
        'requiredKills':[],'claimedKillPolicy':'경험치/일반drop 없음·30마블 수집이라는 대사만 있다. 실제 mob/dropNX가 없으므로 mob ID와 kill수를 만들지 않는다.',
        'actualEffects':['warp'],'missing':['시험 map NX','시험 mob spawn/drop NX','letter source','원자 chamber 예약·owner binding'],
        'sourceBugCandidates':['검사 count→warp 사이 동시 입장이 가능하다. 실서비스는 map/instance 예약과 Warp intent fence가 필요하다.']})
completions=[(1072004,100,4031008,102020300,30),(1072005,200,4031009,101020000,9999),(1072006,300,4031010,106010000,30),(1072007,400,4031011,102040000,30)]
for npc,job,expectedletter,returnmap,remove in completions:
    path=f'scripts/npc/{npc}.js';s=read(path)
    actual=[{'api':m.group(1),'arguments':m.group(2),'line':s[:m.start()].count('\n')+1} for m in re.finditer(r'plr\.(warp|removeItemsByID|takeItem|giveItem)\(([^)]+)\)',s)]
    cards.append({'cardId':f'{npc}:trial-complete','kind':'second-advancement-trial-completion','npcId':npc,'source':evidence(path,'plr.itemCount'),
        'fromJob':None,'expectedLineageJob':job,'toJob':None,'minimumLevel':None,'runtimeStatus':'unimplemented',
        'actualGuard':'마블4031013>=30만 검사한다. Job/level/시험map/대화generation guard는 없다.',
        'actualCalls':actual,'actualSetJobCalls':[],'questRecordDependencies':[],'requiredKills':[],
        'marbleRemovalQuantity':remove,'returnMap':returnmap,'proofGrant':{'itemId':4031012,'quantity':1},'expectedLetterId':expectedletter,
        'actualLetterEffect':'takeItem4031008 slot0 amount1 invID1로 지정하므로 Etc가 아닌 Equip의0번slot을 찾는다.' if npc==1072004 else 'giveItem4031009,-1은 quantity가1로 clamp되어 마법사 편지를 추가한다.',
        'sourceBugCandidates':['warp→아이템제거→증표지급이 각기 수행되어 giveItem 실패 시 비용만 소비될 수 있다.',
            '원본 반환map만 기록하며 누락NX의 portal/foothold 좌표는 복원됐다고 표시하지 않는다.']+
            (['takeItem slot0/inv1 지정은 원래 Etc 편지 위치를 찾을 수 없으며 반환을 무시한다.'] if npc==1072004 else ['편지 제거 API가 아니라 GiveItem을 사용한다.']+
             (['궁수/도적의 입력 편지ID와 소비라고 쓰인4031009가 다르다.'] if job in [300,400] else []))})
# Every existing third-job enum has no script setter found in this checkout.
enums=json.loads((out/'skill-cards.json').read_text(encoding='utf-8'))['jobEnums']
for name,job in enums.items():
    if job%10==1 and job not in [0,500,510]:
        cards.append({'cardId':f'missing-third:{job}','kind':'third-advancement-missing','npcId':None,'fromJob':job-1,'toJob':job,
            'jobEnum':name,'enumEvidence':evidence('constant/constants.go',name),'minimumLevel':None,'runtimeStatus':'missing',
            'sourceSetJobCalls':[],'questRecordDependencies':None,'trialMapDependencies':None,'requiredKills':None,
            'note':'전직 NPC·level조건·시험·보상 source가 없다. 일반 게임 지식으로70/목걸이/분신시험을 채우지 않는다.'})
cards.append({'cardId':'gm:job-setter','kind':'privileged-job-command','npcId':None,'source':evidence('channel/commands.go','player.setJob(jobID)'),
    'fromJob':None,'toJob':'사용자 입력 int16 또는 convertJobNameToID','minimumLevel':None,'runtimeStatus':'unimplemented',
    'permissionEvidence':evidence('channel/handlers_client.go','conn.GetAdminLevel() > 0'),'permission':'adminLevel>0 chat 경로만 gmCommand를 호출한다.',
    'actualEffects':['setJob만 수행한다.'],'note':'일반 전직 시험/보상 경로로 사용하지 않는다.'})
all_js=list((root/'scripts').rglob('*.js'))
inventory=[]
for f in sorted(all_js):
    p=f.relative_to(root).as_posix();s=read(p)
    for m in re.finditer(r'\b(?:plr|player)\.(?:setJob|SetJob)\s*\(([^)]+)\)',s):
        inventory.append(evidence(p,m.group(0))|{'npcId':int(f.stem) if f.parent.name=='npc' and f.stem.isdigit() else None,'argument':m.group(1)})
result={'status':'source-investigation','scannedJsFiles':len(all_js),'setJobScriptCalls':inventory,'sourceSetJobCallsCount':len(inventory),
        'cards':cards,'apiEvidence':api,'completionClaim':False,'missingDependencyPolicy':'별도 시험과 단순 setter 및 셋째 누락을 각각 추적한다.'}
(out/'job-advancement-cards.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
# Cross-track direct numbers, separate thresholds and protocol/domain literals.
direct=[];rejected=[];files=list((root/'channel').glob('*.go'))
rx=re.compile(r'\b(?:\w*[Ss]kill[Ii][Dd]|skillID)\s*(?:==|!=|:=|=|:)\s*(\d+)\b|(?:GetPlayerSkill|useSkill|createPlayerSkillFromData)\(\s*(\d+)\s*[,)]|\bskills\[\s*(\d+)\s*\]')
for f in files:
    p=f.relative_to(root).as_posix();s=read(p)
    for m in rx.finditer(s):
        value=int(next(g for g in m.groups() if g is not None))
        (direct if value>=1000 else rejected).append(evidence(p,m.group(0))|{'value':value,'snippet':m.group(0)})
numeric={'status':'source-investigation','scannedChannelGoFiles':len(files),'additionalDirectNumericSkillIds':direct,
         'normalAttackSentinelOrZeroNotSkillCards':rejected,
         'excludedThresholds':[evidence('channel/buffs.go','skillID >= 1000')|{'reason':'ID 하한 분류 조건이며 구체적인 스킬 ID가 아니다.'},evidence('channel/handlers_client.go','skillID / 10000')|{'reason':'직업계보 숫자 분해이며 스킬ID가 아니다.'}],
         'dynamicSkillLookupEvidence':[evidence('channel/handlers_client.go','func (server Server) playerAddSkillPoint'),evidence('channel/handlers_client.go','func getAttackInfo'),evidence('channel/handlers_client.go','func (server *Server) playerSpecialSkill'),
             evidence('channel/commands.go','base := job * 10000')],
         'note':'공통 handler는 packet skillID와 learned map/NX를 동적으로 읽는다. GM skillmax 후보생성 base+0..1999는 실제 NX에서존재하는 값만 채택하며 새ID목록으로 세지 않는다. 숫자 직접ID가없어도 NX 스킬이146개뿐이라는 뜻은 아니다.'}
(out/'numeric-skill-crosscheck.json').write_text(json.dumps(numeric,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'npcSetJobCalls':len(inventory),'advancementAndDependencyCards':len(cards),'additionalDirectNumericSkillIds':len(direct)}))
