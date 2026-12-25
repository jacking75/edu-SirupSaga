// NPC 상점(CL18 3번). 왼쪽 NPC 판매 목록(아이콘·이름·가격), 오른쪽 내 가방(탭). 구매·판매·재충전은 수량 입력 뒤 Buy/Sell/Recharge.
// 메소가 모자라면 구매 버튼을 끄고 문구를 보인다. 결과는 서버 확정(InventoryFull) 뒤에만 가방·메소에 반영된다.
// 판매(CL33): 아이템 규칙의 sellPrice로 어느 상점에서나 판다. null이면 판매 버튼을 끄고 이유를 보인다. 표창·탄환은 묶음 전체를 판다.
import { useState } from "preact/hooks";
import type { App } from "../../../app/App";
import type { InventoryItem } from "../../../../features/inventory/projection";
import { NpcAction, type NpcShopEntry } from "../../../../features/npc/types";
import { useUi } from "../../core/GameRoot";
import { IconSlot } from "../../core/IconSlot";
import { promptNumber } from "../../core/NumberPrompt";
import { Tabs } from "../../core/Tabs";
import { ItemTooltip } from "../../core/Tooltip";
import { useStore } from "../../useStore";
import { BAG_TABS, basicsOf, formatNumber, itemDef, tooltipOf } from "../common";
import { allows, npcNames, NpcPortrait, sendNpc } from "./npcCommon";

const MAX_QUANTITY = 32767;
/** 서버 규칙(NpcRules.Shop): 표창·탄환(207xxxx·233xxxx)은 재충전 아이템이다. 장비·재충전 아이템은 1개씩 사고, 가격 0인 재충전 아이템은 팔지 않는다. */
const rechargeable = (itemId: number): boolean => Math.floor(itemId / 10000) === 207 || Math.floor(itemId / 10000) === 233;
const singleOnly = (itemId: number): boolean => Math.floor(itemId / 1000000) === 1 || rechargeable(itemId);
const notForSale = (entry: NpcShopEntry): boolean => rechargeable(entry.itemId) && entry.price <= 0n;
type Tab = typeof BAG_TABS[number]["id"];

export function NpcShopWindow({ app }: { app: App }) {
  const ui = useUi();
  const npc = useStore(app.client.state.npc);
  const inv = useStore(app.client.state.inventory);
  const [tab, setTab] = useState<Tab>("2");
  const page = npc.page;
  if (!page) return null;
  const mesos = inv.displayed?.stats.mesos ?? 0n;
  const blocked = npc.blocked || page.closed;
  const names = npcNames(app);
  const bag = (inv.displayed?.items ?? []).filter(item => item.slot > 0 && item.category === Number(tab)).sort((a, b) => a.slot - b.slot);
  const buy = async (entry: NpcShopEntry, index: number) => {
    const def = itemDef(inv.rules, entry.itemId);
    const affordable = entry.price > 0n ? mesos / entry.price : BigInt(MAX_QUANTITY);
    const cap = Math.min(MAX_QUANTITY, Number(affordable > BigInt(MAX_QUANTITY) ? MAX_QUANTITY : affordable), singleOnly(entry.itemId) ? 1 : def?.stackMax || MAX_QUANTITY);
    if (cap < 1) { app.ui.toasts.notice("insufficient_mesos"); return; }
    const quantity = cap === 1 ? 1 : await promptNumber(app.ui.modals, { title: "구매", text: `${names.item(entry.itemId)} · 개당 ${formatNumber(entry.price)} 메소`, max: cap, initial: 1 });
    if (quantity) sendNpc(app, NpcAction.Buy, { choice: index, quantity });
  };
  const sellPrice = (item: InventoryItem): number | null => itemDef(inv.rules, item.itemId)?.sellPrice ?? null;
  const sell = async (item: InventoryItem) => {
    const price = sellPrice(item);
    if (price === null) return;
    const quantity = item.quantity > 1 && !rechargeable(item.itemId)
      ? await promptNumber(app.ui.modals, { title: "판매", text: `${names.item(item.itemId)} · 개당 ${formatNumber(BigInt(price))} 메소. 몇 개 팔까요?`, max: Math.min(item.quantity, MAX_QUANTITY) })
      : item.quantity;
    if (quantity) sendNpc(app, NpcAction.Sell, { itemInstanceId: item.instanceId, quantity });
  };
  return (
    <div class="npc-shop" data-testid="npc-shop">
      <div class="shop-column">
        <div class="shop-head"><NpcPortrait app={app} npcId={page.npcId} size={48} /><span>{names.npc(page.npcId)}의 상점</span></div>
        <div class="shop-list">
          {page.shopEntries.length === 0 && <p class="dim">판매하는 물건이 없습니다.</p>}
          {page.shopEntries.map((entry, index) => {
            const short = entry.price > mesos;
            const unavailable = notForSale(entry);
            return (
              <div key={`${entry.itemId}:${index}`} class="shop-row" data-testid={`shop-${index}`}>
                <IconSlot icon={ui.icons?.itemSet(entry.itemId)} tooltip={() => <ItemTooltip item={tooltipOf(app, entry.itemId)} icons={ui.icons} character={basicsOf(inv.displayed?.stats)} />}
                  onDoubleClick={() => { if (!blocked && !short && !unavailable) void buy(entry, index); }} />
                <div class="shop-text"><div>{names.item(entry.itemId)}</div><div class={short ? "bad" : "dim"}>{unavailable ? "충전만 가능" : `${formatNumber(entry.price)} 메소`}</div></div>
                <button type="button" class="button small" disabled={blocked || short || unavailable || !allows(page, NpcAction.Buy)} onClick={() => void buy(entry, index)}>구매</button>
              </div>
            );
          })}
        </div>
      </div>
      <div class="shop-column">
        <Tabs tabs={BAG_TABS} active={tab} onChange={setTab} label="가방 분류" />
        <div class="shop-list">
          {bag.length === 0 && <p class="dim">팔 수 있는 물건이 없습니다.</p>}
          {bag.map(item => {
            const price = sellPrice(item);
            const priceText = price === null ? "판매 불가" : `${rechargeable(item.itemId) ? "묶음" : "개당"} ${formatNumber(BigInt(price))} 메소`;
            return (
            <div key={item.instanceId} class="shop-row">
              <IconSlot icon={ui.icons?.itemSet(item.itemId)} quantity={item.quantity} tooltip={() => <ItemTooltip item={tooltipOf(app, item.itemId, item)} icons={ui.icons} character={basicsOf(inv.displayed?.stats)} />}
                onDoubleClick={() => { if (!blocked && price !== null) void sell(item); }} />
              <div class="shop-text"><div>{names.item(item.itemId)}</div><div class="dim">{item.quantity}개 · {priceText}</div></div>
              <div class="shop-buttons">
                <button type="button" class="button small" data-testid={`bag-sell-${item.instanceId}`} disabled={blocked || price === null || !allows(page, NpcAction.Sell)}
                  title={price === null ? "퀘스트·캐시·거래 불가 물건은 팔 수 없습니다." : undefined} onClick={() => void sell(item)}>판매</button>
                {allows(page, NpcAction.Recharge) && rechargeable(item.itemId) && <button type="button" class="button small" disabled={blocked} onClick={() => sendNpc(app, NpcAction.Recharge, { itemInstanceId: item.instanceId })}>충전</button>}
              </div>
            </div>
            );
          })}
        </div>
      </div>
      <div class="window-footer shop-footer">
        <span class="mesos"><span class="meso-icon" aria-hidden="true" />{formatNumber(mesos)}</span>
        <button type="button" class="button small" disabled={!allows(page, NpcAction.Cancel) || npc.blocked} onClick={() => sendNpc(app, NpcAction.Cancel)}>나가기</button>
      </div>
    </div>
  );
}
