// 정식 클라이언트 앱(CL14): 장면 흐름·렌더 루프·자산·로비 배경·필드를 묶는다.
//   타이틀(자산·콘텐츠 확인) → 로그인 → 월드 → 채널(명시 선택 필수) → 캐릭터(선택·생성·삭제) → 게임 시작(ticket) → 로딩 → 필드
// - 로딩은 SessionMachine 진행(Hello·인증·MapEnter·snapshot)과 자산 준비(공용 atlas·맵 visual)·자산 store 준비를 한 막대로 보이고,
//   모두 끝나야 필드로 간다. 30초를 넘기면 연결을 정리하고 채널 선택으로 돌아간다.
// - 만석·점검·예약 만료는 채널 선택으로 돌아가 문구를 보인다. 다른 채널로 자동 입장하지 않는다.
// - 채널·서버 인계(CL23): 인계가 시작되면 필드를 유지한 채 로딩 장면을 보이고, 새 baseline·자산 store가 준비되면 필드로 돌아간다.
//   거절되면 현재 맵(필드)으로 돌아가 원인을 알린다.
// - 필드에서 연결이 끊기면 채널 선택으로 돌아가 "서버와 연결이 끊어졌습니다" 창을 띄운다. 인계 중이었으면 같은 채널 재접속을 제안한다(Recovery.ts).
import { beginPlaytestSession, recordPlaytest } from "../playtest";
import { bindSyrupPlaytest } from "../state/syrup/playtest";
import type { ContentPreview } from "../../content";
import type { AppearanceOptionSet, CharacterView } from "../../generated/api";
import { ProtocolHash } from "../../generated/protocol/PacketContract";
import { loadAssetMeta, type AssetMeta } from "../assets/AssetManifest";
import { AudioManager } from "../audio/AudioManager";
import { onAudioUnlocked, sharedAudioContext } from "./audioUnlock";
import { VisualIndex } from "../assets/VisualIndex";
import { ApiError } from "../net/errors";
import type { AvatarLook } from "../render/avatar/AvatarParts";
import { Renderer } from "../render/Renderer";
import { RenderLoop, type FrameInfo } from "../render/RenderLoop";
import { LOBBY_MAP_ID, LobbyBackdrop } from "../render/scenes/LobbyBackdrop";
import { ControlSystem, type ControlUi } from "../sim/ControlSystem";
import { keyLabel } from "../sim/KeyBindings";
import { KeyBindingsStore } from "../sim/KeyBindingsStore";
import { PredictionDriver } from "../sim/PredictionDriver";
import { StoreBase } from "../state/Store";
import { createUiServices, type UiServices } from "../ui/core/GameRoot";
import { characterLook, FieldScene, loadFieldAssets, type FieldAssets } from "./FieldScene";
import { GameClient } from "./GameClient";
import { SceneRouter, type SceneId } from "./SceneRouter";
import type { Viewport } from "./Viewport";
import { closeKey, recoverableTransfer } from "./Recovery";
import { SettingsStore, type DisplaySettings } from "./settings";
import { parseResolution } from "./resolution";
import { SfxTable } from "../audio/SfxTable";
import { messageOf, noticeText } from "../ui/messages.ko";

/** 로비 장면 BGM(CL16) */
const LOBBY_BGM = "bgm/town-forest-1";

/** 이동 복구가 필요 없는 인계(목적지가 살아 있거나 이미 끝났다) */
const RESUME_FINISHED = ["transfer_target_still_live", "transfer_resume_already_consumed", "transfer_not_found", "transfer_state_invalid"];

/** 로딩 시간 상한(4.2절·CL14 9번) */
export const LOADING_TIMEOUT_MS = 30_000;

export interface BootState {
  progress: number;
  label: string;
  done: boolean;
  /** 자산 묶음이 현재 content hash로 만들어졌는지(아니면 새로고침 안내) */
  assetsOutdated: boolean;
  error?: string;
  versions: { protocol: string; content?: string; assets?: string };
}

export interface LoadingState { progress: number; label: string; mapName?: string; /** 인계 로딩 제목(CL23) */ title?: string; /** 목적지 맵 지역(visual index maps[].region, 지역별 로딩 그림) */ region?: string }

export interface AppOptions {
  viewport: Viewport;
  /** 개발 장면이 가짜 서버로 바꾼 클라이언트 */
  client?: GameClient;
  /** 개발 장면: 타이틀을 건너뛴다 */
  start?: SceneId;
}

export class App {
  readonly viewport: Viewport;
  readonly ui: UiServices;
  readonly client: GameClient;
  readonly router: SceneRouter;
  readonly boot = new BootStore();
  readonly loading = new LoadingStore();
  renderer: Renderer | undefined;
  assets: FieldAssets | undefined;
  backdrop: LobbyBackdrop | undefined;
  field: { scene: FieldScene; control: ControlSystem; driver: PredictionDriver } | undefined;
  /** 사망 확인 창 등 조작을 막는 UI가 떠 있다 */
  blockingUi = false;
  /** 필드 HUD(CL15)가 등록하는 조작 UI(창 키·채팅) */
  hudUi: Partial<ControlUi> = {};
  /** 채팅 입력 열기(귓속말 대상 지정, CL19). HUD가 채운다 */
  chatUi: { whisper(name: string): void } | undefined;
  /** 미니맵 element를 붙일 곳(FieldScene이 맵마다 붙이고 HUD MinimapPanel이 자리를 잡는다) */
  minimapHost: HTMLElement | undefined;
  /** 캐릭터별 키 설정(퀵슬롯·키 설정 창이 함께 쓴다, CL17) */
  readonly keys: KeyBindingsStore;
  /** BGM·효과음(CL16 → CL24) */
  audio: AudioManager | undefined;
  /** 사용자 설정(음량 CL24, 표시·조작 옵션 CL25). localStorage에 저장한다 */
  readonly settings = new SettingsStore();
  private meta: AssetMeta | undefined;
  get assetMeta(): AssetMeta | undefined { return this.meta; }
  /** 맵의 지역 이름(지역별 로딩 그림). 맵을 아직 모르면 undefined */
  private regionOf(mapId: number | undefined): string | undefined {
    return mapId === undefined ? undefined : this.meta?.index.maps?.[String(mapId)]?.region;
  }
  private loop: RenderLoop | undefined;
  private loadingTimer: ReturnType<typeof setTimeout> | undefined;
  private fieldCleanup: (() => void)[] = [];

  constructor(options: AppOptions) {
    this.viewport = options.viewport;
    this.ui = createUiServices(options.viewport.space);
    this.client = options.client ?? new GameClient();
    this.keys = new KeyBindingsStore(this.client.input);
    this.router = new SceneRouter(options.start ?? "title");
    this.router.subscribe(state => this.onScene(state.scene));
    this.client.session.onExpired = () => this.onSessionExpired();
    this.client.status.subscribe(status => this.onStatus(status.phase, status.error, status.wasInWorld, status.closeCode));
    this.client.transfer.subscribe(state => this.onTransfer(state.phase, state.kind, state.targetChannelId));
    this.client.transfer.notices(notice => {
      // 소유권 확정 전 거절: 현재 맵에 남는다
      if (notice.key === "rejected") { if (this.transferLoading) { this.transferLoading = false; this.router.go("field"); } this.ui.toasts.notice("rejected", notice.code); }
      else if (notice.key === "timeout") this.ui.toasts.notice("transferDelayed");
    });
    window.addEventListener("beforeunload", event => {
      if (!this.inField) return;
      event.preventDefault();
      event.returnValue = "";
    });
  }

  /** 렌더러·루프를 만들고 타이틀 준비(자산 메타·콘텐츠·공용 자산·로비 배경)를 시작한다. */
  async start(): Promise<void> {
    try {
      this.renderer = new Renderer(this.viewport.canvas, this.viewport.fit);
      this.viewport.onChange(fit => this.renderer?.applyFit(fit));
      this.loop = new RenderLoop({ onFrame: info => this.frame(info), onTick: () => this.tick() });
      this.loop.start();
    } catch (error) {
      console.error("렌더러를 만들지 못했다", error);
    }
    this.viewport.canvas.addEventListener("click", this.onCanvasClick);
    // 표시 옵션(CL25): 해상도·최대 FPS·필드 표시
    // 처음 해상도는 main.ts가 정한다(주소 `?res` 우선). 옵션을 바꾸면 그때 적용한다.
    const applyDisplay = (display: DisplaySettings, resolutionToo: boolean) => {
      const resolution = parseResolution(display.resolution);
      if (resolutionToo && resolution && (resolution.width !== this.viewport.fit.width || resolution.height !== this.viewport.fit.height)) this.viewport.setResolution(resolution);
      if (this.loop) this.loop.maxFps = display.maxFps;
      this.field?.scene.applyDisplay(display);
    };
    applyDisplay(this.settings.get().display, false);
    this.settings.subscribe(settings => applyDisplay(settings.display, true));
    await this.prepare();
  }

  // ---- 타이틀 준비 ----

  private async prepare(): Promise<void> {
    const boot = this.boot;
    boot.set({ progress: 5, label: "게임 파일을 확인하는 중" });
    try {
      const [meta, preview] = await Promise.all([
        loadAssetMeta().then(value => { boot.set({ progress: Math.max(boot.get().progress, 25) }); return value; }),
        this.client.loadContent().then(value => { boot.set({ progress: Math.max(boot.get().progress, 40), label: "게임 정보를 받는 중" }); return value; })
      ]);
      this.meta = meta;
      this.audio = new AudioManager(meta, sharedAudioContext);
      const applyAudio = () => { const audio = this.settings.get().audio; this.audio?.setVolumes(audio, audio.muteWhenHidden); };
      applyAudio();
      this.settings.subscribe(applyAudio);
      onAudioUnlocked(() => this.audio?.resume());
      // 탭이 숨겨지면 BGM을 줄인다(설정), UI 버튼은 누를 때 딸깍 소리
      document.addEventListener("visibilitychange", () => this.audio?.setHidden(document.hidden));
      document.addEventListener("click", event => { if ((event.target as Element | null)?.closest?.("button")) this.audio?.playSfx("sfx/ui-click", 0.5); }, true);
      this.bindWindowSounds();
      this.applySceneBgm(this.router.scene);
      this.ui.setIcons(meta, new VisualIndex(meta.index));
      boot.set({ assetsOutdated: meta.manifest.contentHash !== preview.contentHash, versions: { protocol: ProtocolHash.slice(0, 12), content: preview.contentHash.slice(0, 12), assets: meta.manifest.assetVersion } });
      boot.set({ progress: 55, label: "그림을 불러오는 중" });
      // 저해상도 그림 옵션(CL27)이면 고배율 화면에서도 1x atlas를 쓴다
      this.assets = await loadFieldAssets(this.settings.get().display.lowTextures ? 1 : this.viewport.fit.atlasScale, meta);
      boot.set({ progress: 80, label: "배경을 준비하는 중" });
      await this.createBackdrop(preview);
      boot.set({ progress: 100, label: "준비 완료", done: true });
    } catch (error) {
      boot.set({ error: error instanceof Error ? error.message : String(error), label: "서버에 연결하지 못했습니다" });
    }
  }

  private async createBackdrop(preview: ContentPreview): Promise<void> {
    const map = preview.maps.find(value => value.mapId === LOBBY_MAP_ID) ?? preview.maps[0];
    if (!this.renderer || !this.assets || !map) return;
    this.backdrop = await LobbyBackdrop.create(this.renderer, this.assets, map);
    this.backdrop.setView(this.router.scene, true);
  }

  // ---- 장면 ----

  private leaveIntent: "channel" | "login" | "character" | "world" | undefined;
  /** 인계 로딩 중(필드를 유지한 로딩 장면) */
  private transferLoading = false;

  /** 인계가 시작되면 필드를 유지한 채 로딩 장면으로 간다(CL23 1·2번). 끝은 updateLoading이 필드로 돌려보낸다. */
  private onTransfer(phase: string, kind: string | undefined, channelId: number | undefined): void {
    if (phase === "idle" || this.transferLoading || !this.inField || !this.field) return;
    this.transferLoading = true;
    const channel = this.client.session.get().channels.find(value => value.channelId === channelId);
    this.loading.set({ progress: 5, label: "목적지를 준비하는 중", mapName: undefined, title: kind === "channel" ? `${channel?.number ?? channelId}채널로 이동하는 중` : undefined });
    this.router.go("loading");
    const update = () => this.updateLoading();
    const offs = [this.client.status.subscribe(update), this.client.transfer.subscribe(update), this.client.state.world.subscribe(update), this.client.state.inventory.subscribe(update), this.client.state.combat.subscribe(update), this.client.state.ability.subscribe(update)];
    const poll = setInterval(update, 100);
    this.router.own(() => { offs.forEach(off => off()); clearInterval(poll); this.transferLoading = false; });
  }

  /** 필드 연결이 살아 있는 장면(필드·캐시샵) */
  get inField(): boolean { return this.router.scene === "field" || this.router.scene === "cashShop"; }

  /** 캐시샵 장면(CL22): 필드에서만 연다. 필드 연결·store는 그대로 두고 렌더·조작만 멈춘다. */
  openCashShop(): void { if (this.router.scene === "field" && this.field) this.router.go("cashShop"); }
  closeCashShop(): void { if (this.router.scene === "cashShop") this.router.go("field"); }

  private onScene(scene: SceneId): void {
    if (scene === "cashShop") { this.client.input.setEnabled(false); this.ui.windows.useProfile(undefined); return; }
    this.backdrop?.setView(scene);
    this.applySceneBgm(scene);
    if (scene !== "character" && scene !== "create") this.backdrop?.setCharacters([]);
    this.client.input.setEnabled(scene === "field");
    // 눌린 뒤 비활성화된 채 사라진 버튼(게임 시작)에 포커스가 남으면 Chrome이 키 입력을 보내지 않는다. 필드에서는 캔버스로 옮긴다.
    if (scene === "field") this.focusCanvas();
    if (scene !== "field" && scene !== "loading" && this.field) this.disposeField();
    if (scene === "field") this.ui.windows.useProfile(this.client.state.identity?.characterId);
    else this.ui.windows.useProfile(undefined);
  }

  /** 로비 장면은 마을 곡, 필드는 맵 BGM(frame에서 맵 visual로 고른다), 로딩은 이전 곡을 잇는다. */
  private applySceneBgm(scene: SceneId): void {
    if (scene !== "field" && scene !== "loading") this.audio?.playBgm(LOBBY_BGM);
  }

  private focusCanvas(): void {
    const canvas = this.viewport.canvas;
    if (canvas.tabIndex < 0 && !canvas.hasAttribute("tabindex")) canvas.tabIndex = -1;
    canvas.focus({ preventScroll: true });
  }

  /** 캐릭터 외형(생성 옵션 번호) */
  lookOf(character: { appearance: { skin: number; face: number; hair: number; gender: number } } | undefined, equips: readonly number[] = []): AvatarLook {
    const options = this.client.session.get().appearances;
    return { ...characterLook(character?.appearance, options), equips };
  }

  /** 캐릭터 선택 장면: 착용 장비(인벤토리 API의 slot < 0) */
  async equipmentOf(character: CharacterView): Promise<number[]> {
    const inventory = await this.client.api.inventory<{ items: { slot: number; itemId: number }[] }>(character.characterId);
    return inventory.items.filter(item => item.slot < 0).sort((a, b) => b.slot - a.slot).map(item => item.itemId);
  }

  async loadAppearances(): Promise<AppearanceOptionSet> { return this.client.session.get().appearances ?? this.client.session.loadAppearances(); }

  // ---- 입장 ----

  /** "게임 시작": 선택 채널 ticket → 로딩 장면 */
  async startGame(recovering = false): Promise<void> {
    const session = this.client.session.get();
    if (session.channelId === undefined) { this.router.go("channel", { key: "channel_required" }); return; }
    try {
      this.loading.set({ progress: 5, label: "입장 정보를 받는 중", mapName: undefined });
      await this.client.enter(recovering);
      beginPlaytestSession();
      this.router.go("loading");
      this.beginLoading();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      // 이동 복구(resume)는 목적 노드가 죽은 인계를 잇는 경로다. 목적지가 살아 있거나 이미 끝난 인계면 기록을 지우고
      // 사용자가 고른 같은 채널로 일반 입장한다(채널을 바꾸지 않는다).
      if (recovering && code && RESUME_FINISHED.includes(code)) { this.client.session.forgetTransfer(); await this.startGame(false); return; }
      // 만석·점검·예약 만료는 채널 선택으로 돌아간다(자동 우회 없음).
      if (code && ["channel_full", "channel_closed", "channel_unavailable", "admission_expired", "admission_missing", "channel_required"].includes(code)) {
        void this.client.session.refreshChannels(true).catch(() => undefined);
        this.router.go("channel", { key: code });
      } else this.ui.toasts.notice(code ?? "invalid_request");
    }
  }

  private beginLoading(): void {
    const { client } = this;
    if (!this.renderer || !this.assets) return;
    this.createField();
    const update = () => this.updateLoading();
    const offs = [client.status.subscribe(update), client.state.world.subscribe(update), client.state.inventory.subscribe(update), client.state.combat.subscribe(update), client.state.ability.subscribe(update)];
    const poll = setInterval(update, 100);
    this.router.own(() => { offs.forEach(off => off()); clearInterval(poll); });
    this.loadingTimer = setTimeout(() => {
      if (this.router.scene !== "loading") return;
      client.close();
      this.router.go("channel", { key: "loadingTimeout" });
    }, LOADING_TIMEOUT_MS);
    this.router.own(() => { if (this.loadingTimer) clearTimeout(this.loadingTimer); this.loadingTimer = undefined; });
    update();
  }

  /** 로딩 진행: 세션 단계와 자산·store 준비를 한 막대로(단계별 최소값) */
  private updateLoading(): void {
    if (this.router.scene !== "loading") return;
    const { state, status, preview } = { state: this.client.state, status: this.client.status.get(), preview: this.client.preview };
    const world = state.world.get();
    const transfer = this.client.transfer.get();
    if (this.transferLoading) {
      // 인계: 목적지 준비 → 소유권 확정 → 활성화 → 새 맵·자산 준비
      const steps: [boolean, number, string][] = [
        [transfer.phase === "owner" || transfer.phase === "activated", 35, "새 위치를 확정하는 중"],
        [transfer.phase === "activated", 55, "맵 정보를 받는 중"],
        [Boolean(world.baseline) && !world.loading, 75, "맵 그림을 준비하는 중"],
        [Boolean(this.field?.scene.ready), 90, "캐릭터 정보를 받는 중"]
      ];
      let progress = this.loading.get().progress, label = this.loading.get().label;
      for (const [reached, value, text] of steps) if (reached && value > progress) { progress = value; label = text; }
      const mapName = world.baseline ? preview?.maps.find(map => map.mapId === world.baseline!.mapId)?.name : undefined;
      this.loading.set({ progress, label, mapName, region: this.regionOf(world.baseline?.mapId) });
      if (transfer.phase === "idle" && status.phase === "active" && this.field?.scene.ready && state.inventory.ready && state.combat.ready && state.ability.ready) this.router.go("field");
      return;
    }
    const steps: [boolean, number, string][] = [
      [status.session === "Connecting" || status.session === "Hello", 15, "서버에 연결하는 중"],
      [status.session === "Authenticating", 25, "입장을 확인하는 중"],
      [Boolean(state.identity), 40, "맵에 들어가는 중"],
      [Boolean(world.baseline), 55, "맵 정보를 받는 중"],
      [Boolean(world.baseline) && !world.loading, 70, "맵 그림을 준비하는 중"],
      [Boolean(this.field?.scene.ready), 85, "캐릭터 정보를 받는 중"],
      [state.inventory.ready && state.combat.ready && state.ability.ready, 100, "입장 완료"]
    ];
    let progress = this.loading.get().progress, label = this.loading.get().label;
    for (const [reached, value, text] of steps) if (reached && value > progress) { progress = value; label = text; }
    const mapName = world.baseline ? preview?.maps.find(map => map.mapId === world.baseline!.mapId)?.name : undefined;
    this.loading.set({ progress, label, mapName, region: this.regionOf(world.baseline?.mapId) });
    const ready = status.phase === "active" && this.field?.scene.ready && state.inventory.ready && state.combat.ready && state.ability.ready;
    if (ready) {
      recordPlaytest("field_entered");
      this.router.go("field");
    }
  }

  /**
   * 메뉴의 채널 변경·로그아웃(CL15): 퇴장 저장(LeaveWorld)을 요청하고 소켓이 닫히면 고른 장면으로 간다.
   * 채널 변경은 채널 선택(D1: 같은 월드에서 다시 명시 선택), 로그아웃은 계정 로그아웃 뒤 로그인 화면이다.
   */
  leaveField(next: "channel" | "login" | "character" | "world"): void {
    if (!this.inField || this.client.transfer.busy) return;
    this.leaveIntent = next;
    this.client.leave();
  }

  /**
   * 다른 곳의 로그인 등으로 로그인이 거절되면 로비 장면에서는 로그인으로 간다. 로그인 시도의 401(틀린 비밀번호)은 그대로 둔다.
   * 월드에 연결된 동안에는 옮기지 않는다. 소켓이 닫혀 채널 선택으로 돌아온 뒤의 요청이 다시 거절되어 여기로 온다.
   */
  private onSessionExpired(): void {
    const scene = this.router.scene;
    if (scene === "title" || scene === "login" || scene === "loading" || this.inField) return;
    // 끊김 창의 "채널을 다시 선택하세요"가 로그인 화면에 남지 않게 닫는다.
    for (const modal of this.ui.modals.get()) this.ui.modals.close(modal.id, modal.cancel);
    this.router.go("login", { key: "session_invalid" });
  }

  private onStatus(phase: string, error: { key: string; code?: string } | undefined, wasInWorld: boolean, closeCode?: number): void {
    if (phase !== "closed") return;
    const scene = this.router.scene;
    const intent = this.leaveIntent;
    this.leaveIntent = undefined;
    const inWorld = scene === "field" || scene === "cashShop" || this.transferLoading;
    if (scene === "loading" && !this.transferLoading) this.router.go("channel", error ?? { key: "entryTimeout" });
    else if (inWorld && intent === "login" && !error) {
      void this.client.session.logout().catch(() => undefined).finally(() => this.router.go("login", { key: "loggedOut" }));
    } else if (inWorld && intent === "character" && !error) {
      // 시스템 메뉴 로그아웃(CL25): 저장 뒤 캐릭터 선택. 이번 접속에서 명시적으로 고른 채널은 그대로 둔다.
      void this.client.session.refreshCharacters(true).catch(() => undefined);
      void this.client.session.refreshChannels(false).catch(() => undefined);
      this.router.go("character", { key: "savedAndLeft" });
    } else if (inWorld && intent === "world" && !error) {
      // 시스템 메뉴 게임 종료(CL25): 저장 뒤 월드 선택(채널 선택을 지운다)
      this.client.session.selectChannel(undefined);
      this.router.go("world", { key: "savedAndLeft" });
    } else if (inWorld) {
      void this.client.session.refreshChannels(true).catch(() => undefined);
      const notice = error ?? (intent ? undefined : { key: closeKey(closeCode, wasInWorld) });
      this.router.go("channel", notice);
      if (wasInWorld && !intent && notice) void this.offerReconnect(notice);
    }
  }

  /**
   * 연결이 끊겼다(CL23 3·5번): 사유를 알리고, 인계 중이던 기록이 있으면 같은 채널 재접속(이동 복구 ticket)을 제안한다.
   * 버전 불일치는 새로고침을 안내한다. 다른 채널로 자동 입장하지 않는다.
   */
  private async offerReconnect(notice: { key: string; code?: string }): Promise<void> {
    const text = noticeText(notice);
    if (notice.key === "versionMismatch") {
      if (await this.ui.modals.confirm("게임이 업데이트되었습니다", text, { ok: "새로고침", cancel: "나중에" })) location.reload();
      return;
    }
    const recovery = recoverableTransfer(this.client.session.get());
    if (!recovery) { await this.ui.modals.alert("서버와 연결이 끊어졌습니다", `${text} 입장할 채널을 다시 선택하세요.`); return; }
    const ok = await this.ui.modals.confirm("서버와 연결이 끊어졌습니다", `${text} 이동 중이던 ${recovery.channelId}채널로 다시 접속할 수 있습니다.`, { ok: "같은 채널로 다시 접속", cancel: "채널 선택" });
    if (!ok || this.router.scene !== "channel") return;
    this.client.session.selectChannel(recovery.channelId);
    this.router.go("character");
    try { await this.startGame(true); } catch (failure) { this.ui.toasts.show(messageOf((failure as { code?: string }).code ?? "invalid_request")); }
  }

  // ---- 필드 ----

  private createField(): void {
    if (this.field || !this.renderer || !this.assets) return;
    const { client } = this;
    const characterId = client.session.get().characterId;
    const character = client.session.character;
    this.keys.use(characterId);
    const driver = new PredictionDriver(client.state.movement, client.input, () => client.preview);
    this.minimapHost = document.createElement("div");
    this.minimapHost.className = "minimap-host";
    const scene = new FieldScene({ renderer: this.renderer, assets: this.assets, state: client.state, driver, preview: () => client.preview, look: () => this.lookOf(character), minimapHost: this.minimapHost,
      sound: id => this.audio?.playSfx(id), interactKey: () => this.interactKey() });
    const control = new ControlSystem({
      state: client.state, driver, presenter: scene,
      ui: {
        toggleWindow: id => this.hudUi.toggleWindow ? this.hudUi.toggleWindow(id) : this.ui.windows.toggle(id),
        openChat: () => this.hudUi.openChat?.() ?? false,
        escape: () => this.hudUi.escape?.() ?? false,
        notice: (key, code) => this.ui.toasts.notice(key, code),
        blocking: () => this.blockingUi || this.ui.modals.open,
        playerMenu: (target, x, y) => this.hudUi.playerMenu?.(target, x, y),
        openEventNpc: () => this.hudUi.openEventNpc?.()
      },
      now: () => performance.now()
    });
    control.bind(client.input);
    client.setInputHandlers(control);
    client.input.attach(this.viewport.canvas, this.viewport);
    const offs = [client.state.notices(notice => this.ui.toasts.notice(notice.key, notice.code)), client.state.combat.notices(notice => { if (notice.key === "rejected" && notice.code && !["Cooldown", "TooFast", "Swing"].includes(notice.code)) this.ui.toasts.notice("rejected", notice.code); }),
      ...this.bindEventSounds(), bindSyrupPlaytest(client.state.syrup, () => client.state.social.get().full?.partyId)];
    this.fieldCleanup = [() => offs.forEach(off => off())];
    this.field = { scene, control, driver };
    scene.applyDisplay(this.settings.get().display);
  }

  private interactKey(): string {
    const code = Object.entries(this.keys.get()).find(([, binding]) => binding.kind === "move" && binding.id === "up")?.[0];
    return code ? keyLabel(code) : "위쪽 이동 키";
  }

  /** 연출 이벤트 → 효과음 표(CL24 SfxTable). */
  private bindEventSounds(): (() => void)[] {
    const { state } = this.client;
    const community = state.community;
    const messengerChats = {
      get: () => community.get(), subscribe: (listener: (value: unknown) => void) => community.subscribe(listener),
      chatsFromOthers: () => community.myWindow()?.chats?.filter(chat => chat && chat.characterId !== community.characterId).length ?? 0
    };
    const player = { playSfx: (id: string, volume?: number) => this.audio?.playSfx(id, volume) ?? false };
    return [new SfxTable(player, { bus: state.bus, world: state.world, social: state.social, messengerChats }).bind()];
  }

  /** 창 열기·닫기 소리(WindowManager 열린 창 집합의 변화) */
  private bindWindowSounds(): void {
    let open = new Set<string>();
    this.ui.windows.subscribe(state => {
      const next = new Set(state.order.filter(entry => entry.phase === "open").map(entry => entry.id));
      if ([...next].some(id => !open.has(id))) this.audio?.playSfx("sfx/ui-open", 0.6);
      else if ([...open].some(id => !next.has(id)) && this.router.scene === "field") this.audio?.playSfx("sfx/ui-close", 0.6);
      open = next;
    });
  }

  /** 맵 BGM: 운영 명령으로 바꾼 맵 BGM(WorldAdminFull.Map.Bgm)이 알려진 소리 ID면 그것을, 아니면 맵 visual BGM */
  private fieldBgm(field: FieldScene): string | undefined {
    const admin = this.client.state.worldNotices.get().full?.map?.bgm;
    return admin && this.meta?.index.audio?.[admin] ? admin : field.mapVisual?.bgm;
  }

  private disposeField(): void {
    for (const cleanup of this.fieldCleanup) cleanup();
    this.fieldCleanup = [];
    this.client.setInputHandlers(undefined);
    this.client.input.dispose();
    this.field?.scene.dispose();
    this.field = undefined;
    this.backdrop?.activate(this.router.scene);
  }

  // ---- 렌더 루프 ----

  private frame(info: FrameInfo): void {
    const renderer = this.renderer;
    if (!renderer) return;
    renderer.beginFrame();
    const field = this.field;
    field?.scene.hideSyrup();
    if (field && this.router.scene === "field" && field.scene.ready) {
      field.scene.frame(info);
      this.audio?.playBgm(this.fieldBgm(field.scene));
    }
    else if (this.router.scene !== "field" && this.router.scene !== "cashShop") {
      if (this.router.scene !== "loading" || !field?.scene.ready) this.backdrop?.frame(info);
      else field.scene.frame(info);
    }
    renderer.render();
  }

  private tick(): void {
    if (this.router.scene !== "field" || !this.field) return;
    this.field.control.tick();
    this.field.driver.tick();
  }

  private readonly onCanvasClick = (event: MouseEvent) => {
    if (this.router.scene !== "character" || !this.backdrop) return;
    const at = this.viewport.toLogical(event.clientX, event.clientY);
    const key = at && this.backdrop.pick(at.x, at.y);
    if (key) this.client.session.selectCharacter(key, true);
  };
}


class BootStore extends StoreBase<BootState> {
  constructor() { super({ progress: 0, label: "", done: false, assetsOutdated: false, versions: { protocol: ProtocolHash.slice(0, 12) } }); }
  set(value: Partial<BootState>): void { this.publish({ ...this.state, ...value }); }
}

class LoadingStore extends StoreBase<LoadingState> {
  constructor() { super({ progress: 0, label: "" }); }
  set(value: Partial<LoadingState>): void { this.publish({ ...this.state, ...value }); }
}
