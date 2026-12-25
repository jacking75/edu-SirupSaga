// 키 설정 창(CL17 6번). 키보드 배열 그림 위에 동작·스킬·아이템을 끌어 놓아 KeyBindings를 바꾼다.
// - 놓을 수 있는 것: 아래 동작 목록, 스킬 창의 스킬, 아이템 창의 아이템, 다른 키 칸(맞바꿈), 퀵슬롯 칸(맞바꿈).
// - 키 칸을 필드에 놓으면 비운다. 기본값 복원 버튼. Enter·Esc는 시스템 키라 바꾸지 않는다(KeyBindings.SYSTEM_CODES).
// - 저장·조작 반영은 KeyBindingsStore(퀵슬롯과 같은 값)가 한다.
import { useEffect } from "preact/hooks";
import type { App } from "../../app/App";
import { keyLabel, SYSTEM_CODES, withBinding, type KeyBinding, type KeyBindingMap, type WindowId } from "../../sim/KeyBindings";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import type { DragPayload } from "../core/DragDrop";
import { useStore } from "../useStore";
import { skillName } from "./Skills";

const ROWS: readonly (readonly string[])[] = [
  ["Escape", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"],
  ["Backquote", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal"],
  ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP", "BracketLeft", "BracketRight"],
  ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon", "Quote", "Enter"],
  ["ShiftLeft", "KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash", "ShiftRight"],
  ["ControlLeft", "AltLeft", "Space", "AltRight", "ControlRight"]
];
const SIDE: readonly (readonly string[])[] = [["Insert", "Home", "PageUp"], ["Delete", "End", "PageDown"], ["", "ArrowUp", ""], ["ArrowLeft", "ArrowDown", "ArrowRight"]];

const WINDOW_NAMES: Record<WindowId, string> = {
  inventory: "아이템", equipment: "장비", stats: "능력치", skills: "스킬", quests: "퀘스트", minimap: "미니맵", party: "파티", guild: "길드", buddy: "친구", keyConfig: "키 설정"
};
const ACTIONS: readonly KeyBinding[] = [
  { kind: "attack" }, { kind: "jump" }, { kind: "pickup" },
  ...(Object.keys(WINDOW_NAMES) as WindowId[]).map(id => ({ kind: "window" as const, id })),
  ...[1, 2, 3, 4, 5, 6, 7].map(id => ({ kind: "emotion" as const, id }))
];

export function bindingText(app: App, binding: KeyBinding): string {
  switch (binding.kind) {
    case "attack": return "공격";
    case "jump": return "점프";
    case "pickup": return "줍기";
    case "move": return ({ left: "←", right: "→", up: "↑", down: "↓" } as const)[binding.id];
    case "window": return WINDOW_NAMES[binding.id];
    case "emotion": return `표정 ${binding.id}`;
    case "skill": return skillName(app.client.state.ability.get().rules?.skills.find(s => s.skillId === binding.id), binding.id);
    case "item": return app.client.content.itemName(binding.id) ?? `아이템 ${binding.id}`;
  }
}

/** 놓은 것 → 새 배치(맞바꿈 포함). 못 놓는 것이면 undefined */
export function keyDrop(map: KeyBindingMap, code: string, payload: Pick<DragPayload, "kind" | "data">): KeyBindingMap | undefined {
  if (SYSTEM_CODES.has(code)) return undefined;
  const data = payload.data as { skillId?: number; itemId?: number; code?: string; binding?: KeyBinding } | undefined;
  if (payload.kind === "skill" && typeof data?.skillId === "number") return withBinding(map, code, { kind: "skill", id: data.skillId });
  if (payload.kind === "item" && typeof data?.itemId === "number") return withBinding(map, code, { kind: "item", id: data.itemId });
  if (payload.kind === "action" && data?.binding) return withBinding(map, code, data.binding);
  if ((payload.kind === "key" || payload.kind === "quickslot") && typeof data?.code === "string" && data.code !== code && !SYSTEM_CODES.has(data.code)) {
    return withBinding(withBinding(map, code, map[data.code]), data.code, map[code]);
  }
  return undefined;
}

export function KeyConfigWindow({ app }: { app: App }) {
  const ui = useUi();
  const map = useStore(app.keys);
  useEffect(() => {
    const offKey = ui.drag.onDrop("key-slot", (payload, target) => { const next = keyDrop(app.keys.get(), target.id, payload); if (next) app.keys.set(next); });
    const offField = ui.drag.onDrop("field", payload => {
      const code = (payload.data as { code?: string } | undefined)?.code;
      if (payload.kind === "key" && code) app.keys.set(withBinding(app.keys.get(), code, undefined));
    });
    return () => { offKey(); offField(); };
  }, []);
  const cell = (code: string, wide = false) => {
    if (!code) return <span class="key-gap" />;
    const binding = map[code];
    const system = SYSTEM_CODES.has(code);
    const icon = binding?.kind === "skill" ? ui.icons?.skillSet(binding.id) : binding?.kind === "item" ? ui.icons?.itemSet(binding.id) : undefined;
    const text = binding && !icon ? bindingText(app, binding) : "";
    return (
      <div key={code} class={`key-cell${wide ? " wide" : ""}${system ? " system" : ""}`} title={binding ? bindingText(app, binding) : undefined}>
        <IconSlot icon={icon} keyLabel={keyLabel(code)} size={28} drop={system ? undefined : { kind: "key-slot", id: code }} testId={`key-${code}`}
          drag={binding && !system ? { kind: "key", data: { code } } : undefined} />
        {text && <span class="key-text">{text}</span>}
      </div>
    );
  };
  return (
    <div class="keyconfig-window">
      <div class="keyboard">
        <div class="keyboard-main">
          {ROWS.map((row, i) => <div key={i} class="key-row">{row.map(code => cell(code, code === "Space" || code.startsWith("Shift")))}</div>)}
        </div>
        <div class="keyboard-side">{SIDE.map((row, i) => <div key={i} class="key-row">{row.map(code => cell(code))}</div>)}</div>
      </div>
      <div class="action-palette" aria-label="동작 목록">
        {ACTIONS.map((binding, i) => (
          <div key={i} class="action-chip" onPointerDown={event => { event.preventDefault(); ui.drag.begin({ kind: "action", data: { binding } }, event); }}>{bindingText(app, binding)}</div>
        ))}
      </div>
      <div class="window-footer">
        <span class="dim">동작·스킬·아이템을 키에 끌어 놓으세요. 키를 필드에 놓으면 비웁니다.</span>
        <button type="button" class="button small" onClick={() => void ui.modals.confirm("기본값 복원", "키 설정을 기본값으로 되돌립니다.").then(ok => { if (ok) app.keys.reset(); })}>기본값</button>
      </div>
    </div>
  );
}
