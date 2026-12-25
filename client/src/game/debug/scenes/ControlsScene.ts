// `/play/?scene=controls`: 조작 확인 장면(CL11, 개발 전용). 서버 없이 가짜 서버(FakeServer)로 실제 GameState·InputMapper·
// ControlSystem·PredictionDriver·FieldScene을 돌린다.
//
// 조작(기본 키 설정, 4.3절): ←/→ 이동, ↑ 포탈·사다리, ↓ 엎드리기·사다리, Alt 점프(↓+Alt 아래 점프), Ctrl 공격(누르고 있으면 반복),
//   Z 줍기, Shift·Ins 스킬(초보자 버프 2종), Del HP 포션, F1~F7 표정, NPC 더블클릭, I/E/S/K/Q/M/P/G/B 창(이 장면은 안내만).
// 표시: 공격 범위(노랑, 기본 공격 서버 규칙), 줍기 범위(초록), 고른 공격 대상(빨강 테두리), 범위 안 포탈(파랑), 줍기 대상(초록 테두리).
// query: map(기본 100010000), px·py 시작 위치, arrange=1 시작 위치 앞뒤에 몹·드롭을 배치하고 몹을 멈춘다(스크린샷용), names=0,
//        overlay=0 개발 overlay 숨김
import type { ActorContent } from "../../../content";
import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace } from "three";
import { frameFromRect, type AtlasFrame } from "../../render/Atlas";
import { LayerGroup, sortKey } from "../../render/Layers";
import type { SpriteInstance } from "../../render/SpriteBatch";
import { keyLabel, type WindowId } from "../../sim/KeyBindings";
import { BASIC_ATTACK_BEHIND, PICKUP_RANGE, pickAttackTarget, pickDrop } from "../../sim/Targeting";
import type { DevSceneModule } from "../devScenes";
import { createFakeField } from "../fake/FakeField";

const OVERLAY_Z = sortKey(LayerGroup.FOREGROUND, 950);

function whiteFrame(): AtlasFrame {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return frameFromRect(texture, 1, 1, { x: 0, y: 0, w: 1, h: 1 }, 1, [0, 0]);
}

const scene: DevSceneModule = {
  title: "controls",
  async setup({ viewport, renderer, overlay, params }) {
    const mapId = Number(params.get("map") ?? 100010000);
    const px = params.get("px"), py = params.get("py");
    const notices: string[] = [];
    const notice = (text: string) => { notices.unshift(`${new Date().toLocaleTimeString("ko-KR")} ${text}`); notices.length = Math.min(notices.length, 5); };
    const arrange = params.get("arrange") === "1";
    const fake = await createFakeField({
      viewport, renderer, mapId, frozenMobs: arrange, minimapHost: viewport.uiRoot,
      start: px && py ? { x: Number(px), y: Number(py) } : undefined,
      ui: {
        toggleWindow: (id: WindowId) => notice(`창 열기/닫기: ${id}(CL13·CL17)`),
        openChat: () => { notice("채팅 입력 열기(CL15)"); return true; },
        escape: () => { notice("Esc: 맨 위 창 닫기/시스템 메뉴(CL13·CL25)"); return true; },
        notice: (key, code) => notice(`안내 ${key}${code ? ` ${code}` : ""}`),
        blocking: () => false,
        playerMenu: target => notice(`플레이어 메뉴 slot ${target.slot}(CL19)`)
      }
    });
    const { state, server, field, control, driver, input } = fake;
    if (params.get("names") === "0") field.actors.showMobNames = false;
    if (arrange) {
      const self = server.position;
      const mobs = server.mobList().filter(mob => Math.abs(mob.y - self.y) < 8);
      // 앞(오른쪽) 60px·150px, 뒤 40px에 몹을 두고 발 앞에 드롭 두 개를 둔다.
      if (mobs[0]) server.placeMob(mobs[0].slot, self.x + 60, -1);
      if (mobs[1]) server.placeMob(mobs[1].slot, self.x + 150, -1);
      if (mobs[2]) server.placeMob(mobs[2].slot, self.x - 40, 1);
      server.placeDrop(self.x + 20, self.y, 2000000);
      server.placeDrop(self.x - 70, self.y, 0, 120);
    }
    viewport.uiRoot.querySelector<HTMLElement>(".minimap")?.style.setProperty("top", "6px");
    Object.assign(overlay.element.style, { top: "4px", left: "auto", right: "4px" });
    if (params.get("overlay") === "0") overlay.element.style.display = "none";

    const pixel = whiteFrame();
    const s: SpriteInstance = { frame: pixel, x: 0, y: 0, z: OVERLAY_Z, pivot: [0, 0] };
    const rect = (x: number, y: number, w: number, h: number, tint: number, alpha: number) => {
      s.x = x; s.y = y; s.scaleX = w; s.scaleY = h; s.tint = tint; s.alpha = alpha; s.rotation = 0; s.pivot = [0, 0]; s.z = OVERLAY_Z;
      renderer.sprites.push(s);
    };
    const outline = (x: number, y: number, w: number, h: number, tint: number) => {
      rect(x, y, w, 2, tint, 1); rect(x, y + h - 2, w, 2, tint, 1); rect(x, y, 2, h, tint, 1); rect(x + w - 2, y, 2, h, tint, 1);
    };
    const hitbox = (contentId: string): ActorContent["hitbox"] | undefined => fake.preview.actors.find(actor => actor.contentId === contentId)?.hitbox;

    overlay.attach({
      loader: fake.assets.loader, index: fake.assets.index,
      extra: () => {
        const pose = field.selfPose;
        const combat = state.combat.get();
        const stats = combat.stats;
        const potions = state.inventory.get().displayed?.items.filter(item => item.itemId === 2000000).reduce((sum, item) => sum + item.quantity, 0) ?? 0;
        const ability = state.ability.get().displayed;
        const held = Object.entries(input.currentBindings).filter(([code]) => input.isHeld("move") && code.startsWith("Arrow")).map(([code]) => keyLabel(code));
        return {
          self: pose ? `(${pose.x.toFixed(0)}, ${pose.y.toFixed(0)}) ${pose.action} 방향 ${pose.facing > 0 ? "→" : "←"} ${pose.grounded ? "지면" : "공중"} · 눌림 ${held.join("") || "-"} · 해제 ${input.releases}` : "준비 중",
          stats: stats ? `Lv.${stats.level} HP ${stats.hp}/${stats.maxHp} MP ${stats.mp}/${stats.maxMp} EXP ${stats.exp}/${stats.expToNext} 메소 ${stats.mesos} · HP 포션 ${potions} · 버프 ${ability?.buffs.length ?? 0}` : "성장 상태 대기",
          control: `공격 ${control.stats.attacks} · 헛스윙 ${control.stats.swings} · 줍기 ${control.stats.pickups} · 포탈 ${control.stats.portals} · 스킬 ${control.stats.skills} · 아이템 ${control.stats.items} · NPC ${control.stats.npcOpens} · 막힘 ${control.stats.blocked} · 잠금 ${[...state.locks()].join(",") || "-"}`,
          portal: `포탈 ${state.get().portal} · 가까운 포탈 ${state.movement.nearbyPortal?.id ?? "-"}`,
          notices: notices.join(" | ") || "-",
          server: server.log.slice(-4).join(" | ") || "-",
          keys: "←→ 이동 · ↑ 포탈/사다리 · ↓ 엎드리기 · Alt 점프 · Ctrl 공격 · Z 줍기 · Shift/Ins 스킬 · Del 포션 · F1~F7 표정 · NPC 더블클릭"
        };
      }
    });
    Object.assign(window, { __sirupControls: fake });

    return {
      tick() { fake.tick(); },
      frame(info) {
        field.frame(info);
        const pose = field.selfPose;
        const policy = state.combat.get().policy;
        if (!pose || !policy) return;
        const self = driver.position ?? pose;
        const direction = driver.facing;
        // 기본 공격 범위(서버 규칙): 정면 사거리 + 등 뒤 12px, 위아래 세로 범위
        const range = policy.meleeRangePixels;
        const left = direction > 0 ? self.x - BASIC_ATTACK_BEHIND : self.x - range;
        rect(left, self.y - policy.verticalRangePixels, range + BASIC_ATTACK_BEHIND, policy.verticalRangePixels * 2, 0xffd040, 0.16);
        rect(self.x - PICKUP_RANGE.x, self.y - PICKUP_RANGE.y, PICKUP_RANGE.x * 2, PICKUP_RANGE.y * 2, 0x40e070, 0.14);
        const world = state.world.get();
        const target = pickAttackTarget(self, direction, world.actors.filter(actor => actor.kind === 3), { horizontal: range, vertical: policy.verticalRangePixels, behind: BASIC_ATTACK_BEHIND });
        if (target) {
          const actor = world.actors.find(value => value.slot === target.slot && value.generation === target.generation);
          const box = field.actors.hitboxOf(target) ?? (actor && hitbox(actor.contentId) && { x: actor.x + hitbox(actor.contentId)!.x, y: actor.y + hitbox(actor.contentId)!.y, width: hitbox(actor.contentId)!.width, height: hitbox(actor.contentId)!.height });
          if (box) outline(box.x - 2, box.y - 2, box.width + 4, box.height + 4, 0xff3030);
        }
        const characterId = state.identity?.characterId;
        const drop = characterId ? pickDrop(self, state.combat.get().drops, characterId, Date.now()) : undefined;
        if (drop) outline(drop.x - 18, drop.y - 34, 36, 36, 0x30d060);
        const portal = state.movement.nearbyPortal;
        if (portal) outline(portal.x - 24, portal.y - 90, 48, 90, 0x3a8cff);
      }
    };
  }
};

export default scene;
