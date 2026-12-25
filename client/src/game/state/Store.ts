/** UI·렌더러가 구독하는 store의 공통 형태다. 상태 객체는 불변으로 교체한다. */
export interface Store<S> {
  get(): S;
  subscribe(listener: (state: S) => void): () => void;
}

/** 일회성 안내다. 문구는 UI가 `key`로 고른다. */
export interface Notice { key: string; code?: string; accepted?: boolean; value?: number }

export class StoreBase<S> implements Store<S> {
  private readonly listeners = new Set<(state: S) => void>();
  private readonly noticeListeners = new Set<(notice: Notice) => void>();
  private delivering = false;
  private queued = false;

  constructor(protected state: S) {}

  get(): S { return this.state; }

  subscribe(listener: (state: S) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 상태 문구 안내를 구독한다. 기존 개발 도구는 이 안내를 같은 한국어 상태 문구로 바꾼다. */
  notices(listener: (notice: Notice) => void): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  /**
   * 상태를 바꾸고 구독자에게 알린다. 구독자 처리 중에 같은 store가 다시 발행하면(다른 store를 거친 재진입) 바로 알리지 않고
   * 지금 알림이 끝난 뒤 최신 상태로 한 번 더 알린다. 바로 알리면 새 상태가 먼저 전달되고 바깥 알림의 옛 상태가 뒤에 도착해
   * 다른 store의 사본을 낡은 값으로 덮는다(CL30: 능력 store가 낡은 stats revision으로 요청해 ability_revision_conflict).
   */
  protected publish(next: S): void {
    this.state = next;
    if (this.delivering) { this.queued = true; return; }
    this.delivering = true;
    try {
      let current = next;
      for (;;) {
        this.queued = false;
        for (const listener of this.listeners) listener(current);
        if (!this.queued) break;
        current = this.state;
      }
    } finally { this.delivering = false; this.queued = false; }
  }

  protected notify(notice: Notice): void {
    for (const listener of this.noticeListeners) listener(notice);
  }
}
