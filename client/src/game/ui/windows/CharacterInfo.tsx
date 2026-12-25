// 캐릭터 정보 창(CL17 7번). 다른 플레이어 우클릭 → 정보 → S9 조회 결과(이름·레벨·직업·명성·길드·장비)를 보인다.
// 서버가 캐릭터 외형(피부·얼굴·헤어)을 보내지 않으므로(계획 2.3) 미리보기는 기본 외형 + 장비다(필드 원격 캐릭터와 같음).
import type { App } from "../../app/App";
import { DEFAULT_CHARACTER_LOOK } from "../../render/avatar/AvatarDrawer";
import { AvatarPortrait } from "../core/AvatarPortrait";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { ItemTooltip } from "../core/Tooltip";
import { jobName } from "../jobNames";
import { messageOf } from "../messages.ko";
import { useStore } from "../useStore";
import { slotLabel, tooltipOf } from "./common";

export function CharacterInfoWindow({ app }: { app: App }) {
  const ui = useUi();
  const state = useStore(app.client.state.characterInfo);
  const info = state.info;
  if (state.phase === "idle") return <p class="dim">다른 플레이어를 오른쪽 버튼으로 눌러 정보를 보세요.</p>;
  if (state.phase === "waiting") return <p class="dim" data-testid="info-waiting">{state.target?.name ?? "캐릭터"} 정보를 받는 중…</p>;
  if (state.phase === "failed" || !info) return <p class="bad" data-testid="info-failed">{state.code === "timeout" ? "응답이 없습니다. 잠시 후 다시 시도하세요." : messageOf(state.code)}</p>;
  return (
    <div class="info-window" data-testid="character-info">
      <div class="info-top">
        <AvatarPortrait assets={app.assets} look={{ ...DEFAULT_CHARACTER_LOOK, equips: info.equipment.map(e => e.itemId) }} width={96} height={130} scale={1.6} />
        <dl class="stat-list">
          <dt>이름</dt><dd>{info.name}</dd>
          <dt>레벨</dt><dd>{info.level}</dd>
          <dt>직업</dt><dd>{jobName(info.job)}</dd>
          <dt>명성</dt><dd>{info.fame}</dd>
          <dt>길드</dt><dd>{info.guildName || "-"}</dd>
        </dl>
      </div>
      <div class="info-equips">
        {info.equipment.length === 0 && <span class="dim">착용한 장비가 없습니다.</span>}
        {[...info.equipment].sort((a, b) => b.slot - a.slot).map(e => (
          <IconSlot key={e.slot} icon={ui.icons?.itemSet(e.itemId)} size={32}
            tooltip={() => <div><div class="dim">{slotLabel(e.slot)}</div><ItemTooltip item={tooltipOf(app, e.itemId)} icons={ui.icons} /></div>} />
        ))}
      </div>
    </div>
  );
}
