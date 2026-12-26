// 퀘스트 창(Q)은 진행도와 안내를 표시한다. 수락·포기·완료는 NPC 대화에서만 요청한다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import { Tabs } from "../core/Tabs";
import { questLines, availableQuests, type QuestRule } from "../hud/QuestHelper";
import { useStore } from "../useStore";

export function QuestLogWindow({ app }: { app: App }) {
  const npc = useStore(app.client.state.npc);
  const inventory = useStore(app.client.state.inventory);
  const [tab, setTab] = useState<"active" | "done" | "available">("active");
  const quests = (npc.displayed?.quests ?? npc.quests)?.quests ?? [];
  const rules = app.client.content.loadedRules<{ quests?: QuestRule[] }>("npcs")?.quests ?? [];
  const level = useStore(app.client.state.combat).stats?.level ?? 1;
  const mobName = (id: number) => app.client.content.mob(id)?.name as string | undefined;
  const active = questLines(quests, rules, mobName, inventory.displayed, id => app.client.content.itemName(id));
  const done = quests.filter(quest => quest.status === 2);
  const available = availableQuests(quests, rules, level);
  return (
    <div class="quest-window">
      <Tabs tabs={[{ id: "active", label: `진행 중 ${active.length}` }, { id: "done", label: `완료 ${done.length}` }, { id: "available", label: `받을 수 있음 ${available.length}` }]} active={tab} onChange={setTab} label="퀘스트 분류" />
      <div class="quest-list" data-testid="quest-list">
        {tab === "active" && (active.length === 0 ? <p class="dim">진행 중인 퀘스트가 없습니다.</p> : active.map(line => (
          <div key={line.questId} class="quest-entry">
            <div class="quest-title">{line.title}</div>
            {line.collection ? <>
              <div class={line.collection.ready ? "good" : ""}>{line.collection.progress}</div>
              <div>{line.collection.ready ? "숲 마을의 제작 장인에게 반납하세요." : "가방에 재료를 모아 주세요."}</div>
              <div class="dim">보상 · {line.collection.reward}</div>
            </> : line.kills.length === 0 ? <div class="dim">퀘스트 NPC에게 다시 말을 걸어 진행하세요.</div> : line.kills.map(kill => (
              <div key={kill.mobId} class={kill.required !== undefined && kill.count >= kill.required ? "good" : ""}>{kill.name} 처치 {kill.count}{kill.required !== undefined ? ` / ${kill.required}` : ""}</div>
            ))}
            <div class="dim small">포기는 퀘스트를 준 NPC와의 대화에서 할 수 있습니다.</div>
          </div>
        )))}
        {tab === "done" && (done.length === 0 ? <p class="dim">완료한 퀘스트가 없습니다.</p> : done.map(quest => (
          <div key={quest.questId} class="quest-entry"><div class="quest-title">{rules.find(rule => rule.questId === quest.questId)?.name ?? `퀘스트 ${quest.questId}`}</div>
            <div class="dim">{quest.completedAt > 0n ? `${new Date(Number(quest.completedAt)).toLocaleString("ko-KR")} 완료` : "완료"}</div></div>
        )))}
        {tab === "available" && (available.length === 0 ? <p class="dim">지금 받을 수 있는 퀘스트가 없습니다.</p> : available.map(rule => (
          <div key={rule.questId} class="quest-entry"><div class="quest-title">{rule.name ?? `퀘스트 ${rule.questId}`}</div>
            <div class="dim">레벨 {rule.minimumLevel} 이상 · {rule.collection ? "숲 마을의 제작 장인을 찾아가세요." : "퀘스트 NPC와 대화해 시작하세요."}</div>
            {rule.collection && <div>{app.client.content.itemName(rule.collection.itemId) ?? rule.collection.itemId} {rule.collection.quantity}개 → {app.client.content.itemName(rule.collection.rewardItemId) ?? rule.collection.rewardItemId} {rule.collection.rewardQuantity}개</div>}</div>
        )))}
      </div>
    </div>
  );
}
