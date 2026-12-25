// 월드 공지·확성기·월드 메시지(CL15 공지 띠). 기존 개발 도구 WorldAdminController의 읽기 경로만 옮겼다(운영 명령은 CL25 GM 창).
// - 입장 중 5초마다 읽기 전용 WorldAdminUse(requestFull)로 WorldAdminFull을 묻는다.
// - 맵 바인딩·캐릭터·월드·채널·맵·instance가 맞고 settingsVersion·맵 revision이 뒤로 가지 않는 Full만 받는다.
import { WorldAdminIntent } from "../../../generated/protocol/WorldAdminIntent";
import type { WorldAdminFull } from "../../../generated/protocol/WorldAdminFull";
import type { MapBaseline } from "../../../features/world/projection";
import { StoreBase } from "../Store";
import type { CommandBinding } from "../GameState";

const POLL_MS = 5000;

export interface WorldNotice { id: string; kind: string; text: string; createdAt: bigint }
export interface WorldNoticeState { message: string; notices: readonly WorldNotice[]; full: WorldAdminFull | undefined }

export type WorldAdminSender = (binding: CommandBinding, intent: WorldAdminIntent, readOnly: boolean, requestFull: boolean) => void;

export class WorldNoticeStore extends StoreBase<WorldNoticeState> {
  private character = "";
  private generation = 0n;
  private baseline: MapBaseline | undefined;
  private readonly stopPolling: () => void;

  constructor(private readonly send: WorldAdminSender, every: (ms: number, fn: () => void) => () => void) {
    super({ message: "", notices: [], full: undefined });
    this.stopPolling = every(POLL_MS, () => this.request());
  }

  session(generation: bigint, characterId: string): void { this.generation = generation; this.character = characterId; this.clear(); }
  clear(): void { this.baseline = undefined; this.publish({ message: "", notices: [], full: undefined }); }
  dispose(): void { this.stopPolling(); }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : baseline;
    if (next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch) return;
    this.baseline = next;
    // 맵을 옮겨도 이미 받은 월드 공지는 그대로 보인다. 다음 Full이 새 바인딩으로 갱신한다.
    if (next) this.request();
  }

  full(value: WorldAdminFull): void {
    const b = this.baseline, current = this.state.full;
    if (!b || value.baselineId !== b.baselineId || value.sessionGeneration !== this.generation || value.ownerEpoch !== b.ownerEpoch) return;
    if (value.characterId !== this.character || value.worldId !== b.worldId || value.channelId !== b.channelId || value.mapId !== b.mapId || value.instanceId !== b.instanceId) return;
    if (current && (value.settingsVersion < current.settingsVersion || value.map && current.map && value.map.revision < current.map.revision && current.mapId === value.mapId)) return;
    const notices = (value.notices ?? []).filter(notice => notice && notice.text).map(notice => ({ id: notice!.noticeId, kind: notice!.kind ?? "", text: notice!.text ?? "", createdAt: notice!.createdAt }));
    this.publish({ message: value.message ?? "", notices, full: value });
  }

  private request(): void {
    const b = this.baseline;
    if (!b || this.generation === 0n) return;
    const intent = Object.assign(new WorldAdminIntent(), { name: "", arguments: "", targetName: "" });
    this.send({ mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch }, intent, true, true);
  }
}
