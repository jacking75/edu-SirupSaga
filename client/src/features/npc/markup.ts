import { NpcAction, type NpcMarkupNode, type NpcNames } from "./types";

/** 원본 markup의 의미만 렌더한다. 서버 문자열을 HTML이나 스타일 코드로 해석하지 않는다. */
export function renderNpcMarkup(host: HTMLElement, nodes: NpcMarkupNode[], names: NpcNames,
  choose: (id: number) => void, choiceEnabled: boolean): void {
  host.replaceChildren();
  let color = "inherit", bold = false, parent: HTMLElement = host;
  const colors: Record<string, string> = { b: "#91baff", r: "#ff969e", g: "#90deb8", k: "inherit", w: "#d8e4f3" };
  for (const node of nodes) {
    if (node.kind === "color") { color = colors[node.text] ?? "inherit"; continue; }
    if (node.kind === "weight") { bold = node.text === "e"; continue; }
    if (node.kind === "choice-start") {
      parent = document.createElement("button");
      (parent as HTMLButtonElement).type = "button";
      (parent as HTMLButtonElement).disabled = !choiceEnabled;
      parent.dataset.npcAction = String(NpcAction.Choose); parent.dataset.npcChoice = String(node.value);
      parent.addEventListener("click", () => choose(node.value)); host.append(parent); continue;
    }
    if (node.kind === "choice-end") { parent = host; continue; }
    const text = node.kind === "text" ? node.text : node.kind === "item-icon" ? names.itemIcon(node.value)
      : node.kind === "item-name" ? names.item(node.value) : node.kind === "map-name" ? names.map(node.value)
      : node.kind === "npc-name" ? names.npc(node.value) : "";
    if (!text) continue;
    const span = document.createElement("span"); span.textContent = text;
    span.style.color = color; span.style.fontWeight = bold ? "700" : "400";
    if (node.kind === "item-icon") { span.className = "item-icon"; span.title = names.item(node.value); }
    parent.append(span);
  }
}
