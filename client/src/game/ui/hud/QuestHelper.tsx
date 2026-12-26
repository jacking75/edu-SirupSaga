// 진행 중인 의뢰는 QuestFull, 재료 수량은 확정된 가방에서 읽는다.
import type { InventorySnapshot } from "../../../features/inventory/projection";
import type { QuestState } from "../../../features/npc/types";

export interface QuestRule {
  questId: number;
  minimumLevel: number;
  name?: string;
  requiredKills: { mobId: number; count: number }[];
  collection?: { npcId: number; itemId: number; quantity: number; rewardItemId: number; rewardQuantity: number };
}
export interface QuestLine {
  questId: number;
  title: string;
  collection?: { progress: string; ready: boolean; reward: string };
  kills: { mobId: number; name: string; count: number; required?: number }[];
}

export function availableQuests(quests: readonly QuestState[], rules: readonly QuestRule[], level: number) {
  return rules.filter(rule => rule.minimumLevel <= level &&
    !quests.some(quest => quest.questId === rule.questId && quest.status !== 0));
}

export function questLines(quests: readonly QuestState[], rules: readonly QuestRule[], mobName: (id: number) => string | undefined,
  inventory: InventorySnapshot | undefined, itemName: (id: number) => string | undefined): QuestLine[] {
  return quests.filter(quest => quest.status === 1).map(quest => {
    const rule = rules.find(value => value.questId === quest.questId);
    const goal = rule?.collection;
    const held = goal && inventory?.items.reduce((total, item) =>
      total + (item.itemId === goal.itemId && item.slot > 0 ? item.quantity : 0), 0);
    const collection = goal && {
      ready: held !== undefined && held >= goal.quantity,
      progress: held === undefined ? "가방 확인 중…" : `${itemName(goal.itemId) ?? goal.itemId} ${Math.min(held, goal.quantity)} / ${goal.quantity}`,
      reward: `${itemName(goal.rewardItemId) ?? goal.rewardItemId} ${goal.rewardQuantity}개`
    };
    const mobs = new Map<number, { count: number; required?: number }>();
    for (const kill of rule?.requiredKills ?? []) mobs.set(kill.mobId, { count: 0, required: kill.count });
    for (const kill of quest.kills) mobs.set(kill.mobId, { ...mobs.get(kill.mobId), count: kill.count });
    return {
      questId: quest.questId, title: rule?.name ?? `퀘스트 ${quest.questId}`, collection,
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
              {line.collection ? <div class={`hud-quest-kill${line.collection.ready ? " done" : ""}`}>
                {line.collection.progress}{line.collection.ready ? " · 반납 가능" : ""}
              </div> : line.kills.length === 0 ? <div class="dim">진행 중</div> : line.kills.map(kill => (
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
