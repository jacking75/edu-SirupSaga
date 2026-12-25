// NPC 대화 창(CL18 1·7번). 왼쪽 초상화, 오른쪽 본문(markup), 아래 버튼. 버튼은 AllowedActions로만 정한다.
// Next=다음, Back=이전, Yes/No, Choose=선택지 줄(markup 선택지가 없으면 choices 목록), Number=숫자 입력, Text=문자 입력,
// QuestStart=수락, QuestComplete=완료, QuestForfeit=퀘스트 포기, Cancel=대화 그만하기. 택시도 이 창의 선택지·예/아니오 흐름이다.
// 외형(Style) 단계는 같은 창에 미리보기 선택 목록을 붙인다(StyleSelect).
import { useState } from "preact/hooks";
import type { App } from "../../../app/App";
import { NpcAction } from "../../../../features/npc/types";
import { useUi } from "../../core/GameRoot";
import { useStore } from "../../useStore";
import { hasChoiceNodes, NpcMarkup } from "../../npc/markupRenderer";
import { ACTION_LABEL, npcNames, NpcPortrait, sendNpc } from "./npcCommon";
import { plainLabel, StyleSelect } from "./StyleSelect";

/** 버튼 줄에 두는 행동(선택·상점·창고·외형은 각자 화면에서 보낸다) */
const BUTTON_ACTIONS = [NpcAction.Back, NpcAction.No, NpcAction.Yes, NpcAction.QuestForfeit, NpcAction.QuestStart, NpcAction.QuestComplete, NpcAction.Next, NpcAction.Cancel];

export function NpcDialogWindow({ app }: { app: App }) {
  const ui = useUi();
  const npc = useStore(app.client.state.npc);
  const page = npc.page;
  const [number, setNumber] = useState("");
  const [text, setText] = useState("");
  if (!page) return <p class="dim">대화를 기다리는 중…</p>;
  const allowed = page.allowedActions;
  const blocked = npc.blocked || page.closed;
  const choose = (value: number) => sendNpc(app, NpcAction.Choose, { choice: value });
  const numberValid = /^\d+$/.test(number) && BigInt(number) >= page.minNumber && BigInt(number) <= page.maxNumber;
  const textValid = new TextEncoder().encode(text).length <= page.maxTextBytes;
  return (
    <div class="npc-dialog" data-testid="npc-dialog">
      <div class="npc-dialog-main">
        <div class="npc-dialog-side">
          <NpcPortrait app={app} npcId={page.npcId} size={112} />
          <div class="npc-dialog-name">{npcNames(app).npc(page.npcId)}</div>
        </div>
        <div class="npc-dialog-body">
          {page.title && !/^NPC \d+$/.test(page.title) && <div class="npc-dialog-title">{page.title}</div>}
          <NpcMarkup nodes={page.markup} names={npcNames(app)} icons={ui.icons} choose={choose} choiceEnabled={!blocked && allowed.includes(NpcAction.Choose)} />
          {allowed.includes(NpcAction.Choose) && !hasChoiceNodes(page.markup) && page.choices.length > 0 && (
            <div class="npc-choices">
              {page.choices.map(choice => <button key={choice.id} type="button" class="npc-choice" disabled={blocked} data-testid={`npc-choice-${choice.id}`} onClick={() => choose(choice.id)}>{plainLabel(choice.label, npcNames(app))}</button>)}
            </div>
          )}
          {allowed.includes(NpcAction.Style) && <StyleSelect app={app} page={page} blocked={blocked} />}
          {allowed.includes(NpcAction.Number) && (
            <div class="npc-input-row">
              <input class="input" inputMode="numeric" value={number} placeholder={`${page.minNumber} ~ ${page.maxNumber}`} aria-invalid={number !== "" && !numberValid}
                onInput={event => setNumber((event.currentTarget as HTMLInputElement).value.replace(/[^\d]/g, ""))} />
              <button type="button" class="button small primary" disabled={blocked || !numberValid} onClick={() => sendNpc(app, NpcAction.Number, { number: BigInt(number) })}>확인</button>
            </div>
          )}
          {allowed.includes(NpcAction.Text) && (
            <div class="npc-input-row">
              <input class="input" value={text} maxLength={page.maxTextBytes} aria-invalid={!textValid} onInput={event => setText((event.currentTarget as HTMLInputElement).value)} />
              <button type="button" class="button small primary" disabled={blocked || !textValid} onClick={() => sendNpc(app, NpcAction.Text, { text })}>보내기</button>
            </div>
          )}
        </div>
      </div>
      <div class="npc-buttons">
        {BUTTON_ACTIONS.filter(action => allowed.includes(action)).map(action => (
          <button key={action} type="button" class={`button small${action === NpcAction.Next || action === NpcAction.Yes || action === NpcAction.QuestStart || action === NpcAction.QuestComplete ? " primary" : ""}`}
            disabled={blocked || (action === NpcAction.Back && !page.canBack)} data-testid={`npc-action-${action}`} onClick={() => sendNpc(app, action)}>{ACTION_LABEL[action]}</button>
        ))}
      </div>
    </div>
  );
}
