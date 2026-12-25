// 미니게임 방(오목·같은 그림 찾기, CL20). 공통 규칙은 P14Store. 차례·승패·판은 RoomFull만 따른다(화면이 예측하지 않는다).
import { RoomIntent } from "../../../generated/protocol/RoomIntent";
import type { RoomFull } from "../../../generated/protocol/RoomFull";
import type { RoomResult } from "../../../generated/protocol/RoomResult";
import type { MiniGameRoomView } from "../../../generated/protocol/MiniGameRoomView";
import { P14Store, type P14Sender } from "./P14Store";

export const EMPTY_GUID = "00000000-0000-0000-0000-000000000000";

/** RoomIntent.action(서버 GameRoomContracts.RoomAction) */
export enum RoomAction {
  Create = 0, Invite = 1, RejectInvitation = 2, Join = 3, Watch = 4, Leave = 5, Chat = 6, Ready = 7, Unready = 8, Start = 9, Kick = 10,
  Move = 11, PickCard = 12, Skip = 13, RequestTie = 14, ReplyTie = 15, Forfeit = 16, RequestUndo = 17, ReplyUndo = 18, RequestExit = 19, CancelExit = 20
}
export enum MiniGameKind { Omok = 0, Cards = 1 }

// C# non-null 문자열 계약을 조회·명령·복구 요청에 같게 유지한다(기존 개발 도구와 같음).
const roomIntent = (): RoomIntent => Object.assign(new RoomIntent(), { title: "", password: "", targetName: "", text: "" });

export class RoomStore extends P14Store<RoomFull, RoomIntent, RoomResult> {
  constructor(send: P14Sender<RoomIntent>, every: (ms: number, fn: () => void) => () => void) {
    super("room", roomIntent, ["generation", "expectedRevision"], send, every);
  }

  /** 내가 앉았거나 관전 중인 방 */
  myRoom(): MiniGameRoomView | undefined {
    const self = this.characterId;
    return this.state.full?.rooms?.find(r => r?.players?.some(p => p?.characterId === self) || r?.observers?.includes(self)) ?? undefined;
  }

  /** 방 작업. 내 방이 있으면 그 방의 roomId·generation·revision을 쓴다(입장·관전·거절은 대상 방을 fields로 넘긴다). */
  submit(action: RoomAction, fields: Partial<RoomIntent> = {}): boolean {
    const room = this.myRoom();
    return this.sendIntent({ action, roomId: room?.roomId ?? EMPTY_GUID, generation: room?.generation ?? 0n, expectedRevision: room?.revision ?? 0n, targetId: EMPTY_GUID, ...fields });
  }
}
