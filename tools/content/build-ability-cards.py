"""읽기 전용 원본 분석이며 운영 rule pack을 생성하지 않는다."""
from pathlib import Path
import hashlib, json, re

root=Path('C:/WorkingDev/Valhalla-master')
out=Path('content/evidence')
paths=['constant/skill/class.go','constant/constants.go','channel/handlers_client.go','channel/player.go','channel/buffs.go','channel/damage_calc.go','channel/summons.go','channel/mist.go','nx/skill.go']
sources={p:(root/p).read_text(encoding='utf-8') for p in paths}
def sha(p):return hashlib.sha256((root/p).read_bytes()).hexdigest()
def line(p,pos):return sources[p][:pos].count('\n')+1
def functions(p):
    s=sources[p];hits=list(re.finditer(r'^func\s+(?:\([^\n]+?\)\s+)?(\w+)\s*\(',s,re.M))
    return [(m.group(1),line(p,m.start()),line(p,hits[i+1].start())-1 if i+1<len(hits) else s.count('\n')+1,m.start(),hits[i+1].start() if i+1<len(hits) else len(s)) for i,m in enumerate(hits)]
def location(p,pos):
    found=next((f for f in functions(p) if f[3]<=pos<f[4]),None)
    return {'path':p,'line':line(p,pos),'function':found[0] if found else None,'sha256':sha(p)}
class_source=sources[paths[0]]
constants=[]
for m in re.finditer(r'^\s*(\w+)\s+Skill\s*=\s*(\d+)',class_source,re.M):
    constants.append((m.group(1),int(m.group(2)),m.start()))
jobs={m.group(1):int(m.group(2)) for m in re.finditer(r'^\s*(\w+JobID)\s*=\s*(\d+)\s*$',sources['constant/constants.go'],re.M)}
lineage={0:[0]}
h=sources['channel/handlers_client.go']
validate=next(f for f in functions('channel/handlers_client.go') if f[0]=='validateSkillWithJob')
v=h[validate[3]:validate[4]]
for m in re.finditer(r'case constant\.(\w+JobID):([\s\S]*?)(?=\n\tcase|\n\tdefault)',v):
    lineage[jobs[m.group(1)]]=[0]+[jobs[x] for x in re.findall(r'baseSkillID != constant\.(\w+JobID)',m.group(2))]
special=next(f for f in functions('channel/handlers_client.go') if f[0]=='playerSpecialSkill')
ss=h[special[3]:special[4]]
branch_groups=[]
for m in re.finditer(r'^\tcase\s+([\s\S]*?):',ss,re.M):
    names=re.findall(r'skill\.(\w+)',m.group(1))
    branch_groups.append((names,special[3]+m.start()))
party={'Haste','BanditHaste','Bless','IronWill','Rage','Meditation','ILMeditation','MesoUp','HolySymbol','HyperBody','NimbleBody'}
mapwide={'SuperGMHaste','SuperGMBless','SuperGMHolySymbol','SuperGMResurrection','SuperGMHealDispell'}
summon={'SummonDragon','SilverHawk','GoldenEagle','Puppet','SniperPuppet'}
dispel={'Dispel','SuperGMHealDispell'}
debuff={'Threaten','Slow','ILSlow','MagicCrash','PowerCrash','ArmorCrash','ILSeal','Seal','ShadowWeb','Doom'}
buff_refs={m.group(1):location('channel/buffs.go',m.start()) for m in re.finditer(r'AddSkillBuff\(int32\(skill\.(\w+)\)',sources['channel/buffs.go'])}
melee=set('AxeComa AxePanic Shout SwordComa SwordPanic ChargeBlow DragonRoar Sacrifice DoubleStab SavageBlow Steal Assaulter BandOfThieves MesoExplosion SuperDragonRoar'.split())
ranged=set('PowerKnockback CBPowerKnockback ArrowBomb Inferno IronArrow Blizzard LuckySeven Drain Avenger ShadowMeso'.split())
magic=set('MagicClaw EnergyBolt PoisonBreath FireArrow ElementComposition Explosion ColdBeam ThunderBolt ILElementComposition IceStrike Lightning HolyArrow Heal'.split())
nx_fields=[]
nx_player=next(f for f in functions('nx/skill.go') if f[0]=='getPlayerSkill')
for m in re.finditer(r'case "([A-Za-z]+)":',sources['nx/skill.go'][nx_player[3]:nx_player[4]]):
    if m.group(1) not in nx_fields:nx_fields.append(m.group(1))
cards=[]
for name,skillid,pos in constants:
    refs=[]
    for p,s in sources.items():
        if p.startswith('constant/'):continue
        refs.extend(location(p,m.start()) for m in re.finditer(r'\bskill\.'+re.escape(name)+r'\b',s))
    refs=[dict(t) for t in {tuple(r.items()) for r in refs}]
    effects=[]
    branches=[location('channel/handlers_client.go',p) for names,p in branch_groups if name in names]
    if name in buff_refs:effects.append('buff')
    if name in party:effects.append('party')
    if name in mapwide:effects.append('map-wide')
    if name in summon:effects.append('summon')
    if name in dispel:effects.append('dispel')
    if name in debuff:effects.append('mob-debuff')
    if name=='PoisonMyst':effects+=['mist','magic']
    if name=='MysticDoor':effects.append('door')
    if name=='Heal':effects+=['heal','party']
    if name in {'Resurrection','SuperGMResurrection'}:effects+=['revive','party' if name=='Resurrection' else 'map-wide']
    candidates=[]
    if skillid%10000<1000:candidates.append('passive')
    if name in melee:candidates.append('melee')
    if name in ranged:candidates.append('ranged')
    if name in magic:candidates.append('magic')
    basejob=skillid//10000
    assigned=[]
    # Keep struct initializer assignments separate from numeric declarations.
    for m in re.finditer(r'^(\s*)(\w+)\s*:\s*'+re.escape(name)+r'\s*,',class_source,re.M):
        prefix=class_source[:m.start()]
        owner=re.findall(r'(\w+)\s*=\s*\w+\{',prefix)
        assigned.append({'struct':owner[-1] if owner else None,'field':m.group(2),'line':line(paths[0],m.start())})
    notes=['NX per-level 수치와 최대 학습 레벨은 누락되어 실행 가능으로 확정하지 않는다.']
    if not refs:notes.append('channel 원본에 직접 심볼 참조가 없어 generic 경로 지원 여부를 별도로 확인해야 한다.')
    if skillid==2311004:notes.append('Priest.Resurrection은 원본 상수와 handler에는 있으나 v28 데이터 존재 여부가 확인되지 않은 버전 경계다.')
    if skillid==3000000:notes.append('BlessingOfAmazon이라는 원본 이름과 숫자 ID만 보존한다. 이름으로 NX 효과를 확정하지 않는다.')
    if name=='NimbleBody':notes.append('수동 버프 및 party 분기에 실제 등장하므로 passive 효과만 있는 것으로 단정하지 않는다.')
    cards.append({'skillId':skillid,'symbol':name,'declaredBaseJob':basejob,'numericIdEvidence':location(paths[0],pos),
        'structAssignments':assigned,'allowedJobsFromHandler':[job for job,ancestors in lineage.items() if basejob in ancestors],
        'sourceReferences':sorted(refs,key=lambda r:(r['path'],r['line'])),'verifiedEffectKinds':sorted(set(effects)),
        'candidateKinds':candidates,'candidateEvidenceStatus':'inferred' if candidates else 'missing','explicitSpecialBranches':branches,
        'buffMappingEvidence':buff_refs.get(name),'requiredNxFields':nx_fields+['cooltime at skill root','level count','prerequisite req table'],
        'runtimeStatus':'unimplemented','numericStatus':'missing','v28DataPresence':'unverified','notes':notes})
result={'status':'source-investigation','notACompleteNxSkillCatalog':True,'sourceRoot':str(root),'sourceFiles':[{'path':p,'sha256':sha(p)} for p in paths],
    'jobEnums':jobs,'jobLineage':lineage,'skillConstantsCount':len(cards),'cards':sorted(cards,key=lambda c:c['skillId']),
    'unrepresentedNames':[{'name':'PowerStrike','note':'class.go struct/상수에 없는 일반 공격 이름이며 실제 NX ID 확인 전 생성하지 않는다.'},
                         {'name':'SlashBlast','note':'class.go struct/상수에 없는 일반 공격 이름이며 실제 NX ID 확인 전 생성하지 않는다.'}],
    'genericAttackHandlers':[{'kind':k,'evidence':location('channel/handlers_client.go',next(f for f in functions('channel/handlers_client.go') if f[0]==n)[3])} for k,n in [('melee','playerMeleeSkill'),('ranged','playerRangedSkill'),('magic','playerMagicSkill')]]}
out.mkdir(parents=True,exist_ok=True)
(out/'skill-cards.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'draftCards':len(cards),'jobEnums':len(jobs),'directSpecialBranches':sum(bool(c['explicitSpecialBranches']) for c in cards),'unreferencedConstants':[c['symbol'] for c in cards if not c['sourceReferences']]},ensure_ascii=False))
