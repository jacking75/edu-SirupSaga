// 우클릭 메뉴(CL13 6번). 플레이어 메뉴(CL19)·아이템 메뉴(CL17)가 쓴다. 바깥을 누르거나 Esc면 닫힌다.
// 화면 밖으로 나가면 반대쪽으로 편다.
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { StoreBase } from "../../state/Store";
import { useStore } from "../useStore";

export interface MenuItem { label: string; action(): void; disabled?: boolean }
export interface MenuState { x: number; y: number; items: readonly MenuItem[]; title?: string }

export class ContextMenuService extends StoreBase<MenuState | undefined> {
  constructor() { super(undefined); }
  get open(): boolean { return this.state !== undefined; }
  show(x: number, y: number, items: readonly MenuItem[], title?: string): void { this.publish({ x, y, items, title }); }
  close(): boolean {
    if (!this.state) return false;
    this.publish(undefined);
    return true;
  }
}

export function ContextMenuLayer({ service, bounds }: { service: ContextMenuService; bounds: { width: number; height: number } }) {
  const menu = useStore(service);
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number }>();
  useLayoutEffect(() => {
    if (!menu || !ref.current) { setAt(undefined); return; }
    const width = ref.current.offsetWidth, height = ref.current.offsetHeight;
    setAt({ x: menu.x + width > bounds.width ? Math.max(0, menu.x - width) : menu.x, y: menu.y + height > bounds.height ? Math.max(0, menu.y - height) : menu.y });
  }, [menu, bounds.width, bounds.height]);
  if (!menu) return null;
  return (
    <div class="ui-layer menus" onPointerDown={event => { if (event.target === event.currentTarget) service.close(); }} onContextMenu={event => { event.preventDefault(); service.close(); }}>
      <div ref={ref} class="context-menu" role="menu" style={{ left: `${at?.x ?? menu.x}px`, top: `${at?.y ?? menu.y}px`, visibility: at ? "visible" : "hidden" }}>
        {menu.title && <div class="window-title" style={{ padding: "2px 10px 4px" }}>{menu.title}</div>}
        {menu.items.map((item, index) => (
          <button key={index} type="button" role="menuitem" disabled={item.disabled} onClick={() => { service.close(); item.action(); }}>{item.label}</button>
        ))}
      </div>
    </div>
  );
}
