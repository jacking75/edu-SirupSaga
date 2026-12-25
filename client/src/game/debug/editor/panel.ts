// 맵 편집기 오른쪽 DOM 패널(CL07, 개발 전용): 도구·표시 토글·선택 속성·검사 결과·파일 동작·물리 참고값.
// 상태를 갖지 않는다. 편집기가 refresh(state)로 다시 그리고, 사용자 동작은 actions 콜백으로 넘긴다.
import type { DesignLink, EditorDocument, Problem, ProblemTarget } from "./designModel";
import { PORTAL_KINDS } from "./designModel";
import type { ActorSummary } from "./devContent";
import type { Selection } from "./draw";
import type { JumpProfile } from "./physicsProbe";

export type Tool = "select" | "foothold" | "ladder" | "rope" | "portal" | "spawn";
export type ToggleName = "snap" | "jumpBand" | "labels" | "newOneWay" | "terrain";

export const TOOLS: { tool: Tool; label: string; key: string }[] = [
  { tool: "select", label: "선택", key: "V" },
  { tool: "foothold", label: "발판", key: "F" },
  { tool: "ladder", label: "사다리", key: "L" },
  { tool: "rope", label: "로프", key: "R" },
  { tool: "portal", label: "포탈", key: "P" },
  { tool: "spawn", label: "spawn", key: "S" }
];

export interface PanelState {
  doc: EditorDocument;
  selection: Selection;
  tool: Tool;
  toggles: Record<ToggleName, boolean>;
  problems: Problem[];
  changed: string[];
  jump: JumpProfile;
  canUndo: boolean;
  canRedo: boolean;
  terrain: { available: boolean; reason: string };
  repoDesign: boolean;
  testActive: boolean;
  newSpawnContentId: string;
  message: string;
}

export interface PanelActions {
  setTool(tool: Tool): void;
  setToggle(name: ToggleName, value: boolean): void;
  /** 선택 대상(또는 맵: kind "map")의 필드를 바꾼다. 값은 입력 문자열 그대로다. */
  edit(target: ProblemTarget, field: string, value: string): void;
  select(target: ProblemTarget): void;
  deleteSelection(): void;
  attachSpawn(): void;
  setNewSpawnContentId(contentId: string): void;
  download(): void;
  openFile(file: File): void;
  loadRepoDesign(): void;
  reloadContent(): void;
  undo(): void;
  redo(): void;
  fit(): void;
}

const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const CSS = `
.me-panel { position: fixed; top: 0; right: 0; bottom: 0; width: 300px; z-index: 20; overflow-y: auto; box-sizing: border-box;
  padding: 8px 10px 16px; background: rgba(14, 18, 24, 0.94); color: #dfe8f2; border-left: 1px solid #3a4656;
  font: 12px/1.45 "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; }
.me-panel h1 { margin: 0 0 4px; font-size: 14px; }
.me-panel h2 { margin: 10px 0 4px; font-size: 12px; color: #9fb4c8; border-bottom: 1px solid #2c3644; }
.me-panel .me-row { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; margin: 2px 0; }
.me-panel label { display: flex; gap: 4px; align-items: center; }
.me-panel input[type=text], .me-panel input[type=number], .me-panel select, .me-panel textarea {
  background: #0b0f14; color: #e8f0f8; border: 1px solid #3a4656; border-radius: 3px; padding: 1px 4px; font: inherit; box-sizing: border-box; }
.me-panel input[type=number] { width: 72px; }
.me-panel .me-grid { display: grid; grid-template-columns: 80px 1fr; gap: 2px 6px; align-items: center; }
.me-panel .me-grid input, .me-panel .me-grid select { width: 100%; }
.me-panel textarea { width: 100%; height: 48px; resize: vertical; }
.me-panel button { background: #243040; color: #e8f0f8; border: 1px solid #3f5068; border-radius: 3px; padding: 2px 6px; font: inherit; cursor: pointer; }
.me-panel button:hover:not(:disabled) { background: #2f3f55; }
.me-panel button:disabled { opacity: 0.45; cursor: default; }
.me-panel button.me-on { background: #3d6a2f; border-color: #6fb050; }
.me-panel .me-dim { color: #8696a8; }
.me-panel .me-err { color: #ff8a8a; }
.me-panel .me-warn { color: #ffc060; }
.me-panel .me-ok { color: #8fe08f; }
.me-panel ul { margin: 2px 0; padding-left: 16px; max-height: 180px; overflow-y: auto; }
.me-panel li { cursor: pointer; }
.me-panel li:hover { text-decoration: underline; }
.me-panel .me-msg { margin-top: 4px; min-height: 16px; color: #ffe27a; }
.me-panel kbd { background: #243040; border: 1px solid #3f5068; border-radius: 2px; padding: 0 3px; font: 11px Consolas, monospace; }
`;

export class EditorPanel {
  readonly element: HTMLDivElement;
  private state: PanelState | null = null;

  constructor(private readonly actions: PanelActions, actors: readonly ActorSummary[]) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.element = document.createElement("div");
    this.element.className = "me-panel";
    // actor 목록(spawn contentId 입력 보조)
    const list = document.createElement("datalist");
    list.id = "me-actors";
    list.innerHTML = actors.filter(a => a.category !== "item").map(a => `<option value="${esc(a.contentId)}">${esc(a.name)}</option>`).join("");
    document.body.append(list, this.element);
    this.element.addEventListener("click", event => this.onClick(event));
    this.element.addEventListener("change", event => this.onChange(event));
    // 패널 안 키 입력이 편집기 단축키로 가지 않게 한다.
    this.element.addEventListener("keydown", event => event.stopPropagation());
  }

  refresh(state: PanelState): void {
    this.state = state;
    const s = state;
    const d = s.doc;
    const errors = s.problems.filter(p => p.level === "error");
    const warns = s.problems.filter(p => p.level === "warn");
    const mode = d.base ? "replace-geometry" : "new";
    this.element.innerHTML = `
      <h1>맵 편집기 <span class="me-dim">${d.mapId}</span></h1>
      <div class="me-grid">
        <span>이름</span><input type="text" data-target="map" data-field="name" value="${esc(d.name)}">
      </div>
      <div class="me-dim">출처 ${esc(d.source)}${d.eventMap ? " · 이벤트 맵" : ""} · 내보내기 <b>${mode}</b></div>
      <div class="me-dim">바뀐 항목: ${s.changed.length === 0 ? "없음" : esc(s.changed.join(", "))}</div>

      <h2>도구</h2>
      <div class="me-row">${TOOLS.map(t => `<button data-action="tool" data-tool="${t.tool}" class="${s.tool === t.tool ? "me-on" : ""}">${t.label} <kbd>${t.key}</kbd></button>`).join("")}</div>
      <div class="me-row">
        <button data-action="undo" ${s.canUndo ? "" : "disabled"}>되돌리기 <kbd>Ctrl+Z</kbd></button>
        <button data-action="redo" ${s.canRedo ? "" : "disabled"}>다시 <kbd>Ctrl+Y</kbd></button>
        <button data-action="fit">전체 보기 <kbd>Home</kbd></button>
      </div>
      <div class="me-row"><label><input type="checkbox" data-toggle="snap" ${s.toggles.snap ? "checked" : ""}>격자 맞춤 8px <kbd>G</kbd></label></div>
      <div class="me-row"><label><input type="checkbox" data-toggle="jumpBand" ${s.toggles.jumpBand ? "checked" : ""}>점프 높이 띠(${s.jump.apex}px) <kbd>J</kbd></label></div>
      <div class="me-row"><label><input type="checkbox" data-toggle="labels" ${s.toggles.labels ? "checked" : ""}>이름표</label>
        <label><input type="checkbox" data-toggle="newOneWay" ${s.toggles.newOneWay ? "checked" : ""}>새 발판 단방향</label></div>
      <div class="me-row"><label title="${esc(s.terrain.reason)}"><input type="checkbox" data-toggle="terrain" ${s.toggles.terrain ? "checked" : ""} ${s.terrain.available ? "" : "disabled"}>섬 지형 미리보기(CL08)</label></div>
      ${s.terrain.available ? "" : `<div class="me-dim">비활성: ${esc(s.terrain.reason)}</div>`}
      <div class="me-grid"><span>새 spawn</span><input type="text" list="me-actors" data-action-input="newSpawn" value="${esc(s.newSpawnContentId)}"></div>

      <h2>선택</h2>
      ${this.selectionHtml(s)}

      <h2>검사 <span class="${errors.length ? "me-err" : "me-ok"}">오류 ${errors.length}</span> · <span class="${warns.length ? "me-warn" : "me-dim"}">경고 ${warns.length}</span></h2>
      <ul>${[...errors, ...warns].slice(0, 200).map((p, i) => `<li data-problem="${i}" class="${p.level === "error" ? "me-err" : "me-warn"}">${esc(p.text)}</li>`).join("")}</ul>
      <div class="me-dim">도달 가능 여부는 반영 후 EventTool --reach로 판정한다.</div>

      <h2>파일</h2>
      <div class="me-row">
        <button data-action="download" ${errors.length ? "title=\"오류가 있어도 내려받을 수 있지만 반영 도구가 거절한다\"" : ""}>설계 내려받기 <kbd>Ctrl+S</kbd></button>
        <button data-action="open">설계 파일 열기</button>
        <input type="file" accept=".json,application/json" data-action-file hidden>
      </div>
      <div class="me-row">
        <button data-action="repo" ${s.repoDesign ? "" : "disabled"}>저장소 설계 불러오기</button>
        <button data-action="reload">content 다시 불러오기</button>
      </div>
      <div class="me-dim">내려받은 파일을 assets-src/maps/designs/${d.mapId}.json에 두고 apply-map-design.mjs로 반영한다. 편집기는 content를 쓰지 않는다.</div>
      ${d.links.length ? `<div class="me-dim">links: ${d.links.map((l: DesignLink) => esc(`${l.mapId}/${l.portal.id}→${l.portal.targetPortal}`)).join(", ")}</div>` : ""}
      <div class="me-grid"><span>메모(note)</span><span></span></div>
      <textarea data-target="map" data-field="note">${esc(d.note)}</textarea>

      <h2>물리 ${esc(s.jump.version)}</h2>
      <div>최고 점프 ${s.jump.apex}px · 체공 ${s.jump.airTicks} tick · 달려 뛴 거리 ${s.jump.runJumpDistance}px</div>
      <div class="me-dim">공유 물리 stepTick을 평지에서 실행해 잰 값이다.</div>
      <div>시험 캐릭터 <kbd>T</kbd> ${s.testActive ? "<span class=\"me-ok\">켜짐</span> — <kbd>←→</kbd> 걷기 <kbd>↑↓</kbd> 사다리 <kbd>Space</kbd> 점프 <kbd>↓+Space</kbd> 아래 점프" : "<span class=\"me-dim\">꺼짐(커서 위치에 놓는다)</span>"}</div>

      <h2>조작</h2>
      <div class="me-dim">휠 확대 · 가운데/오른쪽 끌기 또는 <kbd>←↑↓→</kbd> 이동 · 끌기 이동 · <kbd>Delete</kbd> 삭제 · <kbd>Esc</kbd> 취소<br>
      발판: 클릭으로 꺾은선을 이어 그린다(<kbd>Esc</kbd>/오른쪽 클릭 끝). 끝점을 다른 끝점 가까이 놓으면 붙고 자동 연결된다.
      선택 도구로 발판을 끌면 연결된 섬 전체가, <kbd>Shift</kbd>+끌기는 그 발판만 움직인다. 끝점 <kbd>Shift</kbd>+끌기는 연결을 떼어 낸다.<br>
      사다리·로프: 위아래로 끌어 만든다. spawn·포탈: 클릭하면 아래 발판에 붙는다.</div>
      <div class="me-msg">${esc(s.message)}</div>`;
  }

  private selectionHtml(s: PanelState): string {
    const sel = s.selection;
    const g = s.doc.geometry;
    const num = (field: string, value: number, extra = "") => `<span>${field}</span><input type="number" step="1" data-field="${field}" value="${value}" ${extra}>`;
    const text = (field: string, value: string, extra = "") => `<span>${field}</span><input type="text" data-field="${field}" value="${esc(value)}" ${extra}>`;
    const del = `<div class="me-row"><button data-action="delete">삭제 <kbd>Delete</kbd></button></div>`;
    if (!sel) {
      const b = g.bounds;
      return `<div class="me-dim">맵 bounds(선택 없음)</div><div class="me-grid" data-target="map">
        ${num("x", b.x)}${num("y", b.y)}${num("width", b.width)}${num("height", b.height)}</div>
        <div class="me-dim">발판 ${g.footholds.length} · 사다리 ${g.ladders.length} · 포탈 ${g.portals.length} · spawn ${g.spawns.length}</div>`;
    }
    if (sel.kind === "foothold") {
      const f = g.footholds.find(v => v.id === sel.id);
      if (!f) return "";
      const deg = f.x1 < f.x2 ? (Math.atan2(Math.abs(f.y2 - f.y1), f.x2 - f.x1) * 180 / Math.PI).toFixed(1) : "-";
      return `<div class="me-grid" data-target="foothold" data-id="${f.id}">
        <span>발판</span><b>#${f.id}</b>${num("x1", f.x1)}${num("y1", f.y1)}${num("x2", f.x2)}${num("y2", f.y2)}
        <span>단방향</span><input type="checkbox" data-field="oneWay" ${f.oneWay ? "checked" : ""}>
        <span>previous</span><span>${f.previous || "-"}</span><span>next</span><span>${f.next || "-"}</span>
        <span>경사</span><span>${deg}°</span><span>길이</span><span>${f.x2 - f.x1}px</span></div>${del}`;
    }
    if (sel.kind === "ladder") {
      const l = g.ladders.find(v => v.id === sel.id);
      if (!l) return "";
      return `<div class="me-grid" data-target="ladder" data-id="${esc(l.id)}">${text("id", l.id)}
        <span>kind</span><select data-field="kind">${["ladder", "rope"].map(k => `<option ${k === l.kind ? "selected" : ""}>${k}</option>`).join("")}</select>
        ${num("x", l.x)}${num("y1", l.y1)}${num("y2", l.y2)}<span>길이</span><span>${l.y2 - l.y1}px</span></div>${del}`;
    }
    if (sel.kind === "portal") {
      const p = g.portals.find(v => v.id === sel.id);
      if (!p) return "";
      const kinds = [...new Set([...PORTAL_KINDS, p.kind])];
      return `<div class="me-grid" data-target="portal" data-id="${esc(p.id)}">${text("id", p.id)}
        <span>kind</span><select data-field="kind">${kinds.map(k => `<option ${k === p.kind ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>
        ${num("x", p.x)}${num("y", p.y)}${num("targetMapId", p.targetMapId)}${text("targetPortal", p.targetPortal)}</div>
        <div class="me-dim">targetMapId가 이 맵(${s.doc.mapId})이면 같은 맵 안 이동이다.</div>${del}`;
    }
    const sp = g.spawns.find(v => v.id === sel.id);
    if (!sp) return "";
    return `<div class="me-grid" data-target="spawn" data-id="${esc(sp.id)}">${text("id", sp.id)}${text("contentId", sp.contentId, `list="me-actors"`)}
      ${num("x", sp.x)}${num("y", sp.y)}<span>footholdId</span><span>${sp.footholdId || "<span class=\"me-err\">없음</span>"}</span></div>
      <div class="me-row"><button data-action="attach">아래 발판에 붙이기</button><button data-action="delete">삭제 <kbd>Delete</kbd></button></div>`;
  }

  private onClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const problem = target.closest<HTMLElement>("[data-problem]");
    if (problem && this.state) {
      const errors = this.state.problems.filter(p => p.level === "error");
      const ordered = [...errors, ...this.state.problems.filter(p => p.level === "warn")];
      const picked = ordered[Number(problem.dataset.problem)];
      if (picked) this.actions.select(picked.target);
      return;
    }
    const button = target.closest<HTMLButtonElement>("button[data-action]");
    if (!button) return;
    const a = this.actions;
    switch (button.dataset.action) {
      case "tool": a.setTool(button.dataset.tool as Tool); break;
      case "undo": a.undo(); break;
      case "redo": a.redo(); break;
      case "fit": a.fit(); break;
      case "delete": a.deleteSelection(); break;
      case "attach": a.attachSpawn(); break;
      case "download": a.download(); break;
      case "open": this.element.querySelector<HTMLInputElement>("input[data-action-file]")?.click(); break;
      case "repo": a.loadRepoDesign(); break;
      case "reload": a.reloadContent(); break;
    }
  }

  private onChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.dataset.toggle) {
      this.actions.setToggle(input.dataset.toggle as ToggleName, input.checked);
      return;
    }
    if (input.dataset.actionInput === "newSpawn") {
      this.actions.setNewSpawnContentId(input.value.trim());
      return;
    }
    if (input.hasAttribute("data-action-file")) {
      const file = input.files?.[0];
      if (file) this.actions.openFile(file);
      input.value = "";
      return;
    }
    const field = input.dataset.field;
    if (!field) return;
    const holder = input.closest<HTMLElement>("[data-target]") ?? input;
    const kind = holder.dataset.target ?? input.dataset.target;
    const id = holder.dataset.id;
    const value = input.type === "checkbox" ? String(input.checked) : input.value;
    if (kind === "map") this.actions.edit({ kind: "map" }, field, value);
    else if (kind === "foothold") this.actions.edit({ kind: "foothold", id: Number(id) }, field, value);
    else if (kind === "ladder" || kind === "portal" || kind === "spawn") this.actions.edit({ kind, id: id ?? "" }, field, value);
  }
}
