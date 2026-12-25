// 연출 이벤트 → 효과음 표(CL24 3번). GameEventBus와 store 변화를 듣고 AudioManager.playSfx를 부른다. 판정·상태를 바꾸지 않는다.
// 자기 캐릭터의 점프·휘두르기·맵 이동 소리는 FieldScene이 예측 연출과 같은 순간에 낸다(swingSfx로 무기별 소리를 고른다).
import type { ActorProjection } from "../../features/world/projection";
import type { GameEventBus } from "../state/GameEventBus";
import type { Store } from "../state/Store";
import type { WorldState } from "../state/stores/WorldStore";
import type { SocialState } from "../state/stores/SocialStore";
import type { WeaponType } from "../render/avatar/Stances";

export interface SfxPlayer { playSfx(id: string, volume?: number): boolean | void }

const HEAVY: ReadonlySet<WeaponType> = new Set(["twoHandedSword", "twoHandedAxe", "twoHandedBlunt", "spear", "polearm"]);
const MAGIC_WEAPONS: ReadonlySet<WeaponType> = new Set(["wand", "staff"]);
/** 능력 효과: 원거리 2, 마법 3(서버 AbilityEffect) */
const RANGED_EFFECT = 2, MAGIC_EFFECT = 3;

/** 공격 소리: 원거리 자세·활 = 쏘기, 마법 스킬·완드/스태프 = 마법, 두손 무기 = 무거운 휘두르기, 나머지 = 휘두르기 */
export function swingSfx(weapon: WeaponType | null | undefined, stanceKind: 0 | 1, skillEffect?: number): string {
  if (skillEffect === MAGIC_EFFECT || skillEffect === undefined && weapon && MAGIC_WEAPONS.has(weapon) && stanceKind === 0) return "sfx/magic";
  if (stanceKind === 1 || skillEffect === RANGED_EFFECT) return "sfx/shoot";
  return weapon && HEAVY.has(weapon) ? "sfx/swing-heavy" : "sfx/swing";
}

export interface SfxTableDeps {
  bus: GameEventBus;
  world: Store<WorldState>;
  social: Store<SocialState>;
  /** 메신저 창 대화(새 줄 수 비교). 없으면 메신저 알림을 내지 않는다 */
  messengerChats?: Store<unknown> & { chatsFromOthers(): number };
}

export class SfxTable {
  constructor(private readonly audio: SfxPlayer, private readonly deps: SfxTableDeps) {}

  bind(): () => void {
    const { bus, world, social } = this.deps;
    const play = (id: string, volume?: number) => this.audio.playSfx(id, volume);
    const selfRef = () => world.get().baseline;
    const isSelf = (ref: { slot: number; generation: number } | undefined) => { const b = selfRef(); return Boolean(ref && b && b.selfSlot === ref.slot && b.selfGeneration === ref.generation); };
    let actors = new Map<string, ActorProjection>();
    // 연결 시점의 마지막 줄(null = 빈 기록). 그 뒤에 들어온 줄만 본다.
    let lastChat: string | null = social.get().log.at(-1)?.id ?? null;
    let messenger = this.deps.messengerChats?.chatsFromOthers() ?? 0;
    const offs = [
      bus.on("damage", event => {
        if (event.toLocal) play("sfx/hurt");
        else if (event.byLocal) play("sfx/hit");
        else if (actors.get(`${event.target.slot}:${event.target.generation}`)?.kind === 3) play("sfx/mob-hit", 0.35);
      }),
      // 다른 사람의 공격 자세(S2). 자기 공격은 FieldScene이 키 입력 순간에 낸다.
      bus.on("attack", event => { if (!isSelf(event.source)) play(event.stance.startsWith("shoot") ? "sfx/shoot" : "sfx/swing", 0.3); }),
      bus.on("effect", event => {
        if (event.effect === "levelUp") play("sfx/levelup", isSelf(event.source) ? 1 : 0.4);
        else if (event.effect === "questDone" && isSelf(event.source)) play("sfx/quest-complete");
      }),
      bus.on("gain", event => { if (event.what === "item") play("sfx/pickup"); else if (event.what === "mesos") play("sfx/meso"); }),
      bus.on("drop", event => { if (event.phase === "spawn") play("sfx/drop", 0.5); }),
      // 몹 쓰러짐: 같은 게시의 despawn 원인 2(제거·사망)이고 이전 목록에서 몹이었던 actor
      world.subscribe(state => {
        for (const despawn of state.despawns) if (despawn.reason === 2 && actors.get(`${despawn.slot}:${despawn.generation}`)?.kind === 3) play("sfx/mob-die", 0.7);
        actors = new Map(state.actors.map(actor => [`${actor.slot}:${actor.generation}`, actor]));
      }),
      // 받은 귓속말(ChatChannel.Whisper = 2)
      social.subscribe(state => {
        const lines = state.log, last = lines.at(-1)?.id ?? null;
        if (last === lastChat) return;
        const index = lastChat === null ? -1 : lines.findIndex(line => line.id === lastChat);
        // 이전 마지막 줄이 기록 상한으로 밀려났으면 가장 새 줄만 본다
        const start = lastChat === null ? 0 : index >= 0 ? index + 1 : lines.length - 1;
        lastChat = last;
        if (lines.slice(start).some(line => line.channel === 2 && !line.own)) play("sfx/notify");
      })
    ];
    const chats = this.deps.messengerChats;
    if (chats) offs.push(chats.subscribe(() => { const count = chats.chatsFromOthers(); if (count > messenger) play("sfx/notify"); messenger = count; }));
    return () => offs.forEach(off => off());
  }
}
