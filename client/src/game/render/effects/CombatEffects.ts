// 전투 연출 묶음(CL12): GameEventBus 연출 이벤트를 받아 피해 숫자·타격·스킬·HP 바·레벨업·묘비·내 피격 깜박임을 그린다.
//
// - 타격 시점 맞춤: 공격 자세(자기 예측 공격·S2 다른 사람 공격)의 클립 "hit" 이벤트 시각을 AttackId별로 기억하고,
//   그 공격의 피해 숫자·타격 빛은 그 시각보다 먼저 나타나지 않는다. 결과가 늦게 오면 받자마자 표시한다(CL12 2번).
// - 원거리(활·석궁) 자기 공격은 화살이 대상에 닿을 때(180ms) 숫자가 나타난다.
// - 내가 맞으면 alert 자세·hit 표정(AvatarView.hit)과 무적 시간 동안 120ms 주기 깜박임이다. 무적 시간은 서버 접촉 쿨다운
//   (combat rule pack 몹 provisional.contactCooldownMilliseconds, 기본 1000ms)이다.
// 판정과 무관하다. 상태는 store가 서버 결과로 수렴시킨다.
import type { ActorContent } from "../../../content";
import type { ActorRef, GameEvent, GameEventBus } from "../../state/GameEventBus";
import type { WorldState } from "../../state/stores/WorldStore";
import type { AtlasFrame } from "../Atlas";
import type { ActorRenderer } from "../actors/ActorRenderer";
import type { ActorDrawContext } from "../actors/viewCommon";
import { chooseAttackStance, weaponTypeOfItem } from "../avatar/Stances";
import { DamageNumbers, damageStyle, type DamageStyle } from "./DamageNumbers";
import { EFFECT_GLOW_Z, EFFECT_Z, seeded } from "./effectCommon";
import { HitEffects } from "./HitEffects";
import { LevelUpEffects } from "./LevelUp";
import { MobHpBars } from "./MobHpBars";
import { ParticleSystem } from "./Particles";
import { SkillEffects } from "./SkillEffects";
import { Tombstone } from "./Tombstone";

export const PROTECTED_BLINK_MS = 120;
const DEFAULT_PROTECTED_MS = 1000;
const ARROW_FLIGHT_MS = 180;
const SELF_HEAD = 72;
const HIT_TIME_TTL_MS = 3000;

export interface SelfInfo { ref: ActorRef; x: number; y: number }

export interface CombatEffectsDeps {
  actors: ActorRenderer;
  frames: { named(name: string): AtlasFrame | undefined };
  /** 스킬 ID → 이펙트 frame 접두어(visual index skills[id].effect, CL26) */
  skillEffect?(skillId: number): string | undefined;
  /** 자기 actor 표시 위치(예측). 없으면 자기 연출을 건너뛴다 */
  self(): SelfInfo | undefined;
  world(): WorldState;
  content(contentId: string): ActorContent | undefined;
  isBoss(mobId: number): boolean;
  /** 자기 아바타 반응 */
  selfAvatar: { hit(nowMs: number): void; emote(emotion: number, nowMs: number): void };
  /** 자세 클립의 타격 시점(ms) */
  hitTimeOf(stance: string): number;
  protectedMs?: number;
  clock?(): number;
}

export class CombatEffects {
  readonly particles = new ParticleSystem();
  readonly damage: DamageNumbers;
  readonly hits: HitEffects;
  readonly skills: SkillEffects;
  readonly hpBars: MobHpBars;
  readonly levelUps: LevelUpEffects;
  readonly tombstone: Tombstone;
  private readonly hitTimes = new Map<string, { at: number; ranged: boolean; source: ActorRef }>();
  /** 타격 시점에 몹을 깜박이고 hit1을 재생할 예약 */
  private reactions: { at: number; ref: ActorRef }[] = [];
  private protectedUntil = 0;
  private readonly clock: () => number;

  constructor(private readonly deps: CombatEffectsDeps) {
    this.clock = deps.clock ?? (() => performance.now());
    const frames = deps.frames;
    this.damage = new DamageNumbers({
      glyph: (style: DamageStyle, glyph: string) => frames.named(`digit/${style}/${glyph}`),
      critMark: () => frames.named("digit/critical-mark")
    });
    this.hits = new HitEffects(frames, this.particles);
    this.skills = new SkillEffects(frames, this.hits, this.particles, deps.skillEffect);
    this.hpBars = new MobHpBars({ sample: key => this.hpSample(key) });
    this.levelUps = new LevelUpEffects(frames, this.particles);
    this.tombstone = new Tombstone(() => frames.named("fx/tombstone"));
  }

  bind(bus: GameEventBus): () => void {
    const off = [
      bus.on("damage", event => this.onDamage(event)),
      bus.on("attack", event => this.onAttack(event)),
      bus.on("effect", event => this.onEffect(event)),
      bus.on("skill", event => this.onSkill(event))
    ];
    return () => off.forEach(unsubscribe => unsubscribe());
  }

  /** 키 입력으로 자기 공격 자세를 시작했다. stance는 AvatarView가 고른 자세다. */
  localAttack(attackId: string | undefined, stance: string, ranged: boolean, nowMs = this.clock()): void {
    const self = this.deps.self();
    if (!self) return;
    const at = nowMs + this.deps.hitTimeOf(stance);
    if (attackId) this.rememberHit(attackId, at, ranged, self.ref);
    // 근접 기본 공격은 타격 시점에 베기 궤적을 그린다.
    if (!ranged) this.hits.slash(self.x, self.y, this.selfFacing(), at);
  }

  /** 지금 내 캐릭터 알파(무적 깜박임) */
  selfAlpha(nowMs = this.clock()): number {
    if (nowMs >= this.protectedUntil) return 1;
    return Math.floor(nowMs / PROTECTED_BLINK_MS) % 2 === 0 ? 0.35 : 1;
  }

  /** 내 생사(묘비) */
  setSelfDead(dead: boolean, nowMs = this.clock()): void { this.tombstone.setDead(dead, nowMs); }

  draw(ctx: ActorDrawContext): void {
    const now = ctx.nowMs;
    for (const [id, hit] of this.hitTimes) if (now - hit.at > HIT_TIME_TTL_MS) this.hitTimes.delete(id);
    if (this.reactions.length > 0) {
      const due = this.reactions.filter(reaction => reaction.at <= now);
      this.reactions = this.reactions.filter(reaction => reaction.at > now);
      for (const reaction of due) this.deps.actors.damaged(reaction.ref);
    }
    const self = this.deps.self();
    if (self) this.tombstone.draw(ctx, self.x, self.y);
    this.hits.draw(ctx);
    // 이펙트 줄이기(CL25 옵션): 입자·반짝임을 그리지 않고 쌓지도 않는다
    if (this.options.reduceEffects) this.particles.clear();
    else this.particles.draw(ctx, EFFECT_Z, EFFECT_GLOW_Z);
    this.levelUps.draw(ctx, key => this.positionOfKey(key));
    this.hpBars.draw(ctx);
    if (this.options.damageNumbers) this.damage.draw(ctx);
  }

  /** 표시 옵션(CL25): 피해 숫자·이펙트 줄이기 */
  readonly options = { damageNumbers: true, reduceEffects: false };

  stats(): { damageGroups: number; damageLines: number; hits: number; particles: number; hpBars: number; levelUps: number } {
    return { damageGroups: this.damage.active, damageLines: this.damage.shownLines, hits: this.hits.active, particles: this.particles.count, hpBars: this.hpBars.active, levelUps: this.levelUps.active };
  }

  clear(): void {
    this.particles.clear(); this.damage.clear(); this.hits.clear(); this.hpBars.clear(); this.levelUps.clear(); this.tombstone.clear(); this.hitTimes.clear();
    this.reactions = [];
    this.protectedUntil = 0;
  }

  // ---- 이벤트 ----

  private onDamage(event: Extract<GameEvent, { kind: "damage" }>): void {
    const now = this.clock();
    const target = this.targetAt(event.target);
    if (!target) return;
    const hit = event.attackId ? this.hitTimes.get(event.attackId) : undefined;
    let notBefore = hit?.at ?? now;
    if (hit?.ranged && event.byLocal) {
      // 화살: 쏘는 시점(타격 시점)에서 대상까지 날아간 뒤 숫자가 나온다.
      const self = this.deps.self();
      const shotAt = Math.max(now, hit.at);
      if (self) this.hits.arrow(self.x + this.selfFacing() * 20, self.y - 34, target.x, target.center, shotAt);
      notBefore = shotAt + ARROW_FLIGHT_MS;
    }
    const style = damageStyle(event.byLocal, event.toLocal);
    // 머리 위 HP 바(머리 −10px, 높이 6px) 위에 숫자 기준선을 둔다.
    this.damage.add(keyOf(event.target), event.lines, style, target.x, target.top - 14, now, notBefore);
    const anyHit = event.lines.some(line => !line.miss);
    if (anyHit) {
      const random = seeded(`${event.attackId ?? now}:${event.target.slot}`);
      this.hits.hit(target.x + (random() - 0.5) * 10, target.center, Math.max(now, notBefore), { critical: event.lines.some(line => line.critical), received: event.toLocal, random });
    }
    if (target.mob) {
      this.hpBars.hit(keyOf(event.target), Math.max(now, notBefore));
      if (anyHit) this.reactions.push({ at: Math.max(now, notBefore), ref: event.target });
    }
    if (event.toLocal && anyHit) {
      this.deps.selfAvatar.hit(now);
      this.protectedUntil = now + (this.deps.protectedMs ?? DEFAULT_PROTECTED_MS);
    }
  }

  private onAttack(event: Extract<GameEvent, { kind: "attack" }>): void {
    if (!event.attackId) return;
    const now = this.clock();
    const actor = this.deps.actors.actorOf(event.source);
    const weapon = weaponTypeOfItem(actor?.equipment?.find(item => item.slot === -11)?.itemId ?? 0);
    const stanceInput = /^\d+$/.test(event.stance) ? Number(event.stance) : event.stance;
    const stance = chooseAttackStance(weapon, { stance: stanceInput, attackId: event.attackId, skillId: event.skillId });
    const ranged = stance === "shoot1";
    const at = now + this.deps.hitTimeOf(stance);
    this.rememberHit(event.attackId, at, ranged, event.source);
    const source = this.deps.actors.positionOf(event.source);
    if (source && !ranged && actor?.kind === 1) this.hits.slash(source.x, source.y, source.facing, at);
  }

  private onEffect(event: Extract<GameEvent, { kind: "effect" }>): void {
    const now = this.clock();
    const self = this.deps.self();
    const mine = self && self.ref.slot === event.source.slot && self.ref.generation === event.source.generation;
    if (event.effect === "levelUp" || event.effect === "jobChange") this.levelUps.play(keyOf(event.source), event.effect, now, event.value);
    else if (event.effect === "emotion" && mine && event.value) this.deps.selfAvatar.emote(event.value, now);
    else if (event.effect === "itemUse") {
      const at = this.positionOfKey(keyOf(event.source));
      const soft = this.deps.frames.named("fx/particle/soft");
      if (at && soft) this.particles.burst(soft, at.x, at.y - 30, 8, now, { speed: 70, lifeMs: 600, gravity: -60, tint: 0xa8ffb0 });
    }
  }

  private onSkill(event: Extract<GameEvent, { kind: "skill" }>): void {
    const now = this.clock();
    const source = this.positionOfKey(keyOf(event.source));
    const targets = event.targets.map(target => this.targetAt(target)).filter((value): value is NonNullable<typeof value> => Boolean(value)).map(target => ({ x: target.x, y: target.y }));
    this.skills.play(event.skillId, event.effect, source, event.direction, targets, now);
  }

  // ---- 위치 ----

  private rememberHit(attackId: string, at: number, ranged: boolean, source: ActorRef): void {
    this.hitTimes.set(attackId, { at, ranged, source });
  }

  private selfFacing(): -1 | 1 {
    const self = this.deps.self();
    return self ? this.deps.actors.positionOf(self.ref)?.facing ?? 1 : 1;
  }

  private positionOfKey(key: string): { x: number; y: number } | undefined {
    const [slot, generation] = key.split(":").map(Number);
    const self = this.deps.self();
    if (self && self.ref.slot === slot && self.ref.generation === generation) return { x: self.x, y: self.y };
    return this.deps.actors.positionOf({ slot, generation });
  }

  /** 대상의 표시 위치·머리 위·몸 가운데 */
  private targetAt(ref: ActorRef): { x: number; y: number; top: number; center: number; mob: boolean } | undefined {
    const self = this.deps.self();
    if (self && self.ref.slot === ref.slot && self.ref.generation === ref.generation) {
      return { x: self.x, y: self.y, top: self.y - SELF_HEAD, center: self.y - SELF_HEAD / 2, mob: false };
    }
    const at = this.deps.actors.positionOf(ref);
    if (!at) return undefined;
    const actor = this.deps.actors.actorOf(ref);
    const top = this.deps.actors.topOf(ref) ?? at.y - 48;
    const hitbox = actor ? this.deps.content(actor.contentId)?.hitbox : undefined;
    const center = hitbox ? at.y + hitbox.y + hitbox.height / 2 : (top + at.y) / 2;
    return { x: at.x, y: at.y, top, center, mob: actor?.kind === 3 };
  }

  private hpSample(key: string): { x: number; top: number; hp: number; maxHp: number; width: number; boss: boolean } | undefined {
    const [slot, generation] = key.split(":").map(Number);
    const ref = { slot, generation };
    const at = this.deps.actors.positionOf(ref);
    const view = this.deps.actors.actorOf(ref);
    if (!at || !view) return undefined;
    // HP는 WorldStore의 최신 권위 값을 쓴다(보간 중인 view보다 새것일 수 있다).
    const actor = this.deps.world().actors.find(value => value.slot === slot && value.generation === generation) ?? view;
    if (actor.hp === undefined || actor.maxHp === undefined) return undefined;
    const bounds = this.deps.content(actor.contentId)?.visualBounds;
    const mobId = actor.contentId.startsWith("mob:") ? Number(actor.contentId.slice(4)) : NaN;
    return { x: at.x, top: this.deps.actors.topOf(ref) ?? at.y - 40, hp: actor.hp, maxHp: actor.maxHp, width: bounds?.width ?? 40, boss: Number.isFinite(mobId) && this.deps.isBoss(mobId) };
  }
}

const keyOf = (ref: ActorRef): string => `${ref.slot}:${ref.generation}`;
