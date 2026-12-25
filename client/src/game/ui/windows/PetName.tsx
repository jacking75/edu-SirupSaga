// 펫 이름 바꾸기(CL22 4번). 가방의 펫 이름표(5170000) 1개를 쓰겠다는 확인과 새 이름 입력을 받아 CashPetUse RenamePet을 보낸다.
// 이름 규칙은 서버 CashPetRules.PetName과 같다(앞뒤 공백 제거 뒤 1~12자, 글자·숫자만).
import type { App } from "../../app/App";
import { CashPetAction } from "../../state/stores/CashPetStore";
import { promptText } from "../core/TextPrompt";
import { NAME_TAG } from "./cashItems";

export const petNameProblem = (value: string): string | undefined => {
  const name = value.trim().normalize("NFKC");
  return name.length < 1 || name.length > 12 ? "이름은 1~12자입니다." : /^[\p{L}\p{N}]+$/u.test(name) ? undefined : "글자와 숫자만 쓸 수 있습니다.";
};

export async function renamePet(app: App, currentName: string): Promise<void> {
  const ui = app.ui;
  const tag = app.client.state.inventory.get().displayed?.items.find(item => item.slot > 0 && item.itemId === NAME_TAG);
  if (!tag) { ui.toasts.show("펫 이름표가 있어야 이름을 바꿀 수 있습니다."); return; }
  const name = await promptText(ui.modals, { title: "펫 이름 바꾸기", text: `펫 이름표 1개를 사용합니다. 지금 이름: ${currentName}`, maxLength: 12, initial: currentName, validate: petNameProblem });
  if (!name) return;
  if (!app.client.state.cashPet.submit(CashPetAction.RenamePet, { instanceId: tag.instanceId, text: name.normalize("NFKC") })) ui.toasts.notice("busy");
}
