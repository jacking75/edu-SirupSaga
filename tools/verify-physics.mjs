import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { build } from '../client/node_modules/esbuild/lib/main.js';

const root = resolve(import.meta.dirname, '..');
const compiled = await build({ entryPoints:[resolve(root,'client/src/features/world/physics.ts')],bundle:true,platform:'node',format:'esm',write:false });
const physics = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const unit=physics.UNITS_PER_PIXEL;
const foothold=(id,x1,y1,x2,y2,oneWay=true,previous=0,next=0)=>({id,x1,y1,x2,y2,oneWay,previous,next});
const flat={bounds:{x:-500,y:-300,width:1000,height:800},footholds:[foothold(1,-480,300,480,300)],ladders:[],swim:false,jumpAllowed:true,halfWidth:11,height:46};
const floors={...structuredClone(flat),footholds:[...flat.footholds,foothold(2,-100,230,100,230),foothold(3,250,100,350,100),foothold(4,-350,50,-250,50)],ladders:[{id:'ladder',x:300,y1:100,y2:300,kind:'ladder'},{id:'rope',x:-300,y1:50,y2:300,kind:'rope'}]};
const input=(horizontal=0,vertical=0,jump=false,dropThrough=false)=>({horizontal,vertical,jump,dropThrough});
const segment=(ticks,input)=>({ticks,input});
const scenario=(caseId,world,startX,startY,segments,initial=null)=>({caseId,world,startX,startY,initial,segments});
// fixed-4 엎드리기는 action만 바꾼다. 충돌·피격 bounds(halfWidth/height)와 이동량은 그대로다.
const proneNote='prone은 시각 action이다. halfWidth/height 충돌·피격 bounds와 위치 계산은 바꾸지 않는다.';
const corpus=[
  scenario('haste-apply-expiry',flat,0,300,[segment(5,input(1)),{...segment(10,input(1)),speedPercent:140,jumpPercent:123},{...segment(10,input(1)),speedPercent:100,jumpPercent:100}]),
  scenario('haste-jump',{...structuredClone(flat),speedPercent:140,jumpPercent:123},0,300,[segment(1,input(1,0,true)),segment(30,input(1))]),
  scenario('invalid-modifier',{...structuredClone(flat),speedPercent:2147483647},0,300,[segment(1,input(1))]),
  scenario('flat-positive',flat,0,300,[segment(10,input(1))]),
  scenario('flat-negative',flat,0,300,[segment(10,input(-1))]),
  scenario('slope-and-linked-edge',{...structuredClone(flat),footholds:[flat.footholds[0],foothold(2,-200,250,0,150,true,0,3),foothold(3,0,150,200,50,true,2,0)]},-150,225,[segment(40,input(1))]),
  scenario('platform-edge-fall',{...structuredClone(flat),footholds:[flat.footholds[0],foothold(2,-50,150,50,150)]},45,150,[segment(2,input(1)),segment(20,input())]),
  scenario('oneway-jump-through',floors,0,300,[segment(1,input(0,0,true)),segment(25,input())]),
  scenario('jump-held-repeats',floors,0,300,[segment(40,input(0,0,true))]),
  scenario('drop-through-only-source',floors,0,230,[segment(1,input(0,0,true,true)),segment(20,input())]),
  scenario('drop-through-rope-overlap',{...structuredClone(floors),ladders:[{id:'overlap-rope',x:0,y1:230,y2:300,kind:'rope'}]},0,230,[segment(1,input(0,1,false,true)),segment(20,input())]),
  scenario('ladder-top',floors,300,300,[segment(40,input(0,-1))]),
  scenario('rope-top',floors,-300,300,[segment(50,input(0,-1))]),
  scenario('ladder-jump-detach',floors,300,300,[segment(20,input(0,-1)),segment(1,input(1,0,true)),segment(3,input(1))]),
  scenario('swim-up',{...structuredClone(flat),swim:true},0,300,[segment(20,input(0,-1))]),
  scenario('swim-neutral-drag',{...structuredClone(flat),swim:true},0,100,[segment(40,input())]),
  scenario('jump-disabled',{...structuredClone(flat),jumpAllowed:false},0,300,[segment(20,input(0,0,true))]),
  scenario('map-bound-speed',flat,480,300,[segment(100,input(1))]),
  scenario('hostile-velocity-clamped',flat,0,0,[segment(1,input())],{x:0,y:0,vx:2147483647,vy:2147483647,footholdId:0,climbingId:null,dropRemaining:0,droppedFootholdId:0,jumpHeld:false,dropHeld:false,action:'fall'}),
  scenario('hostile-coordinate',flat,0,0,[segment(1,input())],{x:2147483647,y:0,vx:0,vy:0,footholdId:0,climbingId:null,dropRemaining:0,droppedFootholdId:0,jumpHeld:false,dropHeld:false,action:'fall'}),
  scenario('invalid-input',flat,0,300,[segment(1,input(2))]),
  scenario('invalid-map-overflow',{...structuredClone(flat),bounds:{x:1,y:0,width:2147483647,height:800}},0,0,[segment(1,input())]),
  {...scenario('prone-grounded',flat,0,300,[segment(3,input(0,1)),segment(2,input(1,1)),segment(2,input())]),note:proneNote},
  {...scenario('prone-after-landing',flat,0,300,[segment(1,input(0,0,true)),segment(60,input(0,1))]),note:proneNote},
  {...scenario('prone-ladder-bottom',floors,300,300,[segment(3,input(0,1))]),note:proneNote},
  scenario('solid-ceiling',{...structuredClone(flat),footholds:[flat.footholds[0],foothold(2,-100,230,100,230,false)]},0,300,[segment(1,input(0,0,true)),segment(25,input())]),
  // fixed-5(CL29) 가감속·공중 조작 케이스다.
  scenario('jump-apex',flat,0,300,[segment(1,input(0,0,true)),segment(20,input())]),
  scenario('ground-decel',flat,0,300,[segment(10,input(1)),segment(6,input())]),
  scenario('ground-reverse',flat,0,300,[segment(10,input(1)),segment(10,input(-1))]),
  scenario('air-reverse-slow',flat,-300,300,[segment(10,input(1)),segment(1,input(-1,0,true)),segment(14,input(-1))]),
  scenario('standing-jump-drift',flat,0,300,[segment(1,input(1,0,true)),segment(14,input(1))]),
  scenario('landing-carry',flat,-300,300,[segment(10,input(1)),segment(1,input(1,0,true)),segment(14,input(1)),segment(4,input(1))]),
  scenario('prone-stops-slide',flat,0,300,[segment(10,input(1)),segment(3,input(0,1))]),
  // fixed-6(R3): 발판 끝 유예와 반복 점프
  scenario('coyote-jump',{...structuredClone(flat),footholds:[flat.footholds[0],foothold(2,-50,150,50,150)]},45,150,[segment(2,input(1)),segment(1,input(1,0,true)),segment(20,input(1))]),
  scenario('coyote-expired',{...structuredClone(flat),footholds:[flat.footholds[0],foothold(2,-50,150,50,150)]},45,150,[segment(4,input(1)),segment(1,input(1,0,true)),segment(20,input(1))]),
  scenario('slope-accel',{...structuredClone(flat),footholds:[foothold(1,-480,300,0,300,true,0,2),foothold(2,0,300,300,150,true,1,0)]},-60,300,[segment(30,input(1))])
];
const corpusPath=resolve(root,'tools/SirupSaga.PhysicsTool/replay-corpus.json');
await writeFile(corpusPath,JSON.stringify(corpus,null,2)+'\n');
await mkdir(resolve(root,'.runtime'),{recursive:true});
for(const args of [['build','tools/SirupSaga.PhysicsTool/SirupSaga.PhysicsTool.csproj','--nologo'],['run','--project','tools/SirupSaga.PhysicsTool','--no-build','--',corpusPath,resolve(root,'.runtime/physics-csharp.json')]]){
  const result=spawnSync('dotnet',args,{cwd:root,encoding:'utf8'});
  if(result.status!==0)throw new Error(result.stdout+result.stderr);
}
const csharp=JSON.parse(await readFile(resolve(root,'.runtime/physics-csharp.json'),'utf8'));
const typescript=corpus.map(scenario=>{
  const frames=[];
  try{
    physics.validateWorld(scenario.world);
    let state=scenario.initial??physics.createState(scenario.world,scenario.startX,scenario.startY),world=scenario.world;
    for(const segment of scenario.segments){world={...world,speedPercent:segment.speedPercent??world.speedPercent??100,jumpPercent:segment.jumpPercent??world.jumpPercent??100};for(let tick=0;tick<segment.ticks;tick++){state=physics.stepTick(world,state,segment.input);frames.push(state);}}
    return {caseId:scenario.caseId,error:null,frames};
  }catch(error){if(!error.code)throw error;return {caseId:scenario.caseId,error:error.code,frames};}
});
assert.deepEqual(typescript,csharp,'C#/TS 실제 정수 replay 결과가 다르다.');
const get=id=>typescript.find(result=>result.caseId===id);
const last=id=>get(id).frames.at(-1);
const walk=physics.WALK_SPEED,minY=id=>Math.min(...get(id).frames.map(state=>state.y));
assert.equal(get('haste-apply-expiry').frames[5].vx,175*unit,'하스트는 새 최고 속도에 그대로 곱한다.');
assert.equal(last('haste-apply-expiry').vx,walk,'하스트 만료 후 최고 속도로 돌아온다.');
assert(minY('haste-jump')<minY('jump-apex'),'하스트 점프가 기본 점프보다 높지 않다.');
assert.equal(get('invalid-modifier').error,'invalid_movement_modifier');
// 지상 가속: 첫 tick은 최고 속도의 절반, 0.1초(2 tick)에 최고 속도다. 좌우는 대칭이다.
assert.equal(get('flat-positive').frames[0].vx,walk/2);assert.equal(get('flat-positive').frames[1].vx,walk);
assert.equal(last('flat-negative').x,-last('flat-positive').x);
assert(last('flat-positive').x>55*unit&&last('flat-positive').x<58*unit,'0.5초 걷기 거리는 등속 62.5px에서 가속 구간(약 6px)을 뺀 값이어야 한다.');
assert.equal(last('flat-positive').y,300*unit);
const apex=300*unit-minY('jump-apex');
// 연속 계산값은 555²/(2·2000)=77px이고 10ms substep 적분(속도 먼저 갱신)은 약 v·dt/2만큼 낮다.
assert(apex>=72*unit&&apex<=77*unit,`최고 점프 높이 ${apex/unit}px가 계산값 약 74~77px와 다르다.`);
assert.equal(last('jump-apex').footholdId,1);
const decel=get('ground-decel').frames;
assert(decel[10].vx>0&&decel[10].action==='idle'&&decel[11].vx===0,'키를 떼면 약 0.08초 안에 멈춰야 하고 미끄러지는 동안 서기 자세다.');
assert(decel.slice(11).every(state=>state.x===decel[11].x),'멈춘 뒤 움직였다.');
const reverse=get('ground-reverse').frames;
assert(reverse[10].vx>0&&reverse[10].vx<walk&&reverse.at(-1).vx===-walk,'지상 반대 입력은 감속 후 반대 최고 속도에 도달해야 한다.');
// fixed-6(R3): 공중 반대 입력은 방향을 바꿀 수 있지만 지상보다 천천히 바뀐다(공중 500 < 지상 감속 1600px/s²).
const air=get('air-reverse-slow').frames,airLanded=air.findIndex((state,index)=>index>10&&state.footholdId!==0);
const airStop=air.findIndex((state,index)=>index>10&&state.vx<=0),groundStop=reverse.findIndex((state,index)=>index>=10&&state.vx<=0);
assert(airLanded>10&&airStop>10&&airStop-10>groundStop-10,'공중 방향 전환이 지상보다 빠르거나 일어나지 않았다.');
assert(air.slice(11,airLanded).every((state,index)=>Math.abs(state.vx-air[10+index].vx)<=5*physics.AIR_ACCEL_PER_SUBSTEP),'공중 수평 속도 변화가 공중 가속 한도를 넘었다.');
const drift=get('standing-jump-drift').frames,driftLanded=drift.findIndex((state,index)=>index>0&&state.footholdId!==0);
assert(driftLanded>0&&drift[driftLanded].x>20*unit&&drift[driftLanded].x<last('flat-positive').x,'제자리 점프의 공중 이동은 달리기 거리보다 작아야 한다.');
const carry=get('landing-carry').frames;
assert(carry.slice(26).every(state=>state.footholdId===1&&state.vx===walk&&state.action==='walk'),'착지 직후 수평 속도를 이어 걸어야 한다.');
assert(get('prone-stops-slide').frames.slice(10).every(state=>state.action==='prone'&&state.vx===0&&state.x===get('prone-stops-slide').frames[10].x),'엎드리면 미끄러지지 않고 즉시 멈춰야 한다.');
const slope=get('slope-accel').frames;
assert(slope.some(state=>state.footholdId===2)&&last('slope-accel').y<300*unit&&slope.slice(1).every((state,index)=>state.x>=slope[index].x),'경사로 이어진 발판을 가속하며 오르지 못했다.');
assert(last('slope-and-linked-edge').y<225*unit && last('slope-and-linked-edge').footholdId===3);
assert.equal(get('platform-edge-fall').frames[1].footholdId,0);assert(get('platform-edge-fall').frames[1].y>150*unit);assert.equal(last('platform-edge-fall').y,300*unit);
assert(get('oneway-jump-through').frames.some(state=>state.y<230*unit));assert.equal(last('oneway-jump-through').footholdId,2);
// fixed-6(R3): 점프 키를 누르고 있으면 착지할 때마다 다시 뛴다(원작 동작). 단방향 발판 위로 올라간 뒤 그 위에서 반복한다.
// 착지와 다시 뛰기가 한 tick 안에서 일어나므로 tick 경계의 발판 번호 대신 수직 속도가 아래→위로 바뀐 횟수를 센다.
const repeats=get('jump-held-repeats').frames,takeoffs=repeats.filter((state,index)=>state.vy<0&&(index===0||repeats[index-1].vy>=0)).length;
assert(takeoffs>=3&&repeats.slice(6).every(state=>state.y<=230*unit),'점프 키를 누르고 있을 때 반복 점프하지 않았거나 단방향 발판 위에 머물지 않았다.');
// 발판 끝 유예: 걸어서 떨어진 직후(80ms 안)에는 뛸 수 있고, 지나면 뛸 수 없다.
const coyote=get('coyote-jump').frames,expired=get('coyote-expired').frames;
assert(coyote[1].footholdId===0&&coyote[1].vy>=0&&coyote[2].vy<0&&Math.min(...coyote.map(state=>state.y))<100*unit,'발판 끝을 벗어난 직후의 점프가 무시되었다.');
assert(expired[3].footholdId===0&&expired.slice(4).every(state=>state.vy>=0||state.footholdId!==0)&&last('coyote-expired').y===300*unit,'유예 시간이 지난 공중 점프가 허용되었다.');
assert.equal(last('drop-through-only-source').footholdId,1);assert.equal(last('drop-through-only-source').y,300*unit);
assert(get('drop-through-rope-overlap').frames.every(state=>state.climbingId===null),'점프다운 중 겹친 rope에 다시 붙었다.');
assert.equal(last('drop-through-rope-overlap').footholdId,1);assert.equal(last('drop-through-rope-overlap').y,300*unit);
assert.equal(last('ladder-top').footholdId,3);assert.equal(last('ladder-top').y,100*unit);
assert.equal(last('rope-top').footholdId,4);assert.equal(last('rope-top').y,50*unit);
assert.equal(last('ladder-jump-detach').climbingId,null);assert(last('ladder-jump-detach').x>300*unit);
assert(Math.abs(last('swim-up').y-210*unit)<=unit,'1초 수영 이동이 정수 양자화 허용 1px를 벗어난다.');assert(last('swim-neutral-drag').vy<=120*unit);
assert.equal(last('jump-disabled').y,300*unit);
assert.equal(last('map-bound-speed').x,489*unit);
assert.equal(last('hostile-velocity-clamped').y,5*Math.trunc(physics.FALL_SPEED*physics.SUBSTEP_MS/1000));assert.equal(last('hostile-velocity-clamped').vy,physics.FALL_SPEED);assert.equal(last('hostile-velocity-clamped').vx,walk,'저장된 수평 속도는 최고 속도로 잘린다.');
assert.equal(get('hostile-coordinate').error,'invalid_state');assert.equal(get('invalid-input').error,'invalid_input');assert.equal(get('invalid-map-overflow').error,'coordinate_out_of_range');
assert(get('solid-ceiling').frames.every(state=>state.y>=276*unit));
const prone=get('prone-grounded').frames;
assert(prone.slice(0,3).every(state=>state.action==='prone'&&state.x===0&&state.y===300*unit&&state.footholdId===1),'지면 아래 입력이 엎드리기가 아니거나 위치를 바꿨다.');
assert(prone.slice(3,5).every(state=>state.action==='walk')&&prone[4].x>0,'아래와 수평 입력을 함께 누르면 걷기여야 한다.');
assert(prone.slice(5).every(state=>state.action==='idle'),'입력을 떼면 서기로 돌아와야 한다.');
const landing=get('prone-after-landing').frames,landed=landing.findIndex(state=>state.footholdId!==0);
assert(landed>1&&landing.slice(0,landed).every(state=>state.action!=='prone')&&landing.slice(landed).every(state=>state.action==='prone'),'공중에서 엎드렸거나 착지 후 엎드리지 않았다.');
assert.equal(last('prone-ladder-bottom').action,'prone');assert.equal(last('prone-ladder-bottom').climbingId,null);assert.equal(last('prone-ladder-bottom').y,300*unit);
const evidence={result:'PASS',version:physics.PHYSICS_VERSION,unitsPerPixel:unit,tickMs:physics.TICK_MS,substeps:physics.SUBSTEPS,cases:corpus.length,frames:typescript.reduce((sum,result)=>sum+result.frames.length,0),corpusSha256:createHash('sha256').update(await readFile(corpusPath)).digest('hex'),confidence:'inferred walk/jump/gravity/fall values and self-decided acceleration; verified C#/TS replay and behavioral invariants'};
await writeFile(resolve(root,'.runtime/physics-verification.json'),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence));
