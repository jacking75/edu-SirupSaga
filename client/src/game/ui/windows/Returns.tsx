// 반환함(CL20 4번). 교환 취소·상점 판매·내리기·접속 종료로 서버가 돌려주는 아이템·메소를 받는다(ClaimReturn). 알림 열이 개수를 알린다.
import type { App } from "../../app/App";
import type { EconomyBalanceReturnView } from "../../../generated/protocol/EconomyBalanceReturnView";
import type { EconomyReturnView } from "../../../generated/protocol/EconomyReturnView";
import { EconomyAction } from "../../state/stores/EconomyStore";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { ItemTooltip } from "../core/Tooltip";
import { useStore } from "../useStore";
import { formatNumber, tooltipOf } from "./common";
import { sendEconomy } from "./Guild";

export function returnCount(app: App): number {
  const full = app.client.state.economy.get().full;
  return (full?.returns?.filter(Boolean).length ?? 0) + (full?.balanceReturns?.filter(Boolean).length ?? 0);
}

export function ReturnsWindow({ app }: { app: App }) {
  const ui = useUi();
  const economy = useStore(app.client.state.economy);
  const busy = Boolean(economy.pending);
  const items = (economy.full?.returns ?? []).filter((r): r is EconomyReturnView => Boolean(r?.item));
  const balances = (economy.full?.balanceReturns ?? []).filter((r): r is EconomyBalanceReturnView => Boolean(r));
  return (
    <div class="returns-window">
      <div class="social-list" data-testid="returns-list">
        {items.length + balances.length === 0 && <p class="dim">받을 물건이 없습니다.</p>}
        {balances.map(entry => (
          <div key={entry.returnId} class="shop-row">
            <span class="meso-icon big" aria-hidden="true" />
            <div class="shop-text"><div>{formatNumber(entry.mesos)} 메소</div></div>
            <button type="button" class="button small primary" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.ClaimReturn, { groupId: entry.returnId })}>받기</button>
          </div>
        ))}
        {items.map(entry => (
          <div key={entry.returnId} class="shop-row">
            <IconSlot icon={ui.icons?.itemSet(entry.item!.itemId)} quantity={entry.item!.quantity} tooltip={() => <ItemTooltip item={tooltipOf(app, entry.item!.itemId)} icons={ui.icons} />} />
            <div class="shop-text"><div>{app.client.content.itemName(entry.item!.itemId) ?? `아이템 ${entry.item!.itemId}`}</div><div class="dim">{entry.item!.quantity}개</div></div>
            <button type="button" class="button small primary" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.ClaimReturn, { groupId: entry.returnId })}>받기</button>
          </div>
        ))}
      </div>
    </div>
  );
}
