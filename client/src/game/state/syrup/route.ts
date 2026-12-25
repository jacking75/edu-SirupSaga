import type { MapContent } from "../../../content";
import type { SyrupView } from "../../../generated/protocol/SyrupView";

export const SYRUP_MAP_ID = 100010000;
export const SYRUP_TOWN_ID = 100000000;
export const CART_WAITING = 0;
export const CART_CROSSING = 1;
export const CART_ARRIVED = 2;

type Foothold = MapContent["footholds"][number];
type Slot = NonNullable<SyrupView["slots"]>[number];
type Position = { x: number; y: number };

export function syrupSlot(view: SyrupView, id: number): NonNullable<Slot> | undefined {
  return view.slots?.find(slot => slot?.id === id) ?? undefined;
}

/** 가장 가까운 홈의 둑에서만 상호작용한다. 판정 범위는 서버 계약과 같다. */
export function nearbySyrupSlot(view: SyrupView, position: Position): NonNullable<Slot> | undefined {
  return view.slots?.find(slot => slot && Math.abs(position.y - slot.y) <= 30 &&
    Math.min(Math.abs(position.x - slot.x1), Math.abs(position.x - slot.x2)) <= 48) ?? undefined;
}

export function syrupFootholds(footholds: Foothold[], view: SyrupView): Foothold[] {
  const slot = syrupSlot(view, view.activeSlotId);
  if (!slot) return footholds;
  const connected = footholds.map(foothold => {
    if (foothold.id === slot.leftBankId) return { ...foothold, next: slot.footholdId };
    if (foothold.id === slot.rightBankId) return { ...foothold, previous: slot.footholdId };
    return foothold;
  });
  connected.push({
    id: slot.footholdId, x1: slot.x1, y1: slot.y, x2: slot.x2, y2: slot.y,
    previous: slot.leftBankId, next: slot.rightBankId, oneWay: true
  });
  return connected;
}
