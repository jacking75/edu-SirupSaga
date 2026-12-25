// 캐릭터 자세(클립 이름) 결정이다(CL09). 순수 계산만 하고 three.js·저장소를 import하지 않는다.
//
// - 서버 action(`idle/walk/jump/fall/climb/ladder/rope/swim/prone/dead/chair:<id>` 등)을 자세로 바꾼다. 두손 무기는 stand2/walk2.
// - 공격 자세는 무기 종류별 후보에서 고른다. S2 효과의 Stance가 클립 이름이면 그것을, 숫자(0 근접·1 원거리, CL03)면
//   원거리일 때 shoot1을 우선하고, 나머지는 AttackId 해시로 고른다(같은 공격을 모두가 같은 자세로 본다).
// - 피격 뒤 ALERT_MS 동안은 서 있을 때 alert 자세다.
// 시간 값·후보 목록은 원작 관찰 전 자체 결정값이다(CL09.md, CL16에서 조정).

export type WeaponType =
  | "oneHandedSword" | "oneHandedAxe" | "oneHandedBlunt" | "dagger" | "wand" | "staff"
  | "twoHandedSword" | "twoHandedAxe" | "twoHandedBlunt" | "spear" | "polearm" | "bow" | "crossbow" | "claw";

/** 아이템 ID 앞 세 자리(itemId / 10000) → 무기 종류(계획 CL09 3번) */
export const WEAPON_TYPE_BY_PREFIX: Readonly<Record<number, WeaponType>> = {
  130: "oneHandedSword", 131: "oneHandedAxe", 132: "oneHandedBlunt", 133: "dagger", 137: "wand", 138: "staff",
  140: "twoHandedSword", 141: "twoHandedAxe", 142: "twoHandedBlunt", 143: "spear", 144: "polearm", 145: "bow", 146: "crossbow", 147: "claw"
};

export const WEAPON_TYPES: readonly WeaponType[] = Object.values(WEAPON_TYPE_BY_PREFIX);

export function weaponTypeOfItem(itemId: number): WeaponType | null {
  return WEAPON_TYPE_BY_PREFIX[Math.floor(itemId / 10000)] ?? null;
}

/** 두 손으로 드는 무기: 서기·걷기에 stand2/walk2를 쓴다. 활은 한 손으로 들고 석궁·스태프는 두 손이다(자체 결정). */
const TWO_HANDED = new Set<WeaponType>(["twoHandedSword", "twoHandedAxe", "twoHandedBlunt", "spear", "polearm", "staff", "crossbow"]);

export function isTwoHanded(weapon: WeaponType | null): boolean {
  return weapon !== null && TWO_HANDED.has(weapon);
}

/** 무기 종류별 공격 자세 후보. 맨손은 "none"이다. */
export const ATTACK_STANCES: Readonly<Record<WeaponType | "none", readonly string[]>> = {
  oneHandedSword: ["swingO1", "swingO2", "swingO3"],
  oneHandedAxe: ["swingO1", "swingO2", "swingO3"],
  oneHandedBlunt: ["swingO1", "swingO2", "swingO3"],
  dagger: ["stabO1", "swingO1"],
  wand: ["swingO1", "swingO3"],
  staff: ["swingT1", "swingT3"],
  twoHandedSword: ["swingT1", "swingT2", "swingT3"],
  twoHandedAxe: ["swingT1", "swingT2", "swingT3"],
  twoHandedBlunt: ["swingT1", "swingT2", "swingT3"],
  spear: ["stabT1", "swingT2"],
  polearm: ["swingT1", "swingT3", "stabT1"],
  bow: ["shoot1"],
  crossbow: ["shoot1"],
  claw: ["swingO1"],
  none: ["swingO1", "swingO2"]
};

export const ALL_STANCES: readonly string[] = [
  "stand1", "stand2", "walk1", "walk2", "jump", "alert", "prone", "ladder", "rope", "sit",
  "swingO1", "swingO2", "swingO3", "swingT1", "swingT2", "swingT3", "stabO1", "stabT1", "shoot1", "dead"
];

/** 피격 뒤 서 있을 때 alert 자세를 유지하는 시간(ms, 자체 결정) */
export const ALERT_MS = 5000;

/** 무기를 그리지 않는 자세(사다리·로프는 등 뒤에 멘 것으로 본다, 자체 결정) */
export const WEAPONLESS_STANCES: ReadonlySet<string> = new Set(["ladder", "rope"]);

/** FNV-1a 32bit. AttackId(GUID 문자열)로 같은 공격에 같은 자세를 고른다. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export interface AttackInput {
  /** S2 효과 Stance. 클립 이름(문자열)이거나 CL03의 0(근접)·1(원거리) */
  stance?: number | string | null;
  /** S2 AttackId(GUID). 없으면 skillId, 그것도 없으면 첫 후보 */
  attackId?: string | null;
  skillId?: number | null;
}

/** 공격 자세를 고른다. 같은 입력이면 모든 클라이언트에서 같은 결과다. */
export function chooseAttackStance(weapon: WeaponType | null, input: AttackInput): string {
  if (typeof input.stance === "string" && ALL_STANCES.includes(input.stance)) return input.stance;
  const candidates = ATTACK_STANCES[weapon ?? "none"];
  if (input.stance === 1 && candidates.includes("shoot1")) return "shoot1";
  const key = input.attackId ?? (input.skillId ? String(input.skillId) : null);
  if (!key) return candidates[0];
  return candidates[hashString(key) % candidates.length];
}

/** 서버 action → 서 있거나 움직이는 자세. 모르는 action은 서기로 본다. */
export function actionStance(action: string | null | undefined, weapon: WeaponType | null, alert: boolean): string {
  const two = isTwoHanded(weapon);
  const a = action ?? "idle";
  if (a.startsWith("chair:")) return "sit";
  switch (a) {
    case "walk": return two ? "walk2" : "walk1";
    case "jump":
    case "fall": return "jump";
    case "ladder":
    case "climb": return "ladder";
    case "rope": return "rope";
    case "swim": return two ? "walk2" : "walk1"; // 수영 자세 클립은 없다(CL09 범위 밖). 걷기로 대신한다
    case "prone": return "prone";
    case "dead": return "dead";
    default: return alert ? "alert" : two ? "stand2" : "stand1";
  }
}

export interface StanceInput {
  action: string | null | undefined;
  weapon: WeaponType | null;
  nowMs: number;
  /** 피격 시각(없으면 null) */
  lastHitMs: number | null;
  /** 재생 중인 공격 자세 */
  attack: { stance: string; startedMs: number; durationMs: number } | null;
}

/** 지금 그릴 자세. 공격 중이면 공격 자세(죽음·사다리·로프 중에는 무시), 아니면 action 자세다. */
export function resolveStance(input: StanceInput): string {
  const base = actionStance(input.action, input.weapon, input.lastHitMs !== null && input.nowMs - input.lastHitMs < ALERT_MS);
  const attack = input.attack;
  if (attack && input.nowMs - attack.startedMs < attack.durationMs && !["dead", "ladder", "rope", "prone"].includes(base)) return attack.stance;
  return base;
}
