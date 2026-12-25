// `/play/?scene=actors`: actor·드롭 표현과 보간 확인 장면(CL10, 개발 전용). 서버 없이 실제 WorldStore·GameEventBus·
// Interpolator·ActorRenderer를 통과한다.
//
// mode=load(기본)  가짜 서버가 20Hz로 actor 180개(몹 134·NPC 20·캐릭터 10·소환수 10·mist 6)의 ActorDeltaBatch(16개씩)·
//                  despawn(reason 1·2)·같은 slot 새 generation spawn을 WorldStore에 넣고, 리액터 10·펫 10과 드롭 약 300개
//                  (튀어 오름·떠다님·줍기·만료)를 함께 움직인다. 수신 시각에 0~20ms 흔들림을 준다. overlay에 frame time·draw call.
// mode=clips       몹 리그 계열별 클립(stand·move·hit1·die1·attack1)의 고정 시각 자세를 격자로 그린다(정지 화면).
// mode=npcs        NPC·캐릭터 전신 그림, 숨쉬기, 이름표, content hitbox(클릭 판정) 사각형(정지 화면).
// mode=drops       드롭 비행·착지·떠다님·줍기·만료와 메소 4단계(정지 화면).
// mode=gallery    atlas=<atlas>의 몹 전부를 stand 자세 격자로 그린다(정지 화면, 정식 그림 검토용). 예: atlas=poe-mob-m00
// mode=reuse       slot 재사용: gen1 사망 연출 중 gen2가 같은 slot에 오면 gen1을 즉시 버린다. reason 1은 즉시 제거(정지 화면).
//
// avatar=1         (CL09) 다른 캐릭터·외형이 있는 NPC를 humanoid-v1 아바타 리그(AvatarHumanoidDrawer)로 그린다.
//                  npcs mode에서는 보관 담당 NPC에 외형, 다른 캐릭터에 장비(초기 장비·한손검)를 붙여 보여 준다.
// scene=perf     (CL27) 성능 예산 측정 장면: 같은 load mode를 다른 캐릭터 100명(아바타 리그·무작위 장비)·몹 50·드롭 200으로 돌린다.
// players·mobs·drops=<n>  load mode의 다른 캐릭터·몹·드롭 수(기본 10·134·300, perf는 100·50·200). equip=1 다른 캐릭터에 무작위 장비.
// query: static=1 t=<ms>  load를 가상 시계로 t까지 진행한 뒤 멈춘다(headless 스크린샷은 rAF가 드물어 실시간 재생이 진행되지 않는다).
//        t=<ms>는 정지 화면 mode의 시각도 바꾼다. names=0 몹 이름표 끔. seed=<n>.
// 이름은 모두 이 장면의 임시 이름이다(원작 이름을 쓰지 않는다). 그림은 procart 임시 그림·CL04 대체 sprite다.
import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace } from "three";
import type { ActorContent } from "../../../content";
import type { WorldDrop } from "../../../features/world/combatProjection";
import type { ActorChange, ActorProjection, MapBaseline, MapKey } from "../../../features/world/projection";
import { AssetLoader } from "../../assets/AssetLoader";
import { loadAssetMeta } from "../../assets/AssetManifest";
import { VisualIndex } from "../../assets/VisualIndex";
import { ActorAssets, actorAtlases, loadRigFamilies, type MobRig } from "../../render/actors/ActorAssets";
import { ActorRenderer } from "../../render/actors/ActorRenderer";
import { dropFlightPoint, dropFlightSeconds } from "../../render/actors/DropView";
import { MobView, type MobClipName } from "../../render/actors/MobView";
import { pushSprite, type ActorDrawContext } from "../../render/actors/viewCommon";
import { FrameCache, frameFromRect, type AtlasFrame } from "../../render/Atlas";
import { LayerGroup, mapZ, sortKey, ZKind } from "../../render/Layers";
import type { Renderer } from "../../render/Renderer";
import type { SpriteInstance } from "../../render/SpriteBatch";
import { NAME_TAG_STYLE, type TextStyle } from "../../render/text/BitmapText";
import { GameEventBus } from "../../state/GameEventBus";
import { WorldStore } from "../../state/stores/WorldStore";
import type { DevSceneModule } from "../devScenes";
import { AvatarPartResolver } from "../../render/avatar/AvatarParts";
import { AvatarHumanoidDrawer, avatarAtlases } from "../../render/avatar/AvatarDrawer";
import { loadAvatarRig } from "../../render/avatar/AvatarRig";
import type { HumanoidBodyDrawer } from "../../render/actors/NpcView";

const VIEW_W = 1366;
const VIEW_H = 768;
const ROWS = [150, 245, 340, 435, 530, 625, 720];
const LABEL_STYLE: TextStyle = { size: 12, weight: "bold", color: "#1d2b38", background: { color: "rgba(255, 255, 255, 0.78)", radius: 4, padX: 5, padY: 2 } };
const HEADER_STYLE: TextStyle = { size: 14, weight: "bold", color: "#ffffff", background: { color: "rgba(20, 40, 60, 0.82)", radius: 5, padX: 7, padY: 3 } };
const DEV_HASH = "dev-actors";
const ZERO_GUID = "00000000-0000-0000-0000-000000000000";

/** 이 장면에서 쓰는 content actor의 판정·anchor 값(content/visuals/actors.json과 같은 값을 옮겼다. 서버 없이 띄우기 위해서다) */
const CONTENT: Record<string, Pick<ActorContent, "contentId" | "hitbox" | "visualBounds" | "anchor">> = {};
function contentRow(ids: string[], hitbox: [number, number, number, number], visual: [number, number, number, number]): void {
  for (const id of ids) {
    CONTENT[id] = {
      contentId: id, hitbox: { x: hitbox[0], y: hitbox[1], width: hitbox[2], height: hitbox[3] },
      visualBounds: { x: visual[0], y: visual[1], width: visual[2], height: visual[3] }, anchor: { x: -visual[0], y: -visual[1] }
    };
  }
}
contentRow(["mob:100100", "mob:120100", "mob:130100", "mob:100101", "mob:1110100", "mob:9300001"], [-15, -26, 30, 26], [-19, -32, 38, 32]);
contentRow(["mob:8500000", "mob:8150000"], [-32, -58, 64, 58], [-36, -64, 72, 64]);
contentRow(["npc:1001000", "npc:1002005", "npc:10000", "npc:1012100", "npc:2000", "character:test"], [-11, -46, 22, 46], [-16, -58, 32, 58]);
contentRow(["ability:summon"], [-12, -36, 24, 36], [-20, -48, 40, 48]);
contentRow(["ability:mist"], [-60, -80, 120, 80], [-60, -80, 120, 80]);
const content = (id: string) => CONTENT[id] as ActorContent | undefined;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function intParam(params: URLSearchParams, name: string, fallback: number): number {
  const value = Number(params.get(name));
  return params.has(name) && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** 1×1 흰색 texture frame(선·사각형) */
function whiteFrame(): AtlasFrame {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return frameFromRect(texture, 1, 1, { x: 0, y: 0, w: 1, h: 1 }, 1, [0, 0]);
}

interface SceneKit {
  /** CL09 아바타 리그 drawer(avatar=1) */
  humanoid?: HumanoidBodyDrawer;
  renderer: Renderer;
  assets: ActorAssets;
  pixel: AtlasFrame;
  sprite: SpriteInstance;
}

function label(kit: SceneKit, text: string, x: number, y: number, style: TextStyle = LABEL_STYLE): void {
  const frame = kit.renderer.text.get(text, style);
  if (frame) pushSprite(ctxOf(kit, 0), frame, x, y, sortKey(LayerGroup.WORLD_UI, 5));
}

function ctxOf(kit: SceneKit, nowMs: number): ActorDrawContext {
  return { batch: kit.renderer.sprites, rigs: kit.renderer.rigs, text: kit.renderer.text, nowMs, sprite: kit.sprite };
}

function rect(kit: SceneKit, x: number, y: number, w: number, h: number, color: number, alpha = 1, z = sortKey(LayerGroup.WORLD_UI, 1)): void {
  pushSprite(ctxOf(kit, 0), kit.pixel, x, y, z, { scaleX: w, scaleY: h, tint: color, alpha, pivot: [0, 0] });
}

function outline(kit: SceneKit, x: number, y: number, w: number, h: number, color: number): void {
  rect(kit, x, y, w, 1, color);
  rect(kit, x, y + h - 1, w, 1, color);
  rect(kit, x, y, 1, h, color);
  rect(kit, x + w - 1, y, 1, h, color);
}

/** 발판 줄(지형 재료 grass-top를 이어 그림, CL08 전 임시 배경) */
function platforms(kit: SceneKit, rows: readonly number[], left = 0, right = VIEW_W): void {
  const grass = kit.assets.namedFrame("terrain/forest/grass-top");
  if (!grass) return;
  const ctx = ctxOf(kit, 0);
  for (const y of rows) for (let x = left; x < right; x += 128) pushSprite(ctx, grass, x, y, mapZ(7, ZKind.TERRAIN, 0));
}

// ---------------------------------------------------------------------------------------------
// 가짜 서버(mode=load): WorldStore에 실제 패킷 형태로 넣는다.

interface SimActor extends ActorProjection {
  row: number;
  vx: number;
  speed: number;
  minX: number;
  maxX: number;
  state: "walk" | "idle" | "hit" | "dead" | "gone" | "away";
  timer: number;
  owner?: number;
  facing: number;
  equipment?: { slot: number; itemId: number }[];
}

interface LoadCounts { players: number; mobs: number; drops: number; equip: readonly number[][] }

class LoadSim {
  readonly world = new WorldStore(() => undefined);
  readonly bus = new GameEventBus();
  readonly key: MapKey = { worldId: 1, channelId: 1, mapId: 100000000, instanceId: ZERO_GUID, baselineId: 1n, ownerEpoch: 1n };
  readonly actors = new Map<number, SimActor>();
  readonly drops = new Map<string, WorldDrop>();
  tick = 0;
  deltas = 0;
  despawns = 0;
  respawns = 0;
  private dropSerial = 0;
  private readonly random: () => number;
  private readonly items = [2000000, 2000001, 2000002, 2000003, 2040002, 2060000, 4000003, 4000011, 4000019, 4010000, 4020000, 1302000, 1040002, 1452000, 1002067, 4031000];
  readonly reactors: { slot: number; actorGeneration: number; templateId: number; state: number; x: number; y: number; retired: boolean }[] = [];

  constructor(seed: number, private readonly renderer: ActorRenderer, private readonly counts: LoadCounts) {
    this.random = mulberry32(seed);
  }

  start(): void {
    const r = this.random;
    let slot = 0;
    const add = (kind: number, contentId: string, name: string, row: number, x: number, extra: Partial<SimActor> = {}) => {
      const speed = kind === 3 ? 1.5 + r() * 3 : kind === 1 ? 4 + r() * 3 : 0;
      const actor: SimActor = {
        slot, generation: 1, kind, contentId, name, x: Math.round(x), y: ROWS[row], revision: 1n, hp: 100, maxHp: 100, action: speed > 0 ? "walk" : "idle",
        facing: r() < 0.5 ? -1 : 1, row, vx: 0, speed, minX: 30, maxX: VIEW_W - 30, state: speed > 0 ? "walk" : "idle", timer: Math.floor(r() * 60), ...extra
      };
      actor.vx = actor.facing * actor.speed;
      this.actors.set(slot, actor);
      slot += 1;
      return actor;
    };
    add(1, "character:test", "나(그리지 않음)", 3, 683, { speed: 0, state: "idle", action: "idle" });
    const characters: SimActor[] = [];
    const equip = this.counts.equip;
    for (let i = 0; i < this.counts.players; i += 1) {
      const equipment = equip.length ? equip.map((items, k) => ({ slot: -(k + 1), itemId: items[Math.floor(r() * items.length)] })) : undefined;
      characters.push(add(1, "character:test", `모험가${i + 1}`, i % ROWS.length, 80 + r() * 1200, equipment ? { equipment } : {}));
    }
    const npcs: [string, string][] = [["npc:1001000", "잡화 상인"], ["npc:1002005", "보관 담당"], ["npc:10000", "안내인"], ["npc:1012100", "훈련 교관"], ["npc:2000", "마을 주민"]];
    for (let i = 0; i < 20; i += 1) {
      const [id, name] = npcs[i % npcs.length];
      add(2, id, `${name}${Math.floor(i / npcs.length) + 1}`, i % ROWS.length, 60 + ((i * 397) % 1240), { facing: i % 3 === 0 ? 1 : -1 });
    }
    const mobs: [string, string, number][] = [
      ["mob:100100", "이끼 조약돌", 36], ["mob:120100", "도토리 투구", 36], ["mob:130100", "꽃잎 날개", 36],
      ["mob:100101", "임시 몹 갑", 8], ["mob:1110100", "임시 몹 을", 8], ["mob:9300001", "임시 몹 병", 6], ["mob:8500000", "임시 큰 몹", 4]
    ];
    const mobScale = this.counts.mobs / mobs.reduce((sum, [, , count]) => sum + count, 0);
    for (const [id, name, count] of mobs) for (let i = 0; i < Math.round(count * mobScale); i += 1) add(3, id, name, Math.floor(r() * ROWS.length), 40 + r() * 1280);
    for (let i = 0; i < 10; i += 1) {
      const owner = characters[i];
      add(4, "ability:summon", "임시 소환수", owner.row, owner.x - owner.facing * 34, { owner: owner.slot, speed: 0, state: "idle", action: "ability" });
    }
    for (let i = 0; i < 6; i += 1) add(5, "ability:mist", "임시 미스트", (i * 2 + 1) % ROWS.length, 150 + i * 210, { speed: 0, state: "idle", action: "ability" });
    for (let i = 0; i < 10; i += 1) {
      this.reactors.push({ slot: 900 + i, actorGeneration: 1, templateId: [2112004, 2112005, 2112011][i % 3], state: i % 4, x: 70 + i * 128, y: ROWS[(i * 3) % ROWS.length], retired: false });
    }
    // 처음 드롭 300개는 Spawn 사건 없이 권위 목록에만 있다 → 바로 착지 상태
    for (let i = 0; i < this.counts.drops; i += 1) this.addDrop(40 + r() * 1290, ROWS[Math.floor(r() * ROWS.length)], undefined);

    const baseline: MapBaseline = { ...this.key, selfSlot: 0, selfGeneration: 1, contentHash: DEV_HASH, serverTick: 0n, snapshotId: "dev-snapshot", chunkCount: Math.ceil(this.actors.size / 128) };
    this.world.session({ worldId: 1, channelId: 1, ownerEpoch: 1n, contentHash: DEV_HASH });
    this.world.enter(baseline);
    const all = [...this.actors.values()].map(view);
    for (let i = 0; i < baseline.chunkCount; i += 1) {
      this.world.snapshot({ ...this.key, snapshotId: baseline.snapshotId, contentHash: DEV_HASH, chunkIndex: i, chunkCount: baseline.chunkCount, actors: all.slice(i * 128, i * 128 + 128) });
    }
    this.renderer.setReactors(this.reactors);
    this.publishPets();
    this.renderer.setDrops([...this.drops.values()]);
  }

  /** 서버 tick 하나 */
  step(): void {
    const r = this.random;
    this.tick += 1;
    const changes: ActorChange[] = [];
    const change = (a: SimActor) => {
      const from = a.revision;
      a.revision += 1n;
      changes.push({ ...this.key, slot: a.slot, generation: a.generation, x: Math.round(a.x), y: a.y, fromRevision: from, toRevision: a.revision, hp: a.hp, maxHp: a.maxHp, action: a.action, facing: a.facing });
    };
    for (const a of this.actors.values()) {
      if (a.slot === 0) continue;
      a.timer -= 1;
      if (a.kind === 3) this.stepMob(a, change);
      else if (a.kind === 1) this.stepCharacter(a, change);
      else if (a.kind === 4) {
        const owner = this.actors.get(a.owner!);
        if (owner && owner.state !== "away") {
          const tx = Math.round(owner.x - owner.facing * 34);
          if (tx !== Math.round(a.x) || owner.y !== a.y || a.facing !== owner.facing) {
            a.x = tx;
            a.y = owner.y;
            a.facing = owner.facing;
            change(a);
          }
        }
        if (this.tick % 60 === a.slot % 60) this.bus.emit({ kind: "attack", source: { slot: a.slot, generation: a.generation }, stance: "0", direction: a.facing === 1 ? 1 : -1 });
      } else if (a.kind === 5) {
        // mist: 일정 시간 뒤 reason 2로 사라지고 같은 slot에 새 generation으로 다시 생긴다.
        if (a.state === "idle" && this.tick % 200 === (a.slot * 17) % 200) this.despawn(a, 2);
        else if (a.state === "gone" && a.timer <= 0) this.respawn(a, a.x);
      }
    }
    for (let i = 0; i < changes.length; i += 16) this.world.deltaBatch(changes.slice(i, i + 16));
    this.deltas += changes.length;
    this.stepDrops();
    if (this.tick % 4 === 0) this.publishPets();
    if (this.tick % 40 === 0) {
      const reactor = this.reactors[(this.tick / 40) % this.reactors.length];
      reactor.state = (reactor.state + 1) % 4;
      this.renderer.setReactors(this.reactors);
    }
    if (this.tick % 160 === 80) {
      const reactor = this.reactors[9];
      if (reactor.retired) Object.assign(reactor, { retired: false, actorGeneration: reactor.actorGeneration + 1, state: 0 });
      else reactor.retired = true;
      this.renderer.setReactors(this.reactors);
    }
  }

  private stepMob(a: SimActor, change: (a: SimActor) => void): void {
    const r = this.random;
    if (a.state === "gone") {
      if (a.timer <= 0) this.respawn(a, 40 + r() * 1280);
      return;
    }
    if (a.state === "dead") {
      if (a.timer <= 0) this.despawn(a, 2);
      return;
    }
    if (a.state === "hit") {
      a.x = Math.max(a.minX, Math.min(a.maxX, a.x - a.facing * 2));
      if (a.timer <= 0) {
        a.state = "walk";
        a.action = "walk";
      }
      change(a);
      return;
    }
    const roll = r();
    if (roll < 0.0015) {
      a.state = "dead";
      a.hp = 0;
      a.action = "dead";
      a.timer = 2;
      change(a);
      this.bus.emit({ kind: "damage", target: { slot: a.slot, generation: a.generation }, lines: [{ value: 999, critical: false, miss: false }], byLocal: false, toLocal: false });
      return;
    }
    if (roll < 0.006) {
      a.state = "hit";
      a.action = "hit";
      a.timer = 4;
      a.hp = Math.max(1, (a.hp ?? 100) - 20);
      change(a);
      this.bus.emit({ kind: "damage", target: { slot: a.slot, generation: a.generation }, lines: [{ value: 20, critical: false, miss: false }], byLocal: false, toLocal: false });
      return;
    }
    if (a.timer <= 0) {
      if (a.state === "walk") {
        a.state = "idle";
        a.action = "idle";
        a.timer = 20 + Math.floor(r() * 40);
      } else {
        a.state = "walk";
        a.action = "walk";
        a.facing = r() < 0.5 ? -1 : 1;
        a.timer = 30 + Math.floor(r() * 80);
      }
      change(a);
      return;
    }
    if (a.state === "walk") {
      a.x += a.facing * a.speed;
      if (a.x < a.minX || a.x > a.maxX) {
        a.facing = -a.facing;
        a.x = Math.max(a.minX, Math.min(a.maxX, a.x));
      }
      change(a);
    }
  }

  private stepCharacter(a: SimActor, change: (a: SimActor) => void): void {
    // 둘은 가끔 시야 밖으로 나갔다(reason 1) 같은 generation으로 돌아온다(AOI 이탈·복귀).
    if (a.slot <= 2 && a.state !== "away" && this.tick % 240 === a.slot * 60) {
      this.despawn(a, 1);
      a.state = "away";
      a.timer = 40;
      return;
    }
    if (a.state === "away") {
      if (a.timer <= 0) {
        a.state = "walk";
        a.revision += 1n;
        this.world.spawn(this.key, view(a));
      }
      return;
    }
    a.x += a.facing * a.speed;
    if (a.x < a.minX || a.x > a.maxX) {
      a.facing = -a.facing;
      a.x = Math.max(a.minX, Math.min(a.maxX, a.x));
    }
    change(a);
  }

  private despawn(a: SimActor, reason: 1 | 2): void {
    this.world.despawn({ ...this.key, slot: a.slot, generation: a.generation, reason });
    this.despawns += 1;
    if (reason === 2) {
      a.state = "gone";
      // 절반은 사망 연출(die1 0.9~1초)이 끝나기 전에 같은 slot을 새 generation으로 다시 쓴다 → 이전 view 즉시 교체
      a.timer = a.slot % 2 === 0 ? 8 : 30;
    }
  }

  /** 같은 slot을 새 generation으로 다시 쓴다(slot 재사용). */
  private respawn(a: SimActor, x: number): void {
    a.generation += 1;
    a.revision = 1n;
    a.hp = a.maxHp;
    a.x = Math.round(x);
    a.state = a.speed > 0 ? "walk" : "idle";
    a.action = a.kind === 3 ? "walk" : "ability";
    a.timer = 40;
    this.world.spawn(this.key, view(a));
    this.respawns += 1;
  }

  private stepDrops(): void {
    const r = this.random;
    const ids = [...this.drops.keys()];
    const characters = [...this.actors.values()].filter(a => a.kind === 1 && a.slot !== 0 && a.state !== "away");
    for (let i = 0; i < 3 && ids.length > 0; i += 1) {
      const id = ids.splice(Math.floor(r() * ids.length), 1)[0];
      const drop = this.drops.get(id)!;
      // 가장 가까운 캐릭터가 줍는다(같은 줄 우선)
      const picker = characters.sort((p, q) => Math.abs(p.x - drop.x) + Math.abs(p.y - drop.y) * 4 - Math.abs(q.x - drop.x) - Math.abs(q.y - drop.y) * 4)[0];
      this.bus.emit({ kind: "drop", dropId: id, phase: "pickedUp", by: picker ? { slot: picker.slot, generation: picker.generation } : undefined });
      this.drops.delete(id);
    }
    if (this.tick % 10 === 0 && ids.length > 0) {
      const id = ids[Math.floor(r() * ids.length)];
      this.bus.emit({ kind: "drop", dropId: id, phase: "expired" });
      this.drops.delete(id);
    }
    const mobs = [...this.actors.values()].filter(a => a.kind === 3 && (a.state === "walk" || a.state === "idle"));
    while (this.drops.size < 300 && mobs.length > 0) {
      const mob = mobs[Math.floor(r() * mobs.length)];
      const to = { x: Math.round(Math.max(20, Math.min(VIEW_W - 20, mob.x + (r() - 0.5) * 80))), y: mob.y };
      const from = { x: Math.round(mob.x), y: mob.y - 20 };
      // 사건과 권위 목록의 도착 순서를 섞는다
      if (r() < 0.5) {
        const id = this.addDrop(to.x, to.y, from);
        this.bus.emit({ kind: "drop", dropId: id, phase: "spawn", from, to });
      } else {
        const id = `drop-${this.dropSerial}`;
        this.bus.emit({ kind: "drop", dropId: id, phase: "spawn", from, to });
        this.addDrop(to.x, to.y, from);
      }
    }
    this.renderer.setDrops([...this.drops.values()]);
  }

  private addDrop(x: number, y: number, _from: { x: number; y: number } | undefined): string {
    const r = this.random;
    const id = `drop-${this.dropSerial++}`;
    const mesos = r() < 0.4;
    const quantity = mesos ? BigInt([7, 30, 65, 88, 240, 730, 1500, 52000][Math.floor(r() * 8)]) : 1n;
    this.drops.set(id, {
      dropId: id, ownerCharacterId: ZERO_GUID, isMesos: mesos, itemId: mesos ? 0 : this.items[Math.floor(r() * this.items.length)],
      quantity, x: Math.round(x), y, ownerUntil: 0n, expiresAt: 0n
    });
    return id;
  }

  private publishPets(): void {
    const pets = [];
    for (let i = 0; i < 10; i += 1) {
      const owner = this.actors.get(i + 1)!;
      pets.push({ petId: `pet-${i}`, itemId: 5000000 + i, name: `펫${i + 1}`, ownerSlot: owner.slot, ownerGeneration: owner.generation, x: Math.round(owner.x - owner.facing * 28), y: owner.y });
    }
    this.renderer.setPets(pets);
  }
}

function view(a: SimActor): ActorProjection {
  return { slot: a.slot, generation: a.generation, kind: a.kind, contentId: a.contentId, name: a.name, x: Math.round(a.x), y: a.y, revision: a.revision, hp: a.hp, maxHp: a.maxHp, action: a.action, facing: a.facing, ...(a.equipment ? { equipment: a.equipment } : {}) };
}

// ---------------------------------------------------------------------------------------------

const scene: DevSceneModule = {
  title: "actors",
  async setup({ renderer, overlay, params, viewport }) {
    const perf = params.get("scene") === "perf";
    if (perf && !params.has("avatar")) params.set("avatar", "1");
    const mode = params.get("mode") ?? "load";
    const frozen = params.get("static") === "1" || mode !== "load";
    const seed = intParam(params, "seed", 7);
    const meta = await loadAssetMeta();
    const index = new VisualIndex(meta.index);
    const loader = new AssetLoader({ meta, scale: viewport.fit.atlasScale });
    await loader.acquire("actors", [...actorAtlases(index), "pc-mob-sample", "pc-terrain-forest", "poe-terrain-forest"].filter(name => meta.index.atlases[name]));
    overlay.attach({ loader, index });
    const frames = new FrameCache(loader);
    const assets = new ActorAssets(index, frames, await loadRigFamilies(meta));
    const kit: SceneKit = { renderer, assets, pixel: whiteFrame(), sprite: { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: 0 } };
    if (params.get("avatar") === "1") {
      await loader.acquire("actors-avatar", avatarAtlases(index));
      kit.humanoid = new AvatarHumanoidDrawer(await loadAvatarRig(meta), new AvatarPartResolver(index, frames), meta.index.items);
    }
    renderer.camera.setBounds(null);
    renderer.camera.lookAt(VIEW_W / 2, VIEW_H / 2);

    if (mode === "clips") return clipsMode(kit, intParam(params, "t", 0));
    if (mode === "gallery") {
      const atlas = params.get("atlas") ?? "poe-mob-world";
      if (meta.index.atlases[atlas]) await loader.acquire("gallery", [atlas]);
      return galleryMode(kit, atlas, intParam(params, "t", 0));
    }
    if (mode === "npcs") return npcsMode(kit, intParam(params, "t", 1300));
    if (mode === "drops") return dropsMode(kit, intParam(params, "t", 2000));
    if (mode === "reuse") return reuseMode(kit);

    // ---- load ----
    let now = 0;
    const actors = new ActorRenderer({ renderer, assets, content, clock: () => now, showMobNames: params.get("names") !== "0", mobLevel: id => (id % 37) + 1, humanoid: kit.humanoid });
    // 장비 후보(CL27 perf): visual index에서 슬롯별 장비 그림이 있는 아이템 ID. 상의·하의·신발·모자·무기 순서
    const equipKinds = ["equip/coat/", "equip/pants/", "equip/shoes/", "equip/cap/", "weapon/"];
    const equipPool = equipKinds.map(prefix => Object.entries(meta.index.items).filter(([, entry]) => entry.equip?.startsWith(prefix)).map(([id]) => Number(id)));
    const counts: LoadCounts = {
      players: intParam(params, "players", perf ? 100 : 10), mobs: intParam(params, "mobs", perf ? 50 : 134), drops: intParam(params, "drops", perf ? 200 : 300),
      equip: perf || params.get("equip") === "1" ? equipPool.filter(pool => pool.length > 0) : []
    };
    const sim = new LoadSim(seed, actors, counts);
    actors.bindWorld(sim.world);
    actors.bindEvents(sim.bus);
    sim.start();
    const jitter = mulberry32(seed + 1);
    let nextDelivery = 50;
    const advance = (target: number) => {
      while (nextDelivery <= target) {
        now = nextDelivery;
        sim.step();
        nextDelivery = (sim.tick + 1) * 50 + Math.floor(jitter() * 20);
      }
      now = target;
    };
    const frozenAt = intParam(params, "t", 6000);
    if (frozen) {
      for (let t = 0; t <= frozenAt; t += 1000 / 60) {
        advance(t);
        renderer.beginFrame();
        actors.draw(t);
      }
      now = frozenAt;
    }
    let started: number | undefined;
    /** 프레임당 CPU ms 지수 평균: 가짜 서버(패킷·store 게시·sync) / ActorRenderer.draw(보간·view·push) */
    const timing = { sim: 0, draw: 0 };
    overlay.attach({
      extra: () => {
        const s = actors.stats();
        return {
          cpu: `가짜 서버+store+sync ${timing.sim.toFixed(2)}ms · actors.draw ${timing.draw.toFixed(2)}ms (프레임당 평균)`,
          scene: `mode load · ${frozen ? `static t=${frozenAt}` : "live"} · world actors ${s.actors} (${Object.entries(s.byKind).map(([k, n]) => `k${k}:${n}`).join(" ")}) + reactors ${s.reactors} + pets ${s.pets} · drops ${s.drops}`,
          sim: `tick ${sim.tick} · deltas ${sim.deltas} · despawn ${sim.despawns} · respawn(slot 재사용) ${sim.respawns} · view 교체 ${s.replaced} · 사라지는 중 ${s.leaving} · 보간 buffer ${s.buffers}`
        };
      }
    });
    Object.assign(window, { __sirupActors: { renderer: actors, sim } });
    return {
      frame(info) {
        const t0 = performance.now();
        if (!frozen) {
          started ??= info.nowMs;
          advance(info.nowMs - started);
        }
        const t1 = performance.now();
        platforms(kit, ROWS);
        actors.draw(now);
        const t2 = performance.now();
        timing.sim = timing.sim * 0.95 + (t1 - t0) * 0.05;
        timing.draw = timing.draw * 0.95 + (t2 - t1) * 0.05;
      }
    };
  }
};

export default scene;

// ---------------------------------------------------------------------------------------------
// mode=clips: 계열별 클립 고정 시각 격자

interface ClipColumn { clip: MobClipName; t: number }
const CLIP_COLUMNS: ClipColumn[] = [
  { clip: "stand", t: 0 }, { clip: "stand", t: 800 }, { clip: "move", t: 0 }, { clip: "move", t: 160 }, { clip: "move", t: 320 },
  { clip: "hit1", t: 70 }, { clip: "hit1", t: 220 }, { clip: "die1", t: 300 }, { clip: "die1", t: 650 }, { clip: "attack1", t: 180 }, { clip: "attack1", t: 320 }
];

function clipsMode(kit: SceneKit, shift: number) {
  const { assets } = kit;
  const rows: { title: string; rig?: MobRig; set?: string; facing: -1 | 1 }[] = [
    { title: "mob-blob · 100100", rig: assets.mobRig("mob/100100"), facing: -1 },
    { title: "mob-legged · 120100", rig: assets.mobRig("mob/120100"), facing: -1 },
    { title: "mob-legged · 오른쪽", rig: assets.mobRig("mob/120100"), facing: 1 },
    { title: "mob-flyer · 130100", rig: assets.mobRig("mob/130100"), facing: -1 },
    { title: "mob-boss · 견본 부위", rig: assets.mobRig("mob/sample/fungus"), facing: -1 },
    { title: "대체 sprite · 38×32", set: assets.index.actor("mob:100101").set.name, facing: -1 },
    { title: "대체 sprite · 72×64", set: assets.index.actor("mob:8500000").set.name, facing: -1 }
  ];
  const left = 150;
  const step = 110;
  const top = 120;
  const rowStep = 92;
  return {
    frame() {
      label(kit, "몹 클립(고정 시각 ms) — procart 임시 부위 + 계열 리그, 대체 sprite는 절차 변형", VIEW_W / 2, 18, HEADER_STYLE);
      CLIP_COLUMNS.forEach((column, i) => label(kit, `${column.clip} ${column.t + shift}`, left + i * step, top - 64));
      platforms(kit, rows.map((_, r) => top + r * rowStep), left - 60, left + CLIP_COLUMNS.length * step);
      rows.forEach((row, r) => {
        const y = top + r * rowStep;
        label(kit, row.title, 66, y - 30);
        CLIP_COLUMNS.forEach((column, i) => {
          const x = left + i * step;
          const view = new MobView({
            key: `clip:${r}:${i}`, slot: r * 100 + i, generation: 1, contentId: "mob:dev", name: "", rig: row.rig,
            fallback: () => row.set ? assets.setFrame(row.set) : undefined
          }, 0);
          view.facing = row.facing;
          startClip(view, column.clip);
          view.draw(ctxOf(kit, column.t + shift), x, y, mapZ(7, ZKind.MOB, (r * 20 + i) * 12), false);
        });
      });
    }
  };
}

// ---------------------------------------------------------------------------------------------
// mode=gallery: 한 atlas의 몹 전부(stand)

function galleryMode(kit: SceneKit, atlas: string, t: number) {
  const { assets } = kit;
  const data = assets.index.data;
  const sets = Object.values(data.actors).map(a => a.set).filter(set => /^mob\/\d+$/.test(set) && data.sets[`${set}/full`]?.atlas === atlas);
  const cols = 10;
  const stepX = 128;
  const stepY = 150;
  const left = (VIEW_W - (cols - 1) * stepX) / 2;
  const top = 150;
  const rows = Array.from({ length: Math.ceil(sets.length / cols) }, (_, r) => top + r * stepY);
  return {
    frame() {
      label(kit, `${atlas} 몹 ${sets.length}종(stand ${t}ms)`, VIEW_W / 2, 18, HEADER_STYLE);
      platforms(kit, rows, left - 64, left + (cols - 1) * stepX + 64);
      sets.forEach((set, i) => {
        const x = left + (i % cols) * stepX;
        const y = rows[Math.floor(i / cols)];
        const view = new MobView({ key: `gallery:${i}`, slot: i, generation: 1, contentId: "mob:dev", name: "", rig: assets.mobRig(set) }, 0);
        view.facing = -1;
        startClip(view, "stand");
        view.draw(ctxOf(kit, t), x, y, mapZ(7, ZKind.MOB, i * 12), false);
        label(kit, set.slice(4), x, y + 16);
      });
    }
  };
}

/** 시각 0에 원하는 클립을 시작한다(서버 action 순서 그대로). */
function startClip(view: MobView, clip: MobClipName): void {
  const base = { name: "", hp: 100, maxHp: 100 };
  if (clip === "die1") view.update({ ...base, action: "dead", hp: 0 }, 0);
  else if (clip === "stand") { view.update({ ...base, action: "walk" }, 0); view.update({ ...base, action: "idle" }, 0); }
  else view.update({ ...base, action: { move: "walk", hit1: "hit", attack1: "attack" }[clip] }, 0);
}

// ---------------------------------------------------------------------------------------------
// mode=npcs: NPC·캐릭터, 숨쉬기, 이름표, hitbox

function npcsMode(kit: SceneKit, t: number) {
  const { assets, renderer } = kit;
  let now = 0;
  const actors = new ActorRenderer({ renderer, assets, content, clock: () => now, humanoid: kit.humanoid });
  const list: ActorProjection[] = [
    { slot: 1, generation: 1, kind: 2, contentId: "npc:1001000", name: "잡화 상인", x: 250, y: 330, revision: 1n, facing: -1 },
    { slot: 2, generation: 1, kind: 2, contentId: "npc:1002005", name: "보관 담당", x: 400, y: 330, revision: 1n, facing: -1 },
    { slot: 3, generation: 1, kind: 2, contentId: "npc:1001000", name: "잡화 상인(오른쪽)", x: 560, y: 330, revision: 1n, facing: 1 },
    { slot: 4, generation: 1, kind: 2, contentId: "npc:10000", name: "대체 NPC", x: 720, y: 330, revision: 1n, facing: -1 },
    { slot: 5, generation: 1, kind: 2, contentId: "npc:2000", name: "대체 NPC 2", x: 860, y: 330, revision: 1n, facing: -1 },
    // 펫 장비(A13): 주인 장비 slot −18 메소 자석·−19 아이템 주머니 → 펫 위 덧그림
    { slot: 6, generation: 1, kind: 1, contentId: "character:test", name: "다른 캐릭터", x: 1020, y: 330, revision: 1n, facing: -1, equipment: [{ slot: -19, itemId: 1812001 }, { slot: -18, itemId: 1812000 }] },
    { slot: 7, generation: 1, kind: 4, contentId: "ability:summon", name: "", x: 1160, y: 330, revision: 1n, facing: -1 },
    { slot: 8, generation: 1, kind: 5, contentId: "ability:mist", name: "", x: 330, y: 600, revision: 1n, facing: -1 },
    { slot: 9, generation: 1, kind: 3, contentId: "mob:100100", name: "이끼 조약돌", x: 560, y: 600, revision: 1n, facing: -1, hp: 50, maxHp: 50, action: "idle" },
    { slot: 10, generation: 1, kind: 3, contentId: "mob:120100", name: "도토리 투구", x: 700, y: 600, revision: 1n, facing: -1, hp: 50, maxHp: 50, action: "idle" },
    { slot: 11, generation: 1, kind: 3, contentId: "mob:130100", name: "꽃잎 날개", x: 840, y: 600, revision: 1n, facing: -1, hp: 50, maxHp: 50, action: "idle" }
  ];
  if (kit.humanoid) {
    // CL09 확인용: 외형이 있는 NPC와 장비를 입은 다른 캐릭터(서버 ActorView.appearance·equipment와 같은 형태)
    list[1] = { ...list[1], appearance: { skin: 2, face: 4, hair: 37, gender: 1, revision: 1n }, equipment: [{ slot: -5, itemId: 1040002 }, { slot: -6, itemId: 1060002 }] };
    list[5] = { ...list[5], action: "walk", equipment: [...(list[5].equipment ?? []), { slot: -11, itemId: 1302000 }, { slot: -7, itemId: 1072001 }, { slot: -6, itemId: 1060002 }, { slot: -5, itemId: 1040002 }] };
  }
  actors.sync(list);
  actors.setReactors([
    { slot: 20, actorGeneration: 1, templateId: 2112004, state: 0, x: 1000, y: 600, retired: false },
    { slot: 21, actorGeneration: 1, templateId: 2112004, state: 1, x: 1080, y: 600, retired: false },
    { slot: 22, actorGeneration: 1, templateId: 2112004, state: 2, x: 1160, y: 600, retired: false },
    { slot: 23, actorGeneration: 1, templateId: 2112004, state: 3, x: 1240, y: 600, retired: false }
  ]);
  actors.setPets([{ petId: "p1", itemId: 5000000, name: "펫", ownerSlot: 6, ownerGeneration: 1, x: 1048, y: 330 }]);
  for (let s = 0; s <= t; s += 1000 / 60) {
    now = s;
    renderer.beginFrame();
    actors.draw(s);
  }
  now = t;
  const blink = assets.namedFrame("npc/1001000/blink");
  return {
    frame() {
      label(kit, `NPC·캐릭터·소환수·mist·몹·리액터·펫 (t=${t}ms) — 노란 이름표=NPC, 빨간 사각형=content hitbox(클릭 판정), 파란 점=서버 anchor`, VIEW_W / 2, 18, HEADER_STYLE);
      platforms(kit, [330, 600]);
      actors.draw(now);
      for (const actor of list) {
        const box = actors.hitboxOf(actor);
        if (box) outline(kit, box.x, box.y, box.width, box.height, 0xff3030);
        rect(kit, actor.x - 2, actor.y - 2, 4, 4, 0x2060ff);
      }
      label(kit, "리액터 상태 0~3(상태별 그림 없음: 임시 색)", 1120, 640);
      label(kit, blink ? "눈 감은 전신(blink)" : "눈 감은 전신 그림 없음", 110, 350);
      if (blink) pushSprite(ctxOf(kit, now), blink, 110, 330, mapZ(7, ZKind.NPC, 0));
    }
  };
}

// ---------------------------------------------------------------------------------------------
// mode=drops: 비행·착지·떠다님·줍기·만료, 메소 4단계

function dropsMode(kit: SceneKit, t: number) {
  const { assets, renderer } = kit;
  let now = 0;
  const actors = new ActorRenderer({ renderer, assets, content, clock: () => now });
  const bus = new GameEventBus();
  actors.bindEvents(bus);
  const picker: ActorProjection = { slot: 1, generation: 1, kind: 1, contentId: "character:test", name: "줍는 캐릭터", x: 1180, y: 600, revision: 1n, facing: -1 };
  actors.sync([picker]);
  const drop = (id: string, x: number, y: number, mesos: number | undefined, itemId = 2000000): WorldDrop =>
    ({ dropId: id, ownerCharacterId: ZERO_GUID, isMesos: mesos !== undefined, itemId: mesos === undefined ? itemId : 0, quantity: BigInt(mesos ?? 1), x, y, ownerUntil: 0n, expiresAt: 0n });
  const authority = new Map<string, WorldDrop>();
  const events: { at: number; run: () => void }[] = [];
  const publish = () => actors.setDrops([...authority.values()]);
  // 1) 메소 4단계 + 아이템, 처음부터 착지(Spawn 사건 없음)
  [20, 75, 500, 25000].forEach((value, i) => authority.set(`meso-${i}`, drop(`meso-${i}`, 160 + i * 90, 330, value)));
  [2000000, 2000003, 4000019, 1302000, 1040002, 4031000].forEach((itemId, i) => authority.set(`item-${i}`, drop(`item-${i}`, 560 + i * 70, 330, undefined, itemId)));
  // 2) 같은 출발점에서 시차를 두고 튀어 오르는 드롭: t 시점에 비행 진행률이 서로 다르다
  const from = { x: 300, y: 560 };
  for (let k = 0; k < 8; k += 1) {
    const id = `fly-${k}`;
    const to = { x: 360 + k * 70, y: 600 };
    events.push({ at: t - 80 * k - 40, run: () => {
      // 짝수는 사건 먼저, 홀수는 권위 목록 먼저
      if (k % 2 === 0) { bus.emit({ kind: "drop", dropId: id, phase: "spawn", from, to }); authority.set(id, drop(id, to.x, to.y, k % 3 === 0 ? 120 : undefined, 2000001)); publish(); }
      else { authority.set(id, drop(id, to.x, to.y, k % 3 === 0 ? 120 : undefined, 2000001)); publish(); bus.emit({ kind: "drop", dropId: id, phase: "spawn", from, to }); }
    } });
  }
  // 3) 줍기: 캐릭터 쪽으로 빨려 들어감(시작 시각이 달라 진행률이 다르다)
  [40, 90, 140, 190].forEach((age, i) => {
    const id = `pick-${i}`;
    authority.set(id, drop(id, 960 + i * 50, 600, i % 2 === 0 ? 800 : undefined, 4000019));
    events.push({ at: t - age, run: () => { bus.emit({ kind: "drop", dropId: id, phase: "pickedUp", by: { slot: 1, generation: 1 } }); authority.delete(id); publish(); } });
  });
  // 4) 만료: 흐려짐
  authority.set("expire-0", drop("expire-0", 1180, 330, 60));
  events.push({ at: t - 150, run: () => { bus.emit({ kind: "drop", dropId: "expire-0", phase: "expired" }); authority.delete("expire-0"); publish(); } });
  publish();
  events.sort((a, b) => a.at - b.at);
  let cursor = 0;
  for (let s = 0; s <= t; s += 1000 / 60) {
    now = s;
    while (cursor < events.length && events[cursor].at <= s) events[cursor++].run();
    renderer.beginFrame();
    actors.draw(s);
  }
  now = t;
  while (cursor < events.length) events[cursor++].run();
  const flight = dropFlightSeconds(from.y, 600);
  return {
    frame() {
      label(kit, `드롭 (t=${t}ms) — 메소 4단계·아이템 착지(떠다님), 시차 둔 튀어 오름(비행 ${Math.round(flight * 1000)}ms), 줍기 0.2초, 만료`, VIEW_W / 2, 18, HEADER_STYLE);
      platforms(kit, [330, 600]);
      ["1~49", "50~99", "100~999", "1000~"].forEach((text, i) => label(kit, text, 160 + i * 90, 350));
      label(kit, "아이템 아이콘(마지막은 대체)", 735, 350);
      label(kit, "만료 중", 1180, 350);
      label(kit, "포물선 궤적(점)과 비행 중 드롭", 520, 620);
      label(kit, "줍기 진행 중", 1040, 620);
      for (let k = 0; k < 8; k += 1) {
        const to = { x: 360 + k * 70, y: 600 };
        for (let u = 0; u <= 1.0001; u += 0.1) {
          const p = dropFlightPoint(from, to, flight, u);
          rect(kit, p.x - 1, p.y - 1, 2, 2, 0x3060c0, 0.6);
        }
      }
      actors.draw(now);
    }
  };
}

// ---------------------------------------------------------------------------------------------
// mode=reuse: slot 재사용과 despawn 원인

function reuseMode(kit: SceneKit) {
  const { assets, renderer } = kit;
  const key: MapKey = { worldId: 1, channelId: 1, mapId: 1, instanceId: ZERO_GUID, baselineId: 1n, ownerEpoch: 1n };
  /** 패널 하나: 같은 사건 순서를 panelT까지 진행한다 */
  const panel = (offsetX: number, panelT: number, script: { at: number; run: (world: WorldStore) => void }[]) => {
    let now = 0;
    const world = new WorldStore(() => undefined);
    const actors = new ActorRenderer({ renderer, assets, content, clock: () => now, mobLevel: () => 3 });
    actors.bindWorld(world);
    world.session({ worldId: 1, channelId: 1, ownerEpoch: 1n, contentHash: DEV_HASH });
    world.enter({ ...key, selfSlot: 0, selfGeneration: 1, contentHash: DEV_HASH, serverTick: 0n, snapshotId: "s", chunkCount: 1 });
    const self: ActorProjection = { slot: 0, generation: 1, kind: 1, contentId: "character:test", name: "나", x: 0, y: 0, revision: 1n };
    const mob = (slot: number, generation: number, contentId: string, name: string, x: number, revision: bigint, extra: Partial<ActorProjection> = {}): ActorProjection =>
      ({ slot, generation, kind: 3, contentId, name, x: x + offsetX, y: 420, revision, hp: 50, maxHp: 50, action: "idle", facing: -1, ...extra });
    world.snapshot({ ...key, snapshotId: "s", contentHash: DEV_HASH, chunkIndex: 0, chunkCount: 1, actors: [self, mob(5, 1, "mob:100100", "gen1 이끼", 0, 1n), mob(6, 1, "mob:130100", "AOI 이탈", 90, 1n)] });
    const ordered = [...script].sort((a, b) => a.at - b.at);
    let cursor = 0;
    for (let s = 0; s <= panelT; s += 1000 / 60) {
      now = s;
      while (cursor < ordered.length && ordered[cursor].at <= s) ordered[cursor++].run(world);
      renderer.beginFrame();
      actors.draw(s);
    }
    now = panelT;
    return { actors, at: () => now, mob };
  };
  const script = (offsetX: number) => [
    // 1000ms: slot 5 gen1 사망(hp 0 → die1), 1100ms: despawn reason 2
    { at: 1000, run: (world: WorldStore) => world.delta({ ...key, slot: 5, generation: 1, x: offsetX, y: 420, fromRevision: 1n, toRevision: 2n, hp: 0, maxHp: 50, action: "dead", facing: -1 }) },
    { at: 1100, run: (world: WorldStore) => world.despawn({ ...key, slot: 5, generation: 1, reason: 2 }) },
    // 1200ms: slot 6 시야 이탈(reason 1) → 즉시 제거
    { at: 1200, run: (world: WorldStore) => world.despawn({ ...key, slot: 6, generation: 1, reason: 1 }) },
    // 1500ms: 같은 slot 5에 gen2(다른 몹) 생성 → gen1 사망 연출 중이어도 즉시 버린다
    { at: 1500, run: (world: WorldStore) => world.spawn(key, { slot: 5, generation: 2, kind: 3, contentId: "mob:120100", name: "gen2 도토리", x: offsetX, y: 420, revision: 1n, hp: 50, maxHp: 50, action: "idle", facing: -1 }) }
  ];
  const panels = [
    { title: "A 0.9s: slot 5 gen1, slot 6 이웃", t: 900, x: 130 },
    { title: "B 1.45s: gen1 die1(reason 2) · 이웃 reason 1 즉시 제거", t: 1450, x: 470 },
    { title: "C 1.55s: slot 5 gen2 생성 → gen1 즉시 버림", t: 1550, x: 810 },
    { title: "D 1.55s: gen2가 없을 때(gen1 die1 계속)", t: 1550, x: 1130 }
  ].map((p, i) => ({ ...p, view: panel(p.x, p.t, i === 3 ? script(p.x).slice(0, 3) : script(p.x)) }));
  return {
    frame() {
      label(kit, "slot 재사용(generation 교체)과 despawn 원인 — 각 패널은 같은 사건 순서를 다른 시각까지 진행한 것", VIEW_W / 2, 18, HEADER_STYLE);
      platforms(kit, [420], 80, VIEW_W - 40);
      for (const p of panels) {
        label(kit, p.title, p.x + 40, 300);
        const s = p.view.actors.stats();
        label(kit, `view ${s.actors}개 · 사라지는 중 ${s.leaving} · 교체 ${s.replaced}`, p.x + 40, 460);
        const mob5 = [1, 2].map(g => p.view.actors.view({ slot: 5, generation: g })).find(Boolean);
        label(kit, mob5 instanceof MobView ? `slot 5 gen${mob5.generation} 클립 ${mob5.currentClip}` : "slot 5 없음", p.x + 40, 490);
        p.view.actors.draw(p.view.at());
      }
    }
  };
}
