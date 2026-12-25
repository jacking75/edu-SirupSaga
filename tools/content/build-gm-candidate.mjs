import { readFile, writeFile, cp, mkdir, access } from 'node:fs/promises';
import { resolve, relative, isAbsolute, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { gmDisplayAlias } from './display-names.mjs';

// 운영 pack과 앞선 검증 후보는 보존하고, 새 .runtime 후보에만 Q03 정의를 추가한다.
const source = resolve(process.argv[2] ?? '.runtime/root-gm-event-pack-48769bb5c2004db19fee7123cdd0103b');
const target = resolve(process.argv[3] ?? '.runtime/p14-gm-complete-candidate');
const original = resolve(process.argv[4] ?? 'C:/WorkingDev/Valhalla-master');
const runtimeRelative = relative(resolve('.runtime'), target);
if (!runtimeRelative || runtimeRelative.startsWith('..') || isAbsolute(runtimeRelative) || source === target)
  throw new Error('새 후보는 .runtime 하위의 별도 디렉터리여야 한다.');
try { await access(target); throw new Error('기존 후보를 덮어쓰지 않는다. 새 출력 경로를 지정한다.'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const read = async path => JSON.parse(await readFile(resolve(source, path), 'utf8'));
const manifest = await read('manifest.json');
for (const pack of manifest.packs)
  if (hash(await readFile(resolve(source, pack.path))) !== pack.sha256) throw new Error(`입력 pack hash 불일치: ${pack.path}`);
const commandsBytes = await readFile(resolve(original, 'channel/commands.go'));
const constantsBytes = await readFile(resolve(original, 'constant/constants.go'));
const dropBytes = await readFile(resolve(original, 'drops.json'));
const playerBytes=await readFile(resolve(original,'channel/player.go'));
if(!/return\s+id\s*>=\s*910000000\s*&&\s*id\s*<=\s*910000022/.test(playerBytes.toString('utf8')))
  throw new Error('원본 FreeMarket map 범위가 바뀌었다.');
const commands = commandsBytes.toString('utf8'), constants = constantsBytes.toString('utf8');
const evidenceIds = ['local-gm-command-id', 'Q03-self-authored-geometry'];
const mapDefinitions = [
  [1010000, 'amherst'], [230000000, 'aqua'], [105090900, 'balrog'], [101000000, 'ellinia'],
  [211000000, 'elnath'], [180000000, 'gm'], [200000301, 'guild'], [220000000, 'ludi'],
  [221000000, 'omega'], [200000000, 'orbis'], [230040420, 'pianus'], [105040300, 'sleepy'],
  [60000, 'southperry'], [910000000, 'free-market']
];
const freeMarketRooms=Array.from({length:22},(_,index)=>[910000001+index,`free-market-room-${String(index+1).padStart(2,'0')}`]);
for (const [mapId] of mapDefinitions)
  if (!new RegExp(`\\b${mapId}\\b`).test(commands + constants)) throw new Error(`원본 GM/상수 map ID 근거 누락: ${mapId}`);
const mobs = [[5100001, 'testMob', false], [8130100, 'balrog', true], [8510000, 'pianus', true],
  [6130101, 'mushmom', true], [6300005, 'zmushmom', true]];
for (const [mobId] of mobs)
  if (!new RegExp(`\\b${mobId}\\b`).test(commands + constants)) throw new Error(`원본 GM mob ID 근거 누락: ${mobId}`);

const maps = await read('rules/maps.json'), eventMaps = await read('rules/event-maps.json');
const preview = await read('preview.json'), collision = await read('collision/world.json');
const visuals = await read('visuals/actors.json'), combat = await read('rules/combat.json');
const items = await read('rules/items.json'), drops = JSON.parse(dropBytes);
const knownItems = new Set(items.items.map(item => item.itemId));
const portal = (id, targetMapId, targetPortal, kind = 'normal', x = 0) => ({id, x, y:300, targetMapId, targetPortal, kind});
const market = portal('market00', 910000000, 'out00', 'script', -200);
const ensurePortal = (map, value) => {
  const existing = map.portals.findIndex(entry => entry.id === value.id);
  if (existing < 0) map.portals.push(structuredClone(value)); else map.portals[existing] = structuredClone(value);
};
for (const [mapId, alias] of [...mapDefinitions,...freeMarketRooms]) {
  let map = maps.maps.find(entry => entry.mapId === mapId);
  if (!map) {
    map = {mapId, name:`GM ${gmDisplayAlias(alias)} Q03 테스트 맵`, bounds:{x:-500,y:-300,width:1400,height:700},
      footholds:[{id:1,x1:-480,y1:300,x2:860,y2:300,previous:0,next:0,oneWay:true}],
      portals:[portal('spawn', mapId, 'spawn', 'spawn'), portal('return', 100000000, 'west', 'normal', -400)],
      ladders:[], spawns:[{id:'player-start',contentId:'character:test',x:0,y:300,footholdId:1}],
      rules:{swim:false,jumpAllowed:true,fieldLimitRaw:null,reconstructionStatus:'provisional'},
      reconstructionStatus:'provisional', evidenceIds};
    maps.maps.push(map);
  }
  if (mapId >= 910000000 && mapId <= 910000022) {
    // 목적지는 S2 서버의 권위 previousMap으로 정한다. 이 고정값은 테스트용 fallback이다.
    ensurePortal(map, portal('out00', 100000000, 'market00', 'script'));
  } else ensurePortal(map, market);
  if(mapId===910000000)for(let room=1;room<=22;room++)
    ensurePortal(map,portal(`room${String(room).padStart(2,'0')}`,910000000+room,'spawn','normal',-150+room*35));
  if (mapId === 230040420) ensurePortal(map, portal('out00', mapId, 'out00', 'spawn'));
  const existing = eventMaps.maps.findIndex(entry => entry.mapId === mapId);
  if (existing < 0) eventMaps.maps.push(structuredClone(map));
  else eventMaps.maps[existing] = structuredClone(map);
}
for (const mapId of [220080001, 280030000]) {
  const map = maps.maps.find(entry => entry.mapId === mapId);
  if (!map) throw new Error(`기존 보스 map 정의 누락: ${mapId}`);
  ensurePortal(map, portal('st00', mapId, 'st00', 'spawn'));
  const eventMap = eventMaps.maps.find(entry => entry.mapId === mapId);
  if (eventMap) ensurePortal(eventMap, portal('st00', mapId, 'st00', 'spawn'));
}
// 기존 일반 맵에서도 FM 복귀의 market00 목적지가 존재하도록 한다.
for (const mapId of [100000000,100000001,103000000,104000000,102000000,105070001]) {
  const map = maps.maps.find(entry => entry.mapId === mapId);
  if (map) ensurePortal(map, market);
}
for (const [mapId,id,destination,targetPortal] of [[220080000,'in00',220080001,'st00'],
  [230000000,'boss00',230040420,'out00'],[211042300,'ps00',280030000,'st00']]) {
  const map=maps.maps.find(map=>map.mapId===mapId);
  if(!map)throw new Error(`Q03 script 입구 map 정의 누락: ${mapId}`);
  ensurePortal(map,portal(id,destination,targetPortal,'script',200));
  const eventMap=eventMaps.maps.find(map=>map.mapId===mapId);
  if(eventMap)ensurePortal(eventMap,portal(id,destination,targetPortal,'script',200));
}

const actorTemplate = visuals.actors.find(actor => actor.contentId === 'mob:8150000');
if (!actorTemplate) throw new Error('보스 임시 actor 형상 정의가 없다.');
for (const [mobId, name, isBoss] of mobs) {
  if (!combat.mobs.some(mob => mob.mobId === mobId)) combat.mobs.push({mobId, name:`GM ${gmDisplayAlias(name)}`, level:50,
    maxHp:isBoss ? 1800 : 80, maxMp:100, exp:isBoss ? 200 : 5, physicalAttack:30,
    physicalDefense:5, magicDefense:5, avoidability:0, isBoss, status:'provisional',
    evidenceIds:[`local-gm-mob:${mobId}`,'Q03-self-authored-mob-numerics'],
    provisional:{walkPixelsPerSecond:20,contactCooldownMilliseconds:1000,respawnMilliseconds:600000},
    missing:['원본 NX 수치/이미지/소리'], note:'ID는 원본 명령 근거다. 수치와 형상은 Q03 자체 제작이며 v28 복원으로 표시하지 않는다.'});
  if (!combat.drops.mobs.some(mob => mob.mobId === mobId)) combat.drops.mobs.push({mobId,
    entries:(drops[String(mobId)] ?? []).filter(drop => drop.isMesos || knownItems.has(drop.itemId)),
    status:'verified',source:`drops.json:${mobId}`,selectionStatus:'현재 정의된 아이템과 메소만 사용한다. 원본 전체 드롭 복원은 아니다.'});
  const actor = {...structuredClone(actorTemplate),contentId:`mob:${mobId}`,name:`GM ${gmDisplayAlias(name)}`,
    evidenceIds:[`local-gm-mob:${mobId}`,'Q03-self-authored-temporary-actor']};
  for (const actors of [visuals.actors,eventMaps.actors])
    if (!actors.some(entry => entry.contentId === actor.contentId)) actors.push(structuredClone(actor));
}
collision.maps = maps.maps.map(({mapId,bounds,footholds,ladders}) => ({mapId,bounds,footholds,ladders}));
collision.actors = visuals.actors.map(({contentId,collisionBounds,hitbox}) => ({contentId,collisionBounds,hitbox}));
preview.maps = structuredClone(maps.maps); preview.actors = structuredClone(visuals.actors);
const gmEvidence = {schemaVersion:1,status:'mixed',mapIds:[...mapDefinitions,...freeMarketRooms].map(([id]) => id),mobIds:mobs.map(([id]) => id),
  freeMarketRooms:{count:22,idRange:[910000001,910000022],idSource:'원본 IsFreeMarketMap의 inclusive 910000000..910000022 범위다.',
    geometryStatus:'Q03-self-authored-provisional',missing:['원본 NX room 이름·지형·포탈 좌표'],exit:'각 out00 script는 권위 previous non-FM map/market00으로 복귀한다.'},
  sourceFiles:[['channel/commands.go',commandsBytes],['constant/constants.go',constantsBytes],['channel/player.go',playerBytes],['drops.json',dropBytes]]
    .map(([path,bytes]) => ({path,sha256:hash(bytes)})),
  geometryStatus:'Q03-self-authored-provisional',numericStatus:'Q03-self-authored-provisional',
  missing:['원본 NX 맵·몹 수치·이미지·소리','FM previousMap 동적 목적지는 S2 서버 계약으로 검증한다.']};
await mkdir(dirname(target), {recursive:true});
await cp(source, target, {recursive:true,force:false,errorOnExist:true});
for (const [path, value] of [['rules/maps.json',maps],['rules/event-maps.json',eventMaps],['rules/combat.json',combat],
  ['collision/world.json',collision],['visuals/actors.json',visuals],['evidence/gm-candidate.json',gmEvidence]]) {
  await mkdir(dirname(resolve(target,path)),{recursive:true}); await writeFile(resolve(target,path),json(value));
  if (!manifest.packs.some(pack => pack.path === path)) manifest.packs.push({path,sha256:''});
}
for (const pack of manifest.packs.filter(pack => pack.path !== 'preview.json')) pack.sha256 = hash(await readFile(resolve(target,pack.path)));
manifest.contentHash = hash(json(manifest.packs.filter(pack => pack.path !== 'preview.json')));
preview.contentHash = manifest.contentHash;
await writeFile(resolve(target,'preview.json'),json(preview));
manifest.packs.find(pack => pack.path === 'preview.json').sha256 = hash(json(preview));
await writeFile(resolve(target,'manifest.json'),json(manifest));
console.log(JSON.stringify({status:'PASS',target,contentHash:manifest.contentHash,maps:maps.maps.length,
  actors:visuals.actors.length,mobDefinitions:combat.mobs.length,geometryStatus:gmEvidence.geometryStatus}));
