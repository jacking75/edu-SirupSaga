// 개발 장면에서 정식 필드를 서버 없이 조립한다(CL11~CL15, 개발 전용).
// 실제 GameState·InputMapper·ControlSystem·PredictionDriver·FieldScene을 쓰고 서버 자리에 FakeServer를 둔다.
// 정식 진입(GameClient, CL14)과 다른 점은 SessionMachine·소켓 대신 가짜 세션 제어를 쓰는 것뿐이다.
import { EventRules, type EventRulePack } from "../../state/event/eventRules";
import type { ContentPreview } from "../../../content";
import { characterLook, FieldScene, loadFieldAssets, type FieldAssets } from "../../app/FieldScene";
import type { Viewport } from "../../app/Viewport";
import type { Renderer } from "../../render/Renderer";
import { ControlSystem, type ControlUi } from "../../sim/ControlSystem";
import { InputMapper } from "../../sim/InputMapper";
import { defaultBindings, type KeyBindingMap } from "../../sim/KeyBindings";
import { PredictionDriver } from "../../sim/PredictionDriver";
import { ContentStore } from "../../state/ContentStore";
import { GameEventBus } from "../../state/GameEventBus";
import { GameState, type SessionControl } from "../../state/GameState";
import type { PauseReason } from "../../net/SessionMachine";
import { devRulesFetcher, FAKE_CHARACTER_ID, FakeServer, loadFakeContent, type FakeServerOptions } from "./FakeServer";

export interface FakeFieldOptions {
  viewport: Viewport;
  renderer: Renderer;
  mapId: number;
  ui: ControlUi;
  start?: { x: number; y: number };
  bindings?: KeyBindingMap;
  frozenMobs?: boolean;
  minimapHost?: HTMLElement;
  /** 가짜 서버 연출 옵션(다른 캐릭터·접촉 피해·시작 HP, CL12) */
  server?: Pick<FakeServerOptions, "otherPlayer" | "contactDamage" | "startHp">;
  /** 가짜 서버를 만든 뒤·입장 전에 부른다(몹 배치 등) */
  beforeStart?(server: FakeServer): void;
}

export interface FakeField {
  preview: ContentPreview;
  assets: FieldAssets;
  server: FakeServer;
  state: GameState;
  input: InputMapper;
  control: ControlSystem;
  driver: PredictionDriver;
  field: FieldScene;
  /** RenderLoop tick(50ms): 조작 → 이동 예측 → 가짜 서버 tick 순서 */
  tick(): void;
  paused: Set<PauseReason>;
}

export async function createFakeField(options: FakeFieldOptions): Promise<FakeField> {
  const [data, assets] = await Promise.all([loadFakeContent(), loadFieldAssets(options.viewport.fit.atlasScale)]);
  const content = new ContentStore(devRulesFetcher);
  content.setPreview(data.preview);
  // 이벤트 rule pack(배 노선 등)도 정식 진입(GameClient.loadContent)처럼 읽는다(항해 맵의 배경 흐름·배 그림 확인용)
  const [, , , events] = await Promise.all([content.rules("combat"), content.rules("items"), content.rules("abilities"), content.rules<EventRulePack>("events")]);
  const bus = new GameEventBus();
  const server = new FakeServer({ preview: data.preview, mapId: options.mapId, combat: data.combat, items: data.items, abilities: data.abilities, now: () => performance.now(), start: options.start, frozenMobs: options.frozenMobs, ...options.server });
  const paused = new Set<PauseReason>();
  let state!: GameState;
  const control: SessionControl = {
    connected: () => true,
    canSend: () => true,
    leaving: () => false,
    pause: reason => { paused.add(reason); for (const listener of state.sessionListeners()) if (!listener.reasons || listener.reasons.has(reason)) listener.pause?.(reason); },
    resume: reason => { paused.delete(reason); for (const listener of state.sessionListeners()) if (!listener.reasons || listener.reasons.has(reason)) listener.resume?.(reason); },
    activate: () => {}
  };
  let controlSystem: ControlSystem | undefined;
  const input = new InputMapper(options.bindings ?? defaultBindings(), {
    press: (binding, code) => controlSystem?.press(binding, code),
    system: key => controlSystem?.system(key) ?? false,
    pointer: (kind, x, y) => controlSystem?.pointer(kind, x, y)
  });
  state = new GameState({ content, preview: () => data.preview, bus, senders: server, session: control, input });
  state.events.setRules(new EventRules(events));
  server.attach(state);
  const driver = new PredictionDriver(state.movement, input, () => data.preview);
  const field = new FieldScene({
    renderer: options.renderer, assets, state, driver, preview: () => data.preview, minimapHost: options.minimapHost,
    look: () => characterLook({ skin: 0, face: 20000, hair: 30000, gender: 0 }, { skins: [0, 1, 2, 3], faces: [20000], hairs: [30000] })
  });
  controlSystem = new ControlSystem({ state, driver, presenter: field, ui: options.ui, now: () => performance.now() });
  controlSystem.bind(input);
  // 입장: SessionMachine 대신 listener에 직접 세션을 알린다(정식은 AuthResult 수락 시점).
  const identity = { worldId: 1, channelId: 1, characterId: FAKE_CHARACTER_ID, admissionId: crypto.randomUUID(), sessionGeneration: server.generation, ownerEpoch: 1n };
  for (const listener of state.sessionListeners()) listener.session?.(identity);
  state.authenticated(identity, data.preview.contentHash, false);
  options.beforeStart?.(server);
  server.start();
  await field.prepare(options.mapId);
  input.attach(options.viewport.canvas, options.viewport);
  input.setEnabled(true);
  const result: FakeField = {
    preview: data.preview, assets, server, state, input, control: controlSystem, driver, field, paused,
    tick: () => { controlSystem!.tick(); driver.tick(); server.tick(); }
  };
  return result;
}

