// 퀘스트 창(Q, CL17 5번). 진행 중/완료 탭, 퀘스트별 처치 조건(QuestFull + npcs rule pack requiredKills).
// - 퀘스트 이름·아이템 조건·보상 표시는 현재 rule pack에 없다(missing 기록). 번호와 처치 수만 보인다.
// - 포기(QuestForfeit)는 서버 계약상 퀘스트 NPC 대화의 허용 행동일 때만 보낼 수 있다(NpcRules). 이 창은 안내만 하고
//   실제 포기는 NPC 대화 창(CL18)의 버튼으로 한다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import { Tabs } from "../core/Tabs";
import { questLines, type QuestRule } from "../hud/QuestHelper";
import { useStore } from "../useStore";

export function QuestLogWindow({ app }: { app: App }) {
  const npc = useStore(app.client.state.npc);
  const [tab, setTab] = useState<"active" | "done" | "available">("active");
  const quests = (npc.displayed?.quests ?? npc.quests)?.quests ?? [];
  const rules = app.client.content.loadedRules<{ quests?: QuestRule[] }>("npcs")?.quests ?? [];
  const level = app.client.state.combat.get().stats?.level ?? 1;
  const mobName = (id: number) => app.client.content.mob(id)?.name as string | undefined;
  const active = questLines(quests, rules, mobName);
  const done = quests.filter(quest => quest.status === 2);
  const available = rules.filter(rule => rule.minimumLevel <= level && !quests.some(quest => quest.questId === rule.questId));
  return (
    <div class="quest-window">
      <Tabs tabs={[{ id: "active", label: `진행 중 ${active.length}` }, { id: "done", label: `완료 ${done.length}` }, { id: "available", label: `받을 수 있음 ${available.length}` }]} active={tab} onChange={setTab} label="퀘스트 분류" />
      <div class="quest-list" data-testid="quest-list">
        {tab === "active" && (active.length === 0 ? <p class="dim">진행 중인 퀘스트가 없습니다.</p> : active.map(line => (
          <div key={line.questId} class="quest-entry">
            <div class="quest-title">{line.title}</div>
            {line.kills.length === 0 ? <div class="dim">퀘스트 NPC에게 다시 말을 걸어 진행하세요.</div> : line.kills.map(kill => (
              <div key={kill.mobId} class={kill.required !== undefined && kill.count >= kill.required ? "good" : ""}>{kill.name} 처치 {kill.count}{kill.required !== undefined ? ` / ${kill.required}` : ""}</div>
            ))}
            <div class="dim small">포기는 퀘스트를 준 NPC와의 대화에서 할 수 있습니다.</div>
          </div>
        )))}
        {tab === "done" && (done.length === 0 ? <p class="dim">완료한 퀘스트가 없습니다.</p> : done.map(quest => (
          <div key={quest.questId} class="quest-entry"><div class="quest-title">퀘스트 {quest.questId}</div>
            <div class="dim">{quest.completedAt > 0n ? `${new Date(Number(quest.completedAt)).toLocaleString("ko-KR")} 완료` : "완료"}</div></div>
        )))}
        {tab === "available" && (available.length === 0 ? <p class="dim">지금 받을 수 있는 퀘스트가 없습니다.</p> : available.map(rule => (
          <div key={rule.questId} class="quest-entry"><div class="quest-title">퀘스트 {rule.questId}</div><div class="dim">레벨 {rule.minimumLevel} 이상 · 퀘스트 NPC와 대화해 시작하세요.</div></div>
        )))}
      </div>
    </div>
  );
}
