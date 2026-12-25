// 방(교환·상점·미니게임) 요청 보내기. 플레이어 메뉴의 게임 초대와 미니게임 창이 함께 쓴다(미니게임 창은 지연 로딩이라 따로 둔다).
import type { App } from "../../app/App";
import type { RoomIntent } from "../../../generated/protocol/RoomIntent";
import type { RoomAction } from "../../state/stores/RoomStore";

export function sendRoom(app: App, action: RoomAction, fields: Partial<RoomIntent> = {}): boolean {
  if (app.client.state.rooms.submit(action, fields)) return true;
  app.ui.toasts.notice(app.client.state.rooms.get().full ? "busy" : "chatNotReady");
  return false;
}
