// 메뉴 버튼(CL15 4번, 4.1절 하단 오른쪽 위 줄): 캐시샵·이벤트·캐릭터(장비/아이템/능력치/스킬/퀘스트/펫)·커뮤니티(친구/파티/길드…)·설정(옵션)·메뉴(시스템 메뉴, CL25).
// 하위 메뉴는 우클릭 메뉴(ContextMenu)로 버튼 위에 연다. 아직 만들지 않은 창(CL17~CL25)은 "아직 열 수 없는 창"으로 안내한다.
import type { WindowId } from "../../sim/KeyBindings";
import { useUi } from "../core/GameRoot";
import type { MenuItem } from "../core/ContextMenu";

export interface MenuActions {
  openWindow(id: WindowId | "cashShop" | "events" | "settings" | "messenger" | "minigame" | "personalShop" | "returns" | "trade" | "petStatus"): void;
  /** 시스템 메뉴(CL25) */
  systemMenu(): void;
}

export function MenuButtons({ actions }: { actions: MenuActions }) {
  const ui = useUi();
  const popup = (event: MouseEvent, title: string, items: MenuItem[]) => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = ui.toLogical(rect.left, rect.top) ?? { x: 0, y: 0 };
    ui.menu.show(at.x, Math.max(0, at.y - 30 * items.length - 30), items, title);
  };
  const button = (label: string, testId: string, onClick: (event: MouseEvent) => void) => (
    <button type="button" class="hud-menu-button" data-testid={testId} onClick={event => onClick(event as unknown as MouseEvent)}>{label}</button>
  );
  return (
    <div class="hud-menu" data-testid="hud-menu">
      {button("캐시샵", "menu-cash", () => actions.openWindow("cashShop"))}
      {button("이벤트", "menu-event", () => actions.openWindow("events"))}
      {button("캐릭터", "menu-character", event => popup(event, "캐릭터", [
        { label: "장비 (E)", action: () => actions.openWindow("equipment") },
        { label: "아이템 (I)", action: () => actions.openWindow("inventory") },
        { label: "능력치 (S)", action: () => actions.openWindow("stats") },
        { label: "스킬 (K)", action: () => actions.openWindow("skills") },
        { label: "퀘스트 (Q)", action: () => actions.openWindow("quests") },
        { label: "펫", action: () => actions.openWindow("petStatus") }
      ]))}
      {button("커뮤니티", "menu-community", event => popup(event, "커뮤니티", [
        { label: "친구 (B)", action: () => actions.openWindow("buddy") },
        { label: "파티 (P)", action: () => actions.openWindow("party") },
        { label: "길드 (G)", action: () => actions.openWindow("guild") },
        { label: "메신저", action: () => actions.openWindow("messenger") },
        { label: "미니게임", action: () => actions.openWindow("minigame") },
        { label: "교환", action: () => actions.openWindow("trade") },
        { label: "내 개인상점", action: () => actions.openWindow("personalShop") },
        { label: "반환함", action: () => actions.openWindow("returns") }
      ]))}
      {button("설정", "menu-settings", () => actions.openWindow("settings"))}
      {button("메뉴", "menu-system", () => actions.systemMenu())}
    </div>
  );
}
