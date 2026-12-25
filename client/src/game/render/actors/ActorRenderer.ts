// 맵 actor·펫·리액터·드롭 표현의 진입점이다(계획 CL10).
//
// 데이터 흐름(5.1절): store 상태 → sync()/setDrops()/setPets()/setReactors() → view, 일회성 연출 → GameEventBus.
// 렌더러는 DOM·네트워크를 쓰지 않고 명령을 보내지 않는다.
//
// - actor 목록(WorldStore)을 `slot:generation` 키로 view에 대응시킨다. 같은 slot에 새 generation이 오면 이전 view
//   (사망 연출 중이어도)를 즉시 버리고 새 view를 만든다. slot 재사용 때 이전 애니메이션·보간이 이어지지 않는다.
// - 사라진 actor: 같은 게시의 despawn reason이 2(제거·사망)면 사망 연출(몹 die1, 나머지 짧은 흐려짐) 뒤에 지우고,
//   reason 1(시야 이탈)이나 원인을 모르는 경우(맵 이동·baseline 재설치)는 즉시 지운다.
// - 위치는 Interpolator로 보간한다(수신 시각 tick, 그리는 시점 = 현재 tick − 2). 자기 actor는 그리지 않는다(예측 이동은 CL11).
// - 방향은 S1 Facing, action은 서버 Action을 쓴다. 이동 방향 추정은 Facing이 없는 이전 데이터 호환용이다.
// - 판정용 hitbox는 content(ActorContent.hitbox)에서 읽는다. 그림 크기를 쓰지 않는다(5.1절 5).
//
// 정렬 키(CL06 run 규칙): 리그 몹은 몹마다 rig.zSpan 칸(같은 부위 atlas끼리 같은 구간), 대체 sprite 몹·NPC·소환수·mist·
// 리액터·펫·드롭은 종류별로 같은 세부 z를 줘서 atlas당 draw call 하나로 묶는다. 이름표는 WORLD_UI 층 하나다.
import type { ActorContent } from "../../../content";
import type { WorldDrop } from "../../../features/world/combatProjection";
import type { ActorProjection } from "../../../features/world/projection";
import { INTERPOLATION_DELAY_TICKS, Interpolator, SERVER_TICK_MS, type InterpolatedSample } from "../../sim/Interpolator";
import type { ActorRef, GameEventBus, Point } from "../../state/GameEventBus";
import type { Store } from "../../state/Store";
import type { WorldDespawn, WorldState } from "../../state/stores/WorldStore";
import type { AtlasFrame } from "../Atlas";
import { MAP_LAYER_COUNT, mapZ, ZKind } from "../Layers";
import type { RigRenderer } from "../Rig";
import type { SpriteBatch, SpriteInstance } from "../SpriteBatch";
import type { BitmapText } from "../text/BitmapText";
import type { ActorAssets } from "./ActorAssets";
import { DropLayer } from "./DropView";
import { MistView, type MistArea } from "./MistView";
import { MobView } from "./MobView";
import { HUMANOID_FULL_SPRITE_SCALE, HUMANOID_Z_SPAN, NpcView, type HumanoidBodyDrawer } from "./NpcView";
import { PetView, type PetInput } from "./PetView";
import { ReactorView, type ReactorInput } from "./ReactorView";
import { SummonView } from "./SummonView";
import { pushSprite, resolveFacing, type ActorDrawContext } from "./viewCommon";

/** 의자 아이콘 확대 배율(임시 의자 그림) */
const CHAIR_SCALE = 1.6;
/** 펫 장비 아이템 ID 앞 세 자리(181xxxx, 주인 장비 slot −18·−19) */
const PET_EQUIP_PREFIX = 181;
/** 정식 의자 그림 배율: 캐릭터 리그 root 크기(0.75)와 같게 해 앉은 골반 높이(15px)에 좌석이 오게 한다 */
const CHAIR_ART_SCALE = 0.75;
/** 서버 action `chair:<itemId>` → 의자 아이템 ID(아니면 0) */
export function chairItemOf(action: string | undefined): number {
  if (!action?.startsWith("chair:")) return 0;
  const id = Number(action.slice(6));
  return Number.isInteger(id) && id > 0 ? id : 0;
}

/** 서버 ActorView.Kind */
export const ActorKind = { CHARACTER: 1, NPC: 2, MOB: 3, SUMMON: 4, MIST: 5 } as const;

export interface ActorRendererOptions {
  /** 그릴 대상(Renderer의 sprite batch·리그 캐시·글자 atlas) */
  renderer: { sprites: SpriteBatch; rigs: RigRenderer; text: BitmapText };
  assets: ActorAssets;
  /** contentId → content actor(hitbox·anchor). ContentStore.preview.actors에서 찾는다 */
  content?: (contentId: string) => ActorContent | undefined;
  /** 몹 레벨(이름표). combat rule pack에서 찾는다 */
  mobLevel?: (mobId: number) => number | undefined;
  /** 시계(ms). 기본 performance.now. 보간 tick은 시계 / 50ms다 */
  clock?: () => number;
  /** actor를 그릴 맵 layer(0~7). 발판 layer를 아는 쪽(CL08/CL11)이 준다. 기본은 맨 위 layer */
  layerOf?: (actor: ActorProjection) => number;
  /** 몹 이름표(기본 켬, 4.4절) */
  showMobNames?: boolean;
  visible?: (actor: ActorProjection) => boolean;
  /** NPC·다른 캐릭터를 아바타 리그로 그리는 함수(CL09 병합 후) */
  humanoid?: HumanoidBodyDrawer;
  /** 자기 캐릭터의 현재 표시 위치(예측 이동, CL11). 펫 따라가기·드롭 빨려 들어감 대상에 쓴다 */
  selfPose?: () => ActorPose | undefined;
  /** 자기 캐릭터의 착용 장비(자기 actor는 목록에서 빠지므로 따로 받는다). 펫 장비 표시에 쓴다 */
  selfEquipment?: () => readonly { slot: number; itemId: number }[] | undefined;
}

export interface ActorPose { x: number; y: number; facing: -1 | 1 }
export interface ActorHit extends ActorRef { kind: number; contentId: string }
export interface WorldRect { x: number; y: number; width: number; height: number }

type ActorViewType = MobView | NpcView | SummonView | MistView;

interface Entry {
  key: string;
  actor: ActorProjection;
  view: ActorViewType;
  x: number;
  y: number;
  vx: number;
  facing: -1 | 1;
  /** reason 2 despawn 뒤 사라지는 연출 중 */
  leaving: boolean;
  /** 지난 그리기의 그림 위 끝 y(머리 위 연출 위치). 리그 몹만 그림에서 알고 나머지는 content visualBounds다 */
  top: number;
}

const DEFAULT_MIST_AREA: MistArea = { x: -60, y: -80, width: 120, height: 80 };
const MIST_TINT = 0x8fe0a0;
/** 리그 몹 정렬 구간: 부위 atlas마다 한 구간(최대 2개) */
const MOB_RIG_BUCKET = 40_000;
const MOB_FALLBACK_SUB = 90_000;
const SUMMON_SUB = 95_000;
const MIST_SUB = 90_000;
const REACTOR_SUB = 50_000;
const CHARACTER_SUB_BASE = 10_000;

export class ActorRenderer {
  readonly interpolator = new Interpolator();
  readonly drops: DropLayer;
  showMobNames: boolean;
  private readonly options: ActorRendererOptions;
  private readonly clock: () => number;
  private readonly entries = new Map<string, Entry>();
  private readonly bySlot = new Map<number, string>();
  private readonly pets = new Map<string, PetView>();
  private readonly reactors = new Map<string, ReactorView>();
  private readonly mobBuckets = new Map<string, number>();
  private humanoid: HumanoidBodyDrawer | undefined;
  private self: ActorRef | undefined;
  private readonly sample: InterpolatedSample = { x: 0, y: 0, vx: 0, vy: 0, past: false, facing: 0 };
  private readonly sprite: SpriteInstance = { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: 0 };
  private lastDrops: readonly WorldDrop[] | undefined;
  private replaced = 0;

  constructor(options: ActorRendererOptions) {
    this.options = options;
    this.clock = options.clock ?? (() => performance.now());
    this.showMobNames = options.showMobNames ?? true;
    this.humanoid = options.humanoid;
    const assets = options.assets;
    this.drops = new DropLayer({
      meso: tier => assets.namedFrame(`icon/meso/${tier}`),
      item: itemId => assets.frameOf(assets.index.item(itemId).set)
    });
  }

  /** 다른 플레이어 이름표(CL25 옵션). 몹 이름표는 showMobNames다. */
  showOtherNames = true;

  /** CL09 아바타 리그가 준비되면 넘긴다. undefined면 전신 sprite로 돌아간다. */
  setHumanoidDrawer(drawer: HumanoidBodyDrawer | undefined): void { this.humanoid = drawer; }

  /** 자기 actor handle. 이 actor는 그리지 않는다(bindWorld는 baseline의 selfSlot으로 자동 설정). */
  setSelf(ref: ActorRef | undefined): void {
    this.self = ref;
    if (ref) {
      const key = keyOf(ref.slot, ref.generation);
      if (this.entries.has(key)) this.discard(key);
    }
  }

  /**
   * actor 목록을 맞춘다. despawns는 같은 게시의 despawn 원인(WorldState.despawns)이다.
   * store를 구독하면(bindWorld) 게시마다 부르므로 사이에 낀 상태·원인을 놓치지 않는다.
   */
  sync(actors: readonly ActorProjection[], despawns: readonly WorldDespawn[] = []): void {
    const now = this.clock();
    const tick = now / SERVER_TICK_MS;
    const present = new Set<string>();
    for (const actor of actors) {
      if (this.self && actor.slot === this.self.slot && actor.generation === this.self.generation) continue;
      const key = keyOf(actor.slot, actor.generation);
      present.add(key);
      let entry = this.entries.get(key);
      if (!entry) {
        const previous = this.bySlot.get(actor.slot);
        if (previous !== undefined && previous !== key) {
          this.discard(previous);
          this.replaced += 1;
        }
        entry = this.create(actor, key, now);
        this.entries.set(key, entry);
        this.bySlot.set(actor.slot, key);
        this.interpolator.pushReceived(key, tick, actor.x, actor.y, { facing: actor.facing });
      } else if (!entry.leaving) {
        if (actor.x !== entry.actor.x || actor.y !== entry.actor.y || actor.facing !== entry.actor.facing) {
          this.interpolator.pushReceived(key, tick, actor.x, actor.y, { facing: actor.facing });
        }
        entry.actor = actor;
      } else {
        continue;
      }
      this.updateView(entry, now);
    }
    for (const [key, entry] of this.entries) {
      if (present.has(key) || entry.leaving) continue;
      const reason = despawns.find(value => value.slot === entry.actor.slot && value.generation === entry.actor.generation)?.reason;
      if (reason === 2) this.leave(entry, now);
      else this.discard(key);
    }
  }

  /** WorldStore를 구독한다. 자기 actor는 baseline의 selfSlot/selfGeneration으로 뺀다. 돌려준 함수로 해제한다. */
  bindWorld(store: Store<WorldState>): () => void {
    const apply = (state: WorldState) => {
      const baseline = state.baseline;
      const self = baseline ? { slot: baseline.selfSlot, generation: baseline.selfGeneration } : undefined;
      if (self?.slot !== this.self?.slot || self?.generation !== this.self?.generation) this.setSelf(self);
      this.sync(state.loading ? [] : state.actors, state.despawns);
    };
    apply(store.get());
    return store.subscribe(apply);
  }

  /** CombatStore의 드롭 권위 목록을 구독한다. */
  bindCombat(store: Store<{ drops: WorldDrop[] }>): () => void {
    const apply = (state: { drops: WorldDrop[] }) => this.setDrops(state.drops);
    apply(store.get());
    return store.subscribe(apply);
  }

  /**
   * 일회성 연출(피해·공격 효과·드롭 사건)을 구독한다. 정식 필드는 피해 반응을 CombatEffects가 타격 시점에 맞춰 부르므로
   * `damage: false`로 피해 구독을 끈다(CL12).
   */
  bindEvents(bus: GameEventBus, options: { damage?: boolean } = {}): () => void {
    const off = [
      ...(options.damage === false ? [] : [bus.on("damage", event => this.damaged(event.target))]),
      bus.on("attack", event => { this.attacked(event.source, { stance: event.stance, attackId: event.attackId, skillId: event.skillId }); }),
      bus.on("effect", event => { if (event.effect === "emotion" && event.value) this.emoted(event.source, event.value); }),
      bus.on("drop", event => this.drops.event(event, this.clock()))
    ];
    return () => off.forEach(unsubscribe => unsubscribe());
  }

  setDrops(drops: readonly WorldDrop[]): void {
    if (drops === this.lastDrops) return;
    this.lastDrops = drops;
    this.drops.setAuthority(drops, this.clock());
  }

  /** 피해 이벤트: 대상 view가 깜박이고 반응 클립을 재생한다. */
  damaged(target: ActorRef): void {
    const view = this.entries.get(keyOf(target.slot, target.generation))?.view;
    if (view instanceof MobView) view.damaged(this.clock());
  }

  /** 공격 효과(S2)의 출처: 몹은 attack1, 소환수는 찌르기, 다른 캐릭터는 아바타 공격 자세(CL12). 고른 자세를 돌려준다. */
  attacked(source: ActorRef, input: { stance?: string; attackId?: string; skillId?: number } = {}): string | undefined {
    const view = this.entries.get(keyOf(source.slot, source.generation))?.view;
    if (view instanceof MobView || view instanceof SummonView) view.attacked(this.clock());
    else if (view instanceof NpcView && view.kind === ActorKind.CHARACTER) {
      const stance = input.stance !== undefined && /^\d+$/.test(input.stance) ? Number(input.stance) : input.stance;
      return this.humanoid?.attack?.(source, { stance, attackId: input.attackId, skillId: input.skillId });
    }
    return undefined;
  }

  /** 표정(S2 Kind5): 다른 캐릭터 아바타 */
  emoted(source: ActorRef, emotion: number): void { this.humanoid?.emote?.(source, emotion); }

  /** 머리 위 y(피해 숫자·HP 바·말풍선 위치). 그림을 모르면 content visualBounds 위 끝이다. */
  topOf(ref: ActorRef): number | undefined {
    const entry = this.entries.get(keyOf(ref.slot, ref.generation));
    return entry ? entry.top : undefined;
  }

  /** 서버 actor 상태(HP·종류·contentId). 사라지는 중이면 마지막 상태다. */
  actorOf(ref: ActorRef): ActorProjection | undefined {
    return this.entries.get(keyOf(ref.slot, ref.generation))?.actor;
  }

  /** CashPetFull.Pets(PetActorView). 목록에 없는 펫은 지운다. 위치는 같은 Interpolator(수신 시각 tick)로 보간한다. */
  setPets(pets: readonly PetInput[]): void {
    const tick = this.clock() / SERVER_TICK_MS;
    const seen = new Set<string>();
    for (const pet of pets) {
      const key = `pet:${pet.petId}`;
      seen.add(key);
      let view = this.pets.get(key);
      if (!view) {
        const assets = this.options.assets;
        const lookup = assets.index.actor(`pet:${pet.itemId}`);
        view = new PetView(key, pet, () => assets.frameOf(lookup.set));
        this.pets.set(key, view);
      }
      view.name = pet.name;
      Object.assign(view.input, pet);
      this.interpolator.pushReceived(key, tick, pet.x, pet.y);
    }
    for (const key of [...this.pets.keys()]) {
      if (!seen.has(key)) {
        this.pets.delete(key);
        this.interpolator.delete(key);
      }
    }
  }

  /** EventFull.Reactors(EventReactorView). 목록에서 빠진 리액터는 흐려진 뒤 지운다. */
  setReactors(reactors: readonly ReactorInput[]): void {
    const now = this.clock();
    const seen = new Set<string>();
    const assets = this.options.assets;
    for (const reactor of reactors) {
      const key = `reactor:${reactor.slot}:${reactor.actorGeneration}`;
      seen.add(key);
      let view = this.reactors.get(key);
      if (!view) {
        const base = assets.index.actor(`reactor:${reactor.templateId}`).set;
        view = new ReactorView(key, reactor.templateId, reactor, state => {
          const perState = assets.namedFrame(`${base.name}/${state}`);
          if (perState) return { frame: perState, perState: true };
          const frame = assets.frameOf(base);
          return frame ? { frame, perState: false } : undefined;
        });
        this.reactors.set(key, view);
      } else {
        view.update(reactor, now);
      }
    }
    for (const [key, view] of this.reactors) if (!seen.has(key)) view.remove(now);
  }

  /** 보간한 표시 위치. 자기 actor는 selfPose를 쓴다. 다음 draw 전까지의 값이다. */
  positionOf(ref: ActorRef): ActorPose | undefined {
    if (this.self && ref.slot === this.self.slot && ref.generation === this.self.generation) return this.options.selfPose?.();
    const entry = this.entries.get(keyOf(ref.slot, ref.generation));
    return entry && this.options.visible?.(entry.actor) !== false ? { x: entry.x, y: entry.y, facing: entry.facing } : undefined;
  }

  /** content hitbox의 세계 사각형(오른쪽을 보면 좌우 반전). 클릭·대상 선택(CL11)이 쓴다. */
  hitboxOf(ref: ActorRef): WorldRect | undefined {
    const entry = this.entries.get(keyOf(ref.slot, ref.generation));
    return entry ? this.hitbox(entry) : undefined;
  }

  /** 세계 좌표의 actor. 사라지는 중인 actor는 빼고, 그리기 순서상 위(나중)의 것을 돌려준다. kinds로 종류를 거른다. */
  hitTest(x: number, y: number, kinds?: readonly number[]): ActorHit | undefined {
    let found: ActorHit | undefined;
    let foundRank = -1;
    for (const entry of this.entries.values()) {
      if (entry.leaving || this.options.visible?.(entry.actor) === false || (kinds && !kinds.includes(entry.actor.kind))) continue;
      const box = this.hitbox(entry);
      if (!box || x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) continue;
      const rank = KIND_RANK[entry.actor.kind] ?? 0;
      if (rank >= foundRank) {
        found = { slot: entry.actor.slot, generation: entry.actor.generation, kind: entry.actor.kind, contentId: entry.actor.contentId };
        foundRank = rank;
      }
    }
    return found;
  }

  /** 몹 view의 현재 클립 등 개발 확인용 조회 */
  view(ref: ActorRef): ActorViewType | undefined {
    return this.entries.get(keyOf(ref.slot, ref.generation))?.view;
  }

  stats(): { actors: number; leaving: number; byKind: Record<string, number>; pets: number; reactors: number; drops: number; replaced: number; buffers: number } {
    const byKind: Record<string, number> = {};
    let leaving = 0;
    for (const entry of this.entries.values()) {
      byKind[entry.actor.kind] = (byKind[entry.actor.kind] ?? 0) + 1;
      if (entry.leaving) leaving += 1;
    }
    return { actors: this.entries.size, leaving, byKind, pets: this.pets.size, reactors: this.reactors.size, drops: this.drops.count, replaced: this.replaced, buffers: this.interpolator.size };
  }

  /** 맵을 떠날 때 모든 표현을 버린다. */
  clear(): void {
    this.entries.clear();
    this.bySlot.clear();
    this.pets.clear();
    this.reactors.clear();
    this.drops.clear();
    this.interpolator.clear();
    this.lastDrops = undefined;
  }

  /** renderer.beginFrame() 뒤, render() 전에 부른다. */
  draw(nowMs: number = this.clock()): void {
    const { sprites, rigs, text } = this.options.renderer;
    const ctx: ActorDrawContext = { batch: sprites, rigs, text, nowMs, sprite: this.sprite };
    const renderTick = nowMs / SERVER_TICK_MS - INTERPOLATION_DELAY_TICKS;
    const defaultLayer = MAP_LAYER_COUNT - 1;
    const bucketCursor = [0, 0];
    let humanoidIndex = 0;
    for (const [key, entry] of this.entries) {
      if (this.options.visible?.(entry.actor) === false) {
        if (entry.view.done) this.discard(key);
        continue;
      }
      const sample = this.interpolator.sample(key, renderTick, this.sample);
      let facing = entry.actor.facing;
      if (sample) {
        entry.x = sample.x;
        entry.y = sample.y;
        entry.vx = sample.vx;
        // 위치와 같은 시점(renderTick)의 S1 방향. 보간 buffer에 방향이 없으면(이전 데이터) 이동 방향으로 정한다.
        facing = sample.facing;
      }
      entry.facing = resolveFacing(facing, entry.vx, entry.facing);
      const view = entry.view;
      const bounds = this.options.content?.(entry.actor.contentId)?.visualBounds;
      entry.top = entry.y + (bounds ? bounds.y : entry.actor.kind === ActorKind.MOB ? -40 : -64);
      view.facing = entry.facing;
      const layer = this.options.layerOf?.(entry.actor) ?? defaultLayer;
      if (view instanceof MobView) {
        let sub = MOB_FALLBACK_SUB;
        if (view.rig) {
          const bucket = this.mobBucket(view.rig.attachments.body?.frame);
          sub = bucket * MOB_RIG_BUCKET + (bucketCursor[bucket] * view.rig.rig.zSpan) % MOB_RIG_BUCKET;
          bucketCursor[bucket] += 1;
        }
        entry.top = view.draw(ctx, entry.x, entry.y, mapZ(layer, ZKind.MOB, sub), this.showMobNames);
      } else if (view instanceof NpcView) {
        const kind = view.kind === ActorKind.NPC ? ZKind.NPC : ZKind.OTHER_PLAYER;
        const base = view.kind === ActorKind.NPC ? 0 : CHARACTER_SUB_BASE;
        const sub = this.humanoid ? base + (humanoidIndex++ * HUMANOID_Z_SPAN) % 40_000 : base;
        view.showName = view.kind === ActorKind.NPC || this.showOtherNames;
        view.draw(ctx, entry.x, entry.y, mapZ(layer, kind, sub), this.humanoid);
        // 앉은 다른 캐릭터(서버 action `chair:<itemId>`, CL21): 몸 뒤에 의자 그림
        const chair = view.kind === ActorKind.CHARACTER ? chairItemOf(entry.actor.action) : 0;
        if (chair) this.drawChair(ctx, chair, entry.x, entry.y, entry.facing, mapZ(layer, kind, Math.max(0, sub - 1)));
      } else if (view instanceof SummonView) {
        view.draw(ctx, entry.x, entry.y, mapZ(layer, ZKind.MOB, SUMMON_SUB));
      } else {
        view.draw(ctx, entry.x, entry.y, mapZ(layer, ZKind.OBJECT, MIST_SUB));
      }
      if (view.done) this.discard(key);
    }
    for (const [key, reactor] of this.reactors) {
      reactor.draw(ctx, mapZ(defaultLayer, ZKind.OBJECT, REACTOR_SUB));
      if (reactor.done) this.reactors.delete(key);
    }
    for (const [key, pet] of this.pets) {
      const ref = { slot: pet.input.ownerSlot, generation: pet.input.ownerGeneration };
      const entry = this.entries.get(keyOf(ref.slot, ref.generation));
      if (entry && this.options.visible?.(entry.actor) === false) continue;
      const owner = this.positionOf(ref);
      const server = this.interpolator.sample(key, renderTick, this.sample);
      pet.step(nowMs, owner, server);
      pet.draw(ctx, mapZ(defaultLayer, ZKind.OTHER_PLAYER, 0), this.petEquips(pet.input));
    }
    this.drops.draw(ctx, mapZ(defaultLayer, ZKind.DROP, 0), ref => this.positionOf(ref) as Point | undefined);
  }

  /** 펫 장비 덧그림 frame: 주인(자기 캐릭터면 selfEquipment)의 착용 장비 중 펫 장비(181xxxx). 그림이 없는 장비는 건너뛴다 */
  private petEquips(pet: PetInput): AtlasFrame[] {
    const ref = { slot: pet.ownerSlot, generation: pet.ownerGeneration };
    const isSelf = this.self && ref.slot === this.self.slot && ref.generation === this.self.generation;
    const equipment = isSelf ? this.options.selfEquipment?.() : this.actorOf(ref)?.equipment ?? undefined;
    const frames: AtlasFrame[] = [];
    for (const equip of equipment ?? []) {
      if (!equip || Math.floor(equip.itemId / 10000) !== PET_EQUIP_PREFIX) continue;
      const frame = this.options.assets.namedFrame(`pet/${pet.itemId}/equip/${equip.itemId}`);
      if (frame) frames.push(frame);
    }
    return frames;
  }

  /**
   * 의자 그림(CL21 7번). 정식 의자 그림 `chair/<아이템 ID>`(옆모습, 왼쪽을 보고 발 기준점은 아래 가운데)를 앉은 자세 뒤에 둔다.
   * 그림이 없는 의자는 아이템 아이콘을 키워 대신한다. 자기 캐릭터는 FieldScene이 같은 함수로 그린다.
   */
  drawChair(ctx: ActorDrawContext, itemId: number, x: number, y: number, facing: -1 | 1, z: number): void {
    const assets = this.options.assets;
    const chair = assets.namedFrame(`chair/${itemId}`);
    if (chair) { pushSprite(ctx, chair, x - facing * 3, y, z, { scaleX: CHAIR_ART_SCALE, scaleY: CHAIR_ART_SCALE, flipX: facing > 0 }); return; }
    const frame = assets.frameOf(assets.index.item(itemId).set);
    if (frame) pushSprite(ctx, frame, x - facing * 4, y + 2, z, { scaleX: CHAIR_SCALE, scaleY: CHAIR_SCALE, flipX: facing > 0 });
  }

  private create(actor: ActorProjection, key: string, now: number): Entry {
    const assets = this.options.assets;
    let view: ActorViewType;
    switch (actor.kind) {
      case ActorKind.MOB: {
        const lookup = assets.index.actor(actor.contentId);
        const mobId = actor.contentId.startsWith("mob:") ? Number(actor.contentId.slice(4)) : NaN;
        view = new MobView({
          key, slot: actor.slot, generation: actor.generation, contentId: actor.contentId, name: actor.name,
          level: Number.isFinite(mobId) ? this.options.mobLevel?.(mobId) : undefined,
          rig: lookup.missing ? undefined : assets.mobRig(lookup.set.name),
          fallback: () => assets.frameOf(lookup.set)
        }, now);
        break;
      }
      case ActorKind.NPC:
      case ActorKind.CHARACTER: {
        const lookup = assets.index.actor(actor.contentId);
        const blinkName = lookup.missing ? undefined : `${lookup.set.name}/blink`;
        view = new NpcView({
          key, slot: actor.slot, generation: actor.generation, kind: actor.kind, actor,
          body: () => assets.frameOf(lookup.set),
          blink: blinkName ? () => assets.namedFrame(blinkName) : undefined,
          bodyScale: lookup.missing || lookup.set.assetClass === "fallback" ? 1 : HUMANOID_FULL_SPRITE_SCALE
        }, now);
        break;
      }
      case ActorKind.SUMMON: {
        const lookup = assets.index.actor(actor.contentId);
        view = new SummonView(key, actor.slot, actor.generation, () => assets.frameOf(lookup.set), now);
        break;
      }
      default: {
        const lookup = assets.index.actor(actor.contentId);
        const hitbox = this.options.content?.(actor.contentId)?.hitbox;
        const area = hitbox ? { x: hitbox.x, y: hitbox.y, width: hitbox.width, height: hitbox.height } : DEFAULT_MIST_AREA;
        const groundVisible = lookup.set.assetClass !== "fallback";
        view = new MistView(key, actor.slot, actor.generation, area, () => assets.namedFrame("fx/particle/soft"),
          () => groundVisible ? assets.frameOf(lookup.set) : undefined, MIST_TINT, now);
      }
    }
    const bounds = this.options.content?.(actor.contentId)?.visualBounds;
    const top = actor.y + (bounds ? bounds.y : actor.kind === ActorKind.MOB ? -40 : -64);
    return { key, actor, view, x: actor.x, y: actor.y, vx: 0, facing: actor.facing === 1 ? 1 : -1, leaving: false, top };
  }

  private updateView(entry: Entry, now: number): void {
    const view = entry.view;
    if (view instanceof MobView) {
      const actor = entry.actor;
      view.update({ name: actor.name, action: actor.action, hp: actor.hp, maxHp: actor.maxHp, level: view.level }, now);
    } else if (view instanceof NpcView) {
      view.update(entry.actor);
    }
  }

  private leave(entry: Entry, now: number): void {
    entry.leaving = true;
    const view = entry.view;
    if (view instanceof MobView) view.die(now);
    else view.remove(now);
  }

  private discard(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.interpolator.delete(key);
    if (this.bySlot.get(entry.actor.slot) === key) this.bySlot.delete(entry.actor.slot);
  }

  private hitbox(entry: Entry): WorldRect | undefined {
    const box = this.options.content?.(entry.actor.contentId)?.hitbox;
    if (!box) return undefined;
    const x = entry.facing === 1 ? -(box.x + box.width) : box.x;
    return { x: entry.x + x, y: entry.y + box.y, width: box.width, height: box.height };
  }

  /** 리그 몹 부위 atlas → 정렬 구간 번호(0 또는 1). 같은 atlas 부위가 한 구간에 모여 draw call이 섞이지 않는다. */
  private mobBucket(frame: AtlasFrame | undefined): number {
    const id = frame ? String(frame.texture.id) : "";
    let bucket = this.mobBuckets.get(id);
    if (bucket === undefined) {
      bucket = Math.min(this.mobBuckets.size, 1);
      this.mobBuckets.set(id, bucket);
    }
    return bucket;
  }
}

/** hitTest가 겹친 actor 중 고르는 순서(클수록 위). 그리기 순서와 같다. */
const KIND_RANK: Record<number, number> = { [ActorKind.MIST]: 0, [ActorKind.NPC]: 1, [ActorKind.MOB]: 2, [ActorKind.SUMMON]: 3, [ActorKind.CHARACTER]: 4 };

function keyOf(slot: number, generation: number): string {
  return `${slot}:${generation}`;
}
