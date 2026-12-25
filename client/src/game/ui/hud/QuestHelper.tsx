// 퀘스트 도우미(CL15 9번, 4.1절 오른쪽 가운데, 접기 가능): 진행 중(status 1) 퀘스트의 처치 수를 QuestFull로 보인다.
// 필요 처치 수는 npcs rule pack quests의 requiredKills다. 퀘스트 이름·아이템 수 조건은 현재 rule pack에 없어(missing 기록) 번호로 보이고 아이템 수는 표시하지 않는다.
import type { QuestState } from "../../../features/npc/types";

export interface QuestRule { questId: number; minimumLevel: number; requiredKills: { mobId: number; count: number }[] }
export interface QuestLine { questId: number; title: string; kills: { mobId: number; name: string; count: number; required?: number }[] }

export function questLines(quests: readonly QuestState[], rules: readonly QuestRule[], mobName: (id: number) => string | undefined): QuestLine[] {
  return quests.filter(quest => quest.status === 1).map(quest => {
    const rule = rules.find(value => value.questId === quest.questId);
    const mobs = new Map<number, { count: number; required?: number }>();
    for (const kill of rule?.requiredKills ?? []) mobs.set(kill.mobId, { count: 0, required: kill.count });
    for (const kill of quest.kills) mobs.set(kill.mobId, { ...mobs.get(kill.mobId), count: kill.count });
    return {
      questId: quest.questId, title: `퀘스트 ${quest.questId}`,
      kills: [...mobs].map(([mobId, value]) => ({ mobId, name: mobName(mobId) ?? `몬스터 ${mobId}`, count: value.count, required: value.required }))
    };
  });
}

export function QuestHelper({ lines, collapsed, onToggle }: { lines: readonly QuestLine[]; collapsed: boolean; onToggle(): void }) {
  if (lines.length === 0) return null;
  return (
    <div class={`hud-quests${collapsed ? " collapsed" : ""}`} data-testid="hud-quests">
      <div class="hud-quests-head"><span>퀘스트 {lines.length}</span><button type="button" class="hud-fold" aria-label={collapsed ? "퀘스트 도우미 펼치기" : "퀘스트 도우미 접기"} onClick={onToggle}>{collapsed ? "+" : "−"}</button></div>
      {!collapsed && (
        <ul>
          {lines.map(line => (
            <li key={line.questId}>
              <div class="hud-quest-title">{line.title}</div>
              {line.kills.length === 0 ? <div class="dim">진행 중</div> : line.kills.map(kill => (
                <div key={kill.mobId} class={`hud-quest-kill${kill.required !== undefined && kill.count >= kill.required ? " done" : ""}`}>
                  {kill.name} {kill.count}{kill.required !== undefined ? ` / ${kill.required}` : ""}
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
