// 미니맵 패널(CL15 6번, 4.1절 왼쪽 위 최대 260×190, M 키로 접기): CL08 Minimap(지역·맵 이름 2줄, 지형 축소도, 점)을 담는다.
// Minimap element는 FieldScene이 맵마다 host에 붙인다. 접으면 축소도를 숨기고 맵 이름 한 줄만 보인다.
import { useLayoutEffect, useRef } from "preact/hooks";

export function MinimapPanel({ host, collapsed, mapName, onToggle }: { host: HTMLElement; collapsed: boolean; mapName: string; onToggle(): void }) {
  const holder = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = holder.current;
    if (element && host.parentElement !== element) element.append(host);
  }, [host]);
  return (
    <div class={`hud-minimap${collapsed ? " collapsed" : ""}`} data-testid="hud-minimap">
      <button type="button" class="hud-fold" aria-label={collapsed ? "미니맵 펼치기(M)" : "미니맵 접기(M)"} onClick={onToggle}>{collapsed ? "+" : "−"}</button>
      {collapsed && <div class="hud-minimap-title">{mapName}</div>}
      <div ref={holder} class="hud-minimap-host" hidden={collapsed} />
    </div>
  );
}
