// 개인상점(CL20 3번). 판매자 창: 가방 아이템을 끌어 놓거나 고른 뒤 가격·수량을 정해 등록(ShopList), 등록 취소(ShopCancel).
// 구매자 창(ShopBrowse): 필드의 상점 간판(ShopSigns)을 누르면 그 판매자의 목록을 열고 부분 구매(ShopBuy, 수량 입력)한다.
// 등록한 아이템은 서버 보관(escrow)으로 가방에서 빠진다. 접속 중 판매 대금·내린 물건은 바로 들어오고, 접속 종료 때 남은 escrow는 반환함으로 간다.
import { useEffect, useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { EconomyListingView } from "../../../generated/protocol/EconomyListingView";
import { EconomyAction } from "../../state/stores/EconomyStore";
import { StoreBase } from "../../state/Store";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { promptNumber } from "../core/NumberPrompt";
import { ItemTooltip } from "../core/Tooltip";
import { useStore } from "../useStore";
import { formatNumber, tooltipOf, type ItemDrag } from "./common";
import { sendEconomy } from "./Guild";

export const openListings = (app: App): EconomyListingView[] =>
  (app.client.state.economy.get().full?.listings ?? []).filter((l): l is EconomyListingView => Boolean(l) && l!.state === "Open" && Boolean(l!.item));

/** 구매자 창이 보는 판매자 */
export const browseTarget = new (class extends StoreBase<string | undefined> {
  constructor() { super(undefined); }
  set(sellerId: string | undefined): void { this.publish(sellerId); }
})();

async function register(app: App, item: ItemDrag): Promise<void> {
  const quantity = item.quantity > 1 ? await promptNumber(app.ui.modals, { title: "개인상점 등록", text: "팔 수량", max: item.quantity }) : 1;
  if (!quantity) return;
  const price = await promptNumber(app.ui.modals, { title: "개인상점 등록", text: "개당 가격(메소)", min: 1, max: 1_000_000_000, initial: 100 });
  if (!price) return;
  sendEconomy(app, EconomyAction.ShopList, { itemInstanceId: item.instanceId, quantity, mesos: BigInt(price) });
}

export function PersonalShopWindow({ app }: { app: App }) {
  const ui = useUi();
  const economy = useStore(app.client.state.economy);
  const self = app.client.state.economy.characterId;
  const busy = Boolean(economy.pending);
  useEffect(() => ui.drag.onDrop("shop-register", payload => { if (payload.kind === "item") void register(app, payload.data as ItemDrag); }), []);
  const mine = openListings(app).filter(l => l.sellerId === self);
  return (
    <div class="pshop-window">
      <div class="pshop-drop" data-drop="shop-register" data-drop-id="0">가방의 아이템을 여기로 끌어 놓아 등록합니다</div>
      <div class="social-list" data-testid="pshop-mine">
        {mine.length === 0 && <p class="dim">등록한 물건이 없습니다.</p>}
        {mine.map(listing => (
          <div key={listing.listingId} class="shop-row">
            <IconSlot icon={ui.icons?.itemSet(listing.item!.itemId)} quantity={listing.item!.quantity} tooltip={() => <ItemTooltip item={tooltipOf(app, listing.item!.itemId)} icons={ui.icons} />} />
            <div class="shop-text"><div>{app.client.content.itemName(listing.item!.itemId) ?? `아이템 ${listing.item!.itemId}`}</div><div class="dim">개당 {formatNumber(listing.price)} 메소</div></div>
            <button type="button" class="button small" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.ShopCancel, { groupId: listing.listingId })}>내리기</button>
          </div>
        ))}
      </div>
      <p class="dim small">상점은 열려 있는 동안 필드에 간판으로 보입니다. 팔린 메소와 내린 물건은 바로 들어오고, 접속이 끊기면 반환함으로 돌아갑니다.</p>
    </div>
  );
}

export function ShopBrowseWindow({ app }: { app: App }) {
  const ui = useUi();
  const economy = useStore(app.client.state.economy);
  const seller = useStore(browseTarget);
  const busy = Boolean(economy.pending);
  const mesos = app.client.state.inventory.get().displayed?.stats.mesos ?? 0n;
  const listings = openListings(app).filter(l => l.sellerId === seller);
  const name = seller ? app.client.state.economy.nameOf(seller) ?? "판매자" : "";
  const buy = async (listing: EconomyListingView) => {
    const max = Math.min(listing.item!.quantity, Number(listing.price > 0n ? mesos / listing.price : 0n));
    if (max < 1) { app.ui.toasts.notice("insufficient_mesos"); return; }
    const quantity = max > 1 ? await promptNumber(app.ui.modals, { title: "구매", text: `개당 ${formatNumber(listing.price)} 메소`, max, initial: 1 }) : 1;
    if (quantity) sendEconomy(app, EconomyAction.ShopBuy, { groupId: listing.listingId, quantity });
  };
  return (
    <div class="pshop-window">
      <div class="social-head"><span>{name}의 상점</span><span class="mesos"><span class="meso-icon" aria-hidden="true" />{formatNumber(mesos)}</span></div>
      <div class="social-list">
        {listings.length === 0 && <p class="dim">판매 중인 물건이 없습니다.</p>}
        {listings.map(listing => (
          <div key={listing.listingId} class="shop-row">
            <IconSlot icon={ui.icons?.itemSet(listing.item!.itemId)} quantity={listing.item!.quantity} tooltip={() => <ItemTooltip item={tooltipOf(app, listing.item!.itemId)} icons={ui.icons} />} />
            <div class="shop-text"><div>{app.client.content.itemName(listing.item!.itemId) ?? `아이템 ${listing.item!.itemId}`}</div><div class={listing.price > mesos ? "bad" : "dim"}>개당 {formatNumber(listing.price)} 메소</div></div>
            <button type="button" class="button small" disabled={busy || listing.price > mesos} onClick={() => void buy(listing)}>구매</button>
          </div>
        ))}
      </div>
    </div>
  );
}
