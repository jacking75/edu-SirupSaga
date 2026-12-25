// 정식 게임 클라이언트 진입점이다. 기존 검사기(features/inspector)와 controller를 import하지 않는다.
// - 게임 루트: 검은 띠 + field canvas + 논리 W×H UI 루트(app/Viewport.ts).
// - `?res=1920x1080`: 해상도 옵션(4.1절)을 고른다. 없으면 옵션 창(CL25)이 저장한 해상도, 그다음 이전 키를 읽는다.
// - `?scene=<이름>`: 개발 빌드(또는 VITE_DEV_SCENES=1 빌드)에서만 개발 장면(debug/devScenes.ts)을 띄운다.
// - `?editor=<mapId>`: 같은 조건에서 맵 편집기(CL07, debug/MapEditor.ts) 장면을 띄운다.
// - `?fake=1`: 같은 조건에서 정식 앱 전체를 가짜 API·가짜 서버(debug/fake/FakeLobby.ts)로 돌린다(CL14 확인용).
import { render, h } from "preact";
import { normalizeSettings, SETTINGS_KEY } from "./app/settings";
import "./game.css";
import { App } from "./app/App";
import { DEFAULT_RESOLUTION, parseResolution } from "./app/resolution";
import { Viewport } from "./app/Viewport";
import { GameApp } from "./ui/scenes/GameApp";
import { flushPlaytest } from "./playtest";
import type { GameClient } from "./app/GameClient";

const RESOLUTION_SETTING_KEY = "sirupsaga.resolution";
const DEV_SCENES_ENABLED = import.meta.env.DEV || import.meta.env.VITE_DEV_SCENES === "1";

function storedSettingsResolution(): string | null {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? normalizeSettings(JSON.parse(raw)).display.resolution : null;
  } catch {
    return null;
  }
}

function storedResolution(): string | null {
  try {
    return localStorage.getItem(RESOLUTION_SETTING_KEY);
  } catch {
    return null;
  }
}

const params = new URLSearchParams(location.search);
// 해상도: 주소 `?res` > 옵션 저장값(CL25 `sirupsaga.settings`) > 이전 키 `sirupsaga.resolution` > 기본
const resolution = parseResolution(params.get("res")) ?? parseResolution(storedSettingsResolution()) ?? parseResolution(storedResolution()) ?? DEFAULT_RESOLUTION;
const viewport = new Viewport(document.querySelector<HTMLDivElement>("#game-root")!, resolution);
// `?editor=<mapId>`는 맵 편집기(CL07), `?rig`는 리그 편집기(CL09) 장면의 줄임이다(개발 전용).
const devScene = DEV_SCENES_ENABLED
  ? params.get("scene") ?? (params.has("editor") ? "map-editor" : params.has("rig") ? "rig" : null)
  : null;

if (devScene !== null) {
  void import("./debug/devScenes").then(module => module.startDevScene(devScene, viewport));
} else if (DEV_SCENES_ENABLED && params.has("fake")) {
  void import("./debug/fake/FakeLobby").then(async module => {
    const fake = await module.createFakeClient();
    setInterval(() => fake.tick(), 50);
    startGame(fake.client);
  });
} else {
  flushPlaytest();
  window.addEventListener("online", flushPlaytest);
  startGame();
}

/** 일반 부팅: 타이틀 → 로그인 → 월드 → 채널 → 캐릭터 → 로딩 → 필드(CL14). */
function startGame(client?: GameClient): void {
  const app = new App({ viewport, client });
  if (DEV_SCENES_ENABLED || import.meta.env.MODE === "verification") Object.assign(window, { __sirupApp: app });
  // 검증 hook(CL28): verification 모드에서만 읽기 전용 window.sirupSagaGame을 둔다. 운영 빌드에는 이 import가 남지 않는다.
  if (import.meta.env.MODE === "verification") void import("./debug/bridge").then(module => module.installVerificationBridge(app));
  const host = document.createElement("div");
  host.className = "ui-host";
  viewport.uiRoot.append(host);
  render(h(GameApp, { app }), host);
  void app.start();
}
