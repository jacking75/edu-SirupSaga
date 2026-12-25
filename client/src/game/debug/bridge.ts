// 검증 hook(CL28): `vite --mode verification`(개발 서버·빌드)에서만 main.ts가 동적 import해 `window.sirupSagaGame`을 둔다.
// 운영 빌드에서는 `import.meta.env.MODE` 조건이 정적으로 false가 되어 이 모듈과 이름이 결과물에 들어가지 않는다(CL28 검증: 빌드 결과 검색).
//
// 계약
// - 읽기 전용 snapshot이다. getter마다 store 현재 값을 JSON으로 바꿔(bigint → 문자열) 새 객체를 돌려준다. store를 바꾸는 함수는 두지 않는다.
//   E2E 시나리오(client/scripts/game/*.js)는 화면 조작(클릭·키)으로 행동하고, 여기서는 서버 확정 결과만 읽는다.
// - 화면 요소는 `data-testid`로 찾는다(verification 빌드에만 남는다, vite.config.ts stripTestIds).
import type { App } from "../app/App";

export interface VerificationBridge {
  readonly scene: string;
  readonly session: unknown;
  readonly status: unknown;
  readonly transfer: unknown;
  readonly world: unknown;
  readonly self: unknown;
  readonly combat: unknown;
  readonly inventory: unknown;
  readonly ability: unknown;
  readonly npc: unknown;
  readonly social: unknown;
  readonly economy: unknown;
  readonly rooms: unknown;
  readonly community: unknown;
  readonly events: unknown;
  readonly syrup: unknown;
  readonly settings: unknown;
  /** 위 값을 한 번에 */
  snapshot(): Record<string, unknown>;
  /** 세계 좌표 → 브라우저 client px(NPC·플레이어 클릭용 계산. 상태를 바꾸지 않는다). 필드가 없으면 undefined */
  clientPoint(worldX: number, worldY: number): { x: number; y: number } | undefined;
}

const plain = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? item.toString() : item)));

export function installVerificationBridge(app: App): void {
  const state = () => app.client.state;
  const bridge: VerificationBridge = {
    get scene() { return app.router.scene; },
    // ticket(입장 인증값)은 내보내지 않는다
    get session() { const { ticket: _ticket, ...session } = app.client.session.get(); return plain(session); },
    get status() { return plain(app.client.status.get()); },
    get transfer() { return plain(app.client.transfer.get()); },
    get world() {
      const world = state().world.get();
      return plain({ baseline: world.baseline, loading: world.loading, actors: world.actors });
    },
    get self() { return plain({ actor: state().self(), pose: app.field?.scene.selfPose }); },
    get combat() { return plain(state().combat.get()); },
    get inventory() { return plain(state().inventory.get()); },
    get ability() { return plain(state().ability.get()); },
    get npc() { return plain(state().npc.get()); },
    get social() { return plain(state().social.get()); },
    get economy() { return plain(state().economy.get()); },
    get rooms() { return plain(state().rooms.get()); },
    get community() { return plain(state().community.get()); },
    get events() { return plain(state().events.get()); },
    get syrup() { return plain(state().syrupView); },
    get settings() { return plain(app.settings.get()); },
    snapshot() {
      const keys = ["scene", "session", "status", "transfer", "world", "self", "combat", "inventory", "ability", "npc", "social", "economy", "rooms", "community", "events", "syrup", "settings"] as const;
      return Object.fromEntries(keys.map(key => [key, bridge[key]]));
    },
    clientPoint(worldX, worldY) {
      const renderer = app.renderer;
      if (!renderer || !app.field) return undefined;
      const screen = renderer.camera.worldToScreen(worldX, worldY);
      const fit = app.viewport.fit;
      return { x: fit.left + screen.x * fit.cssWidth / fit.width, y: fit.top + screen.y * fit.cssHeight / fit.height };
    }
  };
  Object.defineProperty(window, "sirupSagaGame", { value: Object.freeze(bridge), configurable: false, writable: false });
}
