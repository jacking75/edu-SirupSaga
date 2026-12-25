import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import assert from 'node:assert/strict';
import { eventMapName } from './display-names.mjs';

const rules = JSON.parse(await readFile(resolve(process.argv[2] ?? '.runtime/root-event-content/events.json'), 'utf8'));
const output = resolve(process.argv[3] ?? '.runtime/root-event-content/maps.json');
// 원본 NX 지형이 없어 Q03에 따라 제작한 플레이 가능한 임시 지형이다.
// 위치 검증과 이미지 bounds는 분리하며 원본 좌표라고 표시하지 않는다.
const stageAreas = new Map([[103000801, 4], [103000802, 5], [103000803, 6], [922010800, 9]]);
const stageNpcs = new Map();
for (const mapId of rules.events[0].maps) stageNpcs.set(mapId, 9020001);
for (let stage = 0; stage < 9; ++stage) stageNpcs.set(922010100 + stage * 100, 2040036 + stage);
stageNpcs.set(922011100, 2040045);
stageNpcs.set(922011000, 2040045);
stageNpcs.set(280010000, 2032002);
const entryNpcs = new Map(rules.events.map(event => [event.entryMapId, event.entryNpcId]));
entryNpcs.set(220080000,2041024);entryNpcs.set(280020000,2032003);
const boatNpcs=new Map();
for(const route of rules.boat.routes)for(const [mapId,npcId] of [[route.stationMapId,route.boardingNpcId],[route.ticketMapId,route.ticketNpcId]]){
  if(!npcId)continue;
  if(!boatNpcs.has(mapId))boatNpcs.set(mapId,new Set());boatNpcs.get(mapId).add(npcId);
}
// NX spawn 자료가 없어 제작한 전투 배치다. ID/진행 drop은 build-event-combat의 원본 근거를 사용한다.
const combatSpawns = new Map([[103000800, [9300001, 6]], [103000804, [9300000, 1, 9300002, 3]],
  [922010100, [9300005, 5]], [922010200, [9300006, 5]], [922010300, [9300007, 5]],
  [922010400, [9300008, 5]], [922010500, [9300010, 5]], [922010700, [9300010, 3]]]);
const mapIds = new Set(rules.requiredMapIds);
const maps = [], puzzles = [];
const reactorDefinitions = [], reactorPlacements = [];
const stateStatus = 'Q03-self-authored-provisional';
for (const templateId of [2112004, 2112005, 2112011, 2112012, 2202003]) {
  const drop = rules.reactorDrops.find(value => value.templateId === templateId);
  if (!drop || drop.items.length !== 1) throw new Error(`PQ reactor 원본 drop이 달라졌다: ${templateId}`);
  reactorDefinitions.push({ rule: { templateId, interactionRange: 96, respawnMilliseconds: 3000,
    steps: [{ state: 0, nextState: 1, terminal: true, requiredItemId: 0, requiredQuantity: 0,
      effects: drop.items.map(item => ({ kind: 1, contentId: item.itemId, quantity: item.quantity, x: 0, y: 0 })) }] },
    sourceName: `reactor_drops.json:${templateId}`, stateStatus });
}
// boss/boss2/ludiBoss0의 spawn ID/수량은 원본이다. NX template/state/배치는 자체 제작이다.
for (const [name, templateId, mapId, requiredItemId] of [['boss', 9000001, 280030000, 4001017], ['boss2', 9000002, 220080001, 4031179], ['ludiBoss0', 9000003, 922010900, 0]]) {
  const action = rules.reactorActions.find(value => value.name === name);
  if (!action || action.actions.some(value => value.type !== 1 || value.state !== 1)) throw new Error(`boss reactor action이 달라졌다: ${name}`);
  reactorDefinitions.push({ rule: { templateId, interactionRange: 96, respawnMilliseconds: 0,
    steps: [{ state: 0, nextState: 1, terminal: true, requiredItemId, requiredQuantity: requiredItemId ? 1 : 0,
      effects: action.actions.map((value, index) => ({ kind: 0, contentId: value['0'], quantity: value['2'] ?? 1, x: 430 + index * 35, y: 300 })) }] },
    sourceName: `reactors.json:${name}`, stateStatus });
  reactorPlacements.push({ seedId: `${name}-summon`, mapId, templateId, x: 350, y: 300, sourceName: name, status: stateStatus });
}
for (const mapId of rules.events.find(value => value.kind === 'AbandonedMine').maps) {
  reactorPlacements.push({ seedId: 'deadmine-key', mapId, templateId: 2112004, x: 450, y: 300, sourceName: '2112004', status: stateStatus });
  reactorPlacements.push({ seedId: 'deadmine-document', mapId, templateId: 2112005, x: 650, y: 300, sourceName: '2112005', status: stateStatus });
}
for (const mapId of [922010200, 922010300, 922010400]) for (let index = 0; index < 4; ++index)
  reactorPlacements.push({ seedId: `toy-castle-box-${index}`, mapId, templateId: 2202003, x: 400 + index * 90, y: 300, sourceName: '2202003', status: stateStatus });
const foothold = (id, x1, y, x2) => ({ id, x1, y1: y, x2, y2: y, previous: 0, next: 0, oneWay: true });
for (const mapId of rules.requiredMapIds) {
  const event = rules.events.find(event => event.maps.includes(mapId));
  const count = stageAreas.get(mapId) ?? 0;
  const footholds = [foothold(1, -480, 300, 860)], ladders = [], areas = [];
  if(mapId===280020000){
    footholds[0]=foothold(1,-480,300,90);
    // CL29 fixed-5(최고 점프 약 74px): 오르막 45px·간격 40px로 여섯 계단 모두 달려 뛰어 오를 수 있다. assets-src/maps/designs/280020000.json과 같다.
    for(let index=0;index<6;++index)footholds.push(foothold(index+2,130+index*120,255-index*45,210+index*120));
  }
  for (let index = 0; index < count; ++index) {
    const x = -350 + index * 130;
    footholds.push(foothold(index + 2, x - 40, 200, x + 40));
    ladders.push({ id: `puzzle-${index}`, x, y1: 200, y2: 300, kind: mapId === 103000801 ? 'rope' : 'ladder' });
    areas.push({ index, x: x - 40, y: 190, width: 80, height: 20, feetY: 200 });
  }
  if (count) puzzles.push({ mapId, areas, coordinateStatus: 'Q03-self-authored-provisional', occupancy: 'authoritative-member-feet' });
  const portals = [{ id: 'spawn', x: 0, y: 300, targetMapId: mapId, targetPortal: 'spawn', kind: 'spawn' }];
  if(mapId===922010600){
    // 원본은 공개 단서14개와 마지막 '?'만 제공한다. 15층 좌표/마지막1은 Q03 정책이다.
    for(let row=0;row<15;++row){
      if(row>0)footholds.push(foothold(row+1,-280,300-row*80,280));
      for(let choice=1;choice<=3;++choice)portals.push({id:`toy-castle-box:${row}:${choice}`,x:-200+(choice-1)*200,y:300-row*80,
        targetMapId:mapId,targetPortal:'spawn',kind:'event-box'});
    }
  }
  if (event) {
    const ordered = event.kind === 'ToyCastle' ? [...event.primaryMaps, event.bonusMapId, event.bonusExitMapId] : event.maps;
    const index = ordered.indexOf(mapId);
    if (index > 0) portals.push({ id: 'previous', x: -400, y: 300, targetMapId: ordered[index - 1], targetPortal: 'spawn', kind: 'event' });
    if (mapId!==922010600 && index >= 0 && index + 1 < ordered.length) portals.push({ id: 'next', x: 750, y: 300, targetMapId: ordered[index + 1], targetPortal: 'spawn', kind: 'event' });
    if (index < 0) portals.push({ id: 'return', x: -400, y: 300, targetMapId: event.primaryMaps.find(primary => Math.floor(primary / 100) === Math.floor(mapId / 100)) ?? event.maps[0], targetPortal: 'spawn', kind: 'event' });
    // 퇴장은 서버 event 종료 처리로 수행하며 일반 포탈로 gate를 우회시키지 않는다.
  }
  const spawns = [{ id: 'player-start', contentId: 'character:test', x: 0, y: 300, footholdId: 1 }];
  const npcId = stageNpcs.get(mapId) ?? entryNpcs.get(mapId);
  if (npcId) spawns.push({ id: `event-npc-${npcId}`, contentId: `npc:${npcId}`,
    x:mapId===280020000?770:250,y:mapId===280020000?30:300,footholdId:mapId===280020000?7:1 });
  for(const [index,boatNpcId] of [...(boatNpcs.get(mapId)??[])].entries())
    spawns.push({id:`boat-npc-${boatNpcId}`,contentId:`npc:${boatNpcId}`,x:250+index*100,y:300,footholdId:1});
  const battle = combatSpawns.get(mapId) ?? [];
  for (let group = 0; group < battle.length; group += 2) for (let index = 0; index < battle[group + 1]; ++index)
    spawns.push({ id: `pq-mob-${battle[group]}-${index}`, contentId: `mob:${battle[group]}`,
      x: 450 + index * 55 + group * 15, y: 300, footholdId: 1 });
  maps.push({ mapId, name: event ? eventMapName(event, mapId) : `이벤트 이동 ${mapId} 임시 맵`, bounds: mapId===922010600?{x:-500,y:-900,width:1400,height:1300}:{ x: -500, y: -300, width: 1400, height: 700 },
    footholds, portals, ladders, spawns, rules: { swim: false, jumpAllowed: true, fieldLimitRaw: null, reconstructionStatus: 'provisional' },
    reconstructionStatus: 'provisional', evidenceIds: ['Q03-self-authored-geometry', event ? `local-event:${event.script}` : 'local-event-map-reference'] });
}
// 승강장 사이와 비행 중 선실을 연결한다. 승선·출발·도착은 SQL 확정 후 서버 이동으로 수행한다.
for(const [left,right] of [[200000100,200000111],[200000100,200000121],[220000100,220000110],
  ...rules.boat.routes.filter(route=>route.cabinMapId).map(route=>[route.flightMapId,route.cabinMapId])]){
  for(const [from,to] of [[left,right],[right,left]]){
    const map=maps.find(value=>value.mapId===from);if(!map)throw new Error(`배 이동 맵이 없다: ${from}`);
    map.portals.push({id:`boat-${to}`,x:from===200000100&&to===200000121?600:750,y:300,targetMapId:to,targetPortal:'spawn',kind:'normal'});
  }
}
// side room은 해당 primary map의 양방향 참조로 접근한다.
for (const event of rules.events) for (const sideId of event.maps.filter(id => event.primaryMaps.length && !event.primaryMaps.includes(id) && id !== event.bonusMapId && id !== event.bonusExitMapId)) {
  const side = maps.find(map => map.mapId === sideId), back = side.portals.find(portal => portal.id === 'return');
  const parent = maps.find(map => map.mapId === back.targetMapId);
  parent.portals.push({ id: `side-${sideId}`, x: 450 + parent.portals.filter(portal => portal.id.startsWith('side-')).length * 50,
    y: 300, targetMapId: sideId, targetPortal: 'spawn', kind: 'event' });
}
const npcIds = [...new Set(maps.flatMap(map => map.spawns.filter(spawn => spawn.contentId.startsWith('npc:')).map(spawn => Number(spawn.contentId.slice(4)))))];
const actors = npcIds.map(npcId => ({ contentId: `npc:${npcId}`, category: 'npc', name: `이벤트 NPC ${npcId}`,
  visualBounds: { x: -16, y: -58, width: 32, height: 58 }, collisionBounds: { x: -11, y: -46, width: 22, height: 46 }, hitbox: { x: -11, y: -46, width: 22, height: 46 },
  anchor: { x: 16, y: 58 }, attachmentPoints: { feet: { x: 0, y: 0 }, head: { x: 0, y: -50 }, body: { x: 0, y: -29 }, waist: { x: 0, y: -19 }, hand: { x: 12, y: -29 }, back: { x: 0, y: -29 } },
  layer: 20, animationActions: ['idle'], assetStatus: 'temporary', reconstructionStatus: 'provisional', evidenceIds: [`npc:${npcId}`] }));
for (const value of reactorDefinitions) actors.push({ contentId: `reactor:${value.rule.templateId}`, category: 'reactor', name: `리액터 ${value.rule.templateId}`,
  visualBounds: { x: -20, y: -40, width: 40, height: 40 }, collisionBounds: { x: -16, y: -32, width: 32, height: 32 }, hitbox: { x: -16, y: -32, width: 32, height: 32 },
  anchor: { x: 20, y: 40 }, attachmentPoints: { feet: { x: 0, y: 0 }, head: { x: 0, y: -36 }, body: { x: 0, y: -20 }, waist: { x: 0, y: -12 }, hand: { x: 16, y: -20 }, back: { x: 0, y: -20 } },
  layer: 15, animationActions: ['idle', 'hit', 'dead'], assetStatus: 'temporary', reconstructionStatus: 'provisional', evidenceIds: [value.sourceName, 'Q03-self-authored-geometry'] });
for (const mobId of [...new Set([...maps.flatMap(map => map.spawns.filter(spawn => spawn.contentId.startsWith('mob:')).map(spawn => Number(spawn.contentId.slice(4)))),
  ...reactorDefinitions.flatMap(value => value.rule.steps.flatMap(step => step.effects.filter(effect => effect.kind === 0).map(effect => effect.contentId))), 8500001, 8500002, 8800001, 8800002, 8150000])]) {
  const boss = mobId === 9300000 || mobId === 9300012 || mobId < 9000000, width = boss ? 72 : 38, height = boss ? 64 : 32;
  actors.push({ contentId: `mob:${mobId}`, category: 'monster', name: `PQ 몬스터 ${mobId}`,
    visualBounds: { x: -width / 2, y: -height, width, height }, collisionBounds: { x: -width / 2 + 4, y: -height + 6, width: width - 8, height: height - 6 },
    hitbox: { x: -width / 2 + 4, y: -height + 6, width: width - 8, height: height - 6 }, anchor: { x: width / 2, y: height },
    attachmentPoints: { feet: { x: 0, y: 0 }, head: { x: 0, y: -height + 4 }, body: { x: 0, y: -height / 2 }, waist: { x: 0, y: Math.round(-height / 3) }, hand: { x: width / 2 - 4, y: -height / 2 }, back: { x: 0, y: -height / 2 } },
    layer: 20, animationActions: ['idle', 'walk', 'attack', 'hit', 'dead'], assetStatus: 'temporary', reconstructionStatus: 'provisional',
    evidenceIds: [`local-drop:${mobId}`, 'Q03-self-authored-mob-numerics'] });
}
assert.equal(new Set(maps.map(map => map.mapId)).size, maps.length);
for (const map of maps) for (const portal of map.portals) {
  assert(mapIds.has(portal.targetMapId), `맵 목적지가 없다: ${portal.targetMapId}`);
  assert(maps.find(target => target.mapId === portal.targetMapId).portals.some(target => target.id === portal.targetPortal));
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ schemaVersion: 1, ruleVersion: rules.ruleVersion, geometryStatus: 'Q03-self-authored-provisional', runtimeImplemented: false, maps, actors, puzzles, reactorDefinitions, reactorPlacements }, null, 2) + '\n');
console.log(JSON.stringify({ maps: maps.length, eventNpcs: npcIds.length, combatActors: actors.filter(actor=>actor.category==='monster').length, puzzles: puzzles.length, reactorDefinitions: reactorDefinitions.length, reactorPlacements: reactorPlacements.length, runtimeImplemented: false }));
