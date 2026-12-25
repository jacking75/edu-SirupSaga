// 다른 캐릭터 정보 조회(S9 CharacterInfoQuery → CharacterInfoView, CL17 캐릭터 정보 창). DOM을 다루지 않는다.
// - 서버는 같은 맵 같은 baseline에서 보이는 캐릭터만, 세션당 하나씩, 간격 제한을 두고 답한다(FramePresentation.AcceptCharacterInfo).
// - 응답은 QueryId로 짝짓는다. 다른 QueryId·맵이 바뀐 뒤의 응답은 버린다. 8초 안에 답이 없으면 실패로 둔다(읽기 전용 조회라 재전송하지 않는다).
import type { CharacterInfoView } from "../../../generated/protocol/CharacterInfoView";
import type { CommandBinding } from "../GameState";
import { StoreBase } from "../Store";

export interface CharacterInfoTarget { slot: number; generation: number; name?: string }
export interface CharacterInfo {
  name: string; level: number; job: number; fame: number; guildName: string; equipment: { slot: number; itemId: number }[];
}
export interface CharacterInfoState {
  target: CharacterInfoTarget | undefined;
  /** "idle" | "waiting" | "done" | "failed" */
  phase: "idle" | "waiting" | "done" | "failed";
  info: CharacterInfo | undefined;
  /** 실패 서버 코드(InfoRateLimited·TargetNotFound 등) 또는 timeout */
  code: string | undefined;
}
export type CharacterInfoSender = (value: CommandBinding & { queryId: string; targetSlot: number; targetGeneration: number }) => void;

const TIMEOUT_MS = 8000;

export class CharacterInfoStore extends StoreBase<CharacterInfoState> {
  private queryId: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly send: CharacterInfoSender | undefined, private readonly binding: () => CommandBinding | undefined) {
    super({ target: undefined, phase: "idle", info: undefined, code: undefined });
  }

  /** 조회를 보낸다. 보낼 수 없으면 false */
  query(target: CharacterInfoTarget): boolean {
    const key = this.binding();
    if (!key || !this.send || this.state.phase === "waiting") return false;
    this.queryId = crypto.randomUUID();
    this.publish({ target, phase: "waiting", info: undefined, code: undefined });
    this.send({ ...key, queryId: this.queryId, targetSlot: target.slot, targetGeneration: target.generation });
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.state.phase === "waiting") { this.queryId = undefined; this.publish({ ...this.state, phase: "failed", code: "timeout" }); } }, TIMEOUT_MS);
    return true;
  }

  receive(view: CharacterInfoView): void {
    if (!this.queryId || view.queryId !== this.queryId) return;
    this.queryId = undefined;
    if (this.timer) clearTimeout(this.timer);
    if (!view.accepted) { this.publish({ ...this.state, phase: "failed", code: view.code ?? "InfoUnavailable" }); return; }
    this.publish({ ...this.state, phase: "done", code: undefined, info: {
      name: view.name ?? "", level: view.level, job: view.job, fame: view.fame, guildName: view.guildName ?? "",
      equipment: (view.equipment ?? []).filter((e): e is NonNullable<typeof e> => Boolean(e)).map(e => ({ slot: e.slot, itemId: e.itemId }))
    } });
  }

  /** 맵 이동·세션 종료 */
  clear(): void {
    this.queryId = undefined;
    if (this.timer) clearTimeout(this.timer);
    this.publish({ target: undefined, phase: "idle", info: undefined, code: undefined });
  }
}
