// 기능 간 자산 작업 충돌 판정이다. 기존 entry.ts의 updateConflicts·available 람다의 규칙을 그대로 옮겼다.
// 각 기능은 자신이 잡고 있는 잠금(busy)을 내보내고, 명령 전에 아래 표로 다른 기능의 잠금을 확인한다.

/**
 * pickup: 드롭 획득 확정 대기, inventory: 인벤토리 loading·대기·정지(ownBusy),
 * 나머지: 해당 기능의 미해결 작업(ownPending)이다.
 */
export type AssetLock = "pickup" | "inventory" | "npc" | "ability" | "event" | "door" | "cashPet" | "worldAdmin" | "chair";

/** 이 잠금 중 하나라도 있으면 해당 기능의 새 작업을 막는다(setConflict). */
const conflictTable: Record<"inventory" | "npc" | "ability" | "event", readonly AssetLock[]> = {
  inventory: ["pickup", "npc", "ability", "event", "door", "cashPet", "worldAdmin", "chair"],
  npc: ["pickup", "inventory", "ability", "event", "door", "cashPet", "worldAdmin", "chair"],
  ability: ["pickup", "inventory", "npc", "event", "door", "cashPet", "worldAdmin", "chair"],
  event: ["pickup", "inventory", "npc", "ability", "door", "cashPet", "worldAdmin", "chair"]
};

/** 이 잠금 중 하나라도 있으면 해당 기능을 사용할 수 없다(available 람다). 의자 잠금은 문·펫에 영향이 없다. */
const availabilityTable: Record<"door" | "cashPet" | "chair", readonly AssetLock[]> = {
  door: ["pickup", "inventory", "npc", "ability", "event", "cashPet", "worldAdmin"],
  cashPet: ["pickup", "inventory", "npc", "ability", "event", "door", "worldAdmin"],
  chair: ["pickup", "inventory", "npc", "ability", "event", "door", "cashPet", "worldAdmin"]
};

export function conflicted(kind: keyof typeof conflictTable, locks: ReadonlySet<AssetLock>): boolean {
  return conflictTable[kind].some(lock => locks.has(lock));
}

export function blocked(kind: keyof typeof availabilityTable, locks: ReadonlySet<AssetLock>): boolean {
  return availabilityTable[kind].some(lock => locks.has(lock));
}

/** 채널·서버 이동은 인벤토리 충돌을 포함한 모든 자산 작업이 끝나야 시작한다. */
export function transferBlocked(locks: ReadonlySet<AssetLock>, inventoryBusy: boolean): boolean {
  return inventoryBusy || (["npc", "ability", "event", "door", "cashPet", "worldAdmin", "chair", "pickup"] as const).some(lock => locks.has(lock));
}

/**
 * 포탈 버튼 비활성 조건이다. 기존 코드는 호출 위치(충돌 갱신·이동 렌더·인벤토리 변경)마다
 * 관리자·의자 잠금 포함 여부가 달랐다. 그 차이를 `include`로 그대로 둔다.
 */
export function portalBlocked(locks: ReadonlySet<AssetLock>, inventoryBusy: boolean, include: { worldAdmin: boolean; chair: boolean }): boolean {
  return inventoryBusy || locks.has("event") || include.worldAdmin && locks.has("worldAdmin") || include.chair && locks.has("chair");
}
