// 창 관리자(CL13 3번). 창 등록 {id, title, defaultPos, size, hotkey} → 열기·닫기·토글, 맨 앞으로, 제목줄 끌기(GameRoot 안 clamp),
// 위치·열림 상태 저장(`localStorage` `sirupsaga.ui.{characterId}`), Esc는 맨 앞 창부터 닫는다. 열림·닫힘은 120ms 전환이다.
// DOM을 다루지 않는 상태 store다. 그리기는 Window.tsx의 WindowLayer가 한다.
import type { ComponentChildren } from "preact";
import { StoreBase } from "../../state/Store";

export const WINDOW_TRANSITION_MS = 120;

export interface WindowSpec {
  id: string;
  title: string;
  defaultPos: { x: number; y: number };
  size: { width: number; height: number };
  /** 열기 키 이름(표시용, 실제 키는 KeyBindings) */
  hotkey?: string;
  /** 창 본문 */
  render(): ComponentChildren;
  /** 본문 여백 없이 그린다 */
  flush?: boolean;
}

export type WindowPhase = "open" | "closing";
export interface WindowEntry { id: string; x: number; y: number; phase: WindowPhase; serial: number }
export interface WindowManagerState {
  /** 열린 창(닫히는 중 포함). 뒤 → 앞 순서 */
  order: readonly WindowEntry[];
}

interface Saved { x: number; y: number; open: boolean }

export class WindowManager extends StoreBase<WindowManagerState> {
  private readonly specs = new Map<string, WindowSpec>();
  private readonly positions = new Map<string, { x: number; y: number }>();
  private bounds = { width: 1366, height: 768 };
  private profile: string | undefined;
  private serial = 0;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly storage: Pick<Storage, "getItem" | "setItem"> | undefined = safeStorage()) {
    super({ order: [] });
  }

  spec(id: string): WindowSpec | undefined { return this.specs.get(id); }
  get registered(): readonly WindowSpec[] { return [...this.specs.values()]; }

  /** 창을 등록한다. 돌려준 함수로 해제한다(열려 있으면 닫는다). */
  register(spec: WindowSpec): () => void {
    this.specs.set(spec.id, spec);
    return () => {
      this.specs.delete(spec.id);
      this.publish({ order: this.state.order.filter(entry => entry.id !== spec.id) });
    };
  }

  /** 논리 해상도(창을 이 안에 둔다) */
  setBounds(width: number, height: number): void {
    this.bounds = { width, height };
    this.publish({ order: this.state.order.map(entry => ({ ...entry, ...this.clamp(entry.id, entry.x, entry.y) })) });
  }

  /** 캐릭터별 저장소를 고른다. 저장된 열림 상태의 창을 연다. undefined면 저장하지 않는다(로그인 전). */
  useProfile(characterId: string | undefined): void {
    this.profile = characterId;
    this.positions.clear();
    if (!characterId) return;
    let saved: Record<string, Saved> = {};
    try {
      const raw = this.storage?.getItem(storageKey(characterId));
      const parsed = raw ? JSON.parse(raw) as { version?: number; windows?: Record<string, Saved> } : undefined;
      if (parsed?.version === 1 && parsed.windows) saved = parsed.windows;
    } catch {
      saved = {};
    }
    const order: WindowEntry[] = [];
    for (const [id, value] of Object.entries(saved)) {
      if (!Number.isFinite(value?.x) || !Number.isFinite(value?.y)) continue;
      this.positions.set(id, { x: value.x, y: value.y });
      if (value.open && this.specs.has(id)) order.push({ id, ...this.clamp(id, value.x, value.y), phase: "open", serial: ++this.serial });
    }
    this.publish({ order });
  }

  isOpen(id: string): boolean { return this.state.order.some(entry => entry.id === id && entry.phase === "open"); }
  get frontId(): string | undefined { return [...this.state.order].reverse().find(entry => entry.phase === "open")?.id; }

  open(id: string): void {
    const spec = this.specs.get(id);
    if (!spec) return;
    this.cancelTimer(id);
    const current = this.state.order.find(entry => entry.id === id);
    const at = current ?? this.positions.get(id) ?? spec.defaultPos;
    const entry: WindowEntry = { id, ...this.clamp(id, at.x, at.y), phase: "open", serial: current?.phase === "open" ? current.serial : ++this.serial };
    this.publish({ order: [...this.state.order.filter(value => value.id !== id), entry] });
    this.save();
  }

  close(id: string): void {
    const current = this.state.order.find(entry => entry.id === id);
    if (!current || current.phase === "closing") return;
    this.publish({ order: this.state.order.map(entry => entry.id === id ? { ...entry, phase: "closing" } : entry) });
    this.cancelTimer(id);
    this.timers.set(id, setTimeout(() => {
      this.timers.delete(id);
      this.publish({ order: this.state.order.filter(entry => !(entry.id === id && entry.phase === "closing")) });
    }, WINDOW_TRANSITION_MS));
    this.save();
  }

  toggle(id: string): void { if (this.isOpen(id)) this.close(id); else this.open(id); }

  /** 맨 앞으로 */
  focus(id: string): void {
    const order = this.state.order;
    const index = order.findIndex(entry => entry.id === id);
    if (index < 0 || index === order.length - 1) return;
    this.publish({ order: [...order.slice(0, index), ...order.slice(index + 1), order[index]] });
  }

  /** 제목줄 끌기. 창 전체가 GameRoot 밖으로 나가지 않게 둔다. */
  move(id: string, x: number, y: number): void {
    const at = this.clamp(id, x, y);
    this.positions.set(id, at);
    this.publish({ order: this.state.order.map(entry => entry.id === id ? { ...entry, ...at } : entry) });
    this.save();
  }

  /** Esc: 맨 앞 창을 닫는다. 닫았으면 true */
  closeTop(): boolean {
    const front = this.frontId;
    if (!front) return false;
    this.close(front);
    return true;
  }

  closeAll(): void { for (const entry of this.state.order) this.close(entry.id); }

  private clamp(id: string, x: number, y: number): { x: number; y: number } {
    const size = this.specs.get(id)?.size ?? { width: 200, height: 100 };
    return {
      x: Math.round(Math.max(0, Math.min(this.bounds.width - size.width, x))),
      y: Math.round(Math.max(0, Math.min(this.bounds.height - size.height, y)))
    };
  }

  private cancelTimer(id: string): void {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
  }

  /** 저장은 연속 이동을 묶어 200ms 뒤에 한 번 한다. */
  private save(): void {
    if (!this.profile) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    const profile = this.profile;
    this.saveTimer = setTimeout(() => { this.saveTimer = undefined; this.write(profile); }, 200);
  }

  /** 테스트·장면 전환 전에 바로 저장한다. */
  flush(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.profile) this.write(this.profile);
  }

  private write(profile: string): void {
    const windows: Record<string, Saved> = {};
    for (const [id, at] of this.positions) windows[id] = { ...at, open: false };
    for (const entry of this.state.order) windows[entry.id] = { x: entry.x, y: entry.y, open: entry.phase === "open" };
    try { this.storage?.setItem(storageKey(profile), JSON.stringify({ version: 1, windows })); } catch { /* 저장소를 쓸 수 없으면 이번 접속만 유지한다 */ }
  }
}

export const storageKey = (characterId: string): string => `sirupsaga.ui.${characterId}`;

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage !== "undefined" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}
