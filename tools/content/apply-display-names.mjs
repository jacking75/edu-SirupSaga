// 운영 content의 표시 필드(맵·actor·몹·아이템 이름, NPC 대화, 리액터 안내)에 표시 이름 표(display-names.mjs)를 적용한 후보를 만든다(CL32).
// NPC 대화·리액터 안내는 이름을 바꾼 뒤 자체 한국어 문장 표(npc-dialogue-ko.mjs, CL38)에 있으면 그 문장으로 바꾼다.
//
//   node tools/content/apply-display-names.mjs [--content content] [--out .runtime/display-names-candidate/<name>]
//   node tools/content/verify-content.mjs <후보>
//   node tools/content/apply-map-design.mjs --promote <후보>     (승격은 pack SHA만 비교하므로 같은 도구를 쓴다)
//
// 내부 식별자·evidence는 건드리지 않는다. 두 번 적용해도 결과가 같다.
import { openContent, writeCandidate } from './content-candidate.mjs';
import { eventMapName, gmDisplayAlias, ITEM_NAMES, localizeText } from './display-names.mjs';
import { loadDialogueTable } from './npc-dialogue-ko.mjs';

const content = await openContent(process.argv.slice(2), '.runtime/display-names-candidate');
const [maps, eventMaps, actors, combat, items, npcs, events, preview] = await Promise.all(['rules/maps.json', 'rules/event-maps.json',
  'visuals/actors.json', 'rules/combat.json', 'rules/items.json', 'rules/npcs.json', 'rules/events.json', 'preview.json'].map(content.readJson));

const dialogue = await loadDialogueTable();
let changed = 0;
const set = (target, key, value) => { if (target[key] !== value) { target[key] = value; ++changed; } };
const eventOf = new Map(events.events.flatMap(event => event.maps.map(mapId => [mapId, event])));
const mapName = map => {
  const event = eventOf.get(map.mapId);
  if (event) return eventMapName(event, map.mapId);
  const gm = /^GM (\S+) Q03 테스트 맵$/.exec(map.name);
  return gm ? `GM ${gmDisplayAlias(gm[1])} Q03 테스트 맵` : localizeText(map.name);
};
const actorName = name => { const gm = /^GM (\S+)$/.exec(name); return gm ? `GM ${gmDisplayAlias(gm[1])}` : localizeText(name); };
// NPC 규칙은 표시 문자열 키(text·label·title·message)만 바꾼다. portalName·script·sourcePath 같은 식별자는 그대로 둔다.
const DISPLAY_KEYS = new Set(['text', 'label', 'title', 'message']);
const localizeDisplay = node => {
  if (Array.isArray(node)) { node.forEach(localizeDisplay); return; }
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node))
    if (typeof value === 'string') { if (DISPLAY_KEYS.has(key)) { const named = localizeText(value); set(node, key, dialogue.get(named) ?? named); } }
    else localizeDisplay(value);
};

for (const map of [...maps.maps, ...eventMaps.maps]) set(map, 'name', mapName(map));
for (const actor of [...actors.actors, ...eventMaps.actors]) set(actor, 'name', actorName(actor.name));
for (const mob of combat.mobs) set(mob, 'name', actorName(mob.name));
for (const item of items.items) set(item, 'name', ITEM_NAMES[item.itemId] ?? localizeText(item.name));
localizeDisplay(npcs.scripts);
for (const action of events.reactorActions) localizeDisplay(action.actions);

preview.maps = maps.maps; preview.actors = actors.actors;
const result = await writeCandidate(content, { 'rules/maps.json': maps, 'rules/event-maps.json': eventMaps, 'visuals/actors.json': actors,
  'rules/combat.json': combat, 'rules/items.json': items, 'rules/npcs.json': npcs, 'rules/events.json': events }, preview);
console.log(JSON.stringify({ status: 'DISPLAY_NAMES_CANDIDATE', ...result, changed }));
