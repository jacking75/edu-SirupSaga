// 캐시 아이템 사용(CL22). 가방 캐시 탭 더블클릭·캐시샵 가방 목록에서 부른다. 효과별로 필요한 입력을 받은 뒤 CashPetUse UseCash를 보낸다.
// 효과 ID와 입력 계약은 서버 CashPetRepository(UseCash)와 같다. 판정(잔여 AP·SP·대상 맵 등)은 서버가 하고 거절 문구는 결과 안내가 띄운다.
import type { App } from "../../app/App";
import type { InventoryItem } from "../../../features/inventory/projection";
import { CashPetAction, TELEPORT_ROCKS } from "../../state/stores/CashPetStore";
import { promptText } from "../core/TextPrompt";
import { skillName } from "./Skills";

export type CashItemKind = "teleport" | "apReset" | "spReset" | "megaphone" | "weather" | "simple" | "petLife" | "nameTag" | "petFood" | "pet" | "petEquip" | "appearance" | "gachapon" | "other";

const PET_EQUIPS = [1812000, 1812001];
export const PET_FOOD = 2120000;
export const NAME_TAG = 5170000;
const STATS = ["STR", "DEX", "INT", "LUK"];

export function cashItemKind(itemId: number): CashItemKind {
  if (itemId === TELEPORT_ROCKS.regular || itemId === TELEPORT_ROCKS.vip) return "teleport";
  if (itemId === 5050000) return "apReset";
  if (itemId >= 5050001 && itemId <= 5050003) return "spReset";
  if (itemId === 5071000 || itemId === 5072000) return "megaphone";
  if (itemId >= 5120000 && itemId <= 5120009) return "weather";
  if (itemId === 5130000) return "simple";
  if (itemId === 5180000) return "petLife";
  if (itemId === NAME_TAG) return "nameTag";
  if (itemId === PET_FOOD) return "petFood";
  if (Math.floor(itemId / 10000) === 500) return "pet";
  if (PET_EQUIPS.includes(itemId)) return "petEquip";
  if (itemId >= 5150000 && itemId < 5160000) return "appearance";
  if (itemId === 5220000 || itemId === 5451000) return "gachapon";
  return "other";
}

/** 가방·캐시샵 목록에 보일 사용 안내(버튼 이름 또는 설명) */
export function cashItemHint(kind: CashItemKind): string {
  return ({ teleport: "순간이동", apReset: "AP 재분배", spReset: "SP 재분배", megaphone: "확성기", weather: "날씨 효과", simple: "사용", petLife: "펫 기간 연장", nameTag: "펫 이름 바꾸기",
    petFood: "펫 먹이 주기", pet: "펫 관리", petEquip: "장비 창에서 착용", appearance: "외형 변경 NPC에게 제시", gachapon: "뽑기 NPC에게 제시", other: "" } as Record<CashItemKind, string>)[kind];
}

/** 더블클릭 사용. 처리했으면 true(입력 창을 연 경우 포함) */
export async function useCashItem(app: App, item: InventoryItem): Promise<boolean> {
  const kind = cashItemKind(item.itemId), cash = app.client.state.cashPet, ui = app.ui;
  const send = (fields: Parameters<typeof cash.submit>[1]) => { if (!cash.submit(CashPetAction.UseCash, { instanceId: item.instanceId, ...fields })) ui.toasts.notice("busy"); };
  switch (kind) {
    case "teleport": ui.windows.open("teleportRock"); return true;
    case "pet": case "petFood": case "nameTag": ui.windows.open("petStatus"); return true;
    case "megaphone": case "weather": {
      const text = await promptText(ui.modals, { title: kind === "megaphone" ? "확성기" : "날씨 효과", text: kind === "megaphone" ? (item.itemId === 5072000 ? "월드 전체에 보낼 말을 입력하세요." : "이 채널에 보낼 말을 입력하세요.") : "맵에 띄울 문구를 입력하세요.", maxLength: 120 });
      if (text) send({ text });
      return true;
    }
    case "apReset": {
      const value = await ui.modals.show<number>({ title: "AP 재분배", text: "올릴 능력치를 고르세요.", cancel: -1, buttons: [...STATS.map((label, index) => ({ label, value: index, primary: index === 0 })), { label: "취소", value: -1 }] });
      if (value < 0) return true;
      const target = await ui.modals.show<number>({ title: "AP 재분배", text: `${STATS[value]}을(를) 올리고 내릴 능력치를 고르세요.`, cancel: -1, buttons: [...STATS.map((label, index) => ({ label, value: index })).filter(button => button.value !== value), { label: "취소", value: -1 }] });
      if (target >= 0) send({ value, targetValue: target });
      return true;
    }
    case "spReset": {
      const ability = app.client.state.ability.get(), rules = ability.rules?.skills ?? [];
      const learned = (ability.displayed ?? ability.snapshot)?.skills.filter(skill => skill.level > 0) ?? [];
      if (learned.length === 0) { ui.toasts.notice("ability_not_learned"); return true; }
      const down = await ui.modals.show<number>({ title: "SP 재분배", text: "SP를 뺄 스킬을 고르세요.", cancel: -1, buttons: [...learned.slice(0, 12).map(skill => ({ label: skillName(rules.find(def => def.skillId === skill.skillId), skill.skillId), value: skill.skillId })), { label: "취소", value: -1 }] });
      if (down < 0) return true;
      const up = await ui.modals.show<number>({ title: "SP 재분배", text: "SP를 넣을 스킬을 고르세요.", cancel: -1, buttons: [...learned.filter(skill => skill.skillId !== down).slice(0, 12).map(skill => ({ label: skillName(rules.find(def => def.skillId === skill.skillId), skill.skillId), value: skill.skillId })), { label: "취소", value: -1 }] });
      if (up >= 0) send({ value: up, targetValue: down });
      return true;
    }
    case "simple": case "petLife":
      if (await ui.modals.confirm(cashItemHint(kind), `${app.client.content.itemName(item.itemId) ?? "아이템"}을(를) 사용합니다.`)) send({});
      return true;
    case "appearance": case "gachapon": ui.toasts.show(`${cashItemHint(kind)}하세요.`); return true;
    default: return false;
  }
}
