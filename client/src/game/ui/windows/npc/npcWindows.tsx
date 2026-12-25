// NPC 창 수명(CL18): 대화 상태(NpcStore page)에 따라 대화·상점·창고 창 중 하나를 연다.
// - 상점(Buy/Sell/Recharge 허용) → npcShop, 창고(Store*/Withdraw* 허용) → npcStorage, 그 밖(퀘스트·택시·외형 포함) → npcDialog.
// - 사용자가 창을 닫으면(×·Esc) Cancel(허용되면)을 보낸다.
// - 서버가 대화를 닫으면(거리 이탈·맵 이동·종료 단계) 창을 닫고 "대화가 종료되었습니다"를 보인다(직접 그만둔 경우 제외).
// - 퀘스트 상태가 진행 중 → 완료로 확정되면(QuestFull) 안내와 완료 효과를 낸다. 시작도 안내한다.
import type { App } from "../../../app/App";
import { NpcAction, type NpcPage, type QuestState } from "../../../../features/npc/types";
import type { UiServices } from "../../core/GameRoot";
import { allows, lastCancelAt, sendNpc } from "./npcCommon";
import { NpcDialogWindow } from "./NpcDialog";
import { NpcShopWindow } from "./NpcShop";
import { StorageWindow } from "./Storage";

export const NPC_WINDOWS = [
  { id: "npcDialog", title: "대화", defaultPos: { x: 383, y: 300 }, size: { width: 600, height: 300 }, body: (app: App) => <NpcDialogWindow app={app} /> },
  { id: "npcShop", title: "상점", defaultPos: { x: 333, y: 120 }, size: { width: 700, height: 470 }, body: (app: App) => <NpcShopWindow app={app} /> },
  { id: "npcStorage", title: "창고", defaultPos: { x: 383, y: 140 }, size: { width: 600, height: 430 }, body: (app: App) => <StorageWindow app={app} /> }
];

function modeOf(page: NpcPage): string {
  if (allows(page, NpcAction.Buy, NpcAction.Sell, NpcAction.Recharge)) return "npcShop";
  if (allows(page, NpcAction.StoreItem, NpcAction.WithdrawItem, NpcAction.StoreMesos, NpcAction.WithdrawMesos)) return "npcStorage";
  return "npcDialog";
}

export function bindNpcWindows(app: App, ui: UiServices): (() => void)[] {
  const npc = app.client.state.npc;
  let current: string | undefined;
  let conversation: string | undefined;
  let quests: Map<number, number> | undefined;
  const offState = npc.subscribe(state => {
    const page = state.page;
    if (page && !page.closed) {
      const mode = modeOf(page);
      if (current !== mode || conversation !== page.conversationId) {
        const previous = current;
        current = mode;
        conversation = page.conversationId;
        ui.windows.open(mode);
        if (previous && previous !== mode) ui.windows.close(previous);
      }
    } else if (current) {
      const closing = current;
      current = undefined;
      conversation = undefined;
      ui.windows.close(closing);
      if (performance.now() - lastCancelAt() > 3000) ui.toasts.notice("npc_conversation_closed");
    }
    // 퀘스트 확정 변화
    // 퀘스트 확정 변화(첫 QuestFull은 기준값만 잡는다)
    if (state.quests) {
      const next = new Map(state.quests.quests.map((quest: QuestState) => [quest.questId, quest.status]));
      if (quests) for (const [questId, status] of next) {
        const before = quests.get(questId) ?? 0;
        if (before === 1 && status === 2) {
          ui.toasts.notice("questCompleted");
          const baseline = app.client.state.world.get().baseline;
          if (baseline) app.client.state.bus.emit({ kind: "effect", source: { slot: baseline.selfSlot, generation: baseline.selfGeneration }, effect: "questDone" });
        } else if (before === 0 && status === 1) ui.toasts.notice("questStarted");
      }
      quests = next;
    }
  });
  const offWindows = ui.windows.subscribe(() => {
    if (!current || ui.windows.isOpen(current)) return;
    // 사용자가 창을 닫았다
    const page = npc.get().page;
    current = undefined;
    conversation = undefined;
    if (page && !page.closed && !sendNpc(app, NpcAction.Cancel)) sendNpc(app, NpcAction.No);
  });
  const offNotices = npc.notices(notice => {
    if (notice.key === "rejected" && notice.code) ui.toasts.notice("rejected", notice.code);
    else if (notice.key === "notFound" || notice.key === "stalled") ui.toasts.notice(notice.key);
  });
  return [offState, offWindows, offNotices];
}
