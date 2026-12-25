import type { Bounds, MapContent } from "../../content";
type Foothold = MapContent["footholds"][number];
type Ladder = MapContent["ladders"][number];

export const PHYSICS_VERSION = "sirupsaga-fixed-6";
export const UNITS_PER_PIXEL = 256;
export const TICK_MS = 50;
export const SUBSTEP_MS = 10;
export const SUBSTEPS = 5;
// fixed-5(CL29): 걷기·점프·중력·낙하 상한은 공개 재구현 소스에 기록된 원작 값(inferred)이다. C# PhysicsEngine과 같다.
export const WALK_SPEED = 125 * UNITS_PER_PIXEL;
export const CLIMB_SPEED = 100 * UNITS_PER_PIXEL;
export const SWIM_SPEED = 90 * UNITS_PER_PIXEL;
export const JUMP_SPEED = 555 * UNITS_PER_PIXEL;
export const GRAVITY = 2000 * UNITS_PER_PIXEL;
export const FALL_SPEED = 670 * UNITS_PER_PIXEL;
// 가감속(자체 결정, substep당): 지상 가속 1250px/s², 지상 감속 1600px/s², 공중 가속 500px/s²(fixed-6, R3 반영).
export const GROUND_ACCEL_PER_SUBSTEP = 1250 * UNITS_PER_PIXEL * SUBSTEP_MS / 1000;
export const GROUND_DECEL_PER_SUBSTEP = 1600 * UNITS_PER_PIXEL * SUBSTEP_MS / 1000;
export const AIR_ACCEL_PER_SUBSTEP = 500 * UNITS_PER_PIXEL * SUBSTEP_MS / 1000;
// fixed-6 발판 끝 유예(coyote time): 걸어서 발판을 벗어난 뒤 8 substep(80ms) 동안 점프할 수 있다(자체 결정).
export const COYOTE_SUBSTEPS = 8;
export interface PhysicsWorld { bounds: Bounds; footholds: Foothold[]; ladders: Ladder[]; swim: boolean; jumpAllowed: boolean; halfWidth: number; height: number; speedPercent?: number; jumpPercent?: number }
export interface PhysicsInput { horizontal: number; vertical: number; jump: boolean; dropThrough: boolean }
export interface PhysicsState { x: number; y: number; vx: number; vy: number; footholdId: number; climbingId: string | null; dropRemaining: number; droppedFootholdId: number; jumpHeld: boolean; dropHeld: boolean; action: string; coyoteRemaining?: number }
export class PhysicsError extends Error { constructor(public readonly code: string) { super(code); } }
const need = (value: boolean, code: string): void => { if (!value) throw new PhysicsError(code); };
const integer = (value: number): boolean => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const div = (value: number, divisor: number): number => Math.trunc(value / divisor);
export function toFixed(pixels: number): number { need(integer(pixels) && Math.abs(pixels) <= 32768, "coordinate_out_of_range"); return pixels * UNITS_PER_PIXEL; }
export const fromFixed = (value: number): number => value / UNITS_PER_PIXEL;
export function worldFromMap(map: MapContent, swim = map.rules?.swim ?? false, jumpAllowed = map.rules?.jumpAllowed ?? true): PhysicsWorld {
  const world = { bounds: map.bounds, footholds: map.footholds, ladders: map.ladders, swim, jumpAllowed, halfWidth: 11, height: 46, speedPercent: 100, jumpPercent: 100 };
  validateWorld(world); return world;
}
export function validateWorld(world: PhysicsWorld): void {
  modifiers(world);
  const b = world.bounds;
  need(integer(world.halfWidth) && world.halfWidth >= 1 && world.halfWidth <= 256 && integer(world.height) && world.height >= 1 && world.height <= 512 && b.width > world.halfWidth * 2 && b.height > world.height, "invalid_world");
  toFixed(b.x); toFixed(b.y); toFixed(b.x + b.width); toFixed(b.y + b.height);
  need(world.footholds.length <= 4096 && world.ladders.length <= 1024 && new Set(world.footholds.map(f => f.id)).size === world.footholds.length && new Set(world.ladders.map(l => l.id)).size === world.ladders.length, "invalid_world");
  for (const f of world.footholds) {
    need(integer(f.id) && f.id > 0 && f.x1 < f.x2, "invalid_world");
    toFixed(f.x1); toFixed(f.y1); toFixed(f.x2); toFixed(f.y2);
    for (const id of [f.previous, f.next]) need(id === 0 || world.footholds.some(value => value.id === id), "invalid_world");
  }
  for (const l of world.ladders) { need(l.y1 < l.y2 && ["ladder", "rope"].includes(l.kind), "invalid_world"); toFixed(l.x); toFixed(l.y1); toFixed(l.y2); }
}
const supports = (f: Foothold, x: number): boolean => x >= toFixed(f.x1) && x <= toFixed(f.x2);
function surface(f: Foothold, x: number): number { x = clamp(x, toFixed(f.x1), toFixed(f.x2)); return toFixed(f.y1) + div((x - toFixed(f.x1)) * (f.y2 - f.y1), f.x2 - f.x1); }
function groundAt(world: PhysicsWorld, x: number, y: number): Foothold | undefined {
  return world.footholds.filter(f => supports(f, x) && Math.abs(y - surface(f, x)) <= 2 * UNITS_PER_PIXEL)
    .sort((a,b) => Math.abs(y-surface(a,x)) - Math.abs(y-surface(b,x)) || a.id - b.id)[0];
}
export function createState(world: PhysicsWorld, x: number, y: number): PhysicsState {
  const px = toFixed(x), py = toFixed(y), foothold = groundAt(world, px, py);
  return { x:px, y:foothold ? surface(foothold,px) : py, vx:0, vy:0, footholdId:foothold?.id ?? 0, climbingId:null, dropRemaining:0, droppedFootholdId:0, jumpHeld:false, dropHeld:false, action:"idle", coyoteRemaining:0 };
}
export function stepTick(world: PhysicsWorld, state: PhysicsState, input: PhysicsInput): PhysicsState {
  modifiers(world);
  need(integer(input.horizontal) && input.horizontal >= -1 && input.horizontal <= 1 && integer(input.vertical) && input.vertical >= -1 && input.vertical <= 1, "invalid_input");
  need([state.x,state.y,state.vx,state.vy].every(integer) && Math.abs(state.x) <= 32768 * UNITS_PER_PIXEL && Math.abs(state.y) <= 32768 * UNITS_PER_PIXEL && integer(state.dropRemaining) && state.dropRemaining >= 0 && state.dropRemaining <= 25 && integer(state.coyoteRemaining ?? 0) && (state.coyoteRemaining ?? 0) >= 0 && (state.coyoteRemaining ?? 0) <= COYOTE_SUBSTEPS, "invalid_state");
  need(state.footholdId === 0 || world.footholds.some(f => f.id === state.footholdId), "invalid_state");
  need(state.climbingId === null || world.ladders.some(l => l.id === state.climbingId), "invalid_state");
  const jumpPressed = input.jump && !state.jumpHeld, dropPressed = input.dropThrough && !state.dropHeld;
  for(let step=0;step<SUBSTEPS;step++) state = substep(world,state,input,jumpPressed && step===0,dropPressed && step===0);
  return { ...state, jumpHeld:input.jump, dropHeld:input.dropThrough };
}
function bound(world: PhysicsWorld, state: PhysicsState): PhysicsState {
  const b=world.bounds;
  const x=clamp(state.x,toFixed(b.x+world.halfWidth),toFixed(b.x+b.width-world.halfWidth));
  const y=clamp(state.y,toFixed(b.y+world.height),toFixed(b.y+b.height));
  return { ...state,x,y,vx:x===state.x?state.vx:0,vy:y===state.y?state.vy:0 };
}
function modifiers(world: PhysicsWorld): void {
  const speed=world.speedPercent??100,jump=world.jumpPercent??100;
  need(integer(speed)&&speed>=1&&speed<=140&&integer(jump)&&jump>=1&&jump<=123,"invalid_movement_modifier");
}
// fixed-4: 지면에서 수평 입력 없이 아래(+1)만 누르고 점프·아래 점프가 없으면 엎드린다. 충돌·피격 bounds는 바꾸지 않는다.
const prone = (footholdId: number, input: PhysicsInput): boolean => footholdId !== 0 && input.horizontal === 0 && input.vertical > 0 && !input.jump && !input.dropThrough;
const approach = (value: number, target: number, step: number): number => value < target ? Math.min(value + step, target) : Math.max(value - step, target);
// fixed-5 수평 속도: 지상은 목표 속도로 가속하고 입력이 없거나 반대 방향이면 감속한다. 엎드리면 즉시 멈춘다.
// 공중은 현재 속도를 유지하고 입력 방향으로 약하게만 가속한다. 수영은 기존처럼 입력 즉시 속도다.
function horizontal(world: PhysicsWorld, vx: number, maxSpeed: number, grounded: boolean, input: PhysicsInput): number {
  if (world.swim) return input.horizontal * maxSpeed;
  if (!grounded) return input.horizontal === 0 ? vx : approach(vx, input.horizontal * maxSpeed, AIR_ACCEL_PER_SUBSTEP);
  if (prone(1, input)) return 0;
  if (input.horizontal === 0) return approach(vx, 0, GROUND_DECEL_PER_SUBSTEP);
  return approach(vx, input.horizontal * maxSpeed, vx !== 0 && Math.sign(vx) !== input.horizontal ? GROUND_DECEL_PER_SUBSTEP : GROUND_ACCEL_PER_SUBSTEP);
}
function substep(world: PhysicsWorld, state: PhysicsState, input: PhysicsInput, jumpPressed: boolean, dropPressed: boolean): PhysicsState {
  const jumpSpeed=div(JUMP_SPEED*(world.jumpPercent??100),100),maxSpeed=div((world.swim?SWIM_SPEED:WALK_SPEED)*(world.speedPercent??100),100);
  let x=state.x,y=state.y,vx=clamp(state.vx,-maxSpeed,maxSpeed),vy=clamp(state.vy,-jumpSpeed,FALL_SPEED);
  let coyote=Math.max(0,(state.coyoteRemaining??0)-1);
  let footholdId=state.footholdId,climbingId=state.climbingId,dropRemaining=Math.max(0,state.dropRemaining-1),droppedId=dropRemaining===0?0:state.droppedFootholdId;
  if(dropPressed && footholdId!==0){ droppedId=footholdId;dropRemaining=25;footholdId=0;y+=2*UNITS_PER_PIXEL;vy=60*UNITS_PER_PIXEL; }
  let ladder=climbingId===null?undefined:world.ladders.find(l=>l.id===climbingId);
  if(!ladder && input.vertical!==0 && !jumpPressed && !input.dropThrough && dropRemaining===0){
    ladder=world.ladders.find(l=>Math.abs(x-toFixed(l.x))<=12*UNITS_PER_PIXEL && y>=toFixed(l.y1)-4*UNITS_PER_PIXEL && y<=toFixed(l.y2)+4*UNITS_PER_PIXEL);
    if(ladder){climbingId=ladder.id;footholdId=0;vx=0;vy=0;coyote=0;}
  }
  if(ladder){
    x=toFixed(ladder.x);
    if(jumpPressed && world.jumpAllowed){climbingId=null;ladder=undefined;vy=-jumpSpeed;footholdId=0;vx=input.horizontal*maxSpeed;}
    else{
      vx=0;vy=input.vertical*CLIMB_SPEED;y+=div(vy*SUBSTEP_MS,1000);
      const top=toFixed(ladder.y1),bottom=toFixed(ladder.y2);
      if(y<=top && input.vertical<0 || y>=bottom && input.vertical>0){y=clamp(y,top,bottom);climbingId=null;vy=0;footholdId=groundAt(world,x,y)?.id??0;}
      return bound(world,{x,y,vx,vy,footholdId,climbingId,dropRemaining,droppedFootholdId:droppedId,jumpHeld:state.jumpHeld,dropHeld:state.dropHeld,action:climbingId===null?prone(footholdId,input)?"prone":"idle":"climb",coyoteRemaining:0});
    }
  }else vx=horizontal(world,vx,maxSpeed,footholdId!==0,input);
  // fixed-6: 점프 키를 누르고 있으면 지면에 닿을 때마다 다시 뛴다(원작 동작). 발판 끝 유예 중에도 뛸 수 있다. 헤엄은 누른 순간에만 올라간다.
  const canJump=world.jumpAllowed && !dropPressed && !input.dropThrough;
  const groundJump=canJump && input.jump && (footholdId!==0 || coyote>0 && !world.swim);
  const swimJump=canJump && jumpPressed && world.swim && footholdId===0;
  if(groundJump || swimJump){vy=-(world.swim?120*UNITS_PER_PIXEL:jumpSpeed);footholdId=0;coyote=0;}
  if(world.swim && input.vertical!==0){vy=input.vertical*SWIM_SPEED;footholdId=0;}
  const oldX=x,oldY=y;x+=div(vx*SUBSTEP_MS,1000);
  let ground=world.footholds.find(f=>f.id===footholdId);
  if(ground){
    if(!supports(ground,x)){const previous=ground.previous,next=ground.next;ground=world.footholds.find(f=>(f.id===previous||f.id===next)&&supports(f,x));}
    if(ground){y=surface(ground,x);vy=0;footholdId=ground.id;}else{footholdId=0;coyote=world.swim?0:COYOTE_SUBSTEPS;}
  }
  if(footholdId===0){
    if(world.swim && input.vertical===0)vy=div(vy*90,100);
    if(!world.swim || input.vertical===0)vy+=div((world.swim?GRAVITY/4:GRAVITY)*SUBSTEP_MS,1000);
    vy=clamp(vy,world.swim?-120*UNITS_PER_PIXEL:-jumpSpeed,world.swim?120*UNITS_PER_PIXEL:FALL_SPEED);
    y+=div(vy*SUBSTEP_MS,1000);
    const candidates=world.footholds.filter(f=>f.id!==droppedId && supports(f,x));
    if(vy>=0){
      const landed=candidates.filter(f=>oldY<=surface(f,oldX) && y>=surface(f,x)).sort((a,b)=>surface(a,x)-surface(b,x)||a.id-b.id)[0];
      if(landed){y=surface(landed,x);vy=0;footholdId=landed.id;coyote=0;}
    }else{
      const headHeight=world.height*UNITS_PER_PIXEL;
      const ceiling=candidates.filter(f=>!f.oneWay && oldY-headHeight>=surface(f,oldX) && y-headHeight<=surface(f,x)).sort((a,b)=>surface(b,x)-surface(a,x)||a.id-b.id)[0];
      if(ceiling){y=surface(ceiling,x)+headHeight;vy=0;}
    }
  }
  // fixed-5: 지면 action은 수평 입력으로 정한다. 키를 뗀 뒤 감속하며 미끄러지는 동안은 서기 자세다.
  const action=prone(footholdId,input)?"prone":footholdId!==0?input.horizontal===0?"idle":"walk":world.swim?"swim":vy<0?"jump":"fall";
  return bound(world,{x,y,vx,vy,footholdId,climbingId,dropRemaining,droppedFootholdId:droppedId,jumpHeld:state.jumpHeld,dropHeld:state.dropHeld,action,coyoteRemaining:footholdId!==0?0:coyote});
}
