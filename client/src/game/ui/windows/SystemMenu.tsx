// 시스템 메뉴(CL25 1번). Esc(열린 창이 없을 때)·메뉴 버튼으로 연다.
// 채널 변경·옵션·키 설정·GM 도구(권한 계정만)·로그아웃(저장 뒤 캐릭터 선택으로)·게임 종료(저장 뒤 월드 선택으로).
// 로그아웃·게임 종료는 기존 LeaveWorld 저장이 확정돼 소켓이 닫힌 뒤 장면을 옮긴다(App.leaveField).
import type { App } from "../../app/App";
import { useUi } from "../core/GameRoot";
import { useStore } from "../useStore";

export function SystemMenuWindow({ app }: { app: App }) {
  const ui = useUi();
  useStore(app.client.state.admin);
  const transfer = useStore(app.client.transfer);
  const open = (id: string) => { ui.windows.close("systemMenu"); ui.windows.open(id); };
  const leave = (title: string, text: string, next: "character" | "world") => {
    ui.windows.close("systemMenu");
    void ui.modals.confirm(title, text).then(ok => { if (ok) app.leaveField(next); });
  };
  const busy = transfer.phase !== "idle";
  return (
    <div class="system-menu" data-testid="system-menu">
      <button type="button" class="button" data-testid="sys-channel" disabled={busy} onClick={() => open("channelChange")}>채널 변경</button>
      <button type="button" class="button" data-testid="sys-options" onClick={() => open("options")}>옵션</button>
      <button type="button" class="button" data-testid="sys-keys" onClick={() => open("keyConfig")}>키 설정</button>
      {app.client.state.admin.authorized && <button type="button" class="button" data-testid="sys-gm" onClick={() => open("gmPanel")}>GM 도구</button>}
      <hr />
      <button type="button" class="button" data-testid="sys-logout" disabled={busy} onClick={() => leave("로그아웃", "저장하고 캐릭터 선택으로 돌아갑니다.", "character")}>로그아웃</button>
      <button type="button" class="button" data-testid="sys-exit" disabled={busy} onClick={() => leave("게임 종료", "저장하고 월드 선택으로 돌아갑니다.", "world")}>게임 종료</button>
    </div>
  );
}
