// 맵 설계 파일(assets-src/maps/designs/<mapId>.json)을 content 후보에 반영하고, 검사 후 운영 content로 편입한다.
//
//   node tools/content/apply-map-design.mjs <design.json...> [--content content] [--out .runtime/map-design-candidate/<name>]
//   node tools/content/apply-map-design.mjs --promote <candidateDir> [--content content]
//
// 운영 content는 여러 후보 도구가 누적한 결과이므로 build-preview.mjs로 다시 만들지 않는다(126맵만 재생성된다).
// 대신 build-integrated-candidate.mjs와 같이 기존 pack을 보존한 채 바뀐 JSON만 다시 쓰고 pack SHA·contentHash·preview를 갱신한다.
// 후보를 만든 뒤 verify-content와 EventTool --reach를 후보 경로에 실행하고, 통과하면 --promote로 운영 content에 복사한다.
import { readFile, writeFile, cp, mkdir, access } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';

const encode = value => JSON.stringify(value, null, 2) + '\n';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = message => { throw new Error(message); };
const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); if (index < 0) return undefined; const value = args[index + 1]; args.splice(index, 2); return value; };
const contentRoot = resolve(option('--content') ?? 'content');
const promote = option('--promote');
const outOption = option('--out');
const exists = async path => { try { await access(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } };
const readJson = async (root, path) => JSON.parse(await readFile(resolve(root, path), 'utf8'));

async function verifyPacks(root) {
  const manifest = await readJson(root, 'manifest.json');
  for (const pack of manifest.packs) if (sha(await readFile(resolve(root, pack.path))) !== pack.sha256) fail(`pack SHA 불일치: ${root} ${pack.path}`);
  if (sha(encode(manifest.packs.filter(pack => pack.path !== 'preview.json'))) !== manifest.contentHash) fail(`contentHash 불일치: ${root}`);
  return manifest;
}

if (promote) {
  const candidate = resolve(promote);
  const manifest = await verifyPacks(candidate);
  const current = await verifyPacks(contentRoot);
  const changed = manifest.packs.filter(pack => current.packs.find(value => value.path === pack.path)?.sha256 !== pack.sha256).map(pack => pack.path);
  for (const path of [...changed, 'manifest.json']) await cp(resolve(candidate, path), resolve(contentRoot, path));
  await verifyPacks(contentRoot);
  console.log(JSON.stringify({ status: 'PROMOTED', from: candidate, contentHash: manifest.contentHash, changed }));
  process.exit(0);
}

if (args.length === 0) fail('사용법: apply-map-design.mjs <design.json...> [--out <.runtime 후보>] 또는 --promote <후보>');
const designs = [];
for (const path of args) {
  const design = JSON.parse(await readFile(resolve(path), 'utf8'));
  if (design.schema !== 'sirupsaga.map-design/1') fail(`설계 schema가 다르다: ${path}`);
  if (!Number.isInteger(design.mapId)) fail(`mapId가 없다: ${path}`);
  if (!['replace-geometry', 'new'].includes(design.mode)) fail(`mode는 replace-geometry 또는 new다: ${path}`);
  designs.push({ path, design });
}
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
const output = resolve(outOption ?? `.runtime/map-design-candidate/${stamp}`);
const child = relative(resolve('.runtime'), output);
if (!child || child.startsWith('..') || isAbsolute(child)) fail('출력은 .runtime 아래 새 후보 경로여야 한다.');
if (await exists(output)) fail('기존 후보를 덮어쓰지 않는다.');

const manifest = await verifyPacks(contentRoot);
const maps = await readJson(contentRoot, 'rules/maps.json');
const eventMaps = await readJson(contentRoot, 'rules/event-maps.json');
const collision = await readJson(contentRoot, 'collision/world.json');
const preview = await readJson(contentRoot, 'preview.json');
const actorIds = new Set(preview.actors.map(actor => actor.contentId));

const intRange = (value, name) => { if (!Number.isInteger(value) || Math.abs(value) > 32768) fail(`${name}는 ±32768 정수여야 한다`); };
function validateGeometry(map, label) {
  const ids = new Set();
  for (const foothold of map.footholds) {
    for (const key of ['id', 'x1', 'y1', 'x2', 'y2', 'previous', 'next']) intRange(foothold[key], `${label} foothold.${key}`);
    if (foothold.id <= 0 || ids.has(foothold.id)) fail(`${label}: 발판 id ${foothold.id}가 0 이하이거나 중복이다`);
    if (foothold.x1 >= foothold.x2) fail(`${label}: 발판 ${foothold.id}의 x1 < x2가 아니다`);
    if (typeof foothold.oneWay !== 'boolean') fail(`${label}: 발판 ${foothold.id} oneWay`);
    ids.add(foothold.id);
  }
  for (const foothold of map.footholds) for (const link of [foothold.previous, foothold.next])
    if (link !== 0 && !ids.has(link)) fail(`${label}: 발판 ${foothold.id}의 연결 ${link}가 없다`);
  const ladderIds = new Set();
  for (const ladder of map.ladders) {
    if (!ladder.id || ladderIds.has(ladder.id) || !['ladder', 'rope'].includes(ladder.kind) || ladder.y1 >= ladder.y2) fail(`${label}: 사다리 ${ladder.id}`);
    ladderIds.add(ladder.id);
  }
  const portalIds = new Set();
  for (const portal of map.portals) { if (!portal.id || portalIds.has(portal.id)) fail(`${label}: 포탈 id ${portal.id}`); portalIds.add(portal.id); }
  const spawnIds = new Set();
  for (const spawn of map.spawns) {
    if (!spawn.id || spawnIds.has(spawn.id)) fail(`${label}: spawn id ${spawn.id}`);
    spawnIds.add(spawn.id);
    if (!ids.has(spawn.footholdId)) fail(`${label}: spawn ${spawn.id}의 발판 ${spawn.footholdId}가 없다`);
    if (!spawn.contentId.startsWith('character:') && !actorIds.has(spawn.contentId)) fail(`${label}: spawn ${spawn.id}의 actor ${spawn.contentId}가 content에 없다`);
  }
  const b = map.bounds;
  if (b.width <= 22 || b.height <= 46) fail(`${label}: bounds가 너무 작다`);
}

const applied = [];
for (const { path, design } of designs) {
  const index = maps.maps.findIndex(map => map.mapId === design.mapId);
  let next;
  if (design.mode === 'new') {
    if (index >= 0) fail(`${design.mapId}는 이미 있다. replace-geometry를 쓴다`);
    for (const key of ['name', 'bounds', 'footholds', 'ladders', 'portals', 'spawns']) if (design[key] === undefined) fail(`새 맵 ${design.mapId}에 ${key}가 없다`);
    next = { mapId: design.mapId, name: design.name, bounds: design.bounds, footholds: design.footholds, portals: design.portals, ladders: design.ladders, spawns: design.spawns,
      rules: design.rules ?? { swim: false, jumpAllowed: true, fieldLimitRaw: null, reconstructionStatus: 'provisional' },
      reconstructionStatus: 'provisional', evidenceIds: design.evidenceIds ?? [`map-design:${design.mapId}`] };
    maps.maps.push(next);
  } else {
    if (index < 0) fail(`${design.mapId}가 content에 없다`);
    const old = maps.maps[index];
    next = { ...old, bounds: design.bounds ?? old.bounds, footholds: design.footholds ?? old.footholds, ladders: design.ladders ?? old.ladders,
      portals: design.portals ?? old.portals, spawns: design.spawns ?? old.spawns, name: design.name ?? old.name,
      evidenceIds: [...new Set([...(old.evidenceIds ?? []), `map-design:${design.mapId}`])] };
    maps.maps[index] = next;
    const eventIndex = eventMaps.maps.findIndex(map => map.mapId === design.mapId);
    if (eventIndex >= 0) eventMaps.maps[eventIndex] = { ...eventMaps.maps[eventIndex], bounds: next.bounds, footholds: next.footholds, ladders: next.ladders,
      portals: design.portals ?? eventMaps.maps[eventIndex].portals, spawns: design.spawns ?? eventMaps.maps[eventIndex].spawns,
      evidenceIds: [...new Set([...(eventMaps.maps[eventIndex].evidenceIds ?? []), `map-design:${design.mapId}`])] };
  }
  validateGeometry(next, `${design.mapId}`);
  for (const link of design.links ?? []) {
    const target = maps.maps.find(map => map.mapId === link.mapId) ?? fail(`링크 대상 맵 ${link.mapId}가 없다`);
    target.portals = [...target.portals.filter(portal => portal.id !== link.portal.id), link.portal];
    const eventTarget = eventMaps.maps.find(map => map.mapId === link.mapId);
    if (eventTarget) eventTarget.portals = [...eventTarget.portals.filter(portal => portal.id !== link.portal.id), link.portal];
  }
  applied.push({ mapId: design.mapId, mode: design.mode, design: relative(process.cwd(), resolve(path)).replaceAll('\\', '/'),
    footholds: next.footholds.length, ladders: next.ladders.length, portals: next.portals.length, spawns: next.spawns.length, links: (design.links ?? []).map(link => `${link.mapId}/${link.portal.id}`) });
}
for (const map of maps.maps) for (const portal of map.portals)
  if (!maps.maps.some(target => target.mapId === portal.targetMapId && target.portals.some(value => value.id === portal.targetPortal)))
    fail(`포탈 참조 누락: ${map.mapId}/${portal.id} → ${portal.targetMapId}/${portal.targetPortal}`);
collision.maps = maps.maps.map(({ mapId, bounds, footholds, ladders }) => ({ mapId, bounds, footholds, ladders }));

await mkdir(resolve(output, '..'), { recursive: true });
await cp(contentRoot, output, { recursive: true, force: false, errorOnExist: true });
for (const [path, value] of [['rules/maps.json', maps], ['rules/event-maps.json', eventMaps], ['collision/world.json', collision]])
  await writeFile(resolve(output, path), encode(value));
for (const pack of manifest.packs.filter(pack => pack.path !== 'preview.json')) pack.sha256 = sha(await readFile(resolve(output, pack.path)));
manifest.contentHash = sha(encode(manifest.packs.filter(pack => pack.path !== 'preview.json')));
preview.contentHash = manifest.contentHash; preview.maps = maps.maps;
await writeFile(resolve(output, 'preview.json'), encode(preview));
manifest.packs.find(pack => pack.path === 'preview.json').sha256 = sha(encode(preview));
await writeFile(resolve(output, 'manifest.json'), encode(manifest));
console.log(JSON.stringify({ status: 'MAP_DESIGN_CANDIDATE', output: relative(process.cwd(), output).replaceAll('\\', '/'), contentHash: manifest.contentHash, maps: maps.maps.length, applied }));
