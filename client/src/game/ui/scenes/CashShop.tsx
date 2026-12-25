// 캐시샵 장면(CL22). 메뉴 "캐시샵"으로 들어오는 전체 화면이다.
// - 원작은 캐시샵 서버로 옮겨 가지만 현재 서버는 필드 연결을 유지한 채 CashPetUse로 처리한다. 화면만 바뀌고 캐릭터는 지금 맵에 남는다.
//   필드 렌더·조작은 멈추고(App), 세션과 store 갱신은 계속된다. 이 차이를 머리말 안내 문구로 보인다.
// - 상품 분류 탭·상품 카드(아이콘·이름·가격·수량·기간)·두 잔액·구매 확인(잔액이 되는 결제 수단만)·계정 보관함(가방으로 꺼내기)·
//   가방 캐시 아이템(보관함에 넣기·사용)·가방 칸 확장.
// - 아바타 미리보기: 장비 상품을 누르면 같은 칸 장비를 바꿔 입힌 모습을 로컬로만 보인다(서버에 보내지 않는다).
// 실제 결제는 범위 밖이다(P13). 잔액은 운영 명령·테스트 정책으로만 생긴다.
import { useEffect, useState } from "preact/hooks";
import type { CashProductView } from "../../../generated/protocol/CashProductView";
import type { CashLockerView } from "../../../generated/protocol/CashLockerView";
import { CashPetAction } from "../../state/stores/CashPetStore";
import { AvatarPortrait } from "../core/AvatarPortrait";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { Tabs } from "../core/Tabs";
import { ItemTooltip } from "../core/Tooltip";
import { useStore } from "../useStore";
import { BAG_TABS, formatNumber, itemDef, tooltipOf } from "../windows/common";
import { cashItemHint, cashItemKind, useCashItem } from "../windows/cashItems";
import { bindCashNotices } from "../windows/registerWindows";
import { useApp } from "./appContext";
import "./cashshop.css";

type Category = "all" | "pet" | "effect" | "style" | "etc" | "package";
const CATEGORIES = [{ id: "all", label: "전체" }, { id: "pet", label: "펫" }, { id: "effect", label: "효과·이동" }, { id: "style", label: "외형" }, { id: "etc", label: "기타" }, { id: "package", label: "묶음" }] as const;
/** 가방 칸 확장 가격(서버 IncreaseSlots, 4칸) */
const SLOT_PRICE = 4000;

function categoryOf(product: CashProductView): Exclude<Category, "all"> {
  if (product.packageItems?.length) return "package";
  const kind = cashItemKind(product.itemId);
  if (kind === "pet" || kind === "petFood" || kind === "petEquip" || kind === "nameTag" || kind === "petLife") return "pet";
  if (kind === "appearance") return "style";
  if (kind === "gachapon" || kind === "other") return "etc";
  return "effect";
}

export function CashShop() {
  const app = useApp();
  const ui = useUi();
  const store = app.client.state.cashPet;
  const cash = useStore(store);
  const inventory = useStore(app.client.state.inventory);
  const [category, setCategory] = useState<Category>("all");
  const [side, setSide] = useState<"locker" | "bag">("locker");
  const [preview, setPreview] = useState<number | undefined>(undefined);
  const full = cash.full, busy = !store.ready;
  const nx = full?.nx ?? 0n, points = full?.syrupPoints ?? 0n;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !ui.modals.open) app.closeCashShop(); };
    window.addEventListener("keydown", onKey);
    const off = bindCashNotices(app, ui);
    return () => { window.removeEventListener("keydown", onKey); off(); };
  }, []);
  const products = (full?.products ?? []).filter((p): p is CashProductView => Boolean(p)).filter(p => category === "all" || categoryOf(p) === category);
  const locker = (full?.locker ?? []).filter((i): i is CashLockerView => Boolean(i));
  const bag = inventory.displayed?.items.filter(item => item.slot > 0 && (item.category === 5 || ["pet", "petFood", "petEquip"].includes(cashItemKind(item.itemId)))) ?? [];
  const nameOf = (itemId: number) => app.client.content.itemName(itemId) ?? `아이템 ${itemId}`;
  const pay = async (title: string, price: number): Promise<number | undefined> => {
    const options = [{ label: `캐시 ${formatNumber(price)}`, value: 0, ok: nx >= BigInt(price) }, { label: `시럽 포인트 ${formatNumber(price)}`, value: 1, ok: points >= BigInt(price) }].filter(option => option.ok);
    if (options.length === 0) { await ui.modals.alert(title, "잔액이 부족합니다."); return undefined; }
    const value = await ui.modals.show<number>({ title, text: "결제 수단을 고르세요.", cancel: -1, buttons: [...options.map((option, index) => ({ label: option.label, value: option.value, primary: index === 0 })), { label: "취소", value: -1 }] });
    return value >= 0 ? value : undefined;
  };
  const buy = async (product: CashProductView) => {
    const currency = await pay(`${product.name ?? nameOf(product.itemId)} 구매`, product.price);
    if (currency !== undefined && !store.submit(CashPetAction.Purchase, { sn: product.sn, currency })) ui.toasts.notice("busy");
  };
  const expand = async (category: number) => {
    const currency = await pay(`${BAG_TABS[category - 1].label} 가방 4칸 확장`, SLOT_PRICE);
    if (currency !== undefined && !store.submit(CashPetAction.IncreaseSlots, { value: category, currency })) ui.toasts.notice("busy");
  };
  // 미리보기: 현재 착용 장비 중 미리 볼 장비와 같은 칸을 빼고 더한다(로컬 표시 전용)
  const rules = inventory.rules;
  const worn = inventory.displayed?.items.filter(item => item.slot < 0).sort((a, b) => b.slot - a.slot).map(item => item.itemId) ?? [];
  const previewSlots = preview !== undefined ? itemDef(rules, preview)?.equipSlots ?? [] : [];
  const equips = preview !== undefined && previewSlots.length ? [...worn.filter(id => !itemDef(rules, id)?.equipSlots.some(slot => previewSlots.includes(slot))), preview] : worn;
  const look = app.lookOf(app.client.session.character, equips);
  return (
    <div class="cashshop" data-testid="scene-cashshop">
      <header class="cashshop-head">
        <h1>캐시샵</h1>
        <p class="cashshop-note">캐릭터는 지금 맵에 머문 채 이용합니다. 다른 서버로 옮겨 가지 않으며, 필드 화면만 잠시 멈춥니다.</p>
        <div class="cashshop-balance" data-testid="cash-balance"><span>캐시 <b>{formatNumber(nx)}</b></span><span>시럽 포인트 <b>{formatNumber(points)}</b></span></div>
        <button type="button" class="button" data-testid="cashshop-exit" onClick={() => app.closeCashShop()}>나가기</button>
      </header>
      <div class="cashshop-body">
        <aside class="cashshop-preview lobby-panel">
          <h3>미리보기</h3>
          <AvatarPortrait assets={app.assets} look={look} width={180} height={240} scale={2.4} />
          <p class="dim">{preview !== undefined ? `${nameOf(preview)}을(를) 입혀 본 모습입니다.` : "장비 상품을 누르면 입혀 볼 수 있습니다."}</p>
          {preview !== undefined && <button type="button" class="button small" onClick={() => setPreview(undefined)}>되돌리기</button>}
        </aside>
        <main class="cashshop-products lobby-panel">
          <Tabs tabs={CATEGORIES} active={category} onChange={setCategory} label="상품 분류" />
          <div class="cashshop-grid" data-testid="cash-products">
            {!full && <p class="dim">상품 목록을 받는 중입니다.</p>}
            {products.map(product => {
              const itemId = product.packageItems?.length ? product.packageItems[0] : product.itemId;
              const equip = (itemDef(rules, product.itemId)?.equipSlots.length ?? 0) > 0;
              return (
                <div key={product.sn} class={`cash-card${preview === product.itemId ? " selected" : ""}`} data-testid={`cash-product-${product.sn}`} onClick={() => equip && setPreview(product.itemId)}>
                  <IconSlot icon={ui.icons?.itemSet(itemId)} tooltip={() => <ItemTooltip item={tooltipOf(app, itemId)} icons={ui.icons} />} />
                  <div class="cash-card-name">{product.name ?? nameOf(product.itemId)}</div>
                  <div class="cash-card-meta">
                    {product.packageItems?.length ? `${product.packageItems.length}종 묶음` : `${product.count}개`} · {product.periodDays > 0 ? `${product.periodDays}일` : "기간 제한 없음"}
                  </div>
                  <div class="cash-card-price">{formatNumber(product.price)}</div>
                  <button type="button" class="button small primary" data-testid={`cash-buy-${product.sn}`} disabled={busy} onClick={event => { event.stopPropagation(); void buy(product); }}>구매</button>
                </div>
              );
            })}
          </div>
        </main>
        <aside class="cashshop-side lobby-panel">
          <Tabs tabs={[{ id: "locker", label: `보관함 ${locker.length}` }, { id: "bag", label: `가방 ${bag.length}` }] as const} active={side} onChange={setSide} label="보관함·가방" />
          <div class="social-list cashshop-list" data-testid={side === "locker" ? "cash-locker" : "cash-bag"}>
            {side === "locker" && locker.length === 0 && <p class="dim">계정 보관함이 비었습니다. 산 상품은 여기로 들어옵니다.</p>}
            {side === "locker" && locker.map(entry => (
              <div key={entry.instanceId} class="shop-row">
                <IconSlot icon={ui.icons?.itemSet(entry.itemId)} quantity={entry.quantity} />
                <div class="shop-text"><div>{nameOf(entry.itemId)}</div><div class="dim">{entry.expiresAt > 0n ? `${new Date(Number(entry.expiresAt)).toLocaleDateString("ko-KR")}까지` : `${entry.quantity}개`}</div></div>
                <button type="button" class="button small primary" data-testid="cash-withdraw" disabled={busy} onClick={() => { if (!store.submit(CashPetAction.Withdraw, { instanceId: entry.instanceId })) ui.toasts.notice("busy"); }}>가방으로</button>
              </div>
            ))}
            {side === "bag" && bag.length === 0 && <p class="dim">가방에 캐시 아이템이 없습니다.</p>}
            {side === "bag" && bag.map(item => {
              const kind = cashItemKind(item.itemId), hint = cashItemHint(kind);
              return (
                <div key={item.instanceId} class="shop-row">
                  <IconSlot icon={ui.icons?.itemSet(item.itemId)} quantity={item.quantity} />
                  <div class="shop-text"><div>{nameOf(item.itemId)}</div>{hint && <div class="dim">{hint}</div>}</div>
                  {hint && kind !== "petEquip" && kind !== "appearance" && kind !== "gachapon" && <button type="button" class="button small" disabled={busy} onClick={() => void useCashItem(app, item)}>사용</button>}
                  <button type="button" class="button small" data-testid="cash-deposit" disabled={busy} onClick={() => { if (!store.submit(CashPetAction.Deposit, { instanceId: item.instanceId })) ui.toasts.notice("busy"); }}>보관함으로</button>
                </div>
              );
            })}
          </div>
          <h4>가방 칸 확장</h4>
          <div class="cashshop-slots">
            {BAG_TABS.map((tab, index) => <button key={tab.id} type="button" class="button small" disabled={busy} onClick={() => void expand(index + 1)}>{tab.label} +4</button>)}
          </div>
          <p class="dim">한 번에 4칸 · {formatNumber(SLOT_PRICE)}</p>
        </aside>
      </div>
      {cash.pending && !cash.notFound && <div class="cashshop-status">처리 중…</div>}
      {cash.notFound && <div class="cashshop-status">처리 결과를 찾지 못했습니다. <button type="button" class="button small" onClick={() => store.retry()}>다시 보내기</button> <button type="button" class="button small" onClick={() => store.cancel()}>취소</button></div>}
    </div>
  );
}
