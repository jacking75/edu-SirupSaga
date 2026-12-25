// 기능 창 공통 도구(CL17~CL20): 아이템 규칙 조회, 툴팁 데이터, 인벤토리 명령, 장비 칸 표.
// 창은 서버 확정 결과만 그린다. 보내기 전에 store가 막혀 있으면 "처리 중" 안내만 하고 보내지 않는다.
import type { App } from "../../app/App";
import type { InventoryItem } from "../../../features/inventory/projection";
import type { ItemDefinition, ItemRulePack } from "../../../features/inventory/rules";
import type { InventoryIntent } from "../../../features/inventory/view";
import type { GrowthStats } from "../../../features/world/combatProjection";
import type { CharacterBasics, ItemTooltipData } from "../core/Tooltip";

export const EMPTY_GUID = "00000000-0000-0000-0000-000000000000";

/** 서버 InventoryAction(InventoryModels.cs)과 같은 순서 */
export const InventoryAction = { Move: 0, Equip: 1, Unequip: 2, Use: 3, Scroll: 4, DropItem: 5, DropMesos: 6 } as const;

/** 장비 칸(서버 slot). items.json equipSlots에 쓰이는 칸만 둔다. 이름은 자체 결정이다. */
export const EQUIP_SLOTS: readonly { slot: number; label: string }[] = [
  { slot: -1, label: "모자" }, { slot: -2, label: "얼굴장식" }, { slot: -3, label: "눈장식" }, { slot: -4, label: "귀고리" },
  { slot: -5, label: "상의" }, { slot: -6, label: "하의" }, { slot: -7, label: "신발" }, { slot: -8, label: "장갑" },
  { slot: -9, label: "망토" }, { slot: -10, label: "방패" }, { slot: -11, label: "무기" }, { slot: -18, label: "탈것" }, { slot: -19, label: "안장" }
];
export const slotLabel = (slot: number): string => EQUIP_SLOTS.find(value => value.slot === slot)?.label ?? `장비 ${slot}`;

/** 가방 탭(분류 번호 1~5) */
export const BAG_TABS = [
  { id: "1", label: "장비" }, { id: "2", label: "소비" }, { id: "3", label: "설치" }, { id: "4", label: "기타" }, { id: "5", label: "캐시" }
] as const;

const defCache = new WeakMap<ItemRulePack, Map<number, ItemDefinition>>();
export function itemDef(rules: ItemRulePack | undefined, itemId: number): ItemDefinition | undefined {
  if (!rules) return undefined;
  let map = defCache.get(rules);
  if (!map) { map = new Map(rules.items.map(item => [item.itemId, item])); defCache.set(rules, map); }
  return map.get(itemId);
}

/** 더블클릭으로 쓸 수 있는 소비 아이템(회복·소환 가방). 서버 규칙(Use)과 같은 조건이다. */
export function usable(def: ItemDefinition | undefined): boolean {
  return Boolean(def && (def.hp || def.mp || def.hpPercent || def.mpPercent || def.spawnMobs?.length));
}

/** 주문서가 장비에 맞는지(기존 개발 도구 InventoryView와 같은 규칙: 장비 분류 두 자리 = 주문서 분류) */
export function scrollFits(scroll: ItemDefinition | undefined, target: InventoryItem): boolean {
  return Boolean(scroll?.scrollSuccess) && target.category === 1 && target.upgradeSlots > 0
    && Math.floor(target.itemId / 10000) % 100 * 100 === scroll!.itemId % 10000 - scroll!.itemId % 100;
}

export function tooltipOf(app: App, itemId: number, item?: InventoryItem): ItemTooltipData {
  const def = itemDef(app.client.state.inventory.get().rules, itemId);
  return {
    itemId, name: def?.name ?? app.client.content.itemName(itemId) ?? `아이템 ${itemId}`, category: item?.category ?? def?.category ?? 0, quantity: item?.quantity,
    enhancement: item?.scrollLevel, upgradeSlots: item?.upgradeSlots ?? def?.upgradeSlots, stats: item?.stats ?? def?.stats,
    requirements: def?.requirements
  };
}

export function basicsOf(stats: GrowthStats | undefined): CharacterBasics | undefined {
  return stats ? { level: stats.level, strength: stats.strength, dexterity: stats.dexterity, intelligence: stats.intelligence, luck: stats.luck } : undefined;
}

/** 인벤토리 명령. 막혀 있으면 안내하고 false */
export function sendInventory(app: App, value: Partial<Omit<InventoryIntent, "operationId" | "expectedRevision">> & { action: number; instanceId?: string }): boolean {
  const store = app.client.state.inventory;
  const state = store.get();
  if (state.blocked || !state.snapshot) { app.ui.toasts.notice("busy"); return false; }
  store.submit({
    expectedRevision: state.snapshot.revision, action: value.action, instanceId: value.instanceId ?? EMPTY_GUID, targetSlot: value.targetSlot ?? 0,
    quantity: value.quantity ?? 0, targetInstanceId: value.targetInstanceId ?? EMPTY_GUID, mesosAmount: value.mesosAmount ?? 0n
  });
  return true;
}

/** 끄는 아이템 정보(가방·장비 칸) */
export interface ItemDrag { instanceId: string; itemId: number; category: number; slot: number; quantity: number }

export const formatNumber = (value: number | bigint): string => value.toLocaleString("ko-KR");
