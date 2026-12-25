// 필드 화면 조립이다(CL11, 이후 CL12 연출·CL14 장면 흐름·CL15 HUD가 이 위에 붙는다).
// 맵 표현(CL08) + actor 표현(CL10) + 자기 캐릭터 아바타(CL09, 예측 위치 CL11) + 카메라 추적(CL06)을 store 상태로 그린다.
//
// - 맵: WorldStore baseline의 mapId가 바뀌면 그 맵 visual을 새로 준비하고(지형 조립·atlas 읽기), 준비가 끝나면 이전 맵을 버린다.
//   준비 중에는 ready가 거짓이고 아무것도 그리지 않는다(반쪽 맵을 보여 주지 않는다, 4.2절).
// - 자기 캐릭터: PredictionDriver 위치(보간)와 물리 action, 바라보는 방향으로 AvatarView를 그린다. 외형은 생성 옵션(look()),
//   장비는 InventoryStore 표시 snapshot의 착용 칸(slot < 0)이다. HP 0이면 dead 자세다.
// - ControlSystem이 쓰는 조회(screenToWorld·hitTest)와 예측 공격 자세(localAttack)를 제공한다.
// 저장소를 바꾸지 않고 명령을 보내지 않는다.
import type { ContentPreview, ActorContent, MapContent } from "../../content";
import { AssetLoader, type AtlasScale } from "../assets/AssetLoader";
import { loadAssetMeta, type AssetMeta } from "../assets/AssetManifest";
import { VisualIndex } from "../assets/VisualIndex";
import { FrameCache } from "../render/Atlas";
import { mapZ, ZKind } from "../render/Layers";
import type { Renderer } from "../render/Renderer";
import type { FrameInfo } from "../render/RenderLoop";
import { ActorAssets, actorAtlases, loadRigFamilies } from "../render/actors/ActorAssets";
import { pushSprite, type ActorDrawContext } from "../render/actors/viewCommon";
import type { AtlasFrame } from "../render/Atlas";
import { CombatEffects } from "../render/effects/CombatEffects";
import { GainMessages } from "../render/effects/GainMessages";
import { ActorKind, ActorRenderer, chairItemOf } from "../render/actors/ActorRenderer";
import { boatDrift, shipPlacement, type ShipPlacement } from "../render/field/BoatView";
import { swingSfx } from "../audio/SfxTable";
import { weaponTypeOfItem } from "../render/avatar/Stances";
import { SyrupFieldView } from "../render/field/SyrupFieldView";
import { DoorView } from "../render/field/DoorView";
import { eventActive } from "../state/stores/EventStore";
import { LUDI_BOX } from "../state/event/eventRules";
import { AvatarHumanoidDrawer, avatarAtlases } from "../render/avatar/AvatarDrawer";
import { AvatarPartResolver, type AvatarLook } from "../render/avatar/AvatarParts";
import { AvatarView, loadAvatarRig, type AvatarRigAssets } from "../render/avatar/AvatarRig";
import { loadRegionAndVisual, MapVisual } from "../render/field/MapVisual";
import type { MinimapDot } from "../render/field/Minimap";
import type { ControlPresenter } from "../sim/ControlSystem";
import type { PredictionDriver, SelfPose } from "../sim/PredictionDriver";
import { visibleInEpisode } from "../state/syrup/episode";
import type { GameState } from "../state/GameState";

export const FIELD_COMMON_BUNDLE = "field-common";
/** 화면 흔들림 길이·세기(자체 결정값) */
const SHAKE_MS = 250, SHAKE_PX = 4;
/** 피해 숫자 atlas(build-digit-font.mjs, CL12) */
export const DIGIT_ATLAS = "fx-digits";

/** 필드가 공유하는 자산(맵마다 바뀌지 않는 actor·아바타 atlas와 리그) */
export interface FieldAssets {
  meta: AssetMeta;
  index: VisualIndex;
  loader: AssetLoader;
  frames: FrameCache;
  actorAssets: ActorAssets;
  avatar: AvatarRigAssets;
  parts: AvatarPartResolver;
}

/** manifest·visual index·리그를 읽고 actor·아바타 atlas를 미리 읽는다(로딩 장면이 기다린다). */
export async function loadFieldAssets(scale: AtlasScale, meta?: AssetMeta): Promise<FieldAssets> {
  const resolvedMeta = meta ?? await loadAssetMeta();
  const index = new VisualIndex(resolvedMeta.index);
  const loader = new AssetLoader({ meta: resolvedMeta, scale });
  const frames = new FrameCache(loader);
  const [families, avatar] = await Promise.all([loadRigFamilies(resolvedMeta), loadAvatarRig(resolvedMeta)]);
  await loader.acquire(FIELD_COMMON_BUNDLE, [...actorAtlases(index), DIGIT_ATLAS, ...avatarAtlases(index)].filter(name => resolvedMeta.index.atlases[name]));
  return { meta: resolvedMeta, index, loader, frames, actorAssets: new ActorAssets(index, frames, families), avatar, parts: new AvatarPartResolver(index, frames) };
}

export interface FieldSceneOptions {
  renderer: Renderer;
  assets: FieldAssets;
  state: GameState;
  driver: PredictionDriver;
  preview(): ContentPreview | undefined;
  /** 자기 캐릭터 외형(생성 옵션). 장비는 인벤토리에서 붙인다. */
  look(): AvatarLook;
  /** 미니맵 DOM을 붙일 곳(HUD, CL15). 없으면 붙이지 않는다. */
  minimapHost?: HTMLElement;
  showMobNames?: boolean;
  interactKey?(): string;
  clock?(): number;
  /** 효과음(CL16): 휘두르기·점프·포탈 이동 */
  sound?(id: string): void;
}

export class FieldScene implements ControlPresenter {
  readonly actors: ActorRenderer;
  readonly selfView: AvatarView;
  /** 전투 연출(CL12) */
  readonly effects: CombatEffects;
  /** 획득 메시지 목록(CL12, 표시는 HUD) */
  readonly gains: GainMessages;
  private readonly options: FieldSceneOptions;
  private readonly clock: () => number;
  private visual: MapVisual | undefined;
  private visualMapId: number | undefined;
  private preparing: { mapId: number; promise: Promise<void> } | undefined;
  private readonly actorContent = new Map<string, ActorContent>();
  private lastPose: SelfPose | undefined;
  private snapCamera = true;
  private equipKey = "";
  private lookKey = "";
  private readonly unsubscribe: (() => void)[] = [];
  private disposed = false;
  private lastSelfAction: string | undefined;
  private readonly syrupField: SyrupFieldView | undefined;
  /** 미스틱 도어(CL21) */
  private readonly doorView: DoorView;
  /** 항해 맵의 배 그림(CL21, 항해 맵이 아니면 undefined) */
  private ship: { frame: AtlasFrame; place: ShipPlacement | undefined } | undefined;
  /** 표시 옵션(CL25) */
  private display = { selfName: true, screenShake: true };
  private shakeUntil = 0;
  /** 배경 parallax(CL27 저사양 옵션) */
  private parallax = true;
  private portalKey = "";
  /** 맵 visual 준비 실패(개발 overlay·로딩 장면) */
  lastError: string | undefined;

  constructor(options: FieldSceneOptions) {
    this.options = options;
    this.clock = options.clock ?? (() => performance.now());
    const { assets, renderer, state } = options;
    this.syrupField = state.hasSyrup ? new SyrupFieldView(renderer, options.sound) : undefined;
    this.actors = new ActorRenderer({
      renderer, assets: assets.actorAssets, clock: this.clock, showMobNames: options.showMobNames ?? true,
      visible: actor => actor.kind !== ActorKind.CHARACTER || visibleInEpisode(state.syrupView, actor),
      content: contentId => this.contentOf(contentId),
      mobLevel: mobId => state.content.loadedRules<{ mobs?: { mobId: number; level: number }[] }>("combat")?.mobs?.find(mob => mob.mobId === mobId)?.level,
      humanoid: new AvatarHumanoidDrawer(assets.avatar, assets.parts, assets.meta.index.items),
      selfPose: () => this.lastPose && { x: this.lastPose.x, y: this.lastPose.y, facing: this.lastPose.facing },
      selfEquipment: () => state.self()?.equipment?.flatMap(e => e ? [e] : [])
    });
    this.selfView = new AvatarView(assets.avatar, assets.parts, assets.meta.index.items, { seed: 1, nowMs: this.clock() });
    const combatRules = () => state.content.loadedRules<{ mobs?: { mobId: number; isBoss?: boolean }[] }>("combat");
    this.effects = new CombatEffects({
      actors: this.actors,
      frames: { named: name => assets.actorAssets.namedFrame(name) },
      skillEffect: skillId => assets.index.data.skills[String(skillId)]?.effect,
      self: () => {
        const baseline = state.world.get().baseline;
        return baseline && this.lastPose ? { ref: { slot: baseline.selfSlot, generation: baseline.selfGeneration }, x: this.lastPose.x, y: this.lastPose.y } : undefined;
      },
      world: () => state.world.get(),
      content: contentId => this.contentOf(contentId),
      isBoss: mobId => Boolean(combatRules()?.mobs?.find(mob => mob.mobId === mobId)?.isBoss),
      selfAvatar: { hit: now => this.selfView.hit(now), emote: (emotion, now) => this.selfView.emote(emotion, now) },
      hitTimeOf: stance => hitTimeOf(assets.avatar, stance),
      clock: this.clock
    });
    this.gains = new GainMessages(itemId => state.content.itemName(itemId), this.clock);
    // 피해 반응(몹 깜박임·hit1)은 CombatEffects가 타격 시점에 부른다.
    this.unsubscribe.push(this.actors.bindWorld(state.world), this.actors.bindCombat(state.combat), this.actors.bindEvents(state.bus, { damage: false }),
      this.effects.bind(state.bus), this.gains.bind(state.bus));
    this.unsubscribe.push(state.world.subscribe(world => {
      const mapId = world.baseline?.mapId;
      if (mapId !== undefined && mapId !== this.visualMapId && this.preparing?.mapId !== mapId) void this.prepare(mapId).catch(() => undefined);
    }));
    // 펫(CL22): CashPetFull 펫 actor. 주인 위치를 따라가는 표현은 ActorRenderer(PetView)가 한다.
    this.unsubscribe.push(state.cashPet.subscribe(cash => this.actors.setPets((cash.full?.pets ?? []).flatMap(pet => pet ? [{
      petId: pet.instanceId, itemId: pet.itemId, name: pet.name ?? "", ownerSlot: pet.ownerSlot, ownerGeneration: Number(pet.ownerGeneration), x: pet.x, y: pet.y
    }] : []))));
    // 이벤트(CL21): 리액터 표현과 단계 포탈 활성 표시
    this.unsubscribe.push(state.events.subscribe(events => {
      this.actors.setReactors(events.full?.reactors ?? []);
      this.applyEventPortals();
    }));
    // 화면 흔들림(CL25 옵션): 내가 맞으면 0.25초 동안 4px 이내로 흔든다
    this.unsubscribe.push(state.bus.on("damage", event => { if (event.toLocal && this.display.screenShake) this.shakeUntil = this.clock() + SHAKE_MS; }));
    // 미스틱 도어: 정식 문 frame(fx/door/*)을 쓰고, 없으면 포탈 frame에 푸른 색을 곱해 대신한다
    const doorFrames = (prefix: string) => [0, 1, 2, 3, 4, 5].map(i => assets.actorAssets.namedFrame(`${prefix}/${i}`)).filter((frame): frame is AtlasFrame => Boolean(frame));
    const door = doorFrames("fx/door");
    this.doorView = door.length > 0 ? new DoorView(door, undefined) : new DoorView(doorFrames("fx/portal"));
    this.refreshLook();
  }

  /** 현재 baseline 맵 visual이 준비됐다. */
  get ready(): boolean {
    const mapId = this.options.state.world.get().baseline?.mapId;
    return mapId !== undefined && this.visualMapId === mapId && Boolean(this.visual);
  }

  get mapVisual(): MapVisual | undefined { return this.visual; }
  get selfPose(): SelfPose | undefined { return this.lastPose; }

  /** 맵 visual을 준비한다(지형 조립·atlas). 같은 맵을 이미 준비했거나 준비 중이면 그 결과를 기다린다. */
  prepare(mapId: number): Promise<void> {
    if (this.visualMapId === mapId && this.visual) return Promise.resolve();
    if (this.preparing?.mapId === mapId) return this.preparing.promise;
    const map = this.options.preview()?.maps.find(value => value.mapId === mapId);
    if (!map) return Promise.reject(new Error(`content에 맵 ${mapId}가 없다`));
    const promise = this.build(map).finally(() => { if (this.preparing?.promise === promise) this.preparing = undefined; });
    this.preparing = { mapId, promise };
    return promise;
  }

  private async build(map: MapContent): Promise<void> {
    const { renderer, assets } = this.options;
    try {
      const sources = await loadRegionAndVisual(assets.meta, assets.index, map.mapId);
      const visual = await MapVisual.create({ renderer, loader: assets.loader, index: assets.index }, map, sources);
      if (this.disposed) { visual.dispose(); return; }
      const moved = this.visualMapId !== undefined && this.visualMapId !== map.mapId;
      this.visual?.dispose();
      this.visual = visual;
      this.visualMapId = map.mapId;
      if (moved) this.options.sound?.("sfx/portal");
      this.lastError = undefined;
      renderer.camera.setBounds(visual.cameraBounds);
      this.snapCamera = true;
      // 포탈 이동으로 맵이 바뀌면 이전 맵의 actor·드롭 연출을 버린다(새 baseline 이후만 그린다).
      this.actors.clear();
      this.effects.clear();
      const world = this.options.state.world.get();
      this.actors.sync(world.loading ? [] : world.actors);
      this.actors.setDrops(this.options.state.combat.get().drops);
      if (this.options.minimapHost && !visual.minimap.element.isConnected) this.options.minimapHost.append(visual.minimap.element);
      const drift = boatDrift(this.options.state.events.rules, map.mapId);
      visual.setDrift(drift);
      const shipFrame = drift !== 0 ? this.options.assets.actorAssets.namedFrame("boat/ship") : undefined;
      this.ship = shipFrame ? { frame: shipFrame, place: shipPlacement(map.footholds, shipFrame) } : undefined;
      visual.setParallax(this.parallax);
      this.actors.setReactors(this.options.state.events.get().full?.reactors ?? []);
      this.portalKey = "";
      this.applyEventPortals();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      throw error;
    }
  }

  /** renderer.beginFrame() 뒤, render() 전에 부른다. */
  frame(info: FrameInfo): void {
    if (!this.ready || !this.visual) return;
    const { renderer, state, driver } = this.options;
    const now = this.clock();
    this.refreshLook();
    const pose = driver.pose(info.alpha);
    this.lastPose = pose;
    if (pose && pose.action !== this.lastSelfAction) {
      if (pose.action === "jump" && this.lastSelfAction !== "fall") this.options.sound?.("sfx/jump");
      this.lastSelfAction = pose.action;
    }
    if (pose) {
      if (this.snapCamera) { renderer.camera.snap(pose.x, pose.y); this.snapCamera = false; }
      else renderer.camera.follow(pose.x, pose.y, info.dtMs);
    }
    const shaking = now < this.shakeUntil;
    const k = shaking ? (this.shakeUntil - now) / SHAKE_MS : 0;
    renderer.camera.setShake(shaking ? Math.round(Math.sin(now / 17) * SHAKE_PX * k) : 0, shaking ? Math.round(Math.cos(now / 23) * SHAKE_PX * k) : 0);
    this.visual.draw(now);
    this.drawShip(now);
    this.syrupField?.draw(this.visual.map, state.syrupView, pose, this.options.interactKey?.() ?? "↑", now);
    this.actors.draw(now);
    const dead = (state.combat.get().stats?.hp ?? 1) === 0;
    this.effects.setSelfDead(dead, now);
    this.drawDoors(now);
    if (pose) {
      // 의자(CL21): 서버가 자기 actor에 `chair:<itemId>`를 게시하고 예측 자세가 서 있으면 앉은 자세와 의자를 그린다.
      const chair = !dead && pose.action === "idle" ? chairItemOf(state.self()?.action) : 0;
      if (chair) this.actors.drawChair(this.drawContext(now), chair, pose.x, pose.y, pose.facing, mapZ(7, ZKind.ME, 0) - 1);
      this.selfView.setAction(dead ? "dead" : chair ? `chair:${chair}` : pose.action, now);
      this.selfView.setFacing(pose.facing);
      this.selfView.draw(renderer, pose.x, pose.y, mapZ(7, ZKind.ME, 0), now, { alpha: this.effects.selfAlpha(now) });
      const name = state.self()?.name;
      if (name && this.display.selfName) this.selfView.drawNameTag(renderer, name, pose.x, pose.y);
    }
    this.effects.draw(this.drawContext(now));
    this.visual.updateMinimap(this.minimapDots(pose), now);
  }

  /** 항해 맵의 배 그림(갑판 발판 아래, actor 뒤). 천천히 위아래로 흔들린다. */
  private drawShip(nowMs: number): void {
    const place = this.ship?.place;
    if (!this.ship || !place) return;
    pushSprite(this.drawContext(nowMs), this.ship.frame, place.x, place.y + Math.sin(nowMs / 900) * 2, mapZ(0, ZKind.OBJECT, 0), { scaleX: place.scale, scaleY: place.scale, flipX: true });
  }

  /** 문 그리기(DoorStore 문 + 목적지 맵 이름) */
  private drawDoors(nowMs: number): void {
    const doors = this.options.state.doors.get().doors;
    if (doors.length === 0) return;
    const maps = this.options.preview()?.maps;
    this.doorView.draw(this.options.renderer, doors.map(door => ({ ...door, label: `미스틱 도어 · ${maps?.find(map => map.mapId === door.targetMapId)?.name ?? "마을"}` })), nowMs);
  }

  /**
   * 이벤트 단계 포탈 표시(CL21 2번): 현재 맵을 통과했으면 `event` 포탈을, 진행 중인 루디 번호상자 단계면 `event-box` 포탈을 그린다.
   * 통과 판정은 서버(EventFull clearedMaps)이며 그림은 표시일 뿐이다.
   */
  private applyEventPortals(): void {
    const visual = this.visual, full = this.options.state.events.get().full;
    if (!visual) return;
    const cleared = Boolean(full && eventActive(full) && full.clearedMaps.includes(visual.map.mapId));
    const box = Boolean(full && eventActive(full) && visual.map.mapId === LUDI_BOX.mapId);
    const key = `${visual.map.mapId}|${cleared}|${box}`;
    if (key === this.portalKey) return;
    this.portalKey = key;
    visual.portals.setActiveSet(visual.map.portals.filter(portal => portal.kind === "event" && cleared || portal.kind === "event-box" && box).map(portal => portal.id));
  }

  /** 표시 옵션(CL25): 이름표(나·다른 플레이어·몹)·피해 숫자·화면 흔들림·이펙트 줄이기 */
  applyDisplay(display: { nameTags: { self: boolean; others: boolean; mobs: boolean }; damageNumbers: boolean; screenShake: boolean; reduceEffects: boolean; parallax?: boolean }): void {
    this.parallax = display.parallax ?? true;
    this.visual?.setParallax(this.parallax);
    this.display = { selfName: display.nameTags.self, screenShake: display.screenShake };
    this.actors.showOtherNames = display.nameTags.others;
    this.actors.showMobNames = display.nameTags.mobs;
    this.effects.options.damageNumbers = display.damageNumbers;
    this.effects.options.reduceEffects = display.reduceEffects;
    if (!display.screenShake) { this.shakeUntil = 0; this.options.renderer.camera.setShake(0, 0); }
  }

  // ---- ControlPresenter ----

  localAttack(attack: { attackId?: string; stanceKind: 0 | 1; skillId?: number }, direction: -1 | 1): void {
    const now = this.clock();
    this.selfView.setFacing(direction);
    const stance = this.selfView.attack({ stance: attack.stanceKind, attackId: attack.attackId, skillId: attack.skillId }, now);
    // 같은 AttackId의 S2 공격 자세를 다시 재생하지 않고, 결과 숫자를 이 자세의 타격 시점에 맞춘다(CL12).
    if (attack.attackId) this.options.state.presentation.markLocalAttack(attack.attackId, attack.skillId);
    this.effects.localAttack(attack.attackId, stance, stance === "shoot1", now);
    // 무기·스킬별 공격 소리(CL24)
    const state = this.options.state;
    const effect = attack.skillId !== undefined ? state.ability.get().rules?.skills.find(skill => skill.skillId === attack.skillId)?.effect : undefined;
    this.options.sound?.(swingSfx(weaponTypeOfItem(state.combat.get().weaponId), attack.stanceKind, effect));
  }

  screenToWorld(x: number, y: number): { x: number; y: number } {
    return this.options.renderer.camera.screenToWorld(x, y);
  }

  hitTest(x: number, y: number, kinds: readonly number[]): { slot: number; generation: number; kind: number } | undefined {
    return this.actors.hitTest(x, y, kinds);
  }

  hideSyrup(): void { this.syrupField?.hide(); }

  dispose(): void {
    this.syrupField?.dispose();
    this.disposed = true;
    for (const off of this.unsubscribe) off();
    this.visual?.dispose();
    this.visual = undefined;
    this.actors.clear();
    this.effects.clear();
  }

  private readonly scratch = { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: 0 };
  private drawContext(nowMs: number): ActorDrawContext {
    const { renderer } = this.options;
    return { batch: renderer.sprites, rigs: renderer.rigs, text: renderer.text, nowMs, sprite: this.scratch };
  }

  private contentOf(contentId: string): ActorContent | undefined {
    let found = this.actorContent.get(contentId);
    if (!found) {
      found = this.options.preview()?.actors.find(actor => actor.contentId === contentId);
      if (found) this.actorContent.set(contentId, found);
    }
    return found;
  }

  /** 외형·장비가 바뀌었으면 아바타에 다시 입힌다. */
  private refreshLook(): void {
    const look = this.options.look();
    const equips = this.options.state.inventory.get().displayed?.items.filter(item => item.slot < 0).sort((a, b) => b.slot - a.slot).map(item => item.itemId) ?? [];
    const lookKey = `${look.gender}|${look.skin}|${look.face}|${look.hair}`;
    const equipKey = equips.join(",");
    if (lookKey === this.lookKey && equipKey === this.equipKey) return;
    this.lookKey = lookKey;
    this.equipKey = equipKey;
    this.selfView.setLook({ ...look, equips });
  }

  private minimapDots(pose: SelfPose | undefined): MinimapDot[] {
    const { baseline, actors } = this.options.state.world.get();
    const dots: MinimapDot[] = [];
    // 파티원(주황, CL19): ActorView에 캐릭터 ID가 없어 파티원 이름으로 맞춘다(캐릭터 이름은 월드에서 유일하다).
    const party = new Set((this.options.state.social.get().full?.partyMembers ?? []).map(member => member?.name).filter((name): name is string => Boolean(name)));
    for (const actor of actors) {
      if (baseline && actor.slot === baseline.selfSlot && actor.generation === baseline.selfGeneration) continue;
      if (actor.kind === ActorKind.NPC) dots.push({ x: actor.x, y: actor.y, kind: "npc" });
      else if (actor.kind === ActorKind.CHARACTER && visibleInEpisode(this.options.state.syrupView, actor)) dots.push({ x: actor.x, y: actor.y, kind: party.has(actor.name) ? "party" : "other" });
    }
    if (pose) dots.push({ x: pose.x, y: pose.y, kind: "me" });
    return dots;
  }
}

/** 자세 클립의 타격 시점(클립 "hit" 이벤트, 없으면 길이의 45%) */
export function hitTimeOf(avatar: AvatarRigAssets, stance: string): number {
  const clip = avatar.clips.get(stance);
  if (!clip) return 250;
  return clip.events.find(event => event.name === "hit")?.t ?? clip.duration * 0.45;
}

/**
 * 캐릭터 외형 번호(서버 appearance-options) → 아바타 생성 옵션 번호.
 * 서버 선택지 배열의 순서(피부 4·얼굴 11·헤어 24·성별 2)를 procart 생성 옵션 번호(1부터)에 그대로 대응시킨다(임시 규칙, CL11.md).
 * 선택지 목록을 모르면 CL09의 접기 규칙(lookFromAppearance와 같은 나머지 연산)을 쓴다.
 */
export function characterLook(appearance: { skin: number; face: number; hair: number; gender: number } | undefined,
  options?: { skins: number[]; faces: number[]; hairs: number[] }): AvatarLook {
  if (!appearance) return { gender: "male", skin: "1", face: "1", hair: "1" };
  const pick = (list: number[] | undefined, value: number, count: number, fold: (value: number) => number) => {
    const index = list?.indexOf(value) ?? -1;
    return String((index >= 0 ? index % count : ((fold(value) % count) + count) % count) + 1);
  };
  return {
    gender: appearance.gender === 1 ? "female" : "male",
    skin: pick(options?.skins, appearance.skin, 4, value => value),
    face: pick(options?.faces, appearance.face, 11, value => value),
    hair: pick(options?.hairs, appearance.hair, 24, value => Math.trunc(value / 10))
  };
}
