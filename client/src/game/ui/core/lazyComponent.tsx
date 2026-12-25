// 지연 로딩 화면 껍데기(CL25 GM 도구 → CL27 캐시샵·미니게임). 처음 그릴 때만 모듈을 받아 첫 번들에서 뺀다.
// 받는 동안은 안내 문구를 보인다. 한 번 받은 컴포넌트는 모듈 변수에 두어 다시 열 때 바로 그린다.
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";

export function lazyComponent<P extends object>(load: () => Promise<ComponentType<P>>, loadingText: string): ComponentType<P> {
  let loaded: ComponentType<P> | undefined;
  return function LazyComponent(props: P) {
    const [Component, setComponent] = useState<ComponentType<P> | undefined>(() => loaded);
    useEffect(() => {
      if (loaded) return;
      void load().then(component => { loaded = component; setComponent(() => component); });
    }, []);
    return Component ? <Component {...props} /> : <p class="dim">{loadingText}</p>;
  };
}
