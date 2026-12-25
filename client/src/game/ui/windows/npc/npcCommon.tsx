// NPC 창 공통(CL18): 대화 의도(NpcIntent) 만들기, 이름 조회, 초상화.
// 버튼은 NpcDialogView.AllowedActions로만 정한다. 허용되지 않은 행동·대기 중에는 보내지 않는다(서버 확정 결과만 표시).
import type { App } from "../../../app/App";
import { NpcAction, type NpcIntent, type NpcPage } from "../../../../features/npc/types";
import { useUi } from "../../core/GameRoot";
import type { MarkupNames } from "../../npc/markupRenderer";
import { EMPTY_GUID } from "../common";

export const ACTION_LABEL: Partial<Record<NpcAction, string>> = {
  [NpcAction.Next]: "다음", [NpcAction.Back]: "이전", [NpcAction.Yes]: "예", [NpcAction.No]: "아니오",
  [NpcAction.QuestStart]: "수락", [NpcAction.QuestComplete]: "완료", [NpcAction.QuestForfeit]: "퀘스트 포기", [NpcAction.Cancel]: "대화 그만하기"
};

let cancelAt = 0;
/** 마지막으로 직접 대화를 그만둔 시각(종료 안내를 다시 보이지 않게) */
export const lastCancelAt = (): number => cancelAt;

/** 허용된 행동이면 의도를 보낸다. 보냈으면 true */
export function sendNpc(app: App, action: NpcAction, extra: Partial<Omit<NpcIntent, "operationId" | "conversationId" | "expectedStepId" | "action">> = {}): boolean {
  const store = app.client.state.npc;
  const state = store.get();
  const page = state.page, inventory = state.inventory;
  if (!page || page.closed || !inventory || !page.allowedActions.includes(action)) return false;
  if (state.blocked) { app.ui.toasts.notice("busy"); return false; }
  if (action === NpcAction.Cancel || action === NpcAction.No) cancelAt = performance.now();
  store.submit({
    conversationId: page.conversationId, expectedStepId: page.stepId, action, choice: 0, number: 0n, text: "", itemInstanceId: EMPTY_GUID,
    quantity: 0, mesosAmount: 0n, expectedInventoryRevision: inventory.revision, expectedStorageRevision: page.storage?.revision ?? 0n, ...extra
  });
  return true;
}

export function npcNames(app: App): MarkupNames {
  const content = app.client.content;
  return {
    item: id => content.itemName(id) ?? `아이템 ${id}`,
    map: id => content.map(id)?.name ?? `맵 ${id}`,
    npc: id => (content.npc(id)?.name as string | undefined) ?? `NPC ${id}`
  };
}

export const allows = (page: NpcPage | undefined, ...actions: NpcAction[]): boolean => Boolean(page && actions.some(action => page.allowedActions.includes(action)));

/** NPC 초상화(visual index portrait, 없으면 전신 그림) */
export function NpcPortrait({ app, npcId, size = 120 }: { app: App; npcId: number; size?: number }) {
  const ui = useUi();
  const lookup = app.assets?.index.npc(npcId);
  const setName = lookup?.entry?.portrait ?? lookup?.set.name;
  const style = setName ? ui.icons?.style(setName, size) : undefined;
  return <div class="npc-portrait" style={{ width: `${size}px`, height: `${size}px` }}>{style && <div style={style} />}</div>;
}
