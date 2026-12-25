import type { ChannelView } from "../../generated/api";
import { TransferUse } from "../../generated/protocol/TransferUse";
import { TransferResult } from "../../generated/protocol/TransferResult";
import type { MapBaseline } from "../world/projection";

// 이동의 소유권 응답과 완전한 새 snapshot을 모두 받은 뒤 조작을 다시 허용한다.
export class TransferController {
  private readonly panel: HTMLElement;
  private baseline?: MapBaseline;
  private generation = 0n;
  private enabled = false;
  private channels: ChannelView[] = [];
  private intent?: TransferUse;
  private committed?: TransferResult;
  private activated = false;
  private installed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private lastResult?: TransferResult;
  constructor(host: HTMLElement, private readonly available: () => boolean,
    private readonly send: (intent: TransferUse) => void, private readonly freeze: () => void,
    private readonly rebind: (result: TransferResult) => void, private readonly resume: () => void,
    private readonly reconnect: () => void) {
    this.panel = document.createElement("section"); this.panel.className = "panel transfer-panel";
    this.panel.innerHTML = `<h2>채널 이동</h2><div class="toolbar"><label>목적 채널 <select id="transfer-channel"><option value="">목적 채널을 선택한다.</option></select></label><button id="change-channel" disabled>선택 채널로 이동</button></div><p id="transfer-status" role="status">입장 후 목적 채널을 명시적으로 선택한다.</p>`;
    host.append(this.panel);
    this.select.addEventListener("change", () => this.render());
    this.button.addEventListener("click", () => { const channel = Number(this.select.value); if (channel > 0) this.begin(channel, this.baseline?.mapId ?? 0, ""); });
  }
  private get select(): HTMLSelectElement { return this.panel.querySelector("#transfer-channel")!; }
  private get button(): HTMLButtonElement { return this.panel.querySelector("#change-channel")!; }
  private status(text: string): void { this.panel.querySelector("#transfer-status")!.textContent = text; }
  get busy(): boolean { return Boolean(this.intent); }
  session(generation: bigint, enabled: boolean): void { this.clear(); this.generation = generation; this.enabled = enabled; this.render(); }
  configure(channels: ChannelView[]): void { this.channels = channels; this.options(); }
  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const changed = baseline?.channelId !== this.baseline?.channelId;
    this.baseline = baseline; this.installed = Boolean(baseline) && !loading;
    if (changed && !this.busy) this.options(); else this.render();
  }
  portal(targetMapId: number, portalId: string): void { if (this.baseline) this.begin(this.baseline.channelId, targetMapId, portalId); }
  private begin(channel: number, map: number, portal: string): void {
    const key = this.baseline;
    if (!key || !this.enabled || this.busy || !this.installed || !this.available()) return;
    if (!portal && key.instanceId !== "00000000-0000-0000-0000-000000000000") return;
    if (!portal && !this.channels.some(v => v.channelId === channel && channel !== key.channelId && v.state === "open" && v.active + v.pending < v.capacity)) return;
    this.intent = Object.assign(new TransferUse(), { transferId: crypto.randomUUID(), targetChannelId: channel, targetMapId: map, portalId: portal, mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.generation });
    this.committed = undefined; this.activated = false; this.installed = false;
    this.freeze(); this.status("목적지를 준비하고 소유권 인계를 기다리는 중이다."); this.render(); this.send(this.intent);
    this.timer = setTimeout(() => { if (this.intent) { this.status("이동 확인이 지연됐다. 연결을 정리하고 채널을 다시 명시적으로 선택한다."); this.reconnect(); } }, 30000);
  }
  result(value: TransferResult): void {
    if (!this.intent && value.state === "Pending" && value.code === "ServerWarp") {
      const key = this.baseline;
      if (!key || !this.enabled || value.channelId !== key.channelId || value.worldId !== key.worldId || value.ownerEpoch !== key.ownerEpoch || value.sessionGeneration !== this.generation) throw new Error("서버 이동의 현재 채널 또는 소유권이 다르다.");
      this.intent = Object.assign(new TransferUse(), { transferId: value.transferId, targetChannelId: value.channelId, targetMapId: value.mapId, portalId: "", mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.generation });
      this.committed = undefined; this.activated = false; this.installed = false; this.freeze();
      this.timer = setTimeout(() => { if (this.intent) this.reconnect(); }, 30000);
    }
    if (!this.intent || value.transferId !== this.intent.transferId || value.sessionGeneration !== this.generation) return;
    this.lastResult = value;
    if (value.state === "Pending") { this.status("목적지를 준비하고 소유권 인계를 기다리는 중이다."); this.render(); return; }
    if (value.accepted && (value.state === "OwnerTransferred" || value.state === "Activated")) {
      if (value.channelId !== this.intent.targetChannelId || value.ownerEpoch <= this.intent.ownerEpoch) throw new Error("인계 결과의 목적 채널 또는 소유권이 다르다.");
      if (!this.committed) { this.committed = value; this.rebind(value); }
      else if (value.ownerEpoch !== this.committed.ownerEpoch || value.routeEpoch !== this.committed.routeEpoch) throw new Error("인계 활성화의 소유권이 다르다.");
      this.activated ||= value.state === "Activated";
      this.status(this.activated ? "새 맵과 자산 상태를 확인하는 중이다." : "새 소유권을 확정했다. 목적지 활성화를 기다리는 중이다."); this.render(); return;
    }
    if (value.state === "Resolved" && value.accepted && !this.committed) {
      this.installed = Boolean(this.baseline); this.finish(); this.status("이미 확정된 이동이다. 현재 맵 상태를 유지한다."); return;
    }
    if (value.state === "Rejected" || value.state === "Cancelled") {
      if (this.committed) throw new Error("확정된 소유권 인계가 취소됐다.");
      this.installed = Boolean(this.baseline); this.finish(); this.status(`이동을 완료하지 못했다. ${value.code}다.`);
    }
  }
  settle(assetsReady: boolean): void {
    this.render();
    if (!this.intent || !this.committed || !this.activated || !this.installed || !assetsReady || this.baseline?.ownerEpoch !== this.committed.ownerEpoch || this.baseline.channelId !== this.committed.channelId || this.baseline.mapId !== this.committed.mapId || this.baseline.instanceId !== this.committed.instanceId) return;
    const channel = this.baseline.channelId; this.finish(); this.status(`${channel}채널의 새 맵과 자산 상태를 확인했다.`);
  }
  private finish(): void { if (this.timer) clearTimeout(this.timer); this.timer = undefined; this.intent = undefined; this.committed = undefined; this.activated = false; this.options(); this.resume(); }
  clear(): void { if (this.timer) clearTimeout(this.timer); this.timer = undefined; this.intent = undefined; this.committed = undefined; this.activated = false; this.installed = false; this.baseline = undefined; this.enabled = false; this.status("입장 후 목적 채널을 명시적으로 선택한다."); this.options(); }
  private options(): void {
    this.select.replaceChildren(new Option("목적 채널을 선택한다.", ""), ...this.channels.filter(v => v.channelId !== this.baseline?.channelId).map(v => { const option = new Option(`${v.channelId}채널 · ${v.active}+예약${v.pending}/${v.capacity}`, String(v.channelId)); option.disabled = v.state !== "open" || v.active + v.pending >= v.capacity; return option; })); this.render();
  }
  private render(): void {
    this.select.disabled = !this.enabled || !this.baseline || this.busy || this.baseline.instanceId !== "00000000-0000-0000-0000-000000000000";
    this.button.disabled = this.select.disabled || !this.installed || !this.select.value || !this.available();
    if (import.meta.env.MODE === "verification") Object.assign(window, { sirupSagaTransfer: { pending: this.intent, lastResult: this.lastResult, activated: this.activated, installed: this.installed } });
  }
}
