// 수량 입력(CL13 6번): 최대값·+/− 버튼·Enter 확정. 아이템 버리기·구매·판매 수량에 쓴다(CL17·CL18).
// 범위 밖 값은 확정하지 않는다. 취소(버튼·Esc)면 undefined다.
import { useEffect, useRef, useState } from "preact/hooks";
import type { ModalService } from "./Modal";

export interface NumberPromptOptions { title: string; text?: string; min?: number; max: number; initial?: number }

export function promptNumber(modals: ModalService, options: NumberPromptOptions): Promise<number | undefined> {
  const min = options.min ?? 1;
  const max = Math.max(min, Math.floor(options.max));
  const initial = clamp(options.initial ?? max, min, max);
  return modals.show<number | undefined>({
    title: options.title, text: options.text, cancel: undefined, buttons: [],
    body: close => <NumberPromptBody min={min} max={max} initial={initial} onSubmit={value => close(value)} onCancel={() => close(undefined)} />
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(value)));
}

export function NumberPromptBody({ min, max, initial, onSubmit, onCancel }: { min: number; max: number; initial: number; onSubmit(value: number): void; onCancel(): void }) {
  const [text, setText] = useState(String(initial));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const value = Number(text);
  const valid = /^\d+$/.test(text) && value >= min && value <= max;
  const set = (next: number) => setText(String(clamp(next, min, max)));
  return (
    <div class="number-prompt">
      <div class="row">
        <button type="button" class="button small" onClick={() => set((valid ? value : min) - 1)} aria-label="하나 줄이기">−</button>
        <input ref={input} class="input" inputMode="numeric" value={text} aria-invalid={!valid} data-testid="number-input"
          onInput={event => setText((event.currentTarget as HTMLInputElement).value.replace(/[^\d]/g, ""))}
          onKeyDown={event => { if (event.key === "Enter" && valid) { event.preventDefault(); onSubmit(value); } }} />
        <button type="button" class="button small" onClick={() => set((valid ? value : min) + 1)} aria-label="하나 늘리기">+</button>
        <button type="button" class="button small" onClick={() => set(max)}>최대</button>
      </div>
      <p class="modal-text" style={{ textAlign: "center", margin: "0 0 8px", color: valid ? "var(--ui-text-dim)" : "var(--ui-text-bad)" }}>{min} ~ {max.toLocaleString("ko-KR")}</p>
      <div class="modal-buttons">
        <button type="button" class="button primary" disabled={!valid} onClick={() => onSubmit(value)}>확인</button>
        <button type="button" class="button" onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}
