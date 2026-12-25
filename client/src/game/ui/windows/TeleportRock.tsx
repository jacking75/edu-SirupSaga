// 순간이동 돌 창(CL21 8번). 일반(5칸)·VIP(10칸) 저장 맵 목록을 보이고 현재 맵 저장(AddTeleportMap)·삭제(DeleteTeleportMap)·
// 이동(UseCash, 해당 순간이동의 돌 소비)을 한다. 목록·revision은 CashPetFull이 정하고, 이동 가능 여부는 서버가 판정한다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import { CashPetAction, EMPTY_TELEPORT_MAP, TELEPORT_ROCKS } from "../../state/stores/CashPetStore";
import { useUi } from "../core/GameRoot";
import { Tabs } from "../core/Tabs";
import { useStore } from "../useStore";

type Kind = "regular" | "vip";
const TABS = [{ id: "regular", label: "일반" }, { id: "vip", label: "VIP" }] as const;

export function TeleportRockWindow({ app }: { app: App }) {
  const ui = useUi();
  const store = app.client.state.cashPet;
  const cash = useStore(store);
  const inventory = useStore(app.client.state.inventory);
  const world = useStore(app.client.state.world);
  const [tab, setTab] = useState<Kind>("regular");
  const full = cash.full;
  const kind = tab === "regular" ? 0 : 1;
  const maps = (tab === "regular" ? full?.regularTeleportMaps : full?.vipTeleportMaps) ?? [];
  const rockId = TELEPORT_ROCKS[tab];
  const rocks = inventory.displayed?.items.filter(item => item.slot > 0 && item.itemId === rockId) ?? [];
  const rockCount = rocks.reduce((sum, item) => sum + item.quantity, 0);
  const busy = !store.ready;
  const mapName = (id: number) => app.client.content.map(id)?.name ?? `맵 ${id}`;
  const currentMap = world.baseline?.mapId;
  const send = (ok: boolean) => { if (!ok) ui.toasts.notice("busy"); };
  const used = maps.filter(map => map !== EMPTY_TELEPORT_MAP).length;
  return (
    <div class="teleport-window" data-testid="teleport-rock">
      <Tabs tabs={TABS} active={tab} onChange={setTab} label="순간이동 종류" />
      <div class="teleport-head">
        <span>{app.client.content.itemName(rockId) ?? "순간이동의 돌"} {rockCount}개 · 저장 {used}/{maps.length}</span>
        <button type="button" class="button small primary" data-testid="teleport-save" disabled={busy || currentMap === undefined || maps.includes(currentMap ?? -1) || used >= maps.length}
          onClick={() => send(store.submit(CashPetAction.AddTeleportMap, { value: kind }))}>현재 맵 저장</button>
      </div>
      <ol class="teleport-list">
        {maps.map((map, index) => (
          <li key={`${tab}:${index}`} class="teleport-row" data-testid={`teleport-slot-${index}`}>
            {map === EMPTY_TELEPORT_MAP ? <span class="dim">빈 칸</span> : <>
              <span class="teleport-map">{mapName(map)}{map === currentMap ? <span class="dim"> (현재 맵)</span> : null}</span>
              <button type="button" class="button small primary" disabled={busy || rocks.length === 0 || map === currentMap}
                onClick={() => void ui.modals.confirm("순간이동", `${mapName(map)}(으)로 이동합니다. 순간이동의 돌 1개를 사용합니다.`).then(ok => { if (ok) send(store.submit(CashPetAction.UseCash, { instanceId: rocks[0].instanceId, value: map })); })}>이동</button>
              <button type="button" class="button small" disabled={busy} onClick={() => send(store.submit(CashPetAction.DeleteTeleportMap, { value: kind, targetValue: map }))}>삭제</button>
            </>}
          </li>
        ))}
      </ol>
      {!full && <p class="dim">저장 목록을 받는 중입니다.</p>}
      {rocks.length === 0 && full && <p class="dim">이동하려면 가방에 {app.client.content.itemName(rockId) ?? "순간이동의 돌"}이(가) 있어야 합니다.</p>}
      {cash.notFound && (
        <div class="window-status">
          처리 결과를 찾지 못했습니다. <button type="button" class="button small" onClick={() => store.retry()}>다시 보내기</button> <button type="button" class="button small" onClick={() => store.cancel()}>취소</button>
        </div>
      )}
    </div>
  );
}
