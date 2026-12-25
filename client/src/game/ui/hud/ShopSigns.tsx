// 개인상점 간판(CL20 3번): 같은 맵에서 상점을 연 캐릭터 머리 위에 간판을 그린다. 두 번 누르면(400ms, IconSlot과 같은 수동 판정) 그 판매자의 상점 목록(ShopBrowse)을 연다.
// 판매자 위치는 경제 Full players(이름) → 같은 맵 actor 이름으로 찾는다(ActorView에 캐릭터 ID가 없다). 말풍선과 같이 DOM으로 그리고 매 프레임 위치만 옮긴다.
import { useEffect, useRef } from "preact/hooks";
import type { App } from "../../app/App";
import { browseTarget, openListings } from "../windows/PersonalShop";

const SIGN_OFFSET = 96;
const DOUBLE_TAP_MS = 400;

export function ShopSigns({ app }: { app: App }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const signs = new Map<string, HTMLButtonElement>();
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const camera = app.renderer?.camera;
      const host = layer.current;
      if (!camera || !host) return;
      const { baseline, actors } = app.client.state.world.get();
      const economy = app.client.state.economy;
      const sellers = new Map<string, string>();
      for (const listing of openListings(app)) {
        const name = economy.nameOf(listing.sellerId) ?? (listing.sellerId === economy.characterId ? app.client.state.self()?.name : undefined);
        if (name) sellers.set(listing.sellerId, name);
      }
      const scaleX = app.ui.space.width / camera.viewWidth, scaleY = app.ui.space.height / camera.viewHeight;
      for (const [sellerId, sign] of signs) if (!sellers.has(sellerId)) { sign.remove(); signs.delete(sellerId); }
      for (const [sellerId, name] of sellers) {
        const self = sellerId === economy.characterId;
        const actor = self ? app.field?.scene.selfPose : actors.find(a => a.kind === 1 && a.name === name && !(baseline && a.slot === baseline.selfSlot && a.generation === baseline.selfGeneration));
        let sign = signs.get(sellerId);
        if (!actor) { sign?.remove(); signs.delete(sellerId); continue; }
        if (!sign) {
          sign = document.createElement("button");
          sign.type = "button";
          sign.className = "shop-sign";
          sign.textContent = `${name}의 상점`;
          let last = 0;
          sign.title = "두 번 눌러 상점 열기";
          sign.addEventListener("click", event => {
            if (event.timeStamp - last > DOUBLE_TAP_MS) { last = event.timeStamp; return; }
            last = 0; browseTarget.set(sellerId); app.ui.windows.open("shopBrowse");
          });
          host.append(sign);
          signs.set(sellerId, sign);
        }
        const p = camera.worldToScreen(actor.x, actor.y - SIGN_OFFSET);
        sign.style.transform = `translate(${Math.round(p.x * scaleX)}px, ${Math.round(p.y * scaleY)}px) translate(-50%, -100%)`;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); for (const sign of signs.values()) sign.remove(); };
  }, []);
  return <div ref={layer} class="shop-signs" />;
}
