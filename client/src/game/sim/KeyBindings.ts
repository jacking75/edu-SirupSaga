// 키 설정(4.3절, CL11)이다. `KeyboardEvent.code` → 동작. DOM·three.js를 import하지 않는 순수 계산과 localStorage 저장만 한다.
//
// - 저장 위치는 캐릭터별 `sirupsaga.keys.{characterId}`다. 서버 저장은 현재 계약에 없어 범위 밖이다(계획 12절).
// - Enter(채팅)·Esc(창 닫기/시스템 메뉴)는 시스템 키라 바꾸지 않는다.
// - 퀵슬롯(CL15)은 QUICKSLOT_CODES 16칸에 묶인 바인딩을 보여 주는 화면이다. 따로 저장하지 않는다.
// - P/G/B(파티·길드·친구)는 원작 기본키와 다를 수 있다(자체 결정, 4.3절).

export type MoveDirection = "left" | "right" | "up" | "down";
export type WindowId = "inventory" | "equipment" | "stats" | "skills" | "quests" | "minimap" | "party" | "guild" | "buddy" | "keyConfig";

export type KeyBinding =
  | { kind: "move"; id: MoveDirection }
  | { kind: "jump" }
  | { kind: "attack" }
  | { kind: "pickup" }
  | { kind: "skill"; id: number }
  | { kind: "item"; id: number }
  | { kind: "window"; id: WindowId }
  | { kind: "emotion"; id: number };
export type KeyKind = KeyBinding["kind"];
export type KeyBindingMap = Readonly<Record<string, KeyBinding>>;

/** 바꿀 수 없는 시스템 키 */
export const SYSTEM_CODES: ReadonlySet<string> = new Set(["Enter", "NumpadEnter", "Escape"]);

/** 퀵슬롯 2행×8열의 키(위 행 → 아래 행). 공격(Ctrl)·점프(Alt)와 겹치지 않게 골랐다(자체 결정). */
export const QUICKSLOT_CODES: readonly string[] = [
  "ShiftLeft", "Insert", "Home", "PageUp", "Digit1", "Digit2", "Digit3", "Digit4",
  "Delete", "End", "PageDown", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9"
];

const WINDOW_IDS: readonly WindowId[] = ["inventory", "equipment", "stats", "skills", "quests", "minimap", "party", "guild", "buddy", "keyConfig"];
const MOVE_IDS: readonly MoveDirection[] = ["left", "right", "up", "down"];

/** 테스트 HP 포션(items.json 2000000). 정식 이름·기본 배치는 CL17 키 설정 창에서 바꾼다. */
export const DEFAULT_HP_POTION = 2000000;

/** 4.3절 기본 배치 */
export function defaultBindings(): KeyBindingMap {
  const map: Record<string, KeyBinding> = {
    ArrowLeft: { kind: "move", id: "left" }, ArrowRight: { kind: "move", id: "right" },
    ArrowUp: { kind: "move", id: "up" }, ArrowDown: { kind: "move", id: "down" },
    AltLeft: { kind: "jump" }, AltRight: { kind: "jump" },
    ControlLeft: { kind: "attack" }, ControlRight: { kind: "attack" },
    KeyZ: { kind: "pickup" },
    KeyI: { kind: "window", id: "inventory" }, KeyE: { kind: "window", id: "equipment" }, KeyS: { kind: "window", id: "stats" },
    KeyK: { kind: "window", id: "skills" }, KeyQ: { kind: "window", id: "quests" }, KeyM: { kind: "window", id: "minimap" },
    KeyP: { kind: "window", id: "party" }, KeyG: { kind: "window", id: "guild" }, KeyB: { kind: "window", id: "buddy" },
    // 초보자 스킬(abilities.json jobId 0) 두 개와 HP 포션을 퀵슬롯에 둔다. 직업 스킬은 키 설정·퀵슬롯 배치로 바꾼다.
    ShiftLeft: { kind: "skill", id: 1001 }, Insert: { kind: "skill", id: 1002 },
    Delete: { kind: "item", id: DEFAULT_HP_POTION }
  };
  for (let i = 1; i <= 7; i += 1) map[`F${i}`] = { kind: "emotion", id: i };
  return map;
}

/** 저장된 값 검사. 형식이 하나라도 틀리면 undefined(기본값을 쓴다). */
export function parseBindings(raw: unknown): KeyBindingMap | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as { version?: unknown; bindings?: unknown };
  if (value.version !== 1 || !value.bindings || typeof value.bindings !== "object") return undefined;
  const map: Record<string, KeyBinding> = {};
  for (const [code, binding] of Object.entries(value.bindings as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9]{1,24}$/.test(code) || SYSTEM_CODES.has(code)) return undefined;
    const parsed = parseBinding(binding);
    if (!parsed) return undefined;
    map[code] = parsed;
  }
  return map;
}

function parseBinding(raw: unknown): KeyBinding | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { kind, id } = raw as { kind?: unknown; id?: unknown };
  switch (kind) {
    case "jump": case "attack": case "pickup": return { kind };
    case "move": return MOVE_IDS.includes(id as MoveDirection) ? { kind, id: id as MoveDirection } : undefined;
    case "window": return WINDOW_IDS.includes(id as WindowId) ? { kind, id: id as WindowId } : undefined;
    case "emotion": return Number.isInteger(id) && (id as number) >= 1 && (id as number) <= 7 ? { kind, id: id as number } : undefined;
    case "skill": case "item": return Number.isInteger(id) && (id as number) > 0 ? { kind, id: id as number } : undefined;
    default: return undefined;
  }
}

export const keyStorageKey = (characterId: string): string => `sirupsaga.keys.${characterId}`;

export function loadBindings(characterId: string, storage: Pick<Storage, "getItem"> | undefined = safeStorage()): KeyBindingMap {
  try {
    const raw = storage?.getItem(keyStorageKey(characterId));
    return (raw && parseBindings(JSON.parse(raw))) || defaultBindings();
  } catch {
    return defaultBindings();
  }
}

export function saveBindings(characterId: string, map: KeyBindingMap, storage: Pick<Storage, "setItem"> | undefined = safeStorage()): void {
  try {
    storage?.setItem(keyStorageKey(characterId), JSON.stringify({ version: 1, bindings: map }));
  } catch {
    // 저장소를 쓸 수 없으면(사생활 보호 모드 등) 이번 접속 동안만 유지한다.
  }
}

/** 한 칸을 바꾼 새 맵. binding이 undefined면 칸을 비운다. 시스템 키는 바꾸지 않는다. */
export function withBinding(map: KeyBindingMap, code: string, binding: KeyBinding | undefined): KeyBindingMap {
  if (SYSTEM_CODES.has(code)) return map;
  const next: Record<string, KeyBinding> = { ...map };
  if (binding) next[code] = binding;
  else delete next[code];
  return next;
}

export function sameBinding(a: KeyBinding | undefined, b: KeyBinding | undefined): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && (a as { id?: unknown }).id === (b as { id?: unknown }).id;
}

const LABELS: Readonly<Record<string, string>> = {
  ShiftLeft: "Shift", ShiftRight: "Shift", ControlLeft: "Ctrl", ControlRight: "Ctrl", AltLeft: "Alt", AltRight: "Alt",
  Insert: "Ins", Delete: "Del", Home: "Home", End: "End", PageUp: "PgUp", PageDown: "PgDn", Space: "Space",
  ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Enter: "Enter", Escape: "Esc", Backquote: "`",
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\"
};

/** 화면에 보일 짧은 키 이름 */
export function keyLabel(code: string): string {
  if (LABELS[code]) return LABELS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `Num${code.slice(6)}`;
  return code;
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== "undefined" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}
