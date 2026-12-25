import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const source = resolve(process.argv[2] ?? 'C:/WorkingDev/Valhalla-master');
const output = resolve(process.argv[3] ?? 'content/rules/events.json');
const hash = value => createHash('sha256').update(value).digest('hex');
const texts = new Map(), sourceFiles = [];
const paths = ['scripts/event/kerning_pq.js', 'scripts/event/ludibrium_pq.js', 'scripts/event/zakum_pq.js',
  'scripts/npc/9020000.js', 'scripts/npc/9020001.js', 'scripts/npc/2040034.js',
  ...Array.from({ length: 10 }, (_, index) => `scripts/npc/${2040036 + index}.js`),
  'scripts/npc/2030008.js', 'scripts/npc/2032002.js', 'scripts/npc/2032003.js', 'scripts/npc/2041024.js',
  ...[1032007,1032008,2012000,2012001,2012013,2040000,2041000].map(id=>`scripts/npc/${id}.js`),
  'channel/event.go', 'channel/boats.go',
  'channel/boss.go', 'channel/pools.go', 'channel/script.go', 'constant/constants.go', 'reactors.json', 'reactor_drops.json'];
for (const path of paths) {
  const bytes = await readFile(resolve(source, path));
  texts.set(path, bytes.toString('utf8')); sourceFiles.push({ path, sha256: hash(bytes) });
}
function array(script, name) {
  const match = texts.get(script).match(new RegExp(`var\\s+${name}\\s*=\\s*(\\[[\\d\\s,]+\\])`));
  if (!match) throw new Error(`원본 event 배열이 없다: ${script}/${name}`);
  const values = JSON.parse(match[1]);
  if (values.some(value => !Number.isSafeInteger(value) || value <= 0) || new Set(values).size !== values.length) throw new Error('event ID가 잘못되었다.');
  return values;
}
const events = [
  { kind: 'Alley', script: 'kerning_pq', entryNpcId: 9020000, entryMapId: 103000000, exitMapId: 103000890,
    minimumMembers: 4, exactMembers: 4, minimumLevel: 21, maximumLevel: 30, durationMilliseconds: 1_800_000, cleanupItems: [4001007, 4001008] },
  { kind: 'ToyCastle', script: 'ludibrium_pq', entryNpcId: 2040034, entryMapId: 922010000, exitMapId: 922010000,
    minimumMembers: 3, exactMembers: 0, minimumLevel: 35, maximumLevel: 50, durationMilliseconds: 3_600_000, cleanupItems: [4001022, 4001023],
    bonusMapId: 922011000, bonusExitMapId: 922011100, bonusDurationMilliseconds: 60_000 },
  { kind: 'AbandonedMine', script: 'zakum_pq', entryNpcId: 2030008, entryMapId: 211042300, exitMapId: 211042300,
    minimumMembers: 1, exactMembers: 0, minimumLevel: 50, maximumLevel: 200, levelCheckedOnLeaderOnly: true,
    durationMilliseconds: 1_800_000, cleanupItems: [4001016, 4001015] }
].map(event => ({ ...event, maps: array(`scripts/event/${event.script}.js`, 'maps'),
  primaryMaps: event.kind === 'ToyCastle' ? array(`scripts/event/${event.script}.js`, 'primaryMaps') : [],
  ruleStatus: 'verified-local-source', placementStatus: 'Q03-self-authored-provisional' }));
const constants = new Map([...texts.get('constant/constants.go').matchAll(/\b(M(?:ap|ob)\w+)\s+int32\s*=\s*(\d+)/g)].map(match => [match[1], Number(match[2])]));
const value = name => { const result = constants.get(name); if (!result) throw new Error(`원본 상수가 없다: ${name}`); return result; };
const boatRoutes = [
  ['DeepForestCloudGarden', 'MapStationEllinia', 'MapBoatElliniaDeparture', 'MapBoatElliniaFlight', 'MapBoatElliniaFlightCabin', 'MapStationOrbis'],
  ['CloudGardenDeepForest', 'MapStationOrbisEllinaPlatform', 'MapBoatOrbisElliniaDeparture', 'MapBoatOrbisElliniaFlight', 'MapBoatOrbisElliniaFlightCabin', 'MapStationEllinia'],
  ['CloudGardenToyCastle', 'MapStationOrbisLudiPlatform', 'MapBoatOrbisLudiDeparture', 'MapBoatOrbisLudiFlight', null, 'MapStationLudi'],
  ['ToyCastleCloudGarden', 'MapStationLudiOrbisPlatform', 'MapBoatLudiDeparture', 'MapBoatLudiFlight', null, 'MapStationOrbis']
].map(([id, station, departure, flight, cabin, arrival]) => ({ id, stationMapId: value(station), departureMapId: value(departure),
  flightMapId: value(flight), cabinMapId: cabin ? value(cabin) : 0, arrivalMapId: value(arrival) }));
for(const [index,ticketId,boardingNpcId,ticketNpcId,ticketMapId] of [
  [0,4031045,1032008,1032007,value('MapStationEllinia')],
  [1,4031047,2012001,2012000,value('MapStationOrbis')],
  [2,4031074,2012013,2012000,value('MapStationOrbis')],
  [3,4031045,2041000,2040000,value('MapStationLudi')]]){
  const boarding=texts.get(`scripts/npc/${boardingNpcId}.js`),sale=texts.get(`scripts/npc/${ticketNpcId}.js`);
  if(!boarding.includes(String(ticketId))||!sale.includes(String(ticketId))||!sale.includes('5000'))throw new Error('원본 배 티켓 계약이 바뀌었다.');
  Object.assign(boatRoutes[index],{ticketId,boardingNpcId,ticketNpcId,ticketMapId,ticketPrice:5000,npcPlacementStatus:'Q03-self-authored-missing-NX'});
}
const rawReactors = JSON.parse(texts.get('reactors.json'));
const reactorActions = Object.entries(rawReactors).map(([name, actions]) => ({ name, actions: Object.entries(actions)
  .filter(([key]) => /^\d+$/.test(key)).sort((left, right) => Number(left[0]) - Number(right[0])).map(([index, action]) => ({ index: Number(index), ...action })),
  stateTemplateStatus: 'missing-NX', mapPlacementStatus: 'Q03-self-authored-provisional' }));
const reactorDrops = Object.entries(JSON.parse(texts.get('reactor_drops.json'))).map(([id, entries]) => ({ templateId: Number(id),
  money: Object.values(entries).reduce((total, entry) => total + Number(entry.money ?? 0), 0),
  items: Object.values(entries).filter(entry => entry.item).map(entry => ({ itemId: Number(entry.item), quantity: 1 })) }));
const npcMapIds = [...texts].filter(([path]) => path.startsWith('scripts/npc/')).flatMap(([, text]) => [
  ...[...text.matchAll(/\bvar\s+(?:map\w*|finishMap\w*|returnMap|bonus)\s*=\s*(\d+)/g)].map(match => Number(match[1])),
  ...[...text.matchAll(/\bwarp\(\s*(\d+)\s*\)/g)].map(match => Number(match[1]))]);
const allMaps = [...new Set([...events.flatMap(event => [...event.maps, event.entryMapId, event.exitMapId]), ...npcMapIds,
  ...boatRoutes.flatMap(route => [route.stationMapId, route.departureMapId, route.flightMapId, route.cabinMapId, route.arrivalMapId]).filter(Boolean),
  value('MapBossPapulatus'), value('MapBossPapulatusReturn'), value('MapBossZakum')])].sort((left, right) => left - right);
const result = { schemaVersion: 1, sourceFiles, events, boat: { cycleMilliseconds: 900_000, boardingBeforeDepartureMilliseconds: 300_000,
  invasionDelayMilliseconds: 300_000, invasionProbability: 0.3, probabilityStatus: 'source-author-memory', routes: boatRoutes },
  reactorActions, reactorDrops, requiredMapIds: allMaps,
  reconstruction: { originalGeometryStatus: 'missing', originalNumericStatus: 'missing-NX', geometry: 'Q03-self-authored-provisional',
    visuals: 'temporary-until-P17', crashPolicy: 'durable-rewards-and-selected-channel-exit',
    runtimeImplemented: false, scope: '원본 계약 추출이며 실제 PQ·보스·reactor·배 운영 완료를 뜻하지 않는다.' } };
result.ruleVersion = hash(JSON.stringify(result));
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ events: events.length, maps: allMaps.length, reactorActions: reactorActions.length, reactorDrops: reactorDrops.length,
  ruleVersion: result.ruleVersion, runtimeImplemented: false }));
