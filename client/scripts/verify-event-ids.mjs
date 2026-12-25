// 이벤트 ID 일치 검사(CL21, 빌드 단계). 정식 클라이언트가 쓰는 이벤트 상수(client/src/game/state/event/eventConstants.json)가
// rule pack(content/rules/events.json)과 서버 C# 상수와 같은지 확인한다. 다르면 이벤트 NPC를 눌러도 서버가 다른 NPC·맵으로 판정해
// 모든 이벤트 요청이 거절되므로 빌드를 실패시킨다.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const constants = JSON.parse(read("client/src/game/state/event/eventConstants.json"));
const rules = JSON.parse(read("content/rules/events.json"));
const frameEvent = read("src/Server/SirupSaga.GameNode/FrameEvent.cs");
const worldNpc = read("src/Shared/SirupSaga.Content/WorldNpcRules.cs");
const balrog = read("src/Shared/SirupSaga.Content/BalrogEventRules.cs");
const ludiBox = read("src/Shared/SirupSaga.Content/LudiBoxRules.cs");
const personalReward = read("src/Server/SirupSaga.Persistence/EventPersonalRewardRepository.cs");
const ludiPrize = read("src/Server/SirupSaga.Persistence/LudiPrizeRepository.cs");

const failures = [];
const same = (label, actual, expected) => { if (actual !== expected) failures.push(`${label}: 클라이언트 ${actual}, 기준 ${expected}`); };
const event = kind => rules.events.find(value => value.kind === kind) ?? failures.push(`rule pack에 ${kind} 이벤트가 없다`);
const csInt = (text, pattern, label) => {
  const match = text.match(pattern);
  if (!match) { failures.push(`${label}: 서버 상수를 찾지 못했다`); return undefined; }
  return Number(match[1]);
};

const kerning = event("Alley"), ludi = event("ToyCastle"), zakum = event("AbandonedMine");
// rule pack에도 있는 값
same("넬라 퇴장 맵 = 커닝 퇴장 맵", constants.worldNpc.NellaTown.mapId, kerning?.exitMapId);
same("루디 보너스 맵", constants.ludibriumBonusMapId, ludi?.bonusMapId);
same("루디 보너스 출구 맵", constants.worldNpc.LudiBonusExit.mapId, ludi?.bonusExitMapId);
same("루디 완료 보상 맵", constants.worldNpc.LudiPrize.mapId, ludi?.bonusExitMapId);
same("자쿰 점프 입장 NPC = 폐광 입장 NPC", constants.worldNpc.JumpEnter.npcId, zakum?.entryNpcId);
same("자쿰 점프 입장 맵 = 폐광 입장 맵", constants.worldNpc.JumpEnter.mapId, zakum?.entryMapId);
same("루디 입장 NPC = 루디 NPC 범위 시작", constants.ludibriumNpcRange[0], ludi?.entryNpcId);
if (!ludi?.primaryMaps?.includes(constants.ludibriumBox.mapId)) failures.push(`루디 번호상자 맵 ${constants.ludibriumBox.mapId}이 단계 맵 목록에 없다`);
if (!ludi?.primaryMaps?.includes(constants.stageNpcs.ToyCastleMapBase + 100)) failures.push("루디 단계 NPC 기준 맵이 단계 맵과 맞지 않다");

for (const [label, map, list] of [["커닝 쿠폰 교환 맵", constants.personalRewardMaps.kerningCoupon, kerning?.maps], ["커닝 최종 보상 맵", constants.personalRewardMaps.kerningPrize, kerning?.maps], ["폐광 교환 맵", constants.personalRewardMaps.zakumExchange, zakum?.maps]])
  if (!list?.includes(map)) failures.push(`${label} ${map}이 rule pack 이벤트 맵 목록에 없다`);

// 서버 C# 상수
same("커닝 쿠폰 교환 맵(서버)", constants.personalRewardMaps.kerningCoupon, csInt(personalReward, /Alley&&actor\.Location\.MapId==(\d+)&&character!=/, "EventPersonalRewardRepository 쿠폰 맵"));
same("커닝 최종 보상 맵(서버)", constants.personalRewardMaps.kerningPrize, csInt(personalReward, /Alley&&actor\.Location\.MapId==(\d+)&&before\.State\.ClearedMaps/, "EventPersonalRewardRepository 최종 보상 맵"));
same("폐광 교환 맵(서버)", constants.personalRewardMaps.zakumExchange, csInt(personalReward, /AbandonedMine&&actor\.Location\.MapId==(\d+)/, "EventPersonalRewardRepository 폐광 교환 맵"));
same("발록 입장 NPC", constants.balrog.entryNpcId, csInt(balrog, /EntryNpc=(\d+)/, "BalrogEventRules.EntryNpc"));
same("발록 입장 맵", constants.balrog.entryMapId, csInt(balrog, /EntryMap=(\d+)/, "BalrogEventRules.EntryMap"));
same("발록 전투 맵", constants.balrog.battleMapId, csInt(balrog, /BattleMap=(\d+)/, "BalrogEventRules.BattleMap"));
same("루디 번호상자 맵", constants.ludibriumBox.mapId, csInt(ludiBox, /MapId=(\d+)/, "LudiBoxRules.MapId"));
same("커닝 단계 NPC", constants.stageNpcs.Alley, csInt(frameEvent, /PartyEventKind\.Alley=>(\d+),PartyEventKind\.AbandonedMine/, "FrameEvent 단계 NPC(커닝)"));
same("폐광 단계 NPC", constants.stageNpcs.AbandonedMine, csInt(frameEvent, /PartyEventKind\.AbandonedMine=>(\d+),PartyEventKind\.ToyCastle/, "FrameEvent 단계 NPC(폐광)"));
same("루디 단계 NPC 시작", constants.stageNpcs.ToyCastleFirst, csInt(frameEvent, /PartyEventKind\.ToyCastle=>(\d+)\+\(map-/, "FrameEvent 단계 NPC(루디)"));
same("루디 단계 NPC 기준 맵", constants.stageNpcs.ToyCastleMapBase, csInt(frameEvent, /PartyEventKind\.ToyCastle=>\d+\+\(map-(\d+)\)/, "FrameEvent 단계 NPC 기준 맵"));
for (const kind of ["Alley", "ToyCastle", "AbandonedMine"]) {
  same(`${kind} 입장 NPC(서버)`, event(kind)?.entryNpcId, csInt(frameEvent, new RegExp(`EventEntryNpc\\(PartyEventKind kind\\)=>kind switch\\{.*?PartyEventKind\\.${kind}=>(\\d+)`), `FrameEvent 입장 NPC(${kind})`));
  same(`${kind} 입장 맵(서버)`, event(kind)?.entryMapId, csInt(frameEvent, new RegExp(`EventEntryNpcMap\\(PartyEventKind kind\\)=>kind switch\\{.*?PartyEventKind\\.${kind}=>(\\d+)`), `FrameEvent 입장 맵(${kind})`));
}
for (const [action, value] of Object.entries(constants.worldNpc)) {
  // 루디 완료 보상은 WorldNpcRules가 아니라 LudiPrizeRepository가 NPC·맵을 확인한다.
  const match = action === "LudiPrize" ? ludiPrize.match(/command\.NpcId==(\d+)&&command\.Actor\.Location\.MapId==(\d+)/) : worldNpc.match(new RegExp(`case WorldNpcAction\\.${action} when npcId==(\\d+) && mapId==(\\d+)`));
  if (!match) { failures.push(`WorldNpcRules에 ${action} 분기가 없다`); continue; }
  same(`${action} NPC`, value.npcId, Number(match[1]));
  same(`${action} 맵`, value.mapId, Number(match[2]));
}
const npcSet = frameEvent.match(/EventNpc\(int npc\)=>npc is ([^;]+);/)?.[1] ?? "";
for (const npc of [...constants.otherEventNpcs, constants.stageNpcs.Alley, constants.stageNpcs.AbandonedMine])
  if (!npcSet.includes(String(npc))) failures.push(`서버 이벤트 NPC 목록에 ${npc}가 없다`);
if (!npcSet.includes(`>=${constants.ludibriumNpcRange[0]} and <=${constants.ludibriumNpcRange[1]}`)) failures.push("서버 루디 NPC 범위가 다르다");

if (failures.length) {
  console.error("이벤트 ID 불일치:\n- " + failures.join("\n- "));
  process.exit(1);
}
console.log("이벤트 ID 일치");
