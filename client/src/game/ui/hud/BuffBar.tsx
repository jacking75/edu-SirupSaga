// 버프 바(CL15 8번, 4.1절 오른쪽 위 32×32 가로 나열): AbilityFull Buffs의 스킬 아이콘·남은 시간(지난 부분을 어둡게 덮는 원형).
// 우클릭은 CancelBuff다(AbilityStore.submit). 상태 이상(Ailments)은 아래 줄에 별도로 보인다(전용 아이콘은 없어 글자 칸).
import type { AbilityAilment, AbilityBuff, AbilityDefinition } from "../../../features/ability/types";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";

export function remainingSeconds(expiresAt: bigint, serverNow: number): number { return Math.max(0, Math.ceil((Number(expiresAt) - serverNow) / 1000)); }
export function elapsedRatio(startedAt: bigint, expiresAt: bigint, serverNow: number): number {
  const total = Number(expiresAt - startedAt);
  return total > 0 ? Math.min(1, Math.max(0, (serverNow - Number(startedAt)) / total)) : 0;
}

const formatTime = (seconds: number) => seconds >= 60 ? `${Math.floor(seconds / 60)}분` : `${seconds}초`;

export function BuffBar({ buffs, ailments, skills, serverNow, cancel }: { buffs: readonly AbilityBuff[]; ailments: readonly AbilityAilment[]; skills: readonly AbilityDefinition[]; serverNow: number; cancel(buff: AbilityBuff): void }) {
  const ui = useUi();
  const live = buffs.filter(buff => Number(buff.expiresAt) > serverNow);
  const sick = ailments.filter(ailment => Number(ailment.expiresAt) > serverNow);
  if (live.length === 0 && sick.length === 0) return null;
  return (
    <div class="hud-buffs" data-testid="hud-buffs">
      <div class="hud-buff-row">
        {live.map(buff => {
          const name = skills.find(skill => skill.skillId === buff.skillId)?.name ?? `스킬 ${buff.skillId}`;
          const seconds = remainingSeconds(buff.expiresAt, serverNow);
          return (
            <div key={buff.instanceId} class="hud-buff" data-testid={`buff-${buff.skillId}`}>
              <IconSlot icon={ui.icons?.skillSet(buff.skillId)} size={32} cooldown={elapsedRatio(buff.startedAt, buff.expiresAt, serverNow)}
                onContextMenu={() => cancel(buff)} tooltip={() => <div class="tooltip-simple">{name} Lv.{buff.level}<br /><span class="dim">남은 시간 {formatTime(seconds)} · 우클릭으로 해제</span></div>} />
              <span class="hud-buff-time">{seconds >= 60 ? `${Math.floor(seconds / 60)}m` : `${seconds}`}</span>
            </div>
          );
        })}
      </div>
      {sick.length > 0 && (
        <div class="hud-buff-row ailments">
          {sick.map(ailment => (
            <div key={ailment.instanceId} class="hud-ailment" title={`상태 이상(몹 스킬 ${ailment.mobSkillId}) · ${formatTime(remainingSeconds(ailment.expiresAt, serverNow))}`}>
              <span>!</span><span class="hud-buff-time">{remainingSeconds(ailment.expiresAt, serverNow)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
