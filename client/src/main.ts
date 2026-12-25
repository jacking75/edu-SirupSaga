import "./style.css";
import { loadPreview, type ContentPreview } from "./content";
import { InspectorScene } from "./features/inspector/scene";
import { installGateway } from "./features/inspector/gateway";
import { installEntry } from "./features/auth/entry";

document.querySelector<HTMLDivElement>("#app")!.innerHTML = `
  <header>
    <div><h1>SirupSaga 콘텐츠 검사기</h1><p class="muted">서버와 브라우저가 같은 콘텐츠 좌표와 판정 계약을 확인한다.</p></div>
    <span class="badge">P00~P16 · 테스트용 임시 도형</span>
  </header>
  <main class="layout">
    <section class="panel">
      <div class="toolbar">
        <label>대표 맵 <select id="map-select" aria-label="대표 맵"></select></label>
        <label><input id="collision" type="checkbox" checked /> 충돌 bounds</label>
        <label><input id="anchors" type="checkbox" checked /> anchor·부착점</label>
        <label><input id="hitboxes" type="checkbox" checked /> 피격 bounds</label>
        <button id="reload" type="button">서버 콘텐츠 새로고침</button>
      </div>
      <div id="viewport" role="img" aria-label="대표 맵 지형·포탈·actor·판정 overlay"></div>
      <div class="legend">
        <span style="--color:#83bea9">발판</span><span style="--color:#87aef3">포탈</span>
        <span style="--color:#e5c488">사다리·로프</span><span style="--color:#85cbed">캐릭터</span>
        <span style="--color:#d5bcf5">NPC</span><span style="--color:#f2b883">몬스터</span>
        <span style="--color:#ffd16a">충돌</span><span style="--color:#f491a2">피격</span>
      </div>
      <p id="status" role="status">실제 API 콘텐츠를 불러오는 중이다.</p>
    </section>
    <div class="aside">
      <section class="panel"><h2>콘텐츠 계약</h2><dl id="content-info"></dl></section>
      <section class="panel"><h2>Gateway 연결 검사</h2>
        <p class="muted">실제 binary WebSocket Hello·Ping·서버 tick을 확인한다.</p>
        <div class="toolbar"><button id="connect" disabled>Gateway 연결</button><button id="ping" disabled>Ping 전송</button><button id="disconnect" disabled>연결 종료</button></div>
        <pre id="network-status" role="status">프로토콜 생성 계약을 준비하는 중이다.</pre>
      </section>
      <section class="panel"><h2>대표 플레이 흐름</h2>
        <p class="muted">로그인 → 월드 → 캐릭터 → 필수 채널 선택 → 입장 → 이동·사냥 → 보상·장비 → NPC·퀘스트 → 퇴장·복구 순서다.</p>
        <p class="muted">최소 UI는 로그인·채널 목록, HP/MP·레벨 HUD, 채팅, 인벤토리, 대화, 오류·재연결 영역이다. P00 검사기에서 해당 게임 기능의 완료를 주장하지 않는다.</p>
      </section>
    </div>
    <section class="panel catalog"><h2>Actor 규격 · 같은 서버 manifest</h2>
      <div class="scroll"><table><thead><tr><th>ID·분류</th><th>Visual / Collision / Hitbox (px)</th><th>Anchor·레이어·action</th><th>근거 상태</th></tr></thead><tbody id="actors"></tbody></table></div>
    </section>
    <section class="panel catalog"><h2>누락·미확정 콘텐츠</h2><div class="scroll"><table><thead><tr><th>ID·분류</th><th>미확정 필드</th><th>사유</th></tr></thead><tbody id="missing"></tbody></table></div></section>
  </main>`;

const status = document.querySelector<HTMLParagraphElement>("#status")!;
const mapSelect = document.querySelector<HTMLSelectElement>("#map-select")!;
const scene = new InspectorScene(document.querySelector<HTMLDivElement>("#viewport")!);
let preview: ContentPreview;

function pairs(entries: [string, string][]): void {
  const list = document.querySelector<HTMLDListElement>("#content-info")!;
  list.replaceChildren();
  for (const [key, value] of entries) {
    const term = document.createElement("dt"); term.textContent = key;
    const description = document.createElement("dd"); description.textContent = value;
    list.append(term, description);
  }
}

function row(table: string, values: string[]): void {
  const tr = document.createElement("tr");
  for (const value of values) { const td = document.createElement("td"); td.textContent = value; tr.append(td); }
  document.querySelector(table)!.append(tr);
}

function showMap(): void {
  const map = preview.maps.find(item => item.mapId.toString() === mapSelect.value);
  if (!map) return;
  scene.show(preview, map);
  status.classList.remove("error");
  status.textContent = `${map.name} · mapId ${map.mapId} · bounds (${map.bounds.x}, ${map.bounds.y}, ${map.bounds.width}, ${map.bounds.height}) px · 발판 ${map.footholds.length} · 포탈 ${map.portals.length} · spawn ${map.spawns.length} · ${map.reconstructionStatus}다.`;
  pairs([
    ["콘텐츠 버전", preview.contentVersion], ["Schema / 단위", `${preview.schemaVersion} / ${preview.unitsPerPixel} unit = 1 px`],
    ["좌표계", preview.coordinateSystem], ["Content hash", preview.contentHash],
    ["맵 근거", map.evidenceIds.join(", ")], ["렌더링 계약", "원본 x-right / y-down 좌표를 유지하고 렌더링에서만 y 부호를 바꾼다."]
  ]);
  Object.assign(window, { sirupSagaInspector: { preview, selectedMap: map, overlays: {
    collision: document.querySelector<HTMLInputElement>("#collision")!.checked,
    anchors: document.querySelector<HTMLInputElement>("#anchors")!.checked,
    hitboxes: document.querySelector<HTMLInputElement>("#hitboxes")!.checked
  } } });
}

async function refresh(): Promise<void> {
  try {
    const selected = mapSelect.value;
    preview = await loadPreview();
    mapSelect.replaceChildren(...preview.maps.map(map => {
      const option = document.createElement("option"); option.value = map.mapId.toString(); option.textContent = `${map.mapId} · ${map.name}`; return option;
    }));
    if (preview.maps.some(map => map.mapId.toString() === selected)) mapSelect.value = selected;
    document.querySelector("#actors")!.replaceChildren();
    for (const actor of preview.actors) {
      const bounds = [actor.visualBounds, actor.collisionBounds, actor.hitbox].map(value => `(${value.x},${value.y}) ${value.width}×${value.height}`).join(" / ");
      row("#actors", [`${actor.contentId} · ${actor.category} · ${actor.name}`, bounds, `(${actor.anchor.x},${actor.anchor.y}) · layer ${actor.layer} · ${actor.animationActions.join(", ")}`, `${actor.reconstructionStatus} · ${actor.assetStatus} · ${actor.evidenceIds.join(", ")}`]);
    }
    document.querySelector("#missing")!.replaceChildren();
    for (const missing of preview.missing) row("#missing", [`${missing.contentId} · ${missing.category}`, missing.properties.join(", "), missing.reason]);
    showMap();
  } catch (error) {
    status.classList.add("error");
    status.textContent = `${error instanceof Error ? error.message : String(error)}다. API 기동 상태를 확인한 뒤 새로고침한다.`;
  }
}

mapSelect.addEventListener("change", showMap);
document.querySelector("#reload")!.addEventListener("click", () => void refresh());
for (const name of ["collision", "anchors", "hitboxes"] as const) {
  document.querySelector<HTMLInputElement>(`#${name}`)!.addEventListener("change", event => {
    scene.overlay(name, (event.target as HTMLInputElement).checked);
    if (preview) showMap();
  });
}
void refresh();
installGateway(() => preview?.contentHash);
installEntry(() => preview);
