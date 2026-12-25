import type { MapKey } from "../world/projection";

export const emptyEventId = "00000000-0000-0000-0000-000000000000";
export enum PartyEventKind { Alley, ToyCastle, AbandonedMine, ShadowLordEasy }
export enum FieldEventAction { Enter, Stage, PersonalReward, Leave, Reactor, WorldNpc, BuyBoatTicket, BoardBoat, BoxPortal }
export enum WorldNpcAction { JumpEnter, EyeExchange, JumpReward, PapRequest, LudiBonusExit, LudiPrize, NellaTown }
// GameEventContracts.EventPersonalRewardKind의 공개 Answer 계약이다.
export enum PersonalRewardKind { CouponPass, AlleyPrize, MineKeys, MineDocuments }
export interface EventBinding { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }
export interface EventParticipant { characterId: string; name: string; mapId: number; present: boolean }
export interface EventReactor { slot: number; actorGeneration: number; templateId: number; state: number; revision: bigint; retired: boolean; x: number; y: number; requiredItemId: number; requiredQuantity: number; interactionRange: number }
export interface EventBoat { routeId: string; state: string; cycleId: bigint; nextDeparture: bigint; boardingAllowed: boolean; invasion: boolean; ticketId: number; ticketPrice: bigint; boardingNpcSlot: number; boardingNpcGeneration: number; ticketNpcSlot: number; ticketNpcGeneration: number }
export interface FieldEventState extends MapKey {
  sessionGeneration: bigint; eventId: string; instanceGeneration: bigint; stageRevision: bigint;
  lastOperationId: string; kind: PartyEventKind; status: string; deadline: bigint; timerToken: bigint;
  leaderCharacterId: string; clearedMaps: number[]; question: string; questionCompleted: boolean;
  participants: EventParticipant[]; reactors: EventReactor[]; boats: EventBoat[];
}
export interface EventNpc { value: string; name: string; templateId: number; entryKind?: PartyEventKind }
export const eventEntryKind = (npcId: number): PartyEventKind | undefined =>
  npcId === 9020000 ? PartyEventKind.Alley : npcId === 2040034 ? PartyEventKind.ToyCastle : npcId === 2030008 ? PartyEventKind.AbandonedMine : npcId === 1061014 ? PartyEventKind.ShadowLordEasy : undefined;
export const isEventNpc = (npcId: number): boolean => [9020000, 9020001, 9020002, 1061014, 2030008, 2032002, 2032003, 2041024, 9103003].includes(npcId) || npcId >= 2040034 && npcId <= 2040045;
export const eventStageNpc = (kind: PartyEventKind, mapId: number): number => kind === PartyEventKind.ShadowLordEasy ? 0 : kind === PartyEventKind.Alley ? 9020001 : kind === PartyEventKind.AbandonedMine ? 2032002 : 2040035 + Math.trunc((mapId - 922010000) / 100);
export const eventActive = (state: FieldEventState | undefined): boolean => Boolean(state && state.eventId !== emptyEventId && !["Closed", "Finished", "TimedOut", "CrashedClosed", "Exited", "Left"].includes(state.status));
