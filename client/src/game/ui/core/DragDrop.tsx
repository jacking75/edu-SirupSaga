// 끌어 놓기(CL13 4번). HTML5 drag 대신 pointer 이벤트로 직접 구현한다(drag 이미지 지연·IME 간섭을 피한다).
// - 시작: begin(payload, pointerdown 이벤트). 4px 넘게 움직여야 끌기로 본다(클릭·더블클릭과 구분).
// - 놓을 곳: 놓은 지점의 가장 가까운 `[data-drop]` 요소. `data-drop`이 종류, `data-drop-id`가 대상 ID다.
//   UI 요소가 아니라 필드 canvas 위에 놓으면 종류 "field"다(인벤토리 → 필드 = 버리기).
// - 종류별 처리기(onDrop)가 명령으로 바꾼다: 인벤토리 → 장비 = Equip, → 퀵슬롯 = 키 배치, → 필드 = Drop(수량 입력), → 상점 = Sell 등.
//   이 모듈은 명령을 모른다.
import { StoreBase } from "../../state/Store";
import { useStore } from "../useStore";
import type { IconStyle } from "./IconSource";

export interface DragPayload {
  /** 끄는 것의 종류(item·skill·quickslot 등) */
  kind: string;
  data: unknown;
  /** 손에 들린 아이콘 */
  icon?: IconStyle;
}
export interface DropTarget { kind: string; id: string; element: Element | null }
export type DropHandler = (payload: DragPayload, target: DropTarget, at: { x: number; y: number }) => void;

interface DragState { payload: DragPayload; x: number; y: number; active: boolean }

const THRESHOLD = 4;

export class DragDrop extends StoreBase<DragState | undefined> {
  private readonly handlers = new Map<string, Set<DropHandler>>();
  private start: { x: number; y: number } | undefined;
  private hover: Element | null = null;
  /** 개발 확인: 마지막 놓기 */
  lastDrop: { payload: DragPayload; target: DropTarget } | undefined;

  constructor(private readonly toLogical: (clientX: number, clientY: number) => { x: number; y: number } | undefined, private readonly doc: Document = document) {
    super(undefined);
  }

  get dragging(): boolean { return Boolean(this.state?.active); }

  onDrop(kind: string, handler: DropHandler): () => void {
    const set = this.handlers.get(kind) ?? new Set();
    set.add(handler);
    this.handlers.set(kind, set);
    return () => set.delete(handler);
  }

  begin(payload: DragPayload, event: PointerEvent): void {
    if (event.button !== 0) return;
    const at = this.toLogical(event.clientX, event.clientY);
    if (!at) return;
    this.start = { x: event.clientX, y: event.clientY };
    this.publish({ payload, ...at, active: false });
    this.doc.addEventListener("pointermove", this.onMove);
    this.doc.addEventListener("pointerup", this.onUp);
    this.doc.addEventListener("keydown", this.onKey, true);
  }

  cancel(): void {
    this.setHover(null);
    this.stop();
  }

  private readonly onMove = (event: PointerEvent) => {
    const state = this.state;
    if (!state || !this.start) return;
    const at = this.toLogical(event.clientX, event.clientY);
    const active = state.active || Math.hypot(event.clientX - this.start.x, event.clientY - this.start.y) > THRESHOLD;
    if (at) this.publish({ ...state, ...at, active });
    if (active) this.setHover(this.targetAt(event.clientX, event.clientY)?.element ?? null);
  };

  private readonly onUp = (event: PointerEvent) => {
    const state = this.state;
    this.setHover(null);
    this.stop();
    if (!state?.active) return;
    const target = this.targetAt(event.clientX, event.clientY);
    const at = this.toLogical(event.clientX, event.clientY) ?? { x: state.x, y: state.y };
    if (!target) return;
    this.lastDrop = { payload: state.payload, target };
    for (const handler of this.handlers.get(target.kind) ?? []) handler(state.payload, target, at);
  };

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !this.state) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancel();
  };

  private targetAt(clientX: number, clientY: number): DropTarget | undefined {
    const element = this.doc.elementFromPoint(clientX, clientY);
    const drop = element?.closest("[data-drop]");
    if (drop) return { kind: drop.getAttribute("data-drop") ?? "", id: drop.getAttribute("data-drop-id") ?? "", element: drop };
    if (element?.classList.contains("game-canvas")) return { kind: "field", id: "", element: null };
    return undefined;
  }

  private setHover(element: Element | null): void {
    if (this.hover === element) return;
    this.hover?.classList.remove("drop-hover");
    this.hover = element;
    this.hover?.classList.add("drop-hover");
  }

  private stop(): void {
    this.start = undefined;
    this.doc.removeEventListener("pointermove", this.onMove);
    this.doc.removeEventListener("pointerup", this.onUp);
    this.doc.removeEventListener("keydown", this.onKey, true);
    this.publish(undefined);
  }
}

/** 손에 든 아이콘(끄는 중에만) */
export function DragLayer({ drag }: { drag: DragDrop }) {
  const state = useStore(drag);
  if (!state?.active) return null;
  return (
    <div class="ui-layer drag">
      <div class="icon-slot" style={{ position: "absolute", left: `${state.x - 18}px`, top: `${state.y - 18}px`, opacity: 0.85, background: "none", border: "none", boxShadow: "none" }}>
        {state.payload.icon && <div class="icon" style={state.payload.icon} />}
      </div>
    </div>
  );
}
