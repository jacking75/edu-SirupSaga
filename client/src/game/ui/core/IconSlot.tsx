// 아이템·스킬 아이콘 칸(CL13 4번). 수량은 오른쪽 아래 숫자, 대기 중이면 반투명 + 회전 표시, 쿨타임은 원형 덮개(CL15).
// drag를 주면 끌 수 있고, drop을 주면 놓을 곳(`data-drop`)이 된다. 툴팁은 tooltip 함수로 띄운다.
import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { useUi } from "./GameRoot";
import type { DragPayload } from "./DragDrop";
import { useStore } from "../useStore";

export interface IconSlotProps {
  /** visual index set 이름 */
  icon?: string;
  quantity?: number;
  pending?: boolean;
  /** 키 이름(퀵슬롯) */
  keyLabel?: string;
  /** 남은 쿨타임 비율 0~1 */
  cooldown?: number;
  drag?: Omit<DragPayload, "icon">;
  drop?: { kind: string; id: string };
  tooltip?(): ComponentChildren;
  onDoubleClick?(): void;
  onContextMenu?(event: MouseEvent): void;
  testId?: string;
  size?: number;
}

const DOUBLE_CLICK_MS = 400;

export function IconSlot(props: IconSlotProps) {
  const ui = useUi();
  useStore(ui.iconsVersion);
  const style = props.icon ? ui.icons?.style(props.icon, props.size ?? 32) : undefined;
  const dragging = ui.drag.get()?.active && props.drag && ui.drag.get()?.payload.data === props.drag.data;
  const tip = props.tooltip ? ui.tooltip.handlers(props.tooltip) : undefined;
  // 끌기 시작 때 pointerdown을 preventDefault하면 브라우저가 dblclick을 만들지 않는다(CL17 실측). 두 번 누름을 직접 판정한다.
  const lastDown = useRef(0);
  return (
    <div class={`icon-slot${props.pending ? " pending" : ""}${dragging ? " dragging" : ""}`} data-drop={props.drop?.kind} data-drop-id={props.drop?.id} data-testid={props.testId}
      onPointerDown={event => {
        tip?.onPointerDown();
        if (event.button === 0 && props.onDoubleClick) {
          const now = event.timeStamp;
          if (now - lastDown.current < DOUBLE_CLICK_MS) { lastDown.current = 0; event.preventDefault(); props.onDoubleClick(); return; }
          lastDown.current = now;
        }
        if (props.drag && props.icon) { event.preventDefault(); ui.drag.begin({ ...props.drag, icon: style }, event); }
      }}
      onPointerEnter={tip?.onPointerEnter} onPointerMove={tip?.onPointerMove} onPointerLeave={tip?.onPointerLeave}
      onContextMenu={event => { if (props.onContextMenu) { event.preventDefault(); props.onContextMenu(event); } }}>
      {style && <div class="icon" style={style} />}
      {props.cooldown !== undefined && props.cooldown > 0 && (
        <div class="cooldown" style={{ background: `conic-gradient(rgba(0,0,0,0.62) ${Math.round(props.cooldown * 360)}deg, transparent 0)` }} />
      )}
      {props.keyLabel && <span class="key">{props.keyLabel}</span>}
      {props.quantity !== undefined && props.quantity > 1 && <span class="qty">{props.quantity > 9999 ? "9999+" : props.quantity}</span>}
    </div>
  );
}
