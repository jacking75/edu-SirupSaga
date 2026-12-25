// 글 입력 창(CL22): 최대 길이·Enter 확정. 확성기·날씨 문구·펫 이름에 쓴다. 비거나 검사에 맞지 않으면 확정하지 않는다. 취소면 undefined다.
import { useEffect, useRef, useState } from "preact/hooks";
import type { ModalService } from "./Modal";

export interface TextPromptOptions { title: string; text?: string; maxLength: number; initial?: string; placeholder?: string; validate?(value: string): string | undefined }

export function promptText(modals: ModalService, options: TextPromptOptions): Promise<string | undefined> {
  return modals.show<string | undefined>({
    title: options.title, text: options.text, cancel: undefined, buttons: [],
    body: close => <TextPromptBody options={options} onSubmit={value => close(value)} onCancel={() => close(undefined)} />
  });
}

function TextPromptBody({ options, onSubmit, onCancel }: { options: TextPromptOptions; onSubmit(value: string): void; onCancel(): void }) {
  const [text, setText] = useState(options.initial ?? "");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const value = text.trim();
  const problem = value.length === 0 ? "내용을 입력하세요." : options.validate?.(value);
  return (
    <div class="number-prompt">
      <input ref={input} class="input wide" value={text} maxLength={options.maxLength} placeholder={options.placeholder} aria-invalid={Boolean(problem)} data-testid="text-input"
        onInput={event => setText((event.currentTarget as HTMLInputElement).value)}
        onKeyDown={event => { event.stopPropagation(); if (event.key === "Enter" && !problem) { event.preventDefault(); onSubmit(value); } }} />
      <p class="modal-text" style={{ textAlign: "center", margin: "6px 0 8px", color: problem ? "var(--ui-text-bad)" : "var(--ui-text-dim)" }}>{problem ?? `${value.length} / ${options.maxLength}`}</p>
      <div class="modal-buttons">
        <button type="button" class="button primary" disabled={Boolean(problem)} onClick={() => onSubmit(value)}>확인</button>
        <button type="button" class="button" onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}
