// 교환(CL20 2번). 왼쪽 나·오른쪽 상대의 제시 칸과 메소.
// - 가방 아이템을 내 칸에 끌어 놓으면 TradeOfferItem(수량 입력), 메소 입력 = TradeOfferMesos.
// - "잠금"(1단계) = TradeLock. 둘 다 잠그면 "교환"(확정) = TradeConfirm. 상대가 잠그면 상대 칸 테두리가 금색이 된다.
// - 잠근 뒤에는 제시를 바꿀 수 없다(서버 trade_offer_locked). 취소 = TradeCancel. 자산은 서버 확정 뒤에만 가방에 반영된다.
import { useEffect, useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { EconomyOfferView } from "../../../generated/protocol/EconomyOfferView";
import type { EconomyTradeView } from "../../../generated/protocol/EconomyTradeView";
import type { InventoryItemView } from "../../../generated/protocol/InventoryItemView";
import { EconomyAction } from "../../state/stores/EconomyStore";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { promptNumber } from "../core/NumberPrompt";
import { ItemTooltip } from "../core/Tooltip";
import { useStore } from "../useStore";
import { formatNumber, tooltipOf, type ItemDrag } from "./common";
import { sendEconomy } from "./Guild";

/** 나와 관련된 진행 중 교환(초대·열림·잠금) */
export function activeTrade(app: App): EconomyTradeView | undefined {
  const self = app.client.state.economy.characterId;
  return (app.client.state.economy.get().full?.trades ?? []).find((t): t is EconomyTradeView => Boolean(t) && (t!.a === self || t!.b === self) && ["Invited", "Open", "Locked"].includes(t!.state ?? ""));
}

const OFFER_SLOTS = 9;

export function TradeWindow({ app }: { app: App }) {
  const ui = useUi();
  const economy = useStore(app.client.state.economy);
  const [mesos, setMesos] = useState("");
  const trade = activeTrade(app);
  const self = app.client.state.economy.characterId;
  const busy = Boolean(economy.pending);
  // 가방 아이템을 내 칸에 놓기
  useEffect(() => ui.drag.onDrop("trade-offer", payload => {
    const current = activeTrade(app);
    if (payload.kind !== "item" || !current || current.state !== "Open") return;
    const data = payload.data as ItemDrag;
    void (data.quantity > 1 ? promptNumber(app.ui.modals, { title: "교환에 올리기", max: data.quantity }) : Promise.resolve(1)).then(quantity => {
      if (quantity) sendEconomy(app, EconomyAction.TradeOfferItem, { groupId: current.tradeId, itemInstanceId: data.instanceId, quantity });
    });
  }), []);
  if (!trade) return <p class="dim">진행 중인 교환이 없습니다. 다른 플레이어를 오른쪽 버튼으로 눌러 교환을 신청하세요.</p>;
  const partnerId = trade.a === self ? trade.b : trade.a;
  const partner = app.client.state.economy.nameOf(partnerId) ?? "상대";
  const mine = trade.offers?.find(o => o?.characterId === self) ?? undefined;
  const theirs = trade.offers?.find(o => o?.characterId === partnerId) ?? undefined;
  if (trade.state === "Invited") {
    return (
      <div class="trade-window">
        <p>{trade.b === self ? `${partner}님이 교환을 신청했습니다.` : `${partner}님의 수락을 기다리는 중입니다.`}</p>
        <div class="window-footer">
          {trade.b === self && <button type="button" class="button small primary" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.TradeAccept, { groupId: trade.tradeId })}>수락</button>}
          <button type="button" class="button small" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.TradeCancel, { groupId: trade.tradeId })}>{trade.b === self ? "거절" : "취소"}</button>
        </div>
      </div>
    );
  }
  const bothLocked = Boolean(mine?.locked && theirs?.locked);
  return (
    <div class="trade-window" data-testid="trade-window">
      <div class="trade-columns">
        <OfferBox app={app} title="나" offer={mine} drop />
        <OfferBox app={app} title={partner} offer={theirs} />
      </div>
      <div class="trade-mesos">
        <input class="input" inputMode="numeric" placeholder="올릴 메소" value={mesos} disabled={busy || Boolean(mine?.locked)}
          onInput={event => setMesos((event.currentTarget as HTMLInputElement).value.replace(/[^\d]/g, ""))} />
        <button type="button" class="button small" disabled={busy || !mesos || Boolean(mine?.locked)} onClick={() => { if (sendEconomy(app, EconomyAction.TradeOfferMesos, { groupId: trade.tradeId, mesos: BigInt(mesos) })) setMesos(""); }}>메소 올리기</button>
      </div>
      <div class="window-footer">
        <span class="dim">{bothLocked ? "둘 다 잠갔습니다. 교환을 누르면 확정됩니다." : mine?.locked ? "상대가 잠그기를 기다립니다." : "아이템을 내 칸에 끌어 놓고 잠그세요."}</span>
        <div class="shop-buttons">
          {!mine?.locked && <button type="button" class="button small" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.TradeLock, { groupId: trade.tradeId })}>잠금</button>}
          {bothLocked && <button type="button" class="button small primary" disabled={busy || Boolean(mine?.confirmed)} onClick={() => sendEconomy(app, EconomyAction.TradeConfirm, { groupId: trade.tradeId })}>{mine?.confirmed ? "상대 확정 대기" : "교환"}</button>}
          <button type="button" class="button small" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.TradeCancel, { groupId: trade.tradeId })}>취소</button>
        </div>
      </div>
    </div>
  );
}

function OfferBox({ app, title, offer, drop }: { app: App; title: string; offer: EconomyOfferView | undefined; drop?: boolean }) {
  const ui = useUi();
  const items = (offer?.items ?? []).filter((i): i is InventoryItemView => Boolean(i));
  return (
    <div class={`trade-offer${offer?.locked ? " locked" : ""}`}>
      <div class="trade-offer-head"><span>{title}</span>{offer?.locked && <span class="ap-left">잠금</span>}</div>
      <div class="trade-grid">
        {Array.from({ length: OFFER_SLOTS }, (_, i) => {
          const item = items[i];
          return <IconSlot key={i} icon={item && ui.icons?.itemSet(item.itemId)} quantity={item?.quantity} drop={drop ? { kind: "trade-offer", id: String(i) } : undefined}
            tooltip={item ? () => <ItemTooltip item={tooltipOf(app, item.itemId)} icons={ui.icons} /> : undefined} />;
        })}
      </div>
      <div class="mesos"><span class="meso-icon" aria-hidden="true" />{formatNumber(offer?.mesos ?? 0n)}</div>
    </div>
  );
}
