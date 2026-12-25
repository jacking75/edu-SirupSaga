// 피해 숫자·레벨업·말풍선처럼 한 번 재생하고 버리는 연출 이벤트다.
// 놓쳐도 store의 권위 상태(Full/Delta/revision)는 틀어지지 않는다.

export interface ActorRef { slot: number; generation: number }
export interface Point { x: number; y: number }
export type SocialChannel = string;

/** 피해 숫자 한 줄. miss면 MISS 글자다. */
export interface DamageLine { value: number; critical: boolean; miss: boolean }

export type GameEvent =
  /** 피해 숫자. byLocal: 내가 준 피해, toLocal: 내가 받은 피해. attackId가 같으면 같은 공격이다(타격 시점 맞춤, CL12). */
  | { kind: "damage"; target: ActorRef; source?: ActorRef; lines: DamageLine[]; byLocal: boolean; toLocal: boolean; attackKind?: number; attackId?: string; skillId?: number }
  /** 공격 자세(S2). stance는 CL03 Stance(0 근접·1 원거리)의 문자열이거나 클립 이름이다. */
  | { kind: "attack"; source: ActorRef; stance: string; direction: -1 | 1; skillId?: number; attackId?: string }
  | { kind: "effect"; source: ActorRef; effect: "levelUp" | "jobChange" | "questDone" | "emotion" | "itemUse"; value?: number }
  /** 스킬 시각 효과(AbilityEvent). 피해 숫자는 damage가 따로 낸다. */
  | { kind: "skill"; source: ActorRef; skillId: number; effect: number; direction: -1 | 1; targets: ActorRef[] }
  /** S5 DropEventBatch 한 건. from은 출발점(FromX/FromY), to는 착지점(X/Y), by는 줍는 actor(PickerSlot/Generation)다. */
  | { kind: "drop"; dropId: string; phase: "spawn" | "pickedUp" | "expired"; from?: Point; to?: Point; by?: ActorRef }
  | { kind: "chat"; source?: ActorRef; channel: SocialChannel; name: string; text: string }
  | { kind: "gain"; what: "exp" | "mesos" | "item"; amount: bigint; itemId?: number }
  | { kind: "notice"; text: string };

type Listener<K extends GameEvent["kind"]> = (event: Extract<GameEvent, { kind: K }>) => void;

export class GameEventBus {
  private readonly listeners = new Map<GameEvent["kind"], Set<(event: GameEvent) => void>>();

  on<K extends GameEvent["kind"]>(kind: K, listener: Listener<K>): () => void {
    const set = this.listeners.get(kind) ?? new Set();
    set.add(listener as (event: GameEvent) => void);
    this.listeners.set(kind, set);
    return () => set.delete(listener as (event: GameEvent) => void);
  }

  emit(event: GameEvent): void {
    for (const listener of this.listeners.get(event.kind) ?? []) listener(event);
  }
}
