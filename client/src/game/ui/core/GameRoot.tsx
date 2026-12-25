// 게임 UI 루트(CL13 1번). CL06의 논리 해상도 요소(Viewport.uiRoot) 안에서 모든 UI가 절대 위치를 쓴다. 기본 글자 크기 12px.
// 층(뒤 → 앞): 장면 내용(children: 로비 화면·HUD) → 창 → 모달 → 우클릭 메뉴 → 툴팁 → 끌기 아이콘 → 짧은 안내.
// UI 서비스(창 관리자·모달·메뉴·툴팁·끌기·아이콘·안내)를 context로 내려 준다.
// Esc: 우클릭 메뉴 → 모달 취소 → 맨 앞 창 닫기 순서로 하나만 처리한다. 처리하면 기본 동작을 막아 InputMapper(시스템 메뉴, CL25)가 받지 않는다.
// 개발 overlay(Ctrl+Shift+D)는 개발·verification 모드에서만 켤 수 있다.
import "../skin.css";
import type { ComponentChildren } from "preact";
import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import type { AssetMeta } from "../../assets/AssetManifest";
import type { VisualIndex } from "../../assets/VisualIndex";
import { StoreBase } from "../../state/Store";
import { messageOf } from "../messages.ko";
import { useStore } from "../useStore";
import { ContextMenuLayer, ContextMenuService } from "./ContextMenu";
import { DragDrop, DragLayer } from "./DragDrop";
import { IconSource } from "./IconSource";
import { ModalLayer, ModalService } from "./Modal";
import { TooltipLayer, TooltipService } from "./Tooltip";
import { WindowLayer } from "./Window";
import { WindowManager } from "./WindowManager";

export const DEV_TOOLS_ENABLED = import.meta.env.DEV || import.meta.env.MODE === "verification";

export interface LogicalSpace {
  width: number;
  height: number;
  /** client px → 논리 px. allowOutside가 아니면 화면 밖에서 undefined */
  toLogical(clientX: number, clientY: number, allowOutside?: boolean): { x: number; y: number } | undefined;
}

/** 다시 그리기 신호(아이콘 atlas 정의를 받았을 때) */
export class VersionStore extends StoreBase<number> {
  constructor() { super(0); }
  bump(): void { this.publish(this.state + 1); }
}

export interface Toast { id: number; text: string }
export class ToastService extends StoreBase<readonly Toast[]> {
  private serial = 0;
  constructor() { super([]); }
  /** 안내 키·서버 코드를 문구로 바꿔 2.6초 보인다. 빈 문구(표시하지 않는 키)는 무시한다. */
  notice(key: string, code?: string): void {
    const text = code && (key === "rejected" || key === "result") ? messageOf(code) : messageOf(key);
    if (text) this.show(text);
  }
  show(text: string): void {
    const toast = { id: ++this.serial, text };
    this.publish([...this.state.filter(item => item.text !== text), toast].slice(-3));
    setTimeout(() => this.publish(this.state.filter(item => item.id !== toast.id)), 2600);
  }
}

export interface UiServices {
  space: LogicalSpace;
  toLogical: LogicalSpace["toLogical"];
  windows: WindowManager;
  modals: ModalService;
  menu: ContextMenuService;
  tooltip: TooltipService;
  drag: DragDrop;
  toasts: ToastService;
  /** 자산 메타를 받은 뒤에 생긴다 */
  icons: IconSource | undefined;
  /** 아이콘 준비·atlas 정의 도착 신호. 아이콘을 그리는 컴포넌트가 구독한다 */
  iconsVersion: VersionStore;
  setIcons(meta: AssetMeta, index: VisualIndex): void;
  /** Esc 한 번 처리(메뉴 → 모달 → 창). 처리했으면 true */
  escape(): boolean;
}

export function createUiServices(space: LogicalSpace): UiServices {
  const windows = new WindowManager();
  windows.setBounds(space.width, space.height);
  const services: UiServices = {
    space, toLogical: space.toLogical, windows,
    modals: new ModalService(), menu: new ContextMenuService(), tooltip: new TooltipService(space.toLogical),
    drag: new DragDrop(space.toLogical), toasts: new ToastService(), icons: undefined, iconsVersion: new VersionStore(),
    setIcons(meta, index) {
      const icons = new IconSource(meta, index);
      icons.subscribe(() => services.iconsVersion.bump());
      services.icons = icons;
      services.iconsVersion.bump();
    },
    escape() { return services.menu.close() || services.modals.cancelTop() || windows.closeTop(); }
  };
  return services;
}

const UiContext = createContext<UiServices | undefined>(undefined);

export function useUi(): UiServices {
  const ui = useContext(UiContext);
  if (!ui) throw new Error("GameRoot 밖에서 UI 서비스를 쓴다");
  return ui;
}

export function GameRoot({ services, children, devStats }: { services: UiServices; children?: ComponentChildren; devStats?(): Record<string, string | number> }) {
  const [devOpen, setDevOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Escape" && !event.defaultPrevented && services.escape()) { event.preventDefault(); return; }
      if (DEV_TOOLS_ENABLED && event.code === "KeyD" && event.ctrlKey && event.shiftKey) { event.preventDefault(); setDevOpen(open => !open); }
    };
    // document(버블 단계)는 window보다 먼저 받는다. InputMapper(window)는 기본 동작이 막힌 Esc를 무시한다.
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [services]);
  return (
    <UiContext.Provider value={services}>
      <div class="game-stage">{children}</div>
      <WindowLayer manager={services.windows} />
      <ModalLayer service={services.modals} />
      <ContextMenuLayer service={services.menu} bounds={services.space} />
      <TooltipLayer service={services.tooltip} bounds={services.space} />
      <DragLayer drag={services.drag} />
      <ToastStack service={services.toasts} />
      {DEV_TOOLS_ENABLED && devOpen && <DevOverlay stats={devStats} />}
    </UiContext.Provider>
  );
}

function ToastStack({ service }: { service: ToastService }) {
  const toasts = useStore(service);
  return <div class="toast-stack" aria-live="polite">{toasts.map(toast => <div key={toast.id} class="toast">{toast.text}</div>)}</div>;
}

/** 개발 overlay: FPS·draw call·현재 revision·대기 작업·자산 대체 수 등(장면이 stats로 넘긴다). */
function DevOverlay({ stats }: { stats?(): Record<string, string | number> }) {
  const [, setTick] = useState(0);
  useEffect(() => { const handle = setInterval(() => setTick(value => value + 1), 250); return () => clearInterval(handle); }, []);
  const values = stats?.() ?? {};
  return <pre class="dev-overlay" data-testid="dev-overlay">{Object.entries(values).map(([key, value]) => `${key}: ${value}`).join("\n") || "개발 overlay"}</pre>;
}
