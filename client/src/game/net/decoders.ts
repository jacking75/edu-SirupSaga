// 패킷별 null 제거·필수 값 검증이다. 기존 entry.ts 분기 안의 검사를 그대로 옮겼다.
// 결과 형태는 features/*의 projection 입력 형태와 같다.
import { PacketId } from "../../generated/protocol/PacketContract";
import { decodeSafe } from "../../protocolSafety";
import { HelloResult } from "../../generated/protocol/HelloResult";
import { AuthResult } from "../../generated/protocol/AuthResult";
import { LeaveResult } from "../../generated/protocol/LeaveResult";
import { ProtocolError } from "../../generated/protocol/ProtocolError";
import { TransferResult } from "../../generated/protocol/TransferResult";
import { MapEnter } from "../../generated/protocol/MapEnter";
import { SnapshotChunk } from "../../generated/protocol/SnapshotChunk";
import type { ActorView } from "../../generated/protocol/ActorView";
import { ActorSpawn } from "../../generated/protocol/ActorSpawn";
import { ActorDelta } from "../../generated/protocol/ActorDelta";
import { ActorDeltaBatch } from "../../generated/protocol/ActorDeltaBatch";
import { ActorDespawn } from "../../generated/protocol/ActorDespawn";
import { MoveAck } from "../../generated/protocol/MoveAck";
import { PortalResult } from "../../generated/protocol/PortalResult";
import { CombatFull } from "../../generated/protocol/CombatFull";
import { AttackResult } from "../../generated/protocol/AttackResult";
import { PickupResult } from "../../generated/protocol/PickupResult";
import { ReviveResult } from "../../generated/protocol/ReviveResult";
import { InventoryFull } from "../../generated/protocol/InventoryFull";
import { InventoryDelta } from "../../generated/protocol/InventoryDelta";
import { InventoryResult } from "../../generated/protocol/InventoryResult";
import type { InventoryItemView } from "../../generated/protocol/InventoryItemView";
import { NpcFull } from "../../generated/protocol/NpcFull";
import { NpcResult } from "../../generated/protocol/NpcResult";
import { StorageFull } from "../../generated/protocol/StorageFull";
import { QuestFull } from "../../generated/protocol/QuestFull";
import { AbilityFull } from "../../generated/protocol/AbilityFull";
import { AbilityResult } from "../../generated/protocol/AbilityResult";
import { AbilityEvent } from "../../generated/protocol/AbilityEvent";
import { ActorEffectBatch } from "../../generated/protocol/ActorEffectBatch";
import { DropEventBatch } from "../../generated/protocol/DropEventBatch";
import { CharacterInfoView } from "../../generated/protocol/CharacterInfoView";
import type { ActorProjection } from "../../features/world/projection";

const safe = <T>(id: PacketId, type: { deserialize(data: ArrayBuffer): T | null }) => (body: ArrayBuffer): T => decodeSafe(id, body, type);

export const decodeHelloResult = safe(PacketId.HelloResult, HelloResult);
export const decodeAuthResult = safe(PacketId.AuthResult, AuthResult);
export const decodeLeaveResult = safe(PacketId.LeaveResult, LeaveResult);
export const decodeProtocolError = safe(PacketId.ProtocolError, ProtocolError);
export const decodeTransferResult = safe(PacketId.TransferResult, TransferResult);
export const decodeActorDespawn = safe(PacketId.ActorDespawn, ActorDespawn);

export const itemProjection = (item: InventoryItemView | null) => {
  if (!item?.stats) throw new Error("item의 필수 stat 값이 없다.");
  return { ...item, stats: item.stats };
};

export const actorProjection = (value: ActorView | null): ActorProjection => {
  if (!value || typeof value.contentId !== "string" || typeof value.name !== "string" || typeof value.action !== "string" || !value.equipment || value.equipment.some(item => !item)) throw new Error("actor 필수 문자열·장비가 없다.");
  return { ...value, contentId: value.contentId, name: value.name, action: value.action, equipment: value.equipment.map(item => item!) };
};

export function decodeMapEnter(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.MapEnter, body, MapEnter);
  if (typeof result.contentHash !== "string") throw new Error("맵 content hash가 없다.");
  return { ...result, contentHash: result.contentHash };
}

export function decodeSnapshotChunk(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.SnapshotChunk, body, SnapshotChunk);
  if (typeof result.contentHash !== "string" || !result.actors) throw new Error("snapshot 필수 필드가 없다.");
  return { ...result, contentHash: result.contentHash, actors: result.actors.map(actorProjection) };
}

export function decodeActorSpawn(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.ActorSpawn, body, ActorSpawn);
  return { key: result, actor: actorProjection(result.actor) };
}

const actorChange = (result: ActorDelta | null) => {
  if (!result || typeof result.action !== "string" || !result.equipment || result.equipment.some(item => !item)) throw new Error("actor 행동·장비 상태가 없다.");
  return { ...result, action: result.action, equipment: result.equipment.map(item => item!) };
};

export function decodeActorDelta(body: ArrayBuffer) {
  return actorChange(decodeSafe(PacketId.ActorDelta, body, ActorDelta));
}

export function decodeActorDeltaBatch(body: ArrayBuffer) {
  const batch = decodeSafe(PacketId.ActorDeltaBatch, body, ActorDeltaBatch);
  if (!batch.deltas || batch.deltas.length < 1 || batch.deltas.length > 16) throw new Error("actor 변화 묶음의 상한이 잘못됐다.");
  return batch.deltas.map(actorChange);
}

export function decodeMoveAck(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.MoveAck, body, MoveAck);
  if (!result.state || typeof result.state.action !== "string" || typeof result.physicsVersion !== "string" || typeof result.contentHash !== "string") throw new Error("이동 확인 full state가 없다.");
  return { ...result, state: { ...result.state, action: result.state.action }, physicsVersion: result.physicsVersion, contentHash: result.contentHash };
}

export const decodePortalResult = safe(PacketId.PortalResult, PortalResult);

export function decodeCombatFull(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.CombatFull, body, CombatFull);
  if (!result.stats || !result.drops || typeof result.reason !== "string" || typeof result.contentHash !== "string") throw new Error("전투 full state의 필수 값이 없다.");
  return { ...result, stats: result.stats, contentHash: result.contentHash, reason: result.reason, drops: result.drops.map(drop => { if (!drop) throw new Error("빈 드롭이다."); return drop; }) };
}

export function decodeAttackResult(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.AttackResult, body, AttackResult);
  if (typeof result.code !== "string") throw new Error("공격 결과 코드가 없다.");
  return { ...result, code: result.code };
}

export function decodePickupResult(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.PickupResult, body, PickupResult);
  if (typeof result.code !== "string" || typeof result.status !== "string") throw new Error("드롭 결과 코드·상태가 없다.");
  return { ...result, code: result.code, status: result.status };
}

export function decodeReviveResult(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.ReviveResult, body, ReviveResult);
  if (typeof result.code !== "string") throw new Error("복귀 결과 코드가 없다.");
  return { ...result, code: result.code };
}

export function decodeInventoryFull(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.InventoryFull, body, InventoryFull);
  if (!result.capacity || !result.stats || !result.items || typeof result.contentHash !== "string") throw new Error("인벤토리 full 필수 값이 없다.");
  return { raw: result, full: { ...result, contentHash: result.contentHash, capacity: result.capacity, stats: result.stats, items: result.items.map(itemProjection) } };
}

export function decodeInventoryDelta(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.InventoryDelta, body, InventoryDelta);
  if (!result.capacity || !result.stats || !result.upserts || !result.removes || result.removes.some(id => id === null) || typeof result.contentHash !== "string") throw new Error("인벤토리 delta 필수 값이 없다.");
  return { ...result, contentHash: result.contentHash, capacity: result.capacity, stats: result.stats, upserts: result.upserts.map(itemProjection), removes: result.removes.map(id => id!) };
}

export function decodeInventoryResult(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.InventoryResult, body, InventoryResult);
  if (typeof result.code !== "string" || typeof result.status !== "string" || typeof result.contentHash !== "string") throw new Error("인벤토리 결과의 필수 문자열이 없다.");
  return { ...result, code: result.code, status: result.status, contentHash: result.contentHash };
}

export function decodeNpcFull(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.NpcFull, body, NpcFull);
  if (!result.appearance || typeof result.contentHash !== "string") throw new Error("NPC full 필수 외형·콘텐츠가 없다.");
  const view = result.view;
  if (view && (typeof view.title !== "string" || !view.markup || !view.allowedActions || !view.choices || !view.shopEntries)) throw new Error("NPC 화면 필수 값이 없다.");
  return { ...result, contentHash: result.contentHash, appearance: result.appearance, view: view && {
    ...view, title: view.title!,
    markup: view.markup!.map(node => { if (!node || typeof node.kind !== "string" || typeof node.text !== "string") throw new Error("빈 NPC markup이다."); return { ...node, kind: node.kind, text: node.text }; }),
    allowedActions: view.allowedActions!,
    choices: view.choices!.map(choice => { if (!choice || typeof choice.label !== "string") throw new Error("빈 NPC 선택지다."); return { ...choice, label: choice.label }; }),
    shopEntries: view.shopEntries!.map(item => { if (!item) throw new Error("빈 NPC 상점 항목이다."); return { itemId: item.itemId, price: item.price, sellPrice: item.canSell ? item.sellPrice : null, unitPrice: item.canRecharge ? item.rechargeUnitPriceMillionths.toString() : null }; })
  } };
}

export function decodeNpcResult(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.NpcResult, body, NpcResult);
  if (typeof result.code !== "string" || typeof result.status !== "string" || typeof result.contentHash !== "string") throw new Error("NPC 결과 필수 문자열이 없다.");
  return { ...result, code: result.code, status: result.status, contentHash: result.contentHash };
}

export function decodeStorageFull(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.StorageFull, body, StorageFull);
  if (typeof result.contentHash !== "string" || !result.items) throw new Error("창고 full 필수 값이 없다.");
  return { ...result, contentHash: result.contentHash, items: result.items.map(itemProjection) };
}

export function decodeQuestFull(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.QuestFull, body, QuestFull);
  if (typeof result.contentHash !== "string" || !result.quests) throw new Error("퀘스트 full 필수 값이 없다.");
  return { ...result, contentHash: result.contentHash, quests: result.quests.map(quest => { if (!quest || typeof quest.record !== "string" || !quest.kills) throw new Error("빈 퀘스트 상태다."); return { ...quest, record: quest.record, kills: quest.kills.map(kill => { if (!kill) throw new Error("빈 퀘스트 처치 상태다."); return kill; }) }; }) };
}

export function decodeAbilityFull(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.AbilityFull, body, AbilityFull);
  if (!result.baseStats || !result.effectiveStats || !result.skills || !result.cooldowns || !result.buffs || !result.ailments || typeof result.contentHash !== "string" || typeof result.rulesVersion !== "string") throw new Error("능력 Full 필수 상태가 없다.");
  return { raw: result, full: { ...result, contentHash: result.contentHash, rulesVersion: result.rulesVersion, baseStats: result.baseStats, effectiveStats: result.effectiveStats,
    skills: result.skills.map(skill => { if (!skill) throw new Error("빈 학습 스킬이다."); return skill; }), cooldowns: result.cooldowns.map(cooldown => { if (!cooldown) throw new Error("빈 재사용 상태다."); return cooldown; }),
    buffs: result.buffs.map(buff => { if (!buff || typeof buff.stackGroup !== "string" || typeof buff.rulesVersion !== "string") throw new Error("빈 버프 상태다."); return { ...buff, stackGroup: buff.stackGroup, rulesVersion: buff.rulesVersion }; }),
    ailments: result.ailments.map(ailment => { if (!ailment) throw new Error("빈 질병 상태다."); return { ...ailment }; }) } };
}

export function decodeAbilityResult(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.AbilityResult, body, AbilityResult);
  if (typeof result.contentHash !== "string" || typeof result.code !== "string" || typeof result.status !== "string") throw new Error("능력 결과 필수 문자열이 없다.");
  return { ...result, contentHash: result.contentHash, code: result.code, status: result.status };
}

export function decodeAbilityEvent(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.AbilityEvent, body, AbilityEvent);
  if (typeof result.contentHash !== "string" || !result.targets) throw new Error("능력 효과 필수 상태가 없다.");
  return { ...result, contentHash: result.contentHash, targets: result.targets.map(target => { if (!target) throw new Error("빈 능력 대상이다."); return target; }) };
}

// CL03 표현용 S2C다. 연출 전용이라 놓쳐도 권위 상태(ActorDelta·CombatFull)로 수렴한다.
export function decodeActorEffectBatch(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.ActorEffectBatch, body, ActorEffectBatch);
  if (!result.effects) throw new Error("actor 효과 묶음이 없다.");
  return { ...result, effects: result.effects.map(effect => {
    if (!effect || !effect.targets) throw new Error("빈 actor 효과다.");
    return { ...effect, targets: effect.targets.map(target => { if (!target || !target.damages) throw new Error("빈 효과 대상이다."); return { ...target, damages: target.damages }; }) };
  }) };
}

export function decodeDropEventBatch(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.DropEventBatch, body, DropEventBatch);
  if (!result.events) throw new Error("드롭 이벤트 묶음이 없다.");
  return { ...result, events: result.events.map(event => { if (!event) throw new Error("빈 드롭 이벤트다."); return event; }) };
}

export function decodeCharacterInfoView(body: ArrayBuffer) {
  const result = decodeSafe(PacketId.CharacterInfoView, body, CharacterInfoView);
  if (!result.equipment || result.equipment.some(item => !item)) throw new Error("캐릭터 정보 장비 목록이 없다.");
  return { ...result, code: result.code ?? "", name: result.name ?? "", guildName: result.guildName ?? "", equipment: result.equipment.map(item => item!) };
}
