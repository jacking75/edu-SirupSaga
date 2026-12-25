// `/play/?scene=ui`: UI 프레임워크 확인 장면(CL13, 개발 전용). 창 30개, 끌어 놓기·툴팁·우클릭 메뉴·모달·수량 입력·탭·게이지.
//
// - 창 위치·열림 상태는 개발용 프로필 `sirupsaga.ui.dev-ui`에 저장되고 새로고침하면 복원된다. reset=1이면 지우고 시작한다.
// - open=all이면 30개를 모두 연다(처음 실행·reset). I 키: 견본 아이템 창 토글. Esc: 메뉴 → 모달 → 맨 앞 창 순서로 닫는다.
// - 견본 아이템 창: 칸끼리 끌어 놓으면 자리를 바꾸고, 필드(창 밖)에 놓으면 수량 입력 뒤 "버리기" 안내, 더블클릭은 사용 안내,
//   우클릭은 메뉴, 마우스를 올리면 아이템 툴팁이다. 서버 명령은 보내지 않는다.
// - Ctrl+Shift+D: 개발 overlay.
import { render } from "preact";
import { useState } from "preact/hooks";
import { loadAssetMeta } from "../../assets/AssetManifest";
import { VisualIndex } from "../../assets/VisualIndex";
import { createUiServices, GameRoot, useUi, type UiServices } from "../../ui/core/GameRoot";
import { Gauge } from "../../ui/core/Gauge";
import { IconSlot } from "../../ui/core/IconSlot";
import { promptNumber } from "../../ui/core/NumberPrompt";
import { Tabs } from "../../ui/core/Tabs";
import { ItemTooltip } from "../../ui/core/Tooltip";
import { storageKey } from "../../ui/core/WindowManager";
import { messageOf, unknownMessages } from "../../ui/messages.ko";
import type { DevSceneModule } from "../devScenes";

const PROFILE = "dev-ui";
const WINDOW_COUNT = 30;
const SAMPLE_ITEMS = [2000000, 2000001, 2000002, 2000003, 2060000, 2040002, 4000003, 4000011, 4000019, 4010000, 4020000, 1302000, 1040002, 1060002, 1072001, 1452000, 1002067, 1332000];

interface Bag { slots: (number | undefined)[] }

const scene: DevSceneModule = {
  title: "ui",
  async setup({ viewport, renderer, overlay, params }) {
    overlay.element.style.display = "none";
    if (params.get("reset") === "1") { try { localStorage.removeItem(storageKey(PROFILE)); } catch { /* 무시 */ } }
    const meta = await loadAssetMeta();
    const index = new VisualIndex(meta.index);
    const ui = createUiServices(viewport.space);
    ui.setIcons(meta, index);
    const bag: Bag = { slots: Array.from({ length: 24 }, (_, i) => SAMPLE_ITEMS[i]) };
    let version = 0;
    const listeners = new Set<() => void>();
    const changed = () => { version += 1; for (const listener of listeners) listener(); };
    registerWindows(ui, bag, () => version, listener => { listeners.add(listener); return () => listeners.delete(listener); });
    ui.drag.onDrop("dev-bag", (payload, target) => {
      const from = (payload.data as { slot: number }).slot, to = Number(target.id);
      if (payload.kind !== "dev-item" || from === to) return;
      [bag.slots[from], bag.slots[to]] = [bag.slots[to], bag.slots[from]];
      changed();
    });
    ui.drag.onDrop("field", async payload => {
      if (payload.kind !== "dev-item") return;
      const amount = await promptNumber(ui.modals, { title: "아이템 버리기", text: "버릴 개수를 입력하세요.", max: 30 });
      if (amount !== undefined) ui.toasts.show(`필드에 ${amount}개를 버리는 요청(개발 장면은 보내지 않음)`);
    });
    ui.windows.useProfile(PROFILE);
    if (params.get("open") === "all" && ui.windows.get().order.length === 0) for (let i = 0; i < WINDOW_COUNT; i += 1) ui.windows.open(windowId(i));
    const onKey = (event: KeyboardEvent) => { if (event.code === "KeyI" && !(event.target as HTMLElement).closest?.("input")) ui.windows.toggle("bag"); };
    window.addEventListener("keydown", onKey);
    const host = document.createElement("div");
    host.className = "ui-host";
    viewport.uiRoot.append(host);
    render(<GameRoot services={ui} devStats={() => ({ scene: "ui", 열린창: ui.windows.get().order.length, 맨앞: ui.windows.frontId ?? "-", 사전없는코드: [...unknownMessages().keys()].join(",") || "-", ...renderer.stats && { drawCalls: renderer.stats.drawCalls } })} />, host);
    Object.assign(window, { __sirupUi: { ui, bag, messageOf } });
    return {
      frame() {},
      dispose() { window.removeEventListener("keydown", onKey); ui.windows.flush(); }
    };
  }
};

export default scene;

const windowId = (i: number) => i === 0 ? "bag" : i === 1 ? "gauges" : i === 2 ? "dialogs" : `sample-${i}`;

function registerWindows(ui: UiServices, bag: Bag, version: () => number, onChange: (listener: () => void) => () => void): void {
  ui.windows.register({ id: "bag", title: "아이템(견본)", hotkey: "I", defaultPos: { x: 40, y: 60 }, size: { width: 300, height: 300 }, render: () => <BagWindow bag={bag} version={version} onChange={onChange} /> });
  ui.windows.register({ id: "gauges", title: "게이지·탭", defaultPos: { x: 360, y: 60 }, size: { width: 260, height: 200 }, render: () => <GaugeWindow /> });
  ui.windows.register({ id: "dialogs", title: "모달·메뉴", defaultPos: { x: 640, y: 60 }, size: { width: 240, height: 170 }, render: () => <DialogWindow /> });
  for (let i = 3; i < WINDOW_COUNT; i += 1) {
    const column = (i - 3) % 9, row = Math.floor((i - 3) / 9);
    ui.windows.register({
      id: windowId(i), title: `창 ${i + 1}`, defaultPos: { x: 30 + column * 140, y: 380 + row * 120 + column * 6 }, size: { width: 180 + (i % 3) * 30, height: 110 + (i % 2) * 30 },
      render: () => <p style={{ margin: 0 }}>창 {i + 1}번 본문이다. 제목줄을 끌어 옮기고 누르면 맨 앞으로 온다.</p>
    });
  }
}

function BagWindow({ bag, version, onChange }: { bag: Bag; version: () => number; onChange: (listener: () => void) => () => void }) {
  const ui = useUi();
  const [tab, setTab] = useState<"use" | "etc">("use");
  const [, setVersion] = useState(version());
  useState(() => onChange(() => setVersion(version())));
  const tooltip = (itemId: number) => () => <ItemTooltip icons={ui.icons} character={{ level: 8, strength: 35, dexterity: 22, intelligence: 4, luck: 4 }}
    item={{ itemId, name: `견본 아이템 ${itemId}`, category: Math.floor(itemId / 1000000), quantity: itemId < 2000000 ? 1 : 30, enhancement: itemId === 1302000 ? 2 : 0, upgradeSlots: 7,
      stats: itemId === 1302000 ? { weaponAttack: 17, strength: 1 } : itemId === 1040002 ? { physicalDefense: 3 } : undefined, requirements: itemId === 1302000 ? { level: 10, strength: 35 } : itemId === 1452000 ? { level: 10, dexterity: 30 } : undefined,
      description: itemId < 2000000 ? undefined : "개발 장면 견본 아이템이다." }} />;
  return (
    <div>
      <Tabs tabs={[{ id: "use", label: "소비" }, { id: "etc", label: "기타" }]} active={tab} onChange={setTab} label="가방 분류" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 38px)", gap: "4px" }}>
        {bag.slots.map((itemId, slot) => (
          <IconSlot key={slot} testId={`bag-${slot}`} icon={itemId ? ui.icons?.itemSet(itemId) : undefined} quantity={itemId && itemId >= 2000000 ? 30 : undefined}
            pending={slot === 5} drop={{ kind: "dev-bag", id: String(slot) }} drag={itemId ? { kind: "dev-item", data: { slot } } : undefined}
            tooltip={itemId ? tooltip(itemId) : undefined} onDoubleClick={() => itemId && ui.toasts.show(`아이템 ${itemId} 사용 요청(개발 장면은 보내지 않음)`)}
            onContextMenu={event => { const at = ui.toLogical(event.clientX, event.clientY); if (at && itemId) ui.menu.show(at.x, at.y, [{ label: "사용", action: () => ui.toasts.show("사용") }, { label: "버리기", action: () => void promptNumber(ui.modals, { title: "버리기", max: 30 }) }, { label: "교환 불가", action: () => {}, disabled: true }], `아이템 ${itemId}`); }} />
        ))}
      </div>
      <p class="dim" style={{ margin: "6px 0 0", color: "var(--ui-text-dim)" }}>칸끼리 끌기·창 밖에 놓기·더블클릭·우클릭</p>
    </div>
  );
}

function GaugeWindow() {
  const [tab, setTab] = useState<"a" | "b" | "c">("a");
  return (
    <div style={{ display: "grid", gap: "6px" }}>
      <Tabs tabs={[{ id: "a", label: "기본" }, { id: "b", label: "능력" }, { id: "c", label: "잠김", disabled: true }]} active={tab} onChange={setTab} />
      <Gauge kind="hp" value={62} max={380} label="62 / 380" blink />
      <Gauge kind="mp" value={90} max={120} label="90 / 120" />
      <Gauge kind="exp" value={712n} max={840n} label="84.76%" height={10} />
      <label class="checkbox"><input type="checkbox" checked /> 몹 이름표 표시</label>
      <input class="input" placeholder="입력창" />
    </div>
  );
}

function DialogWindow() {
  const ui = useUi();
  return (
    <div style={{ display: "grid", gap: "6px", justifyItems: "start" }}>
      <button type="button" class="button primary" onClick={() => void ui.modals.confirm("확인", "정말 진행하시겠습니까?").then(ok => ui.toasts.show(ok ? "확인을 눌렀다" : "취소를 눌렀다"))}>확인 창</button>
      <button type="button" class="button" onClick={() => void promptNumber(ui.modals, { title: "수량 입력", max: 250, initial: 10 }).then(value => ui.toasts.show(value === undefined ? "취소" : `${value}개`))}>수량 입력</button>
      <button type="button" class="button" onClick={() => ui.toasts.show(messageOf("channel_full"))}>서버 코드 문구</button>
      <button type="button" class="button" disabled>비활성 버튼</button>
    </div>
  );
}
