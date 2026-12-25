// NPC 대화 markup(CL18 2번). 기존 features/npc/markup.ts의 안전 규칙을 그대로 따른다: 서버 문자열을 HTML·스타일 코드로 해석하지
// 않고(innerHTML 없음) 의미 노드(글자·색·굵게·선택지·아이템/맵/NPC 이름 참조)만 그린다. 표현만 정식 창 모양으로 바꿨다.
// - 선택지(choice-start ~ choice-end)는 파란 글자 줄이고 누르면 Choose(값)를 보낸다. 선택할 수 없으면 흐리게 둔다.
// - 아이템 참조는 이름과 함께 아이콘을 그린다(ContentStore 이름, visual index 아이콘).
import type { ComponentChildren } from "preact";
import type { NpcMarkupNode } from "../../../features/npc/types";
import type { IconSource } from "../core/IconSource";

export interface MarkupNames { item(id: number): string; map(id: number): string; npc(id: number): string }

const COLORS: Record<string, string> = { b: "#8fbaff", r: "#ff9aa2", g: "#90deb8", k: "inherit", w: "#e4ecf8" };

export function NpcMarkup({ nodes, names, icons, choose, choiceEnabled }: {
  nodes: readonly NpcMarkupNode[]; names: MarkupNames; icons?: IconSource; choose(value: number): void; choiceEnabled: boolean;
}) {
  const out: ComponentChildren[] = [];
  let color = "inherit", bold = false;
  let choice: { value: number; children: ComponentChildren[] } | undefined;
  const push = (node: ComponentChildren) => { if (choice) choice.children.push(node); else out.push(node); };
  nodes.forEach((node, index) => {
    if (node.kind === "color") { color = COLORS[node.text] ?? "inherit"; return; }
    if (node.kind === "weight") { bold = node.text === "e"; return; }
    if (node.kind === "choice-start") { choice = { value: node.value, children: [] }; return; }
    if (node.kind === "choice-end") {
      if (choice) {
        const value = choice.value;
        out.push(
          <button key={`c${index}`} type="button" class="npc-choice" disabled={!choiceEnabled} data-testid={`npc-choice-${value}`} onClick={() => choose(value)}>{choice.children}</button>
        );
      }
      choice = undefined;
      return;
    }
    const style = { color, fontWeight: bold ? 700 : 400 };
    if (node.kind === "item-icon") {
      const icon = icons?.style(icons.itemSet(node.value), 24);
      push(<span key={index} class="npc-item-icon" title={names.item(node.value)} style={icon ?? undefined} />);
      return;
    }
    const text = node.kind === "text" ? node.text : node.kind === "item-name" ? names.item(node.value)
      : node.kind === "map-name" ? names.map(node.value) : node.kind === "npc-name" ? names.npc(node.value) : "";
    if (text) push(<span key={index} style={style}>{text}</span>);
  });
  // 닫히지 않은 선택지(서버 markup이 잘린 경우)도 그 줄을 보인다
  if (choice) out.push(<button key="c-open" type="button" class="npc-choice" disabled={!choiceEnabled} onClick={() => choose(choice!.value)}>{choice.children}</button>);
  return <div class="npc-markup">{out}</div>;
}

/** markup에 선택지 노드가 있는지(없으면 page.choices 목록을 따로 그린다) */
export const hasChoiceNodes = (nodes: readonly NpcMarkupNode[]): boolean => nodes.some(node => node.kind === "choice-start");
