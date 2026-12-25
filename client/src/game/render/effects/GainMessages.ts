// 획득 메시지(4.1·4.4절, CL12 8번)의 목록 모델이다. 표시(DOM)는 HUD(ui/hud/GainLog.tsx)가 이 목록을 구독해서 한다.
// - GameEventBus "gain"(경험치·메소·아이템)을 사용자 문구로 바꿔 최대 6줄, 줄마다 4초 보관한다. 새 줄이 아래에 붙는다.
// - 같은 문구를 채팅 로그 시스템 메시지로도 남긴다(onLine 구독, CL15 ChatLog).
// - 경험치·메소 수치는 서버 확정 결과(성장 revision 차이·줍기 결과)다. 연출이라 놓쳐도 상태는 store로 수렴한다.
import type { GameEvent, GameEventBus } from "../../state/GameEventBus";

export const GAIN_LINES = 6;
export const GAIN_LINE_MS = 4000;

export interface GainLine { id: number; text: string; kind: "exp" | "mesos" | "item"; at: number }

export class GainMessages {
  private lines: GainLine[] = [];
  private serial = 0;
  private readonly listeners = new Set<(lines: readonly GainLine[]) => void>();
  private readonly lineListeners = new Set<(line: GainLine) => void>();

  constructor(private readonly itemName: (itemId: number) => string | undefined, private readonly clock: () => number = () => performance.now()) {}

  bind(bus: GameEventBus): () => void {
    return bus.on("gain", event => this.add(event));
  }

  /** 현재 보일 줄(만료된 줄은 뺀다) */
  visible(nowMs = this.clock()): readonly GainLine[] {
    const before = this.lines.length;
    this.lines = this.lines.filter(line => nowMs - line.at < GAIN_LINE_MS);
    if (this.lines.length !== before) this.publish();
    return this.lines;
  }

  subscribe(listener: (lines: readonly GainLine[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 새 줄마다(채팅 로그 시스템 메시지) */
  onLine(listener: (line: GainLine) => void): () => void {
    this.lineListeners.add(listener);
    return () => this.lineListeners.delete(listener);
  }

  add(event: Extract<GameEvent, { kind: "gain" }>): void {
    const text = gainText(event, this.itemName);
    if (!text) return;
    const line: GainLine = { id: ++this.serial, text, kind: event.what, at: this.clock() };
    this.lines = [...this.lines, line].slice(-GAIN_LINES);
    this.publish();
    for (const listener of this.lineListeners) listener(line);
  }

  clear(): void { this.lines = []; this.publish(); }

  private publish(): void { for (const listener of this.listeners) listener(this.lines); }
}

/** 4.1절 문구 */
export function gainText(event: Extract<GameEvent, { kind: "gain" }>, itemName: (itemId: number) => string | undefined): string | undefined {
  if (event.amount <= 0n) return undefined;
  const amount = event.amount.toLocaleString("ko-KR");
  switch (event.what) {
    case "exp": return `경험치를 얻었습니다 (+${amount})`;
    case "mesos": return `메소를 얻었습니다 (+${amount})`;
    case "item": return `아이템을 얻었습니다 (${itemName(event.itemId ?? 0) ?? `아이템 ${event.itemId}`} ${amount}개)`;
  }
}
