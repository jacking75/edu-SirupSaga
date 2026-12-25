// 운영(GM) 명령 store(CL25 3번). 기존 개발 도구 `features/community/admin-controller.ts`의 명령 규칙을 DOM 없이 옮겼다.
// 공지·월드 메시지 읽기와 5초 Full 조회는 WorldNoticeStore가 하고, 이 store는 같은 WorldAdminFull로 권한·명령 목록을 보며 명령을 보낸다.
// - 권한 판단은 서버가 한다. Full `authorized`와 `commands`가 있을 때만 화면에 노출한다.
// - 작업은 한 번에 하나(PendingIntent "admin", 새로고침을 넘어 보존). 결과 줄은 마지막 WorldAdminResult의 lines다.
// - 완료: 자기 자산을 바꾸는 명령(레벨·아이템·스킬 등, 대상이 비었거나 나)은 인벤토리·능력 Full의 operationId가 같은 명령으로 바뀐 뒤,
//   그 밖의 명령은 Full lastOperationId에 반영된 뒤 끝난다. 처음 Full을 받으면 남은 명령 결과를 읽기 전용으로 묻는다.
import { WorldAdminIntent } from "../../../generated/protocol/WorldAdminIntent";
import type { WorldAdminFull } from "../../../generated/protocol/WorldAdminFull";
import type { WorldAdminResult } from "../../../generated/protocol/WorldAdminResult";
import type { MapBaseline } from "../../../features/world/projection";
import type { CommandBinding } from "../GameState";
import { PendingIntent } from "../PendingOperation";
import { StoreBase } from "../Store";
import type { WorldAdminSender } from "./WorldNoticeStore";

const EMPTY = "00000000-0000-0000-0000-000000000000";
const adminIntent = (): WorldAdminIntent => Object.assign(new WorldAdminIntent(), { name: "", arguments: "", targetName: "" });
/** 자기 인벤토리·능력 Full이 따라 바뀌는 명령(기존 controller 목록) */
const LOCAL_ASSET_COMMANDS = new Set(["kill", "revive", "hp", "mp", "setMaxHP", "setMaxMP", "str", "dex", "int", "luk", "exp", "gexp", "ap", "sp", "level", "levelup", "job", "item", "mesos", "loadout", "questFinish", "questUntil", "questReset", "skillLv", "maxSkills", "resetSkills"]);

export interface AdminState {
  full: WorldAdminFull | undefined;
  pending: WorldAdminIntent | undefined;
  pendingState: "waiting" | "notFound" | "settled";
  lastResult: WorldAdminResult | undefined;
}

export interface AdminDeps {
  /** 자기 인벤토리·능력 Full의 마지막 operationId */
  inventoryOperation(): string | undefined;
  abilityOperation(): string | undefined;
  selfName(): string;
}

export class AdminStore extends StoreBase<AdminState> {
  private readonly pendingIntent = new PendingIntent("admin", adminIntent, ["expectedSettingsVersion"]);
  private baseline: MapBaseline | undefined;
  private character = "";
  private generation = 0n;
  private recovered = false;

  constructor(private readonly send: WorldAdminSender, private readonly deps: AdminDeps) {
    super({ full: undefined, pending: undefined, pendingState: "settled", lastResult: undefined });
  }

  get ownPending(): boolean { return Boolean(this.pendingIntent.intent); }
  /** 운영 명령을 쓸 수 있는 계정(서버 판정)이고 명령 목록이 있다 */
  get authorized(): boolean { return Boolean(this.state.full?.authorized && this.state.full.commands?.some(Boolean)); }

  session(generation: bigint, characterId: string): void {
    this.generation = generation; this.character = characterId; this.pendingIntent.session(characterId); this.clear();
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : baseline;
    if (next?.baselineId === this.baseline?.baselineId && next?.ownerEpoch === this.baseline?.ownerEpoch) return;
    this.baseline = next; this.recovered = false;
    this.refresh({ full: undefined });
  }

  clear(): void { this.baseline = undefined; this.recovered = false; this.refresh({ full: undefined, lastResult: undefined }); }

  full(value: WorldAdminFull): void {
    const b = this.baseline, current = this.state.full;
    if (!this.matches(value) || value.characterId !== this.character || value.worldId !== b?.worldId || value.channelId !== b?.channelId || value.mapId !== b?.mapId || value.instanceId !== b?.instanceId) return;
    if (current && (value.settingsVersion < current.settingsVersion || value.map && current.map && value.map.revision < current.map.revision)) return;
    this.refresh({ full: value });
    this.settle();
    if (!this.recovered) { this.recovered = true; this.query(); }
  }

  result(value: WorldAdminResult): void {
    if (!this.matches(value) || value.operationId !== this.pendingIntent.intent?.operationId) return;
    this.pendingIntent.result(value.operationId, value.code, value.accepted);
    this.refresh({ lastResult: value });
    this.notify({ key: value.accepted ? "committed" : value.code === "NotFound" ? "notFound" : "rejected", code: value.code ?? "", accepted: value.accepted });
    this.settle();
  }

  /** 자산 Full이 바뀌었다(자기 자산 명령의 완료를 다시 확인한다) */
  assetsChanged(): void { this.settle(); }

  /** 명령을 보낸다. 권한·입장·대기 상태가 맞지 않으면 false */
  submit(name: string, args: string, targetName: string): boolean {
    const key = this.binding();
    if (!key || !this.authorized || this.pendingIntent.intent) return false;
    const intent = Object.assign(adminIntent(), { operationId: crypto.randomUUID(), name, arguments: args, targetId: EMPTY, targetName, expectedSettingsVersion: this.state.full?.settingsVersion ?? 0n });
    this.pendingIntent.begin(intent);
    this.send(key, intent, false, false);
    this.refresh({});
    return true;
  }

  query(): void { const key = this.binding(), intent = this.pendingIntent.intent; if (key && intent) this.send(key, intent, true, false); }
  retry(): void { const key = this.binding(), intent = this.pendingIntent.intent; if (key && intent && this.pendingIntent.state === "notFound") { this.pendingIntent.begin(intent); this.send(key, intent, false, false); this.refresh({}); } }
  cancel(): void { if (this.pendingIntent.state === "notFound") { this.pendingIntent.finish(); this.refresh({}); } }

  private settle(): void {
    const intent = this.pendingIntent.intent, full = this.state.full;
    if (!full) return;
    const self = !intent?.targetName || intent.targetName === full.characterId || intent.targetName.trim().toLowerCase() === this.deps.selfName().trim().toLowerCase();
    const localAsset = Boolean(intent && self && LOCAL_ASSET_COMMANDS.has(intent.name ?? ""));
    if (!localAsset || this.deps.inventoryOperation() === intent!.operationId && this.deps.abilityOperation() === intent!.operationId) this.pendingIntent.full(full.lastOperationId);
    this.refresh({});
  }

  private binding(): CommandBinding | undefined {
    const b = this.baseline;
    return b && this.generation > 0n ? { mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch } : undefined;
  }

  private matches(value: { baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }): boolean {
    const b = this.binding();
    return Boolean(b) && value.baselineId === b!.baselineId && value.sessionGeneration === b!.sessionGeneration && value.ownerEpoch === b!.ownerEpoch;
  }

  private refresh(value: Partial<AdminState>): void {
    this.publish({ ...this.state, ...value, pending: this.pendingIntent.intent, pendingState: this.pendingIntent.state });
  }
}
