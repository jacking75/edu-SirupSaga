// 사망 확인 창(4.4절, CL12 6번): 내 HP가 0이 되면 묘비가 떨어져 착지하고 1초 뒤에 띄운다.
// 확인은 기존 ReviveUse(CombatStore.revive)다. 부활 결과의 새 맵 진입은 로딩 장면을 거친다(CL14).
// 떠 있는 동안 필드 조작을 막는다(ControlUi.blocking). 모양은 공통 모달 틀(CL13 ModalFrame)이다.
import { useEffect, useState } from "preact/hooks";
import { TOMBSTONE_FALL_MS } from "../../render/effects/Tombstone";
import type { CombatStore } from "../../state/stores/CombatStore";
import { ModalFrame } from "../core/Modal";
import { useStore } from "../useStore";

export const DEATH_PROMPT_DELAY_MS = TOMBSTONE_FALL_MS + 1000;

export function DeathPrompt({ combat, onVisible }: { combat: CombatStore; onVisible?(visible: boolean): void }) {
  const state = useStore(combat);
  const dead = state.stats?.hp === 0 && !state.loading;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!dead) { setReady(false); return; }
    const handle = setTimeout(() => setReady(true), DEATH_PROMPT_DELAY_MS);
    return () => clearTimeout(handle);
  }, [dead]);
  const visible = dead && ready;
  useEffect(() => { onVisible?.(visible); }, [visible]);
  if (!visible) return null;
  return (
    <ModalFrame title="알림" labelId="death-title" testId="death-prompt"
      buttons={<button type="button" class="button primary" disabled={combat.reviveBlocked()} onClick={() => combat.revive()}>{state.reviving ? "이동 중…" : "확인"}</button>}>
      <p class="modal-text">죽었습니다. 가까운 마을에서 다시 시작합니다.</p>
    </ModalFrame>
  );
}
