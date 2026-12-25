// 모든 게임 C2S를 이 파일의 함수로만 만든다. UI는 PacketId를 직접 다루지 않는다.
import { PacketId } from "../../generated/protocol/PacketContract";
import { SyrupEpisodeUse } from "../../generated/protocol/SyrupEpisodeUse";
import { SyrupUse } from "../../generated/protocol/SyrupUse";
import { MoveInput } from "../../generated/protocol/MoveInput";
import { PortalUse } from "../../generated/protocol/PortalUse";
import { AttackUse } from "../../generated/protocol/AttackUse";
import { DropPickup } from "../../generated/protocol/DropPickup";
import { PickupQuery } from "../../generated/protocol/PickupQuery";
import { ReviveUse } from "../../generated/protocol/ReviveUse";
import { InventoryIntent } from "../../generated/protocol/InventoryIntent";
import { InventoryUse } from "../../generated/protocol/InventoryUse";
import { InventoryQuery } from "../../generated/protocol/InventoryQuery";
import { InventoryRequest } from "../../generated/protocol/InventoryRequest";
import { NpcOpen } from "../../generated/protocol/NpcOpen";
import { NpcOpenIntent } from "../../generated/protocol/NpcOpenIntent";
import { NpcUse } from "../../generated/protocol/NpcUse";
import { NpcInputIntent } from "../../generated/protocol/NpcInputIntent";
import { NpcQuery } from "../../generated/protocol/NpcQuery";
import { NpcRequest } from "../../generated/protocol/NpcRequest";
import { AbilityUse } from "../../generated/protocol/AbilityUse";
import { AbilityQuery } from "../../generated/protocol/AbilityQuery";
import { AbilityRequest } from "../../generated/protocol/AbilityRequest";
import { AbilityInputIntent } from "../../generated/protocol/AbilityInputIntent";
import { AbilityTargetView } from "../../generated/protocol/AbilityTargetView";
import { SocialUse } from "../../generated/protocol/SocialUse";
import { SocialRequest } from "../../generated/protocol/SocialRequest";
import { SocialAck } from "../../generated/protocol/SocialAck";
import type { SocialIntent } from "../../generated/protocol/SocialIntent";
import { EconomyUse } from "../../generated/protocol/EconomyUse";
import { EconomyRequest } from "../../generated/protocol/EconomyRequest";
import type { EconomyInputIntent } from "../../generated/protocol/EconomyInputIntent";
import { EventUse } from "../../generated/protocol/EventUse";
import { EventRequest } from "../../generated/protocol/EventRequest";
import type { EventIntent } from "../../generated/protocol/EventIntent";
import { DoorUse } from "../../generated/protocol/DoorUse";
import { CashPetUse } from "../../generated/protocol/CashPetUse";
import { ChairUse } from "../../generated/protocol/ChairUse";
import { RoomUse } from "../../generated/protocol/RoomUse";
import type { RoomIntent } from "../../generated/protocol/RoomIntent";
import { CommunityUse } from "../../generated/protocol/CommunityUse";
import type { CommunityIntent } from "../../generated/protocol/CommunityIntent";
import { WorldAdminUse } from "../../generated/protocol/WorldAdminUse";
import type { WorldAdminIntent } from "../../generated/protocol/WorldAdminIntent";
import { TransferUse } from "../../generated/protocol/TransferUse";
import { BaselineRequest } from "../../generated/protocol/BaselineRequest";
import { EmotionUse } from "../../generated/protocol/EmotionUse";
import { CharacterInfoQuery } from "../../generated/protocol/CharacterInfoQuery";

/** 맵·세션 바인딩이다. 서버는 이 값으로 과거 맵·세션·owner의 명령을 거절한다. */
export interface CommandBinding { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }
type Fields<T> = { [K in keyof T]: T[K] };
type Plain<T> = Partial<Fields<T>>;

export type Sender = (packetId: PacketId, body: Uint8Array) => void;

/**
 * C2S 생성 함수 모음이다. `canSend`가 거짓이면 아무것도 보내지 않는다.
 * 정식 클라이언트는 `bind()`로 현재 바인딩을 채우고, 개발 도구는 controller가 만든 바인딩을 그대로 넘긴다.
 */
export class GameCommands {
  constructor(private readonly send: Sender, private readonly canSend: () => boolean, private readonly binding: () => CommandBinding | undefined = () => undefined) {}

  /** 현재 맵·세션 바인딩을 채운다. 바인딩이 없으면 undefined다. */
  bind<T extends object>(value: T): (T & CommandBinding) | undefined {
    const key = this.binding();
    return key ? { ...value, ...key } : undefined;
  }

  private emit<T extends object>(id: PacketId, type: { new(): T; serialize(value: T | null): Uint8Array }, value: NoInfer<object>): void {
    if (!this.canSend()) return;
    this.send(id, type.serialize(Object.assign(new type(), value)));
  }

  moveInput(value: Plain<MoveInput>): void { this.emit(PacketId.MoveInput, MoveInput, value); }
  syrupEpisodeUse(value: Plain<SyrupEpisodeUse>): void { this.emit(PacketId.SyrupEpisodeUse, SyrupEpisodeUse, value); }
  syrupUse(value: Plain<SyrupUse>): void { this.emit(PacketId.SyrupUse, SyrupUse, value); }
  portalUse(value: Plain<PortalUse>): void { this.emit(PacketId.PortalUse, PortalUse, value); }
  attackUse(value: Plain<AttackUse>): void { this.emit(PacketId.AttackUse, AttackUse, value); }
  dropPickup(value: Plain<DropPickup>): void { this.emit(PacketId.DropPickup, DropPickup, value); }
  pickupQuery(value: Plain<PickupQuery>): void { this.emit(PacketId.PickupQuery, PickupQuery, value); }
  reviveUse(value: Plain<ReviveUse>): void { this.emit(PacketId.ReviveUse, ReviveUse, value); }
  baselineRequest(baselineId: bigint): void { this.emit(PacketId.BaselineRequest, BaselineRequest, { baselineId }); }
  /** F1~F7 표정(S8). 서버가 초당 횟수를 제한한다. */
  emotionUse(value: CommandBinding & { emotion: number }): void { this.emit(PacketId.EmotionUse, EmotionUse, value); }
  /** 다른 캐릭터 정보 조회(S9). */
  characterInfoQuery(value: Plain<CharacterInfoQuery>): void { this.emit(PacketId.CharacterInfoQuery, CharacterInfoQuery, value); }

  inventoryUse(value: CommandBinding & { intent: Plain<InventoryIntent> }): void {
    this.emit(PacketId.InventoryUse, InventoryUse, { ...value, intent: Object.assign(new InventoryIntent(), value.intent) });
  }
  inventoryQuery(value: CommandBinding & { intent: Plain<InventoryIntent> }): void {
    this.emit(PacketId.InventoryQuery, InventoryQuery, { ...value, intent: Object.assign(new InventoryIntent(), value.intent) });
  }
  inventoryRequest(value: CommandBinding & { revision: bigint }): void { this.emit(PacketId.InventoryRequest, InventoryRequest, value); }

  npcOpen(value: CommandBinding & { intent: Plain<NpcOpenIntent> }): void {
    this.emit(PacketId.NpcOpen, NpcOpen, { ...value, intent: Object.assign(new NpcOpenIntent(), value.intent) });
  }
  npcUse(value: CommandBinding & { intent: Plain<NpcInputIntent> }): void {
    this.emit(PacketId.NpcUse, NpcUse, { ...value, intent: Object.assign(new NpcInputIntent(), value.intent) });
  }
  npcQuery(value: CommandBinding & { openIntent?: Plain<NpcOpenIntent>; intent?: Plain<NpcInputIntent> }): void {
    this.emit(PacketId.NpcQuery, NpcQuery, { ...value, openIntent: value.openIntent ? Object.assign(new NpcOpenIntent(), value.openIntent) : null, intent: value.intent ? Object.assign(new NpcInputIntent(), value.intent) : null });
  }
  npcRequest(value: CommandBinding & { conversationId: string }): void { this.emit(PacketId.NpcRequest, NpcRequest, value); }

  abilityUse(value: CommandBinding & { intent: AbilityIntentInput }): void { this.emit(PacketId.AbilityUse, AbilityUse, { ...value, intent: abilityIntent(value.intent) }); }
  abilityQuery(value: CommandBinding & { intent: AbilityIntentInput }): void { this.emit(PacketId.AbilityQuery, AbilityQuery, { ...value, intent: abilityIntent(value.intent) }); }
  abilityRequest(value: CommandBinding): void { this.emit(PacketId.AbilityRequest, AbilityRequest, value); }

  socialUse(binding: CommandBinding, intent: SocialIntent): void { this.emit(PacketId.SocialUse, SocialUse, { ...binding, intent }); }
  socialRequest(binding: CommandBinding): void { this.emit(PacketId.SocialRequest, SocialRequest, binding); }
  socialAck(binding: CommandBinding, eventId: string): void { this.emit(PacketId.SocialAck, SocialAck, { ...binding, eventId }); }
  economyUse(binding: CommandBinding, intent: EconomyInputIntent): void { this.emit(PacketId.EconomyUse, EconomyUse, { ...binding, intent }); }
  economyRequest(binding: CommandBinding): void { this.emit(PacketId.EconomyRequest, EconomyRequest, binding); }
  eventUse(binding: CommandBinding, intent: EventIntent): void { this.emit(PacketId.EventUse, EventUse, { ...binding, intent }); }
  eventRequest(binding: CommandBinding, pendingOperationId: string): void { this.emit(PacketId.EventRequest, EventRequest, { ...binding, pendingOperationId }); }
  doorUse(value: Plain<DoorUse>): void { this.emit(PacketId.DoorUse, DoorUse, value); }
  cashPetUse(value: Plain<CashPetUse>): void { this.emit(PacketId.CashPetUse, CashPetUse, value); }
  chairUse(value: Plain<ChairUse>): void { this.emit(PacketId.ChairUse, ChairUse, value); }
  roomUse(binding: CommandBinding, intent: RoomIntent, readOnly: boolean, requestFull: boolean): void { this.emit(PacketId.RoomUse, RoomUse, { ...binding, intent, readOnly, requestFull }); }
  communityUse(binding: CommandBinding, intent: CommunityIntent, readOnly: boolean, requestFull: boolean): void { this.emit(PacketId.CommunityUse, CommunityUse, { ...binding, intent, readOnly, requestFull }); }
  worldAdminUse(binding: CommandBinding, intent: WorldAdminIntent, readOnly: boolean, requestFull: boolean): void { this.emit(PacketId.WorldAdminUse, WorldAdminUse, { ...binding, intent, readOnly, requestFull }); }
  /** 채널 이동은 같은 소켓에서 보낸다. 전송 가능 여부는 호출자가 인계 규칙으로 따로 판단한다. */
  transferUse(value: TransferUse): void { if (this.canSend()) this.send(PacketId.TransferUse, TransferUse.serialize(value)); }
}

export interface AbilityIntentInput extends Plain<Omit<AbilityInputIntent, "targets">> { targets: readonly Plain<AbilityTargetView>[] }
const abilityIntent = (intent: AbilityIntentInput) => Object.assign(new AbilityInputIntent(), intent, { targets: intent.targets.map(target => Object.assign(new AbilityTargetView(), target)) });
