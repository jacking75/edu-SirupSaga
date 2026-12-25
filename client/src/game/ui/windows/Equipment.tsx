// 장비 창(E, CL17 2번). 장비 칸 배치(서버 slot −1~−11·−18·−19) + 가운데 현재 아바타 미리보기.
// - 가방의 장비를 칸에 놓으면 Equip(그 칸이 장비의 장착 칸이어야 한다), 칸의 장비를 가방 칸에 놓으면 Unequip, 더블클릭도 Unequip.
// - 주문서를 칸의 장비에 놓으면 Scroll 확인.
import type { App } from "../../app/App";
import type { InventoryItem } from "../../../features/inventory/projection";
import { AvatarPortrait } from "../core/AvatarPortrait";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { ItemTooltip } from "../core/Tooltip";
import { useStore } from "../useStore";
import { basicsOf, EQUIP_SLOTS, InventoryAction, sendInventory, tooltipOf, type ItemDrag } from "./common";

/** 칸 배치(열·행): 왼쪽 열은 얼굴 쪽 장신구, 오른쪽 열은 옷, 아래 줄은 손·탈것 */
const LAYOUT: Record<number, [number, number]> = {
  [-1]: [1, 0], [-2]: [0, 1], [-3]: [0, 2], [-4]: [0, 3], [-9]: [0, 4],
  [-5]: [3, 1], [-6]: [3, 2], [-7]: [3, 3], [-8]: [3, 4],
  [-10]: [0, 5], [-11]: [1, 5], [-18]: [2, 5], [-19]: [3, 5]
};

export function EquipmentWindow({ app }: { app: App }) {
  const ui = useUi();
  const inv = useStore(app.client.state.inventory);
  const snapshot = inv.displayed;
  const worn = new Map<number, InventoryItem>();
  for (const item of snapshot?.items ?? []) if (item.slot < 0) worn.set(item.slot, item);
  const pendingId = inv.pendingIntent?.instanceId;
  const look = app.field ? { ...app.lookOf(app.client.session.character), equips: [...worn.values()].map(item => item.itemId) } : undefined;
  return (
    <div class="equipment-window">
      <div class="equip-grid">
        {EQUIP_SLOTS.map(({ slot, label }) => {
          const item = worn.get(slot);
          const [col, row] = LAYOUT[slot];
          return (
            <div key={slot} class="equip-cell" style={{ gridColumn: col + 1, gridRow: row + 1 }}>
              <IconSlot icon={item && ui.icons?.itemSet(item.itemId)} pending={Boolean(item && item.instanceId === pendingId)} drop={{ kind: "equip-slot", id: String(slot) }}
                testId={`equip-${-slot}`}
                drag={item ? { kind: "equipped", data: { instanceId: item.instanceId, itemId: item.itemId, category: 1, slot, quantity: 1 } satisfies ItemDrag } : undefined}
                tooltip={item ? () => <ItemTooltip item={tooltipOf(app, item.itemId, item)} icons={ui.icons} character={basicsOf(snapshot?.stats)} /> : undefined}
                onDoubleClick={item ? () => sendInventory(app, { action: InventoryAction.Unequip, instanceId: item.instanceId }) : undefined} />
              <span class="equip-label">{label}</span>
            </div>
          );
        })}
        <div class="equip-avatar" style={{ gridColumn: "2 / span 2", gridRow: "2 / span 4" }}>
          <AvatarPortrait assets={app.assets} look={look} width={110} height={170} scale={2} />
        </div>
      </div>
    </div>
  );
}
