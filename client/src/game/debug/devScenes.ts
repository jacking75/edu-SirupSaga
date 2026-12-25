// 개발 장면 등록부다(CL06). `/play/?scene=<이름>`으로 고른다.
// main.ts는 개발 빌드(import.meta.env.DEV)나 VITE_DEV_SCENES=1 빌드에서만 이 모듈을 동적 import한다.
// 그래서 일반 배포 빌드에는 개발 장면 코드가 들어가지 않고 일반 /play/ 부팅에 영향이 없다.
//
// 장면 추가: 아래 DEV_SCENES에 한 줄을 더한다. 장면 모듈은 DevSceneModule을 default로 내보낸다.
//   physics(CL29), map·editor(CL07/CL08), avatar·rig(CL09), actors(CL10)가 여기에 붙는다.
import type { Viewport } from "../app/Viewport";
import { Renderer } from "../render/Renderer";
import { RenderLoop, type FrameInfo } from "../render/RenderLoop";
import { DebugOverlay } from "./DebugOverlay";

export interface DevSceneContext {
  viewport: Viewport;
  renderer: Renderer;
  overlay: DebugOverlay;
  /** 주소의 query(장면별 옵션) */
  params: URLSearchParams;
}

export interface DevSceneRuntime {
  /** rAF마다 호출된다. renderer.beginFrame() 뒤, renderer.render() 전에 sprite를 push한다. */
  frame(info: FrameInfo): void;
  /** 50ms 시뮬레이션 tick */
  tick?(tick: number): void;
  dispose?(): void;
}

export interface DevSceneModule {
  title: string;
  setup(context: DevSceneContext): Promise<DevSceneRuntime>;
}

export const DEV_SCENES: Record<string, () => Promise<{ default: DevSceneModule }>> = {
  "render-test": () => import("./scenes/RenderTestScene"),
  physics: () => import("./scenes/PhysicsScene"),
  // CL08 맵 표현. `/play/?scene=map&map=<mapId>`
  map: () => import("./scenes/MapScene"),
  // CL07 맵 편집기. main.ts가 `/play/?editor=<mapId>`를 이 장면으로 보낸다.
  "map-editor": () => import("./MapEditor"),
  // CL10 actor 표현·보간
  actors: () => import("./scenes/ActorsScene"),
  // CL27 성능 예산 측정(actors load mode를 캐릭터 100·몹 50·드롭 200으로). `/play/?scene=perf&csv=1`
  perf: () => import("./scenes/ActorsScene"),
  // CL09 아바타 확인과 리그 편집기(`/play/?rig`)
  avatar: () => import("./scenes/AvatarScene"),
  rig: () => import("./RigEditor"),
  // CL11 조작(가짜 서버로 실제 GameState·InputMapper·ControlSystem·FieldScene)
  controls: () => import("./scenes/ControlsScene"),
  // CL12 전투 연출(가짜 서버 실시간, mode=gallery 견본)
  combat: () => import("./scenes/CombatScene"),
  // CL13 UI 프레임워크(창 30개·끌어 놓기·툴팁·메뉴·모달)
  ui: () => import("./scenes/UiScene")
};

/** 개발 장면을 띄운다. 모르는 이름이면 장면 목록을 보여 준다. */
export async function startDevScene(name: string, viewport: Viewport): Promise<void> {
  const overlay = new DebugOverlay(viewport.element, name);
  const load = DEV_SCENES[name];
  if (!load) {
    overlay.message(`모르는 개발 장면이다. 가능한 장면: ${Object.keys(DEV_SCENES).join(", ")}`);
    return;
  }
  const renderer = new Renderer(viewport.canvas, viewport.fit);
  overlay.attach({ renderer });
  viewport.onChange(fit => renderer.applyFit(fit));
  const params = new URLSearchParams(location.search);
  let runtime: DevSceneRuntime;
  try {
    const module = (await load()).default;
    document.title = `SirupSaga dev · ${module.title}`;
    runtime = await module.setup({ viewport, renderer, overlay, params });
  } catch (error) {
    overlay.message(`장면을 준비하지 못했다: ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  }
  const loop = new RenderLoop({
    onTick: tick => runtime.tick?.(tick),
    onFrame: info => {
      const started = performance.now();
      renderer.beginFrame();
      runtime.frame(info);
      renderer.render();
      overlay.sample(info.dtMs, performance.now() - started, info.nowMs);
    },
    onResume: hiddenMs => console.info(`[${name}] ${Math.round(hiddenMs)}ms 숨김 뒤 재개`)
  });
  loop.start();
  Object.assign(window, { __sirupDevScene: { name, loop, renderer, overlay } });
}
