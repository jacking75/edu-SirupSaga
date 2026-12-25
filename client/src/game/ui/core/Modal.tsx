// 확인/취소 창(CL13 6번). ModalService.confirm()은 누른 버튼 값을 Promise로 돌려준다. 여러 창은 차례로 보인다.
// ModalFrame은 모양만 그리는 틀이다(사망 확인 창 등 상태가 따로 있는 창도 같은 모양을 쓴다).
// Esc는 취소(cancel 값)이고 Enter는 기본 버튼이다.
import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { StoreBase } from "../../state/Store";
import { useStore } from "../useStore";

export interface ModalButton<T> { label: string; value: T; primary?: boolean }
export interface ModalRequest<T = unknown> {
  id: number;
  title: string;
  text?: string;
  /** 본문 대신 그릴 내용(수량 입력 등) */
  body?(close: (value: T) => void): ComponentChildren;
  buttons: ModalButton<T>[];
  /** Esc·바깥 취소 값 */
  cancel: T;
  resolve(value: T): void;
}

export class ModalService extends StoreBase<readonly ModalRequest[]> {
  private serial = 0;

  constructor() { super([]); }

  get open(): boolean { return this.state.length > 0; }

  show<T>(request: Omit<ModalRequest<T>, "id" | "resolve">): Promise<T> {
    return new Promise<T>(resolve => {
      const entry: ModalRequest<T> = { ...request, id: ++this.serial, resolve };
      this.publish([...this.state, entry as ModalRequest]);
    });
  }

  /** 확인/취소. 확인이면 true */
  confirm(title: string, text: string, labels: { ok?: string; cancel?: string | null } = {}): Promise<boolean> {
    const buttons: ModalButton<boolean>[] = [{ label: labels.ok ?? "확인", value: true, primary: true }];
    if (labels.cancel !== null) buttons.push({ label: labels.cancel ?? "취소", value: false });
    return this.show({ title, text, buttons, cancel: false });
  }

  /** 알림(확인 버튼 하나) */
  alert(title: string, text: string): Promise<boolean> { return this.confirm(title, text, { cancel: null }); }

  close(id: number, value: unknown): void {
    const entry = this.state.find(item => item.id === id);
    if (!entry) return;
    this.publish(this.state.filter(item => item.id !== id));
    entry.resolve(value);
  }

  /** Esc: 맨 앞 창을 취소한다. 닫았으면 true */
  cancelTop(): boolean {
    const top = this.state[0];
    if (!top) return false;
    this.close(top.id, top.cancel);
    return true;
  }
}

export function ModalFrame({ title, children, buttons, testId, labelId }: { title: string; children?: ComponentChildren; buttons?: ComponentChildren; testId?: string; labelId?: string }) {
  return (
    <div class="modal-layer" data-testid={testId}>
      <div class="window modal entering" role="dialog" aria-modal="true" aria-labelledby={labelId}>
        <div class="window-titlebar"><h2 class="window-title" id={labelId}>{title}</h2></div>
        <div class="window-body">
          {children}
          {buttons && <div class="modal-buttons">{buttons}</div>}
        </div>
      </div>
    </div>
  );
}

/** 맨 앞(먼저 온) 요청 하나만 보인다. */
export function ModalLayer({ service }: { service: ModalService }) {
  const queue = useStore(service);
  const top = queue[0];
  const defaultButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { defaultButton.current?.focus(); }, [top?.id]);
  if (!top) return null;
  const close = (value: unknown) => service.close(top.id, value);
  return (
    <div class="ui-layer modals">
      <ModalFrame title={top.title} labelId={`modal-${top.id}`} testId="modal"
        buttons={top.buttons.map((button, index) => (
          <button key={index} type="button" class={`button${button.primary ? " primary" : ""}`} ref={button.primary ? defaultButton : undefined} onClick={() => close(button.value)}>{button.label}</button>
        ))}>
        {top.text && <p class="modal-text">{top.text}</p>}
        {top.body?.(close)}
      </ModalFrame>
    </div>
  );
}
