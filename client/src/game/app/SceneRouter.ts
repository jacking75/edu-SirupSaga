// 장면 전환(CL14 1번): 타이틀 → 로그인 → 월드 → 채널 → 캐릭터(선택·생성) → 로딩 → 필드(4.2절, D1 순서).
// - 장면을 바꾸면 이전 장면이 등록한 정리 함수(구독·타이머·자산 묶음 release)를 모두 부른다.
// - 브라우저 뒤로가기는 장면 이동으로 해석하지 않는다(history를 쓰지 않는다).
// - 장면 사이에 안내 문구(예: 만석으로 채널 선택에 돌아옴)를 함께 넘긴다.
import { StoreBase } from "../state/Store";

/** cashShop: 필드 연결을 유지한 채 그 위에 여는 전체 화면(CL22). 필드 store·세션은 그대로 두고 렌더·조작만 멈춘다. */
export type SceneId = "title" | "login" | "world" | "channel" | "character" | "create" | "loading" | "field" | "cashShop";

export interface SceneState {
  scene: SceneId;
  /** 장면에 들어오며 보일 안내(messages.ko 키 또는 문구) */
  notice?: { key: string; code?: string };
  /** 같은 장면으로 다시 들어온 횟수(장면 컴포넌트를 새로 만든다) */
  serial: number;
}

export class SceneRouter extends StoreBase<SceneState> {
  private cleanups: (() => void)[] = [];

  constructor(initial: SceneId = "title") { super({ scene: initial, serial: 0 }); }

  get scene(): SceneId { return this.state.scene; }

  go(scene: SceneId, notice?: SceneState["notice"]): void {
    const cleanups = this.cleanups;
    this.cleanups = [];
    for (const cleanup of cleanups.reverse()) {
      try { cleanup(); } catch (error) { console.error("장면 정리 실패", error); }
    }
    this.publish({ scene, notice, serial: this.state.serial + 1 });
  }

  /** 지금 장면이 끝날 때 부를 정리 함수 */
  own(cleanup: () => void): void { this.cleanups.push(cleanup); }
}
