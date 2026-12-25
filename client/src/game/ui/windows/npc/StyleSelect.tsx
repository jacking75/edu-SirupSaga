// 외형(미용실·성형·피부) 선택(CL18 5번). Style 선택지의 값은 외형 ID다(NpcRules.StyleChoices: 피부 0~9, 얼굴 2만대, 헤어 3만대).
// 고른 값을 현재 확정 외형(NpcFull appearance)에 덮어 아바타 미리보기로 보이고, "이걸로 하기"가 Style(choice)를 보낸다.
// 바뀐 외형은 결과 확정(appearance revision) 뒤에만 필드에 반영된다.
import { useState } from "preact/hooks";
import type { App } from "../../../app/App";
import { NpcAction, type NpcPage } from "../../../../features/npc/types";
import { AvatarPortrait } from "../../core/AvatarPortrait";
import { useStore } from "../../useStore";
import { npcNames, sendNpc } from "./npcCommon";

export function styleOverride(base: { skin: number; face: number; hair: number; gender: number }, value: number) {
  if (value >= 30000) return { ...base, hair: value };
  if (value >= 20000) return { ...base, face: value };
  return { ...base, skin: value };
}

export function StyleSelect({ app, page, blocked }: { app: App; page: NpcPage; blocked: boolean }) {
  const npc = useStore(app.client.state.npc);
  const inv = useStore(app.client.state.inventory);
  const [picked, setPicked] = useState(0);
  const base = npc.appearance ?? app.client.session.character?.appearance;
  const choice = page.choices[Math.min(picked, page.choices.length - 1)];
  const worn = (inv.displayed?.items ?? []).filter(item => item.slot < 0).map(item => item.itemId);
  const look = base && choice ? { ...app.lookOf({ appearance: styleOverride(base, choice.value) }), equips: worn } : undefined;
  return (
    <div class="style-select">
      <AvatarPortrait assets={app.assets} look={look} width={96} height={120} scale={1.8} />
      <div class="style-list">
        {page.choices.map((value, index) => (
          <button key={value.id} type="button" class={`npc-choice${index === picked ? " picked" : ""}`} onClick={() => setPicked(index)}>{plainLabel(value.label, npcNames(app))}</button>
        ))}
        <button type="button" class="button small primary" disabled={blocked || !choice} onClick={() => choice && sendNpc(app, NpcAction.Style, { choice: choice.id })}>이걸로 하기</button>
      </div>
    </div>
  );
}

/** 선택지 라벨의 원본 markup 코드(#b·#k·#m맵#·#t아이템#·#p NPC#)를 평문으로 바꾼다. HTML로 해석하지 않는다. */
export function plainLabel(label: string, names: { item(id: number): string; map(id: number): string; npc(id: number): string }): string {
  return label
    .replace(/#m(\d+)#/g, (_, id: string) => names.map(Number(id)))
    .replace(/#[tz](\d+)#/g, (_, id: string) => names.item(Number(id)))
    .replace(/#p(\d+)#/g, (_, id: string) => names.npc(Number(id)))
    .replace(/#[bkgrdenl]/g, "")
    // 서버 자체 라벨 "맵 104000000 · 80메소"(NpcRules 택시)의 맵 번호
    .replace(/맵 (\d{6,9})/g, (_, id: string) => names.map(Number(id)));
}
