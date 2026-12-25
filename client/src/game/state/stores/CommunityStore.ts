// 메신저(Communication 창, 최대 3명)·명성(CL20). 공통 규칙은 P14Store.
import { CommunityIntent } from "../../../generated/protocol/CommunityIntent";
import type { CommunityFull } from "../../../generated/protocol/CommunityFull";
import type { CommunityResult } from "../../../generated/protocol/CommunityResult";
import type { CommunicationWindowView } from "../../../generated/protocol/CommunicationWindowView";
import { P14Store, type P14Sender } from "./P14Store";
import { EMPTY_GUID } from "./RoomStore";

/** CommunityIntent.action(서버 CommunityContracts.CommunityAction) */
export enum CommunityAction { CreateWindow = 0, InviteWindow = 1, JoinWindow = 2, RejectWindow = 3, LeaveWindow = 4, WindowChat = 5, RefreshAppearance = 6, FameUp = 7, FameDown = 8 }

const communityIntent = (): CommunityIntent => Object.assign(new CommunityIntent(), { targetName: "", text: "" });

export class CommunityStore extends P14Store<CommunityFull, CommunityIntent, CommunityResult> {
  constructor(send: P14Sender<CommunityIntent>, every: (ms: number, fn: () => void) => () => void) {
    super("community", communityIntent, ["expectedRevision"], send, every);
  }

  /** 내가 들어 있는 메신저 창 */
  myWindow(): CommunicationWindowView | undefined {
    const self = this.characterId;
    return this.state.full?.windows?.find(w => w?.members?.some(m => m?.characterId === self)) ?? undefined;
  }

  submit(action: CommunityAction, fields: Partial<CommunityIntent> = {}): boolean {
    const window = this.myWindow();
    return this.sendIntent({ action, windowId: window?.windowId ?? EMPTY_GUID, expectedRevision: window?.revision ?? 0n, targetId: EMPTY_GUID, ...fields });
  }
}
