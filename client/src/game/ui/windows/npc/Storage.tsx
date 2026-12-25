// 창고(CL18 4번). 왼쪽 창고 칸, 오른쪽 가방, 메소 맡기기/찾기. StorageFull이 설치되기 전에는 조작을 막는다.
import { useState } from "preact/hooks";
import type { App } from "../../../app/App";
import type { InventoryItem } from "../../../../features/inventory/projection";
import { NpcAction } from "../../../../features/npc/types";
import { useUi } from "../../core/GameRoot";
import { IconSlot } from "../../core/IconSlot";
import { promptNumber } from "../../core/NumberPrompt";
import { Tabs } from "../../core/Tabs";
import { ItemTooltip } from "../../core/Tooltip";
import { useStore } from "../../useStore";
import { BAG_TABS, formatNumber, tooltipOf } from "../common";
import { allows, npcNames, sendNpc } from "./npcCommon";

type Tab = typeof BAG_TABS[number]["id"];
const MAX_MESOS = 2147483647;

export function StorageWindow({ app }: { app: App }) {
  const ui = useUi();
  const npc = useStore(app.client.state.npc);
  const inv = useStore(app.client.state.inventory);
  const [tab, setTab] = useState<Tab>("1");
  const page = npc.page;
  if (!page) return null;
  const storage = page.storage;
  const blocked = npc.blocked || page.closed || !storage;
  const names = npcNames(app);
  const mesos = inv.displayed?.stats.mesos ?? 0n;
  const ask = async (title: string, item: InventoryItem) => item.quantity > 1
    ? await promptNumber(app.ui.modals, { title, text: `${names.item(item.itemId)} 수량`, max: Math.min(item.quantity, 32767) }) : 1;
  const moveMesos = async (action: NpcAction.StoreMesos | NpcAction.WithdrawMesos) => {
    const have = action === NpcAction.StoreMesos ? mesos : storage?.mesos ?? 0n;
    const max = Number(have > BigInt(MAX_MESOS) ? MAX_MESOS : have);
    if (max < 1) { app.ui.toasts.notice(action === NpcAction.StoreMesos ? "insufficient_mesos" : "insufficient_storage_mesos"); return; }
    const amount = await promptNumber(app.ui.modals, { title: action === NpcAction.StoreMesos ? "메소 맡기기" : "메소 찾기", max, initial: Math.min(max, 100) });
    if (amount) sendNpc(app, action, { mesosAmount: BigInt(amount) });
  };
  const bag = (inv.displayed?.items ?? []).filter(item => item.slot > 0 && item.category === Number(tab)).sort((a, b) => a.slot - b.slot);
  return (
    <div class="npc-storage" data-testid="npc-storage">
      <div class="shop-column">
        <div class="shop-head"><span>창고 {storage ? `${storage.items.length} / ${storage.capacity}칸` : "불러오는 중…"}</span></div>
        <div class="storage-grid">
          {(storage?.items ?? []).map(item => (
            <IconSlot key={item.instanceId} icon={ui.icons?.itemSet(item.itemId)} quantity={item.quantity}
              tooltip={() => <ItemTooltip item={tooltipOf(app, item.itemId, item)} icons={ui.icons} />}
              onDoubleClick={() => { if (!blocked) void ask("꺼내기", item).then(quantity => { if (quantity) sendNpc(app, NpcAction.WithdrawItem, { itemInstanceId: item.instanceId, quantity }); }); }}
              onContextMenu={event => { const at = app.ui.toLogical(event.clientX, event.clientY); if (at && !blocked) app.ui.menu.show(at.x, at.y, [{ label: "꺼내기", action: () => void ask("꺼내기", item).then(q => { if (q) sendNpc(app, NpcAction.WithdrawItem, { itemInstanceId: item.instanceId, quantity: q }); }) }], names.item(item.itemId)); }} />
          ))}
        </div>
        <div class="window-footer">
          <span class="mesos" data-testid="storage-mesos"><span class="meso-icon" aria-hidden="true" />{storage ? formatNumber(storage.mesos) : "-"}</span>
          <button type="button" class="button small" disabled={blocked || !allows(page, NpcAction.WithdrawMesos)} onClick={() => void moveMesos(NpcAction.WithdrawMesos)}>찾기</button>
        </div>
      </div>
      <div class="shop-column">
        <Tabs tabs={BAG_TABS} active={tab} onChange={setTab} label="가방 분류" />
        <div class="storage-grid">
          {bag.map(item => (
            <IconSlot key={item.instanceId} icon={ui.icons?.itemSet(item.itemId)} quantity={item.quantity}
              tooltip={() => <ItemTooltip item={tooltipOf(app, item.itemId, item)} icons={ui.icons} />}
              onDoubleClick={() => { if (!blocked) void ask("맡기기", item).then(quantity => { if (quantity) sendNpc(app, NpcAction.StoreItem, { itemInstanceId: item.instanceId, quantity }); }); }} />
          ))}
        </div>
        <div class="window-footer">
          <span class="mesos"><span class="meso-icon" aria-hidden="true" />{formatNumber(mesos)}</span>
          <button type="button" class="button small" disabled={blocked || !allows(page, NpcAction.StoreMesos)} onClick={() => void moveMesos(NpcAction.StoreMesos)}>맡기기</button>
        </div>
      </div>
      <div class="window-footer shop-footer">
        <span class="dim">두 번 눌러 맡기거나 꺼냅니다.</span>
        <button type="button" class="button small" disabled={!allows(page, NpcAction.Cancel) || npc.blocked} onClick={() => sendNpc(app, NpcAction.Cancel)}>나가기</button>
      </div>
    </div>
  );
}
