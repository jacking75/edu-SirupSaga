// 키보드·필드 마우스 입력을 동작으로 바꾼다(CL11 1번). MovementStore의 InputSource이기도 하다.
//
// - `window`의 keydown/keyup에서 `event.code`를 읽어 한글 IME 상태와 무관하게 동작한다.
// - 포커스 규칙: 입력창(채팅 등)에 글자를 치는 중이면 게임 키를 무시한다. Esc만 system("escape")로 넘긴다.
//   Enter는 입력창이 스스로 처리한다(보내기). 입력 중이 아닐 때의 Enter·Esc는 system()으로 넘긴다.
// - 창(DOM UI) 위의 마우스 동작은 field canvas에 닿지 않는다(UI 요소가 canvas 위에 있다). canvas 이벤트만 pointer()로 넘긴다.
// - 게임 키에 한해 브라우저 기본 동작을 막는다(Alt 메뉴 포커스, F5 새로고침 등). Ctrl+W 같은 브라우저 단축키는 막을 수 없어
//   전체 화면에서 keyboard lock을 시도한다(enterFullscreen).
// - blur·visibilitychange·비활성화(사망·로딩·장면 전환)에서 눌림 상태를 모두 푼다(기존 규칙 유지).
import type { InputSource } from "../state/stores/MovementStore";
import { SYSTEM_CODES, type KeyBinding, type KeyBindingMap, type KeyKind, type MoveDirection } from "./KeyBindings";

export interface InputHandlers {
  /** 바인딩 키를 새로 눌렀다(자동 반복 제외). */
  press(binding: KeyBinding, code: string): void;
  /** Enter·Esc. 처리했으면 true(기본 동작을 막는다). */
  system(key: "enter" | "escape"): boolean;
  /** field canvas 마우스. x, y는 논리 화면 px다. */
  pointer?(kind: "dblclick" | "contextmenu" | "click", x: number, y: number): void;
}

export interface PointerSpace {
  /** client px → 논리 화면 px. canvas 밖이면 undefined */
  toLogical(clientX: number, clientY: number): { x: number; y: number } | undefined;
}

type EventTargetLike = Pick<Window, "addEventListener" | "removeEventListener">;

export class InputMapper implements InputSource {
  private readonly held = new Map<string, KeyBinding>();
  private enabledValue = false;
  private attached = false;
  private releaseCount = 0;

  constructor(
    private bindings: KeyBindingMap,
    private readonly handlers: InputHandlers,
    private readonly target: EventTargetLike = window,
    private readonly doc: Pick<Document, "hidden" | "addEventListener" | "removeEventListener" | "activeElement"> = document
  ) {}

  /** 필드에서 조작할 수 있는지. 끄면 눌림 상태를 푼다. */
  get enabled(): boolean { return this.enabledValue; }
  setEnabled(value: boolean): void {
    if (this.enabledValue === value) return;
    this.enabledValue = value;
    if (!value) this.clear();
  }

  setBindings(map: KeyBindingMap): void {
    this.bindings = map;
    this.clear();
  }

  get currentBindings(): KeyBindingMap { return this.bindings; }
  /** 눌림 해제 횟수(개발 overlay) */
  get releases(): number { return this.releaseCount; }

  attach(canvas?: HTMLElement, space?: PointerSpace): void {
    if (this.attached) return;
    this.attached = true;
    this.target.addEventListener("keydown", this.onKeyDown as EventListener);
    this.target.addEventListener("keyup", this.onKeyUp as EventListener);
    this.target.addEventListener("blur", this.onBlur);
    this.doc.addEventListener("visibilitychange", this.onBlur);
    if (canvas && space) {
      this.canvas = canvas;
      this.space = space;
      canvas.addEventListener("dblclick", this.onDblClick);
      canvas.addEventListener("contextmenu", this.onContextMenu);
      canvas.addEventListener("click", this.onClick);
    }
  }

  dispose(): void {
    if (!this.attached) return;
    this.attached = false;
    this.target.removeEventListener("keydown", this.onKeyDown as EventListener);
    this.target.removeEventListener("keyup", this.onKeyUp as EventListener);
    this.target.removeEventListener("blur", this.onBlur);
    this.doc.removeEventListener("visibilitychange", this.onBlur);
    this.canvas?.removeEventListener("dblclick", this.onDblClick);
    this.canvas?.removeEventListener("contextmenu", this.onContextMenu);
    this.canvas?.removeEventListener("click", this.onClick);
    this.clear();
  }

  // ---- InputSource(MovementStore) ----
  focused(): boolean { return this.enabledValue && !this.typing(this.doc.activeElement); }
  hidden(): boolean { return this.doc.hidden; }
  read(): { left: boolean; right: boolean; up: boolean; down: boolean; jump: boolean } {
    return { left: this.move("left"), right: this.move("right"), up: this.move("up"), down: this.move("down"), jump: this.isHeld("jump") };
  }
  clear(): void {
    if (this.held.size > 0) this.releaseCount += 1;
    this.held.clear();
  }

  /** 이 종류의 키를 누르고 있는지(공격·줍기 연타, 점프 유지) */
  isHeld(kind: KeyKind): boolean {
    for (const binding of this.held.values()) if (binding.kind === kind) return true;
    return false;
  }

  /** 수평 입력(-1, 0, 1). 바라보는 방향 결정에 쓴다. */
  horizontal(): number { return Number(this.move("right")) - Number(this.move("left")); }

  private move(direction: MoveDirection): boolean {
    for (const binding of this.held.values()) if (binding.kind === "move" && binding.id === direction) return true;
    return false;
  }

  private canvas: HTMLElement | undefined;
  private space: PointerSpace | undefined;

  private readonly onKeyDown = (event: KeyboardEvent) => {
    const code = event.code;
    if (this.typing(event.target as Element | null)) {
      if (code === "Escape" && this.handlers.system("escape")) event.preventDefault();
      return;
    }
    if (SYSTEM_CODES.has(code)) {
      // UI(GameRoot)가 이미 처리한 Esc(메뉴·모달·창 닫기)는 다시 처리하지 않는다.
      if (event.defaultPrevented) return;
      if (!event.repeat && this.handlers.system(code === "Escape" ? "escape" : "enter")) event.preventDefault();
      return;
    }
    const binding = this.bindings[code];
    if (!binding) return;
    // 게임 키는 브라우저 기본 동작(Alt 메뉴, F5, 방향키 스크롤 등)을 막는다.
    event.preventDefault();
    if (!this.enabledValue) return;
    // 창 열기 키는 조합키와 함께 누르면(Ctrl+S 등) 쓰지 않는다.
    if (binding.kind === "window" && (event.ctrlKey || event.metaKey)) return;
    const wasHeld = this.held.has(code);
    this.held.set(code, binding);
    if (!event.repeat && !wasHeld) this.handlers.press(binding, code);
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    const binding = this.bindings[event.code];
    if (binding && !this.typing(event.target as Element | null)) event.preventDefault();
    this.held.delete(event.code);
  };

  private readonly onBlur = () => this.clear();

  private pointer(kind: "dblclick" | "contextmenu" | "click", event: MouseEvent): void {
    if (!this.enabledValue || !this.space || !this.handlers.pointer) return;
    const point = this.space.toLogical(event.clientX, event.clientY);
    if (point) this.handlers.pointer(kind, point.x, point.y);
  }
  private readonly onDblClick = (event: MouseEvent) => this.pointer("dblclick", event);
  private readonly onClick = (event: MouseEvent) => this.pointer("click", event);
  private readonly onContextMenu = (event: MouseEvent) => { event.preventDefault(); this.pointer("contextmenu", event); };

  private typing(element: Element | null | undefined): boolean {
    if (!element || typeof (element as HTMLElement).tagName !== "string") return false;
    const tag = (element as HTMLElement).tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const type = (element as HTMLInputElement).type;
      return !["button", "checkbox", "radio", "range", "submit", "reset"].includes(type);
    }
    return (element as HTMLElement).isContentEditable === true;
  }
}

/** 전체 화면으로 바꾸고 가능하면 키보드를 잠근다(Ctrl+W·Alt 등 브라우저 단축키, 4.3절). */
export async function enterFullscreen(element: HTMLElement): Promise<boolean> {
  try {
    await element.requestFullscreen();
    const keyboard = (navigator as Navigator & { keyboard?: { lock?(codes?: string[]): Promise<void> } }).keyboard;
    await keyboard?.lock?.();
    return true;
  } catch {
    return false;
  }
}
