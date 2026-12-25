// Preact 컴포넌트가 store(get/subscribe)를 구독하는 hook이다(D5). store 상태 객체는 불변으로 교체되므로 참조 비교로 다시 그린다.
import { useEffect, useState } from "preact/hooks";
import type { Store } from "../state/Store";

export function useStore<S>(store: Store<S>): S {
  const [state, setState] = useState(() => store.get());
  useEffect(() => {
    setState(store.get());
    return store.subscribe(next => setState(() => next));
  }, [store]);
  return state;
}

/** 일정 간격으로 다시 그린다(남은 시간·만료 표시). */
export function useTicker(intervalMs: number): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const handle = setInterval(() => setNow(performance.now()), intervalMs);
    return () => clearInterval(handle);
  }, [intervalMs]);
  return now;
}
