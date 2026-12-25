// 펫 창(CL22 4번). 가방의 펫(500xxxx)을 장착·해제하고, 장착한 펫의 레벨·친밀도·포만감을 보이며 먹이 주기·상호작용·이름 바꾸기를 한다.
// 상태는 CashPetFull(펫 actor)이 정한다. 상호작용은 포만감 50 이상·15초 간격이 서버 조건이다. 친밀도 단계표는 서버 CashPetRules.PetLevel과 같다.
import type { App } from "../../app/App";
import { CashPetAction } from "../../state/stores/CashPetStore";
import { useUi } from "../core/GameRoot";
import { Gauge } from "../core/Gauge";
import { IconSlot } from "../core/IconSlot";
import { useStore } from "../useStore";
import { PET_FOOD } from "./cashItems";
import { renamePet } from "./PetName";

const CLOSENESS = [0, 1, 100, 300, 600, 1000, 1800, 3100, 5000, 8000, 12000, 17000, 22000, 28000];
/** 상호작용 6종(서버 Interact 0~5). 이름은 자체 결정이다. */
const INTERACTIONS = ["쓰다듬기", "칭찬하기", "놀아 주기", "손!", "앉아!", "엎드려!"];

export function PetStatusWindow({ app }: { app: App }) {
  const ui = useUi();
  const store = app.client.state.cashPet;
  const cash = useStore(store);
  const inventory = useStore(app.client.state.inventory);
  const full = cash.full, busy = !store.ready;
  const items = inventory.displayed?.items.filter(item => item.slot > 0) ?? [];
  const bagPets = items.filter(item => Math.floor(item.itemId / 10000) === 500);
  const own = full?.pets?.find(pet => pet?.ownerCharacterId === store.characterIdValue) ?? undefined;
  const food = items.find(item => item.itemId === PET_FOOD);
  const send = (action: CashPetAction, fields: Parameters<typeof store.submit>[1]) => { if (!store.submit(action, fields)) ui.toasts.notice("busy"); };
  const nextAt = own ? CLOSENESS[Math.min(CLOSENESS.length - 1, own.level + 1)] : 0, prevAt = own ? CLOSENESS[Math.min(CLOSENESS.length - 1, own.level)] : 0;
  return (
    <div class="pet-window" data-testid="pet-status">
      {own ? (
        <section class="pet-card" data-testid="pet-equipped">
          <IconSlot icon={ui.icons?.itemSet(own.itemId)} />
          <div class="pet-info">
            <div class="pet-name">{own.name} <span class="dim">Lv.{own.level}</span></div>
            <div class="pet-gauge"><span>친밀도</span><Gauge kind="exp" value={Math.max(0, own.closeness - prevAt)} max={Math.max(1, nextAt - prevAt)} label={`${own.closeness}`} height={10} /></div>
            <div class="pet-gauge"><span>포만감</span><Gauge kind="hp" value={own.fullness} max={100} label={`${own.fullness} / 100`} height={10} /></div>
            {own.expiresAt > 0n && <div class="dim">기간 {new Date(Number(own.expiresAt)).toLocaleDateString("ko-KR")}까지</div>}
          </div>
          <div class="pet-actions">
            <button type="button" class="button small" data-testid="pet-feed" disabled={busy || !food || own.fullness >= 100} title={!food ? "펫 먹이가 없습니다" : own.fullness >= 100 ? "배가 부릅니다" : ""} onClick={() => send(CashPetAction.FeedPet, { instanceId: food!.instanceId })}>먹이 주기</button>
            <button type="button" class="button small" disabled={busy || own.fullness < 50} title={own.fullness < 50 ? "포만감이 50 이상이어야 합니다" : ""}
              onClick={event => { const at = ui.toLogical(event.clientX, event.clientY) ?? { x: 0, y: 0 }; ui.menu.show(at.x, at.y, INTERACTIONS.map((label, value) => ({ label, action: () => send(CashPetAction.InteractPet, { instanceId: own.instanceId, value }) })), "상호작용"); }}>상호작용</button>
            <button type="button" class="button small" disabled={busy} onClick={() => void renamePet(app, own.name ?? "")}>이름 바꾸기</button>
            <button type="button" class="button small" data-testid="pet-unequip" disabled={busy} onClick={() => send(CashPetAction.UnequipPet, { instanceId: own.instanceId })}>해제</button>
          </div>
        </section>
      ) : <p class="dim">장착한 펫이 없습니다.</p>}
      <h4>가방의 펫</h4>
      <div class="social-list">
        {bagPets.length === 0 && <p class="dim">가방에 펫이 없습니다. 캐시샵에서 살 수 있습니다.</p>}
        {bagPets.map(item => (
          <div key={item.instanceId} class="shop-row">
            <IconSlot icon={ui.icons?.itemSet(item.itemId)} />
            <div class="shop-text"><div>{app.client.content.itemName(item.itemId) ?? `펫 ${item.itemId}`}</div>{own?.instanceId === item.instanceId && <div class="dim">장착 중</div>}</div>
            {own?.instanceId !== item.instanceId && <button type="button" class="button small primary" data-testid="pet-equip" disabled={busy} onClick={() => send(CashPetAction.EquipPet, { instanceId: item.instanceId })}>장착</button>}
          </div>
        ))}
      </div>
      {cash.notFound && <div class="window-status">처리 결과를 찾지 못했습니다. <button type="button" class="button small" onClick={() => store.retry()}>다시 보내기</button> <button type="button" class="button small" onClick={() => store.cancel()}>취소</button></div>}
    </div>
  );
}
