// `/play/?scene=combat`: 전투 연출 확인 장면(CL12, 개발 전용).
//
// mode=live(기본)  가짜 서버로 정식 필드를 돌린다. 조작은 controls 장면과 같다(Ctrl 공격·Z 줍기 등). 다른 캐릭터 하나가 근처 몹을
//                  공격하고(S2, 다른 사람 피해 숫자), 몹과 겹치면 접촉 피해(보라 숫자·깜박임)를 받는다. HP가 0이 되면 묘비와 사망 확인 창.
//                  query: hp=<시작 HP>(사망 연출 확인), map·px·py, overlay=0
// mode=gallery     실제 연출 모듈(DamageNumbers·HitEffects·LevelUp·Tombstone·MobHpBars·GainLog)을 가상 시계 t(ms)에 멈춘 견본 화면.
//                  query: t=<ms>(기본 260)
import { h, render } from "preact";
import type { ActorProjection } from "../../../features/world/projection";
import { loadFieldAssets } from "../../app/FieldScene";
import { ActorRenderer } from "../../render/actors/ActorRenderer";
import type { ActorDrawContext } from "../../render/actors/viewCommon";
import type { AtlasFrame } from "../../render/Atlas";
import { DamageNumbers, type DamageStyle } from "../../render/effects/DamageNumbers";
import { GainMessages } from "../../render/effects/GainMessages";
import { HitEffects } from "../../render/effects/HitEffects";
import { LevelUpEffects } from "../../render/effects/LevelUp";
import { MobHpBars } from "../../render/effects/MobHpBars";
import { ParticleSystem } from "../../render/effects/Particles";
import { Tombstone, TOMBSTONE_FALL_MS } from "../../render/effects/Tombstone";
import { EFFECT_GLOW_Z, EFFECT_Z, seeded } from "../../render/effects/effectCommon";
import { mapZ, ZKind } from "../../render/Layers";
import { LayerGroup, sortKey } from "../../render/Layers";
import type { TextStyle } from "../../render/text/BitmapText";
import { DeathPrompt } from "../../ui/combat/DeathPrompt";
import { createUiServices, GameRoot } from "../../ui/core/GameRoot";
import { GainLog } from "../../ui/hud/GainLog";
import type { DevSceneModule } from "../devScenes";
import { createFakeField } from "../fake/FakeField";
import { pushSprite } from "../../render/actors/viewCommon";

const LABEL: TextStyle = { size: 12, weight: "bold", color: "#1d2b38", background: { color: "rgba(255, 255, 255, 0.8)", radius: 4, padX: 5, padY: 2 } };

const scene: DevSceneModule = {
  title: "combat",
  async setup(context) {
    if (context.params.get("mode") === "gallery") return gallery(context);
    const { viewport, renderer, overlay, params } = context;
    let promptVisible = false;
    const notices: string[] = [];
    const ui = createUiServices(viewport.space);
    const fake = await createFakeField({
      viewport, renderer, mapId: Number(params.get("map") ?? 100010000), minimapHost: viewport.uiRoot,
      start: params.get("px") && params.get("py") ? { x: Number(params.get("px")), y: Number(params.get("py")) } : { x: -760, y: 300 },
      ui: {
        toggleWindow: () => {}, openChat: () => false, escape: () => false, blocking: () => promptVisible,
        notice: (key, code) => { notices.unshift(`${key}${code ? ` ${code}` : ""}`); notices.length = Math.min(notices.length, 4); ui.toasts.notice(key, code); }
      },
      server: { otherPlayer: true, contactDamage: params.get("contact") !== "0", startHp: params.has("hp") ? Number(params.get("hp")) : undefined }
    });
    const { state, field, server } = fake;
    const host = document.createElement("div");
    host.className = "ui-host";
    viewport.uiRoot.append(host);
    render(h(GameRoot, { services: ui }, h(GainLog, { gains: field.gains }), h(DeathPrompt, { combat: state.combat, onVisible: (visible: boolean) => { promptVisible = visible; } })), host);
    Object.assign(overlay.element.style, { top: "4px", left: "auto", right: "4px" });
    if (params.get("overlay") === "0") overlay.element.style.display = "none";
    overlay.attach({
      loader: fake.assets.loader, index: fake.assets.index,
      extra: () => {
        const stats = state.combat.get().stats;
        const effects = field.effects.stats();
        return {
          stats: stats ? `Lv.${stats.level} HP ${stats.hp}/${stats.maxHp} EXP ${stats.exp}/${stats.expToNext}` : "-",
          effects: `피해 묶음 ${effects.damageGroups} · 누적 줄 ${effects.damageLines} · 타격 ${effects.hits} · 입자 ${effects.particles} · HP 바 ${effects.hpBars} · 레벨업 ${effects.levelUps}`,
          server: server.log.slice(-3).join(" | ") || "-",
          notices: notices.join(" | ") || "-"
        };
      }
    });
    Object.assign(window, { __sirupCombat: fake });
    return { tick() { fake.tick(); }, frame(info) { field.frame(info); } };
  }
};

export default scene;

// ---------------------------------------------------------------------------------------------
// mode=gallery: 가상 시계 견본

async function gallery({ viewport, renderer, params, overlay }: Parameters<DevSceneModule["setup"]>[0]) {
  overlay.element.style.display = "none";
  const t = Number(params.get("t") ?? 260);
  const assets = await loadFieldAssets(viewport.fit.atlasScale);
  const frames = { named: (name: string) => assets.actorAssets.namedFrame(name) };
  let now = 0;
  const actors = new ActorRenderer({ renderer, assets: assets.actorAssets, clock: () => now, showMobNames: false });
  const mobs: ActorProjection[] = [180, 420, 660, 900, 1140].map((x, i) => ({ slot: i + 1, generation: 1, kind: 3, contentId: ["mob:100100", "mob:120100", "mob:130100", "mob:100100", "mob:120100"][i], name: "", x, y: 330, revision: 1n, hp: [60, 18, 40, 4, 30][i], maxHp: 60, action: "idle", facing: -1 }));
  actors.sync(mobs);
  const particles = new ParticleSystem();
  const digits = new DamageNumbers({ glyph: (style: DamageStyle, glyph: string) => frames.named(`digit/${style}/${glyph}`), critMark: () => frames.named("digit/critical-mark") });
  const hits = new HitEffects(frames, particles);
  const levelUps = new LevelUpEffects(frames, particles);
  const hpBars = new MobHpBars({ sample: key => { const mob = mobs[Number(key.split(":")[0]) - 1]; return mob && { x: mob.x, top: actors.topOf(mob) ?? mob.y - 40, hp: mob.hp!, maxHp: mob.maxHp!, width: 38, boss: false }; } });
  const tomb = new Tombstone();
  const random = seeded("gallery");
  // 시각 0에 모든 연출을 시작하고 t에서 멈춘다(피해 숫자는 줄 간격 100ms로 나타난다).
  digits.add("1:1", [{ value: 27, critical: false, miss: false }, { value: 31, critical: false, miss: false }, { value: 24, critical: false, miss: false }], "dealt", mobs[0].x, 290, 0);
  digits.add("2:1", [{ value: 186, critical: true, miss: false }, { value: 203, critical: true, miss: false }], "dealt", mobs[1].x, 290, 0);
  digits.add("3:1", [{ value: 0, critical: false, miss: true }], "dealt", mobs[2].x, 290, 0);
  digits.add("4:1", [{ value: 15, critical: false, miss: false }, { value: 1234, critical: false, miss: false }], "other", mobs[3].x, 290, 0);
  digits.add("me", [{ value: 42, critical: false, miss: false }], "received", 1140, 520, 0);
  digits.add("me2", [{ value: 0, critical: false, miss: true }], "received", 1260, 520, 0);
  for (const mob of mobs.slice(0, 4)) { hpBars.hit(`${mob.slot}:1`, 0); hits.hit(mob.x, 312, 0, { critical: mob.slot === 2, random }); }
  hits.slash(mobs[4].x - 40, 330, 1, t - 110);
  levelUps.play("lv", "levelUp", -400);
  levelUps.play("job", "jobChange", -400);
  tomb.setDead(true, -TOMBSTONE_FALL_MS - 100);
  const gains = new GainMessages(id => ({ 2000000: "테스트 HP 포션" } as Record<number, string>)[id], () => now);
  gains.add({ kind: "gain", what: "exp", amount: 12n });
  gains.add({ kind: "gain", what: "item", amount: 1n, itemId: 2000000 });
  gains.add({ kind: "gain", what: "mesos", amount: 50n });
  const host = document.createElement("div");
  host.className = "ui-host";
  viewport.uiRoot.append(host);
  render(h(GameRoot, { services: createUiServices(viewport.space) }, h(GainLog, { gains })), host);
  renderer.camera.setBounds(null);
  renderer.camera.lookAt(viewport.fit.width / 2, viewport.fit.height / 2);
  const sprite = { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: 0 };
  const ctxAt = (nowMs: number): ActorDrawContext => ({ batch: renderer.sprites, rigs: renderer.rigs, text: renderer.text, nowMs, sprite });
  const label = (text: string, x: number, y: number) => { const frame = renderer.text.get(text, LABEL); if (frame) renderer.sprites.push({ frame, x, y, z: sortKey(LayerGroup.WORLD_UI, 900) }); };
  const grass = assets.actorAssets.namedFrame("terrain/forest/grass-top");
  // 입자는 시각에 따라 쌓이므로 0 → t를 프레임 단위로 진행한다.
  for (let s = 0; s <= t; s += 16) { now = s; renderer.beginFrame(); actors.draw(s); particles.draw(ctxAt(s), EFFECT_Z, EFFECT_GLOW_Z); }
  now = t;
  return {
    frame() {
      const ctx = ctxAt(t);
      if (grass) for (let x = 0; x < viewport.fit.width; x += 128) { pushSprite(ctx, grass, x, 330, mapZ(7, ZKind.TERRAIN, 0)); pushSprite(ctx, grass, x, 600, mapZ(7, ZKind.TERRAIN, 0)); }
      actors.draw(t);
      hits.draw(ctx);
      particles.draw(ctx, EFFECT_Z, EFFECT_GLOW_Z);
      hpBars.draw(ctx);
      digits.draw(ctx);
      levelUps.draw(ctx, key => key === "lv" ? { x: 300, y: 600 } : key === "job" ? { x: 520, y: 600 } : undefined);
      tomb.draw(ctx, 760, 600);
      label(`피해 숫자 t=${t}ms: 여러 줄(주황) · 치명타(빨강+표시) · MISS · 다른 사람(하늘) — HP 바·타격 빛`, 600, 40);
      label("내가 받은 피해(보라)·MISS", 1200, 545);
      label("레벨업", 300, 620); label("전직", 520, 620); label("묘비(착지)", 760, 620); label("획득 메시지 →", 1180, 640);
      label("베기 궤적", mobs[4].x - 40, 350);
    }
  };
}
