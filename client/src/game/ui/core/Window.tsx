// 창 틀과 창 층(CL13 3번). WindowManager 상태대로 열린 창을 뒤 → 앞 순서로 그린다.
// 제목줄을 끌면 창이 움직이고(GameRoot 안으로 clamp), 창을 누르면 맨 앞으로 온다. 열림·닫힘은 120ms 확대·투명도 전환이다.
import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { useStore } from "../useStore";
import { useUi } from "./GameRoot";
import type { WindowManager, WindowPhase } from "./WindowManager";

export interface WindowFrameProps {
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  phase: WindowPhase;
  front: boolean;
  flush?: boolean;
  hotkey?: string;
  /** 앞뒤 순서(클수록 앞) */
  z?: number;
  onClose(): void;
  onFocus(): void;
  onMove(x: number, y: number): void;
  children?: ComponentChildren;
}

export function WindowFrame(props: WindowFrameProps) {
  const ui = useUi();
  const drag = useRef<{ startX: number; startY: number; fromX: number; fromY: number } | undefined>(undefined);
  const title = useRef<HTMLDivElement>(null);
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest(".window-close")) return;
    const at = ui.toLogical(event.clientX, event.clientY);
    if (!at) return;
    drag.current = { startX: at.x, startY: at.y, fromX: props.x, fromY: props.y };
    title.current?.setPointerCapture(event.pointerId);
    title.current?.classList.add("dragging");
    event.preventDefault();
  };
  const onPointerMove = (event: PointerEvent) => {
    const start = drag.current;
    if (!start) return;
    const at = ui.toLogical(event.clientX, event.clientY, true);
    if (at) props.onMove(start.fromX + at.x - start.startX, start.fromY + at.y - start.startY);
  };
  const end = (event: PointerEvent) => {
    if (!drag.current) return;
    drag.current = undefined;
    title.current?.releasePointerCapture(event.pointerId);
    title.current?.classList.remove("dragging");
  };
  return (
    <section class={`window ${props.phase === "closing" ? "leaving" : "entering"}${props.front ? " front" : ""}`} data-window={props.id} data-testid={`window-${props.id}`}
      style={{ left: `${props.x}px`, top: `${props.y}px`, width: `${props.width}px`, height: `${props.height}px`, zIndex: props.z }}
      aria-label={props.title} onPointerDownCapture={props.onFocus}>
      <div ref={title} class="window-titlebar" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end}>
        <h2 class="window-title">{props.title}{props.hotkey ? <span class="dim" style={{ marginLeft: "6px", fontWeight: "normal", color: "var(--ui-text-dim)" }}>({props.hotkey})</span> : null}</h2>
        <button type="button" class="window-close" aria-label={`${props.title} 닫기`} onClick={props.onClose}>×</button>
      </div>
      <div class={`window-body${props.flush ? " flush" : ""}`}>{props.children}</div>
    </section>
  );
}

/**
 * 창 층. DOM 순서는 연 순서(serial)로 고정하고 앞뒤는 z-index로 정한다. 누른 창을 맨 앞으로 올릴 때 DOM 요소를 옮기면
 * pointerdown 대상이 문서에서 잠시 빠져 그 클릭(버튼)이 발생하지 않는다(CL17 실측: 뒤쪽 창의 AP + 버튼).
 */
export function WindowLayer({ manager }: { manager: WindowManager }) {
  const { order } = useStore(manager);
  const front = manager.frontId;
  const depth = new Map(order.map((entry, index) => [entry.id, index + 1]));
  const stable = [...order].sort((a, b) => a.serial - b.serial);
  return (
    <div class="ui-layer windows">
      {stable.map(entry => {
        const spec = manager.spec(entry.id);
        if (!spec) return null;
        return (
          <WindowFrame key={`${entry.id}:${entry.serial}`} id={entry.id} title={spec.title} x={entry.x} y={entry.y} width={spec.size.width} height={spec.size.height}
            phase={entry.phase} front={entry.id === front} flush={spec.flush} hotkey={spec.hotkey} z={depth.get(entry.id)}
            onClose={() => manager.close(entry.id)} onFocus={() => manager.focus(entry.id)} onMove={(x, y) => manager.move(entry.id, x, y)}>
            {spec.render()}
          </WindowFrame>
        );
      })}
    </div>
  );
}
