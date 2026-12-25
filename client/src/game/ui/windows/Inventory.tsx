// 아이템 창(I, CL17 1번). 탭(장비/소비/설치/기타/캐시)·가방 칸 격자·메소.
// - 끌기: 같은 탭 칸 = Move, 장비 칸으로 = Equip(장비 창), 필드로 = DropItem(수량 입력), 퀵슬롯으로 = 키 배치(CL15).
// - 더블클릭: 장비 = Equip(첫 장착 칸), 회복·소환 아이템 = Use, 의자 = 앉기(ChairUse, CL21), 순간이동의 돌 = 순간이동 창(CL21),
//   펫·펫 먹이·이름표 = 펫 창, 그 밖의 캐시 아이템 = 효과별 입력 뒤 UseCash(CL22).
//   우클릭 = 메뉴. 주문서를 장비에 놓으면 확인 뒤 Scroll.
// - 결과가 오기 전에는 위치를 옮겨 그리지 않는다(서버 확정 결과만 표시). 처리 중인 칸은 반투명이다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { InventoryItem } from "../../../features/inventory/projection";
import { capacityFor } from "../../../features/inventory/projection";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { ItemTooltip } from "../core/Tooltip";
import { Tabs } from "../core/Tabs";
import { promptNumber } from "../core/NumberPrompt";
import { useStore } from "../useStore";
import { isChairItem } from "../../state/stores/ChairStore";
import { cashItemKind, useCashItem } from "./cashItems";
import { BAG_TABS, basicsOf, formatNumber, InventoryAction, itemDef, scrollFits, sendInventory, slotLabel, tooltipOf, usable, type ItemDrag } from "./common";

type Tab = typeof BAG_TABS[number]["id"];

export function InventoryWindow({ app }: { app: App }) {
  const ui = useUi();
  const inv = useStore(app.client.state.inventory);
  const [tab, setTab] = useState<Tab>("1");
  const snapshot = inv.displayed;
  const category = Number(tab);
  const capacity = snapshot ? capacityFor(snapshot.capacity, category) : 0;
  const bySlot = new Map<number, InventoryItem>();
  for (const item of snapshot?.items ?? []) if (item.category === category && item.slot > 0) bySlot.set(item.slot, item);
  const pendingId = inv.pendingIntent?.instanceId;
  const stats = snapshot?.stats;
  const cells = [];
  for (let slot = 1; slot <= capacity; slot++) {
    const item = bySlot.get(slot);
    cells.push(
      <IconSlot key={`${category}:${slot}`} icon={item && ui.icons?.itemSet(item.itemId)} quantity={item?.quantity} pending={Boolean(item && item.instanceId === pendingId)}
        drop={{ kind: "bag-slot", id: `${category}:${slot}` }} testId={`bag-${category}-${slot}`}
        drag={item ? { kind: "item", data: { instanceId: item.instanceId, itemId: item.itemId, category, slot, quantity: item.quantity } satisfies ItemDrag } : undefined}
        tooltip={item ? () => <ItemTooltip item={tooltipOf(app, item.itemId, item)} icons={ui.icons} character={basicsOf(stats)} /> : undefined}
        onDoubleClick={item ? () => activateItem(app, item) : undefined}
        onContextMenu={item ? event => itemMenu(app, item, event) : undefined} />
    );
  }
  return (
    <div class="inventory-window">
      <Tabs tabs={BAG_TABS} active={tab} onChange={setTab} label="가방 분류" />
      <div class={`bag-grid${inv.blocked ? " busy" : ""}`} data-testid="bag-grid">{cells}</div>
      <div class="window-footer">
        <span class="mesos" data-testid="mesos"><span class="meso-icon" aria-hidden="true" />{stats ? formatNumber(stats.mesos) : "-"}</span>
        <button type="button" class="button small" disabled={!stats || stats.mesos === 0n || inv.blocked} onClick={() => void dropMesos(app)}>메소 버리기</button>
      </div>
      {inv.blocked && inv.pendingIntent && <div class="window-status">처리 중…</div>}
    </div>
  );
}

/** 더블클릭: 장착·사용·앉기·순간이동 창 */
export function activateItem(app: App, item: InventoryItem): void {
  const def = itemDef(app.client.state.inventory.get().rules, item.itemId);
  if (item.category === 1 && def?.equipSlots.length) sendInventory(app, { action: InventoryAction.Equip, instanceId: item.instanceId, targetSlot: def.equipSlots[0] });
  else if (usable(def)) sendInventory(app, { action: InventoryAction.Use, instanceId: item.instanceId });
  else if (isChairItem(item.itemId, item.category)) { if (!app.client.state.chairs.sit(item.instanceId)) app.ui.toasts.notice("busy"); }
  else if (cashItemKind(item.itemId) !== "other" && cashItemKind(item.itemId) !== "petEquip") void useCashItem(app, item);
}

function itemMenu(app: App, item: InventoryItem, event: MouseEvent): void {
  const at = app.ui.toLogical(event.clientX, event.clientY);
  if (!at) return;
  const def = itemDef(app.client.state.inventory.get().rules, item.itemId);
  const items = [];
  if (item.category === 1 && def?.equipSlots.length) items.push({ label: `장착(${slotLabel(def.equipSlots[0])})`, action: () => activateItem(app, item) });
  if (usable(def)) items.push({ label: "사용", action: () => activateItem(app, item) });
  if (isChairItem(item.itemId, item.category)) items.push({ label: "앉기", action: () => activateItem(app, item) });
  const kind = cashItemKind(item.itemId);
  if (kind !== "other" && kind !== "petEquip") items.push({ label: kind === "teleport" ? "순간이동" : kind === "pet" ? "펫 관리" : "사용", action: () => activateItem(app, item) });
  if (def?.scrollSuccess) items.push({ label: "장비에 끌어 놓아 사용", action: () => undefined, disabled: true });
  items.push({ label: "버리기", disabled: !def?.canDrop || item.flags !== 0, action: () => void dropItem(app, item) });
  app.ui.menu.show(at.x, at.y, items, def?.name);
}

export async function dropItem(app: App, item: Pick<InventoryItem, "instanceId" | "itemId" | "quantity" | "flags">): Promise<void> {
  const def = itemDef(app.client.state.inventory.get().rules, item.itemId);
  if (!def?.canDrop || item.flags !== 0) { app.ui.toasts.notice("item_not_droppable"); return; }
  const quantity = item.quantity > 1
    ? await promptNumber(app.ui.modals, { title: "버리기", text: `${def.name}을(를) 몇 개 버릴까요?`, max: item.quantity })
    : await app.ui.modals.confirm("버리기", `${def.name}을(를) 버릴까요?`).then(ok => ok ? 1 : undefined);
  if (quantity) sendInventory(app, { action: InventoryAction.DropItem, instanceId: item.instanceId, quantity });
}

async function dropMesos(app: App): Promise<void> {
  const mesos = app.client.state.inventory.get().snapshot?.stats.mesos ?? 0n;
  const max = Number(mesos > 50000n ? 50000n : mesos);
  const amount = await promptNumber(app.ui.modals, { title: "메소 버리기", text: "버릴 메소를 입력하세요.", max, initial: Math.min(10, max) });
  if (amount) sendInventory(app, { action: InventoryAction.DropMesos, mesosAmount: BigInt(amount) });
}

/** 주문서를 장비 위에 놓았다: 확인 뒤 Scroll */
export async function applyScroll(app: App, scroll: ItemDrag, target: InventoryItem): Promise<void> {
  const rules = app.client.state.inventory.get().rules;
  const def = itemDef(rules, scroll.itemId), targetDef = itemDef(rules, target.itemId);
  if (!def?.scrollSuccess) return;
  if (!scrollFits(def, target)) { app.ui.toasts.notice("invalid_scroll_target"); return; }
  const ok = await app.ui.modals.confirm("주문서 사용", `${targetDef?.name ?? "장비"}에 ${def.name}을(를) 사용합니다. 성공 확률 ${def.scrollSuccess}%${def.scrollCurse ? `, 실패 시 ${def.scrollCurse}% 확률로 장비가 사라집니다` : ""}.`);
  if (ok) sendInventory(app, { action: InventoryAction.Scroll, instanceId: scroll.instanceId, targetInstanceId: target.instanceId });
}
