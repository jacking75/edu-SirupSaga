// 월드 선택(CL14 4번, D1 순서의 첫 단계): GET /api/worlds를 카드로 보인다. 점검(open이 아님) 월드는 고를 수 없다.
// 월드를 고르면 그 월드의 캐릭터·채널 목록을 받고 채널 선택으로 간다.
import { useState } from "preact/hooks";
import { useStore } from "../useStore";
import { run, useApp } from "./appContext";

export function WorldSelect() {
  const app = useApp();
  const session = useStore(app.client.session);
  const [busy, setBusy] = useState(false);
  const choose = (worldId: number) => void run(app, async () => {
    await app.client.session.selectWorld(worldId);
    app.router.go("channel");
  }, setBusy);
  return (
    <div class="lobby-center" data-testid="scene-world">
      <div class="lobby-panel">
        <h2 class="window-title center">월드 선택</h2>
        <div class="world-grid">
          {session.worlds.map(world => {
            const open = world.state === "open";
            return (
              <button key={world.worldId} type="button" class="world-card" disabled={!open || busy} data-testid={`world-${world.worldId}`} onClick={() => choose(world.worldId)}>
                <span class="world-name">{world.name}</span>
                <span class={`world-state ${open ? "good-text" : "bad-text"}`}>{open ? "접속 가능" : "점검 중"}</span>
              </button>
            );
          })}
          {session.worlds.length === 0 && <p class="dim">열린 월드가 없습니다.</p>}
        </div>
        <div class="modal-buttons">
          <button type="button" class="button" onClick={() => void run(app, async () => { await app.client.session.logout(); app.ui.toasts.notice("loggedOut"); app.router.go("login"); })}>로그아웃</button>
        </div>
      </div>
    </div>
  );
}
