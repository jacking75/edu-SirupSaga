// 정식 클라이언트 UI 뿌리(CL14): 지금 장면의 화면을 GameRoot 안에 그린다. 필드에서는 HUD(CL15)·사망 확인 창·획득 메시지·맵 로딩 가림막.
import "./lobby.css";
import { useEffect, useState } from "preact/hooks";
import type { App } from "../../app/App";
import { DeathPrompt } from "../combat/DeathPrompt";
import { GameRoot } from "../core/GameRoot";
import { GainLog } from "../hud/GainLog";
import { Hud } from "../hud/Hud";
import { unknownMessages } from "../messages.ko";
import { useStore } from "../useStore";
import { AppContext } from "./appContext";
import { CharacterCreate } from "./CharacterCreate";
import { CharacterSelect } from "./CharacterSelect";
import { ChannelSelect } from "./ChannelSelect";
import { Loading, MapLoadingOverlay } from "./Loading";
import { Login } from "./Login";
import { Title } from "./Title";
import { WorldSelect } from "./WorldSelect";
import { lazyComponent } from "../core/lazyComponent";

// 캐시샵 장면은 들어갈 때만 받는다(CL27 청크 분할)
const CashShop = lazyComponent<object>(() => import("./CashShop").then(module => module.CashShop), "캐시샵을 불러오는 중입니다.");

export function GameApp({ app }: { app: App }) {
  const route = useStore(app.router);
  return (
    <AppContext.Provider value={app}>
      <GameRoot services={app.ui} devStats={() => devStats(app)}>
        {route.scene === "title" && <Title key={route.serial} />}
        {route.scene === "login" && <Login key={route.serial} />}
        {route.scene === "world" && <WorldSelect key={route.serial} />}
        {route.scene === "channel" && <ChannelSelect key={route.serial} />}
        {route.scene === "character" && <CharacterSelect key={route.serial} />}
        {route.scene === "create" && <CharacterCreate key={route.serial} />}
        {route.scene === "loading" && <Loading key={route.serial} />}
        {route.scene === "field" && <FieldUi app={app} />}
        {route.scene === "cashShop" && <CashShop key={route.serial} />}
      </GameRoot>
    </AppContext.Provider>
  );
}

function FieldUi({ app }: { app: App }) {
  const field = app.field;
  const [ready, setReady] = useState(true);
  useEffect(() => {
    const handle = setInterval(() => setReady(Boolean(app.field?.scene.ready)), 200);
    return () => clearInterval(handle);
  }, []);
  if (!field) return null;
  return (
    <>
      <Hud app={app} />
      <GainLog gains={field.scene.gains} />
      <DeathPrompt combat={app.client.state.combat} onVisible={visible => { app.blockingUi = visible; }} />
      <MapLoadingOverlay visible={!ready} />
    </>
  );
}

function devStats(app: App): Record<string, string | number> {
  const renderer = app.renderer?.stats;
  const state = app.client.state;
  const world = state.world.get();
  const inventory = state.inventory.get().snapshot;
  const missing = app.assets?.index.missingCounts();
  return {
    scene: app.router.scene,
    session: app.client.status.get().session,
    drawCalls: renderer?.drawCalls ?? 0,
    sprites: renderer?.sprites ?? 0,
    baseline: world.baseline ? `${world.baseline.mapId}#${world.baseline.baselineId}` : "-",
    inventoryRevision: inventory ? String(inventory.revision) : "-",
    locks: [...state.locks()].join(",") || "-",
    fallback: missing ? Object.entries(missing).map(([kind, count]) => `${kind} ${count}`).join(" · ") : "-",
    unknownCodes: [...unknownMessages().keys()].join(",") || "-"
  };
}
