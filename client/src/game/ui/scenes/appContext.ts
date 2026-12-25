// 장면 UI가 앱(App: 장면 흐름·클라이언트·로비 배경)을 쓰는 context다.
import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { App } from "../../app/App";

export const AppContext = createContext<App | undefined>(undefined);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error("AppContext 밖에서 장면을 그린다");
  return app;
}

/** 비동기 작업을 실행하고 실패하면 서버 코드 문구를 안내한다. 진행 중 여부를 돌려준다. */
export async function run(app: App, work: () => Promise<void>, setBusy?: (busy: boolean) => void): Promise<boolean> {
  setBusy?.(true);
  try {
    await work();
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    app.ui.toasts.notice(code ?? "invalid_request");
    if (!code) console.error(error);
    return false;
  } finally {
    setBusy?.(false);
  }
}
