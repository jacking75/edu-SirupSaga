// 이벤트 rule pack 조회(CL21 1번). 기존 개발 도구 `features/event/types.ts`가 하드코딩한 입장 NPC·맵·배 노선을
// rule pack(`/api/content/rules/events`)으로 찾는다. rule pack에 없는 서버 상수(단계 NPC·외부 NPC 메뉴·발록)는
// eventConstants.json에 두고, 두 값이 서버와 같은지 빌드 단계(client/scripts/verify-event-ids.mjs)가 확인한다.
import constants from "./eventConstants.json";

/** 서버 SirupSaga.Content.PartyEventKind */
export enum PartyEventKind { Alley = 0, ToyCastle = 1, AbandonedMine = 2, ShadowLordEasy = 3 }
/** 서버 FieldEventAction */
export enum FieldEventAction { Enter, Stage, PersonalReward, Leave, Reactor, WorldNpc, BuyBoatTicket, BoardBoat, BoxPortal }
/** 서버 WorldNpcAction */
export enum WorldNpcAction { JumpEnter, EyeExchange, JumpReward, PapRequest, LudiBonusExit, LudiPrize, NellaTown }
/** GameEventContracts.EventPersonalRewardKind(공개 Answer 계약) */
export enum PersonalRewardKind { CouponPass, AlleyPrize, MineKeys, MineDocuments }

export const EMPTY_EVENT_ID = "00000000-0000-0000-0000-000000000000";

export interface EventRuleDefinition {
  kind: "Alley" | "ToyCastle" | "AbandonedMine"; entryNpcId: number; entryMapId: number; exitMapId: number;
  minimumMembers: number; minimumLevel: number; maximumLevel: number; durationMilliseconds: number; cleanupItems: number[];
  maps: number[]; primaryMaps: number[]; bonusMapId?: number; bonusExitMapId?: number;
}
export interface BoatRoute {
  id: string; stationMapId: number; departureMapId: number; flightMapId: number; cabinMapId: number; arrivalMapId: number;
  ticketId: number; boardingNpcId: number; ticketNpcId: number; ticketMapId: number; ticketPrice: number;
}
export interface EventRulePack { events: EventRuleDefinition[]; boat: { cycleMilliseconds: number; boardingBeforeDepartureMilliseconds: number; routes: BoatRoute[] } }

const KIND_NAMES: Record<PartyEventKind, string> = {
  [PartyEventKind.Alley]: "뒷골목 파티 퀘스트", [PartyEventKind.ToyCastle]: "장난감 성 파티 퀘스트",
  [PartyEventKind.AbandonedMine]: "폐광 시련", [PartyEventKind.ShadowLordEasy]: "그림자 마왕 원정"
};
/** 노선 이름. 지명은 자체 결정(CL32, tools/content/display-names.mjs와 같은 이름)이다. */
const ROUTE_NAMES: Record<string, string> = { DeepForestCloudGarden: "깊은 숲 마을 → 구름 정원", CloudGardenDeepForest: "구름 정원 → 깊은 숲 마을", CloudGardenToyCastle: "구름 정원 → 장난감 성", ToyCastleCloudGarden: "장난감 성 → 구름 정원" };

export const eventKindName = (kind: number): string => KIND_NAMES[kind as PartyEventKind] ?? "이벤트";
export const routeName = (routeId: string): string => ROUTE_NAMES[routeId] ?? routeId;
export const worldNpcConstants = constants.worldNpc as Record<keyof typeof WorldNpcAction, { npcId: number; mapId: number }>;
export const LUDI_BONUS_MAP = constants.ludibriumBonusMapId;
export const LUDI_BOX = constants.ludibriumBox;
export const PERSONAL_REWARD_MAPS = constants.personalRewardMaps;

export class EventRules {
  private readonly byKind = new Map<PartyEventKind, EventRuleDefinition>();
  private readonly entryKinds = new Map<number, PartyEventKind>();

  constructor(readonly pack: EventRulePack | undefined) {
    for (const event of pack?.events ?? []) {
      const kind = PartyEventKind[event.kind];
      if (kind === undefined) continue;
      this.byKind.set(kind, event);
      this.entryKinds.set(event.entryNpcId, kind);
    }
    this.entryKinds.set(constants.balrog.entryNpcId, PartyEventKind.ShadowLordEasy);
  }

  get loaded(): boolean { return Boolean(this.pack); }
  definition(kind: number): EventRuleDefinition | undefined { return this.byKind.get(kind); }

  /** 이 NPC가 여는 이벤트 입장 종류 */
  entryKind(npcId: number): PartyEventKind | undefined { return this.entryKinds.get(npcId); }

  /** 이벤트 창으로 여는 NPC(서버 FrameEvent.EventNpc와 같은 집합 + 외부 NPC 메뉴) */
  isEventNpc(npcId: number): boolean {
    const [low, high] = constants.ludibriumNpcRange;
    return this.entryKinds.has(npcId) || npcId === constants.stageNpcs.Alley || npcId === constants.stageNpcs.AbandonedMine
      || constants.otherEventNpcs.includes(npcId) || npcId >= low && npcId <= high
      || Object.values(constants.worldNpc).some(value => value.npcId === npcId);
  }

  /** 현재 단계의 확인 NPC(서버 StageNpc) */
  stageNpc(kind: number, mapId: number): number {
    const npc = constants.stageNpcs;
    return kind === PartyEventKind.Alley ? npc.Alley : kind === PartyEventKind.AbandonedMine ? npc.AbandonedMine
      : kind === PartyEventKind.ToyCastle ? npc.ToyCastleFirst + Math.trunc((mapId - npc.ToyCastleMapBase) / 100) : 0;
  }

  /** 개인 보상 맵(쿠폰 교환·최종 보상·폐광 교환). 커닝은 첫 단계·마지막 단계, 폐광은 첫 맵이다. */
  stageMaps(kind: number): number[] { return this.byKind.get(kind)?.maps ?? []; }

  routes(): BoatRoute[] { return this.pack?.boat.routes ?? []; }
  /** 이 맵이 대기(승강장·출발 대기) 맵인 노선 */
  routeWaitingAt(mapId: number): BoatRoute | undefined { return this.routes().find(route => route.stationMapId === mapId || route.departureMapId === mapId); }
  /** 이 맵이 항해(갑판·선실) 맵인 노선 */
  routeSailingAt(mapId: number): BoatRoute | undefined { return this.routes().find(route => route.flightMapId === mapId || route.cabinMapId === mapId && route.cabinMapId > 0); }
}
