import { PacketId } from "../../generated/protocol/PacketContract";
import type { ContentPreview } from "../../content";
import { decodeSafe } from "../../protocolSafety";
import { WorldView } from "../world/view";
import { WorldMovement } from "../world/movement";
import { WorldCombat } from "../world/combat";
import { InventoryController } from "../inventory/controller";
import { NpcController } from "../npc/controller";
import { AbilityController } from "../ability/controller";
import { DoorController } from "../ability/door";
import { DoorFull } from "../../generated/protocol/DoorFull";
import { DoorResult } from "../../generated/protocol/DoorResult";
import { CashPetController } from "../cashpet/controller";
import { ChairController } from "../chair/controller";
import { ChairFull } from "../../generated/protocol/ChairFull";
import { ChairResult } from "../../generated/protocol/ChairResult";
import { CashPetFull } from "../../generated/protocol/CashPetFull";
import { CashPetResult } from "../../generated/protocol/CashPetResult";
import { SocialController } from "../social/controller";
import { SocialFull } from "../../generated/protocol/SocialFull";
import { SocialResult } from "../../generated/protocol/SocialResult";
import { SocialChat } from "../../generated/protocol/SocialChat";
import { RoomController } from "../rooms/controller";
import { CommunityController } from "../community/controller";
import { WorldAdminController } from "../community/admin-controller";
import { RoomFull } from "../../generated/protocol/RoomFull";
import { RoomResult } from "../../generated/protocol/RoomResult";
import { CommunityFull } from "../../generated/protocol/CommunityFull";
import { CommunityResult } from "../../generated/protocol/CommunityResult";
import { WorldAdminFull } from "../../generated/protocol/WorldAdminFull";
import { WorldAdminResult } from "../../generated/protocol/WorldAdminResult";
import { EconomyController } from "../economy/controller";
import { EconomyFull } from "../../generated/protocol/EconomyFull";
import { EconomyResult } from "../../generated/protocol/EconomyResult";
import { TransferController } from "../transfer/controller";
import { TransferUse } from "../../generated/protocol/TransferUse";
import { EventController } from "../event/controller";
import { EventFull } from "../../generated/protocol/EventFull";
import { EventResult } from "../../generated/protocol/EventResult";
import { ApiClient } from "../../game/net/ApiClient";
import { ApiError } from "../../game/net/errors";
import { GameCommands } from "../../game/net/commands";
import { SessionMachine, type PauseReason, type SessionListener } from "../../game/net/SessionMachine";
import type { Decoder } from "../../game/net/PacketRouter";
import * as decode from "../../game/net/decoders";
import { ContentStore } from "../../game/state/ContentStore";
import { GameEventBus } from "../../game/state/GameEventBus";
import { PresentationEvents } from "../../game/state/eventsFromPackets";
import { Scheduler } from "../../game/state/Scheduler";
import { SessionStore } from "../../game/state/stores/SessionStore";
import { WorldStore } from "../../game/state/stores/WorldStore";
import { blocked, conflicted, portalBlocked, transferBlocked, type AssetLock } from "../../game/state/conflicts";

// 개발 도구의 계정·채널·입장 화면과 기능 패널 조립이다.
// 네트워크·세션은 game/net, 상태 처리는 game/state store에 있고, 이 파일은 DOM과 연결만 맡는다.
export function installEntry(content: () => ContentPreview | undefined): void {
  const contentHash = () => content()?.contentHash;
  const panel = document.createElement("section");
  panel.className = "panel catalog";
  panel.innerHTML = `<h2>계정 · 필수 채널 선택 · 월드 입장</h2>
    <form id="account-form" class="entry-grid">
      <label>계정명 <input id="account-name" required minlength="3" maxlength="24" autocomplete="username" /></label>
      <label>비밀번호 <input id="account-password" required type="password" minlength="8" maxlength="128" autocomplete="current-password" /></label>
      <label>PIN <input id="account-pin" type="password" inputmode="numeric" minlength="4" maxlength="6" autocomplete="off" /></label>
      <label><input id="account-eula" type="checkbox" /> 이용약관에 동의한다.</label>
      <button id="register-account" type="button">계정 등록</button><button type="submit">로그인</button><button id="logout-account" type="button" disabled>로그아웃</button>
    </form>
    <div id="world-controls" hidden>
      <div class="toolbar"><label>월드 <select id="world-select"><option value="">월드를 선택한다.</option></select></label>
        <label>캐릭터 <select id="character-select"><option value="">캐릭터를 선택한다.</option></select></label>
        <button id="refresh-characters">캐릭터 새로고침</button><button id="delete-character" disabled>선택 캐릭터 삭제</button></div>
      <form id="character-form" class="entry-grid">
        <label>캐릭터 이름 <input id="character-name" minlength="3" maxlength="24" required /></label>
        <label>성별 <select id="appearance-gender" aria-label="캐릭터 성별"></select></label>
        <label>피부 <select id="appearance-skin" aria-label="캐릭터 피부"></select></label>
        <label>얼굴 <select id="appearance-face" aria-label="캐릭터 얼굴"></select></label>
        <label>머리 <select id="appearance-hair" aria-label="캐릭터 머리"></select></label>
        <button id="create-character" type="submit" disabled>캐릭터 생성</button>
      </form>
      <h2 class="channel-heading">입장 채널을 명시적으로 선택한다.</h2>
      <div id="channels" class="channel-list" role="radiogroup" aria-label="입장 채널"></div>
      <div class="toolbar"><button id="refresh-channels" disabled>채널 새로고침</button><button id="enter-world" disabled>선택 채널 입장</button><button id="leave-world" disabled>퇴장 · 저장</button><button id="resume-transfer" disabled>선택 채널의 이동 복구</button></div>
      <p id="entry-hud" class="muted">선택 채널 없음이다.</p>
    </div>
    <p id="entry-status" role="status" class="muted">등록 또는 로그인 후 월드와 캐릭터를 선택한다. 채널 선택 전 입장할 수 없다.</p>`;
  document.querySelector("main")!.prepend(panel);
  const worldHost = document.createElement("section");
  panel.after(worldHost);
  const worldView = new WorldView(worldHost, content);
  const portalButton = worldHost.querySelector<HTMLButtonElement>("#use-portal")!;
  const portalLabel = document.createElement("label");
  portalLabel.textContent = "가까운 포탈 ";
  const portalSelect = document.createElement("select");
  portalSelect.id = "portal-select";
  portalSelect.setAttribute("aria-label", "이용할 가까운 포탈");
  portalLabel.append(portalSelect); portalButton.before(portalLabel);
  let portalChoicesKey = "";
  const selectedPortal = () => {
    const choices = movement.nearbyPortals;
    return choices.find(portal => portal.id === portalSelect.value) ?? choices[0];
  };
  const updatePortalChoices = () => {
    const choices = movement.nearbyPortals;
    const key = `${movement.binding?.mapId}:${choices.map(portal => portal.id).join("|")}`;
    if (key !== portalChoicesKey) {
      const selected = portalSelect.value;
      portalSelect.replaceChildren(...choices.map(portal => {
        const mapId = movement.binding?.mapId ?? 0;
        if (portal.kind === "event-box") return new Option(`번호 상자 ${portal.id.split(":")[2]} · ${Number(portal.id.split(":")[1]) + 1}층`, portal.id);
        const destination = portal.kind === "script" && portal.id === "out00" && mapId >= 910000000 && mapId <= 910000022
          ? "이전 맵으로 복귀" : content()?.maps.find(map => map.mapId === portal.targetMapId)?.name ?? "목적 맵";
        return new Option(`${portal.id} · ${destination}`, portal.id);
      }));
      if (!choices.length) portalSelect.add(new Option("가까운 포탈 없음이다.", ""));
      else if (choices.some(portal => portal.id === selected)) portalSelect.value = selected;
      portalChoicesKey = key;
    }
    portalSelect.disabled = portalButton.disabled || !choices.length;
  };
  const element = <T extends HTMLElement>(id: string) => panel.querySelector<T>(`#${id}`)!;
  const status = element<HTMLParagraphElement>("entry-status");
  const worldSelect = element<HTMLSelectElement>("world-select");
  const characterSelect = element<HTMLSelectElement>("character-select");
  const enter = element<HTMLButtonElement>("enter-world");
  const leave = element<HTMLButtonElement>("leave-world");

  const api = new ApiClient();
  const session = new SessionStore(api);
  const contentStore = new ContentStore();
  const bus = new GameEventBus();
  const scheduler = new Scheduler();
  let resumeRequested = false;
  let portalIntent: string | undefined;
  let portalTimer: ReturnType<typeof setTimeout> | undefined;
  let portalRecovery: { baselineId: bigint; acknowledged: boolean } | undefined;
  let transfer: TransferController | undefined;
  let transferBusy = false;
  let distributedAvailable = false;
  let inventory: InventoryController | undefined;
  let npc: NpcController | undefined;
  let ability: AbilityController | undefined;
  let door: DoorController | undefined;
  let cashPet: CashPetController | undefined;
  let chair: ChairController | undefined;
  let fieldEvent: EventController | undefined;
  let worldAdmin: WorldAdminController | undefined;
  let pickupBusy = false;
  let npcPresentationId: string | undefined;
  let abilityPresentationId: string | undefined;

  const machine = new SessionMachine({ connect: () => new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`), contentHash }, {
    authenticated: (identity, result) => {
      distributedAvailable = result.code === "active_distributed";
      transfer!.session(identity.sessionGeneration, distributedAvailable);
      world.session({ worldId: identity.worldId, channelId: identity.channelId, ownerEpoch: identity.ownerEpoch, contentHash: contentHash()! });
      worldSelect.disabled = true; characterSelect.disabled = true; panel.querySelectorAll<HTMLInputElement>('input[name="channel"]').forEach(radio => radio.disabled = true);
      void perform(() => channels(false));
      message(`입장했다. 월드 ${identity.worldId} · 채널 ${identity.channelId}다.`);
    },
    left: () => { session.forgetTransfer(); message("퇴장 저장을 확정했다. 다시 입장할 채널을 선택한다."); },
    closed: wasInWorld => {
      transfer!.clear(); transferBusy = false; distributedAvailable = false;
      worldHost.querySelectorAll<HTMLElement>(".social-panel,.economy-panel,.event-panel,.room-panel,.community-panel,.world-admin-panel,.chair-panel").forEach(v => v.inert = false);
      world.clear();
      session.setEntering(false); session.setInWorld(false); leave.disabled = true; worldSelect.disabled = false; characterSelect.disabled = false;
      void (async () => {
        try {
          await channels();
          if (wasInWorld) message("연결이 끊겼다. 서버 복구 상태와 채널 목록을 확인하고 명시적으로 다시 선택한다.");
        } catch (error) {
          message(`연결이 끊겼다. ${error instanceof Error ? error.message : String(error)}다. 로그인 상태를 확인하고 다시 선택한다.`);
        }
      })();
    },
    failure: error => message(explainError(error)),
    socketError: () => message("Gateway 연결을 완료하지 못했다. 채널 목록을 갱신하고 다시 선택한다."),
    entryTimeout: () => message("입장 응답이 5초 안에 도착하지 않았다. 채널 예약 만료와 상태를 확인한 뒤 다시 선택한다."),
    gap: () => world.sequenceGap(),
    state: state => scheduler.sync(state)
  });
  const connectedWorld = () => machine.connectedWorld;
  const canSendWorld = () => !transferBusy && machine.connectedWorld;
  const send = (id: PacketId, body: Uint8Array) => { machine.send(id, body); };
  const commands = new GameCommands(send, canSendWorld);
  const control = new GameCommands(send, connectedWorld);
  const world = new WorldStore(baselineId => { if (connectedWorld()) control.baselineRequest(baselineId); });

  // 세션 수명 알림의 첫 listener다. 입장 확정 표시와 포탈 대기 정리를 store 알림보다 먼저 한다.
  machine.addListener({
    session: () => { session.setInWorld(true); leave.disabled = false; selection(); },
    clear: () => { if (portalTimer) clearTimeout(portalTimer); portalIntent = undefined; portalRecovery = undefined; portalButton.disabled = true; }
  });
  // 일시정지 사유별 참여 기능이다. 기존 화면의 정지·재개 묶음을 그대로 따른다.
  const pausing = (reasons: PauseReason[], target: () => { pause(): void; resume(): void } | undefined): SessionListener =>
    ({ reasons: new Set(reasons), pause: () => target()?.pause(), resume: () => target()?.resume() });

  const locks = (): Set<AssetLock> => {
    const value = new Set<AssetLock>();
    if (pickupBusy) value.add("pickup");
    if (inventory?.ownBusy) value.add("inventory");
    if (npc?.ownPending) value.add("npc");
    if (ability?.ownPending) value.add("ability");
    if (fieldEvent?.ownPending) value.add("event");
    if (door?.ownPending) value.add("door");
    if (cashPet?.ownPending) value.add("cashPet");
    if (worldAdmin?.ownPending) value.add("worldAdmin");
    if (chair?.ownPending) value.add("chair");
    return value;
  };
  const updateConflicts = () => {
    fieldEvent?.groundDrops(combat.groundDrops);
    worldHost.querySelector<HTMLElement>("#event-countdown")?.toggleAttribute("hidden",!(worldAdmin?.timerVisible??true));
    let current = locks();
    inventory?.setConflict(conflicted("inventory", current)); current = locks();
    npc?.setConflict(conflicted("npc", current)); current = locks();
    ability?.setConflict(conflicted("ability", current)); current = locks();
    fieldEvent?.setConflict(conflicted("event", current) || !canSendWorld());
    door?.refresh();
    cashPet?.refresh();
    chair?.refresh();
    portalButton.disabled = !canSendWorld() || Boolean(portalIntent) || portalBlocked(locks(), Boolean(inventory?.busy), { worldAdmin: true, chair: true }) || !movement.nearbyPortal;
    updatePortalChoices();
  };
  const available = (kind: "door" | "cashPet" | "chair") => () => Boolean(canSendWorld() && inventory?.ready && ability?.ready && !blocked(kind, locks()));

  const movement = new WorldMovement(worldView.viewportElement(), content,
    input => commands.moveInput(input),
    pose => { worldView.renderMotion(pose); portalButton.disabled = !canSendWorld() || Boolean(portalIntent) || portalBlocked(locks(), Boolean(inventory?.busy), { worldAdmin: false, chair: false }) || !movement.nearbyPortal; updatePortalChoices(); portalButton.textContent = selectedPortal()?.kind === "event" ? "선택한 단계 포탈 이용" : "선택한 포탈 이용"; },
    () => world.sequenceGap());
  const combat = new WorldCombat(worldHost, contentStore, {
    attack: input => commands.attackUse(input),
    pickup: input => commands.dropPickup(input),
    revive: input => commands.reviveUse(input),
    pickupQuery: input => commands.pickupQuery(input)
  }, {
    recover: () => world.sequenceGap(), world: worldView, alive: alive => movement.setAlive(alive), pauseMovement: () => machine.pause("revive"),
    assetChanged: busy => { pickupBusy = busy; updateConflicts(); },
    recoverInventory: () => inventory?.requestFull(),
    committed: value => { inventory?.combatStats(value, value.stats); finishPortalRecovery(); finishTransferRecovery(); },
    settleRevive: () => { if (!transferBusy) machine.resume("revive"); },
    recoverAbility: () => { const key = movement.binding; if (key && canSendWorld()) commands.abilityRequest({ mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: movement.sessionGeneration }); }
  });
  // 피해 숫자는 정식 클라이언트와 같은 변환(PresentationEvents)을 쓴다. 개발 도구는 빗나감(MISS)을 표시하지 않던 기존 동작을 유지한다.
  const presentation = new PresentationEvents(bus, () => world.get().baseline);
  bus.on("damage", event => { for (const line of event.lines) if (!line.miss) worldView.damage(event.target.slot, event.target.generation, line.value, event.attackKind ?? (event.toLocal ? 2 : 0)); });
  inventory = new InventoryController(worldHost, contentStore, {
    use: input => commands.inventoryUse(input),
    query: input => commands.inventoryQuery(input),
    full: input => commands.inventoryRequest(input)
  }, (snapshot, rules, busy, displayed) => { combat.inventory(displayed, busy); if (displayed) movement.setAlive(displayed.stats.hp > 0); worldView.equipment(displayed?.items.filter(item => item.slot < 0).map(item => ({ slot: item.slot, itemId: item.itemId })), rules, displayed?.stats); npc?.assets(snapshot, rules, inventory?.ready ?? false, inventory?.ownBusy ?? busy); ability?.assets(snapshot, displayed, inventory?.ready ?? false); cashPet?.assets(snapshot); chair?.assets(snapshot); fieldEvent?.assets(snapshot, Boolean(inventory?.ready && ability?.ready)); updateConflicts(); portalButton.disabled = !canSendWorld() || Boolean(portalIntent) || portalBlocked(locks(), busy, { worldAdmin: true, chair: false }) || !movement.nearbyPortal; finishPortalRecovery(); finishTransferRecovery(); });
  npc = new NpcController(worldHost, content, {
    open: input => commands.npcOpen(input),
    use: input => commands.npcUse(input),
    query: input => commands.npcQuery(input),
    request: input => commands.npcRequest(input)
  },
    (snapshot, _, presentationId) => {
      if (presentationId && presentationId !== npcPresentationId) { npcPresentationId = presentationId; combat.npcPresentation(true); inventory?.beginNpcPresentation(presentationId); }
      else if (!presentationId && npcPresentationId) { const completed = npcPresentationId; npcPresentationId = undefined; inventory?.endNpcPresentation(completed); combat.npcPresentation(false); }
      updateConflicts(); if (snapshot) worldView.appearance(snapshot.full.appearance); finishPortalRecovery(); finishTransferRecovery();
    }, actor => fieldEvent?.openNpc(actor) ?? false);
  ability = new AbilityController(worldHost, contentStore, {
    use: input => commands.abilityUse(input),
    query: input => commands.abilityQuery(input),
    full: input => commands.abilityRequest(input)
  },
    (snapshot, displayed, presentationId) => {
      if (presentationId && presentationId !== abilityPresentationId) { abilityPresentationId = presentationId; combat.npcPresentation(true); inventory?.beginNpcPresentation(presentationId); }
      else if (!presentationId && abilityPresentationId) { const completed = abilityPresentationId; abilityPresentationId = undefined; inventory?.endNpcPresentation(completed); combat.npcPresentation(Boolean(npcPresentationId)); }
      if (snapshot) inventory?.abilities(snapshot.skillRevision, snapshot.effectRevision);
      // 자산 설치 콜백이 동기 재진입한 경우 가장 최근 확정 표시를 사용한다.
      const currentDisplay = ability?.displayedSnapshot ?? displayed;
      if (currentDisplay) movement.abilities(currentDisplay.skillRevision, currentDisplay.effectRevision);
      worldView.abilityState(currentDisplay?.buffs ?? []);
      fieldEvent?.setAssetsReady(Boolean(inventory?.ready && ability?.ready)); updateConflicts(); finishPortalRecovery(); finishTransferRecovery();
    }, value => worldView.abilityEffect(value));
  const social = new SocialController(worldHost,
    (binding, intent) => commands.socialUse(binding, intent),
    binding => commands.socialRequest(binding),
    (binding, eventId) => commands.socialAck(binding, eventId),
    (ms, fn) => scheduler.every(ms, fn));
  const rooms = new RoomController(worldHost, (binding, intent, readOnly, requestFull) => commands.roomUse(binding, intent, readOnly, requestFull));
  const community = new CommunityController(worldHost, (binding, intent, readOnly, requestFull) => commands.communityUse(binding, intent, readOnly, requestFull));
  worldAdmin = new WorldAdminController(worldHost, (binding, intent, readOnly, requestFull) => commands.worldAdminUse(binding, intent, readOnly, requestFull),
    updateConflicts, () => session.get().characters.find(character => character.characterId === session.get().ticket?.characterId)?.name ?? "");
  const economy = new EconomyController(worldHost,
    (binding, intent) => commands.economyUse(binding, intent),
    binding => commands.economyRequest(binding));
  fieldEvent = new EventController(worldHost, content,
    (binding, intent) => commands.eventUse(binding, intent),
    (binding, pendingOperationId) => commands.eventRequest(binding, pendingOperationId),
    () => { worldView.events(fieldEvent?.fullState); updateConflicts(); },
    () => contentStore.rules("combat"));
  door = new DoorController(worldHost, input => commands.doorUse(input), available("door"), doors => worldView.doorState(doors), updateConflicts);
  cashPet = new CashPetController(worldHost, input => commands.cashPetUse(input), available("cashPet"), (pets, effects) => worldView.cashPetState(pets, effects), updateConflicts);
  chair = new ChairController(worldHost, input => commands.chairUse(input), available("chair"), updateConflicts);

  // 세션 수명 알림 순서는 기존 화면의 session·clear 호출 순서와 같다.
  const sessionTarget = <T extends { session(generation: bigint, characterId: string): void; clear(): void }>(target: () => T | undefined): SessionListener =>
    ({ session: identity => target()?.session(identity.sessionGeneration, identity.characterId), clear: () => target()?.clear() });
  machine.addListener({ session: identity => movement.session(identity.sessionGeneration), clear: () => movement.clear(), ...pausing(["leave", "portal", "transfer", "revive"], () => movement) });
  machine.addListener({ ...sessionTarget(() => combat), ...pausing(["leave", "portal", "transfer"], () => combat) });
  machine.addListener({ ...sessionTarget(() => inventory), ...pausing(["leave", "portal", "transfer", "revive"], () => inventory) });
  machine.addListener({ ...sessionTarget(() => npc), ...pausing(["leave", "portal", "transfer", "revive"], () => npc) });
  machine.addListener({ ...sessionTarget(() => ability), ...pausing(["leave", "portal", "transfer", "revive"], () => ability) });
  for (const target of [() => door, () => cashPet, () => chair, () => social, () => economy, () => rooms, () => community, () => worldAdmin] as (() => { session(generation: bigint, characterId: string): void; clear(): void } | undefined)[])
    machine.addListener(sessionTarget(target));
  machine.addListener({ ...sessionTarget(() => fieldEvent), ...pausing(["leave", "transfer"], () => fieldEvent) });

  const pauseTransfer = (begin = true) => {
    if (begin) machine.beginTransfer();
    transferBusy = true; machine.pause("transfer"); leave.disabled = true; portalButton.disabled = true;
    worldHost.querySelectorAll<HTMLElement>(".social-panel,.economy-panel,.event-panel,.room-panel,.community-panel,.world-admin-panel,.chair-panel").forEach(v => v.inert = true);
  };
  const resumeTransfer = () => {
    transferBusy = false; machine.resume("transfer"); machine.activate(); leave.disabled = !machine.inWorld;
    worldHost.querySelectorAll<HTMLElement>(".social-panel,.economy-panel,.event-panel,.room-panel,.community-panel,.world-admin-panel,.chair-panel").forEach(v => v.inert = false);
    worldView.completePortal(); updateConflicts(); selection();
  };
  transfer = new TransferController(worldHost,
    () => connectedWorld() && !transferBusy && !portalIntent && !transferBlocked(locks(), Boolean(inventory?.busy)),
    (input: TransferUse) => { if (connectedWorld()) { session.rememberTransfer(input.transferId, input.targetChannelId); control.transferUse(input); } },
    () => pauseTransfer(), result => {
      world.clear();
      machine.rebind({ ...machine.identity!, worldId: result.worldId, channelId: result.channelId, sessionGeneration: result.sessionGeneration, ownerEpoch: result.ownerEpoch });
      pauseTransfer(false); session.selectChannel(result.channelId); selection();
      world.session({ worldId: result.worldId, channelId: result.channelId, ownerEpoch: result.ownerEpoch, contentHash: contentHash()! });
    }, resumeTransfer, () => machine.close(1000, "transfer recovery"));
  function finishTransferRecovery(): void { transfer?.settle(Boolean(inventory?.ready && combat.ready && ability?.ready)); }

  world.subscribe(({ baseline, actors, loading }) => {
    worldView.show(baseline, actors, loading); movement.project(baseline, actors, loading); combat.project(baseline, actors, loading);
    inventory!.project(baseline, loading); npc!.project(baseline, actors, loading); ability!.project(baseline, actors, loading); social.project(baseline, loading); economy.project(baseline, loading); rooms.project(baseline, loading); community.project(baseline, loading); worldAdmin!.project(baseline, loading);
    fieldEvent!.project(baseline, actors, loading);
    door!.project(baseline, loading);
    cashPet!.project(baseline, actors, loading);
    chair!.project(baseline, loading);
    transfer!.project(baseline, loading); finishTransferRecovery();
    if (baseline && !loading) machine.activate();
  });
  inventory.requireAbilities();
  movement.requireAbilities();
  function finishPortalRecovery(): void {
    if (portalRecovery && movement.acknowledgedBaselineId > portalRecovery.baselineId) portalRecovery.acknowledged = true;
    if (!portalRecovery || !portalRecovery.acknowledged || !inventory?.ready || !combat.ready || !ability?.ready || !canSendWorld()) return;
    portalRecovery = undefined; portalIntent = undefined;
    machine.resume("portal"); worldView.completePortal();
    message("현재 맵과 이동 상태를 복구했다. 다시 이동한다.");
  }

  // 월드 단계 packet route다. 계약 검사는 game/net/decoders에 있다.
  const route = <T>(id: PacketId, decoder: Decoder<T>, handle: (packet: T) => void) => machine.router.register({ id, phase: "world", decode: decoder, handle });
  const generated = <T>(id: PacketId, type: { deserialize(data: ArrayBuffer): T | null }): Decoder<T> => body => decodeSafe(id, body, type);
  route(PacketId.TransferResult, decode.decodeTransferResult, result => {
    transfer!.result(result);
    if (result.code === "ServerWarp" || result.accepted && (result.state === "OwnerTransferred" || result.state === "Activated")) session.rememberTransfer(result.transferId, result.channelId);
    else if ((result.state === "Rejected" || result.state === "Cancelled") && session.get().recoveryTransfer?.id === result.transferId) session.forgetTransfer();
    finishTransferRecovery();
  });
  route(PacketId.MapEnter, decode.decodeMapEnter, result => world.enter(result));
  route(PacketId.SnapshotChunk, decode.decodeSnapshotChunk, result => world.snapshot(result));
  route(PacketId.ActorSpawn, decode.decodeActorSpawn, result => world.spawn(result.key, result.actor));
  route(PacketId.ActorDelta, decode.decodeActorDelta, result => world.delta(result));
  route(PacketId.ActorDeltaBatch, decode.decodeActorDeltaBatch, result => world.deltaBatch(result));
  route(PacketId.ActorDespawn, decode.decodeActorDespawn, result => world.despawn(result));
  route(PacketId.MoveAck, decode.decodeMoveAck, result => {
    const accepted = movement.acknowledge(result);
    if (accepted && portalRecovery && result.baselineId > portalRecovery.baselineId) { portalRecovery.acknowledged = true; finishPortalRecovery(); finishTransferRecovery(); }
  });
  route(PacketId.PortalResult, decode.decodePortalResult, result => {
    if (result.intentId !== portalIntent) return;
    if (portalRecovery) return;
    const key = movement.binding;
    if (!key || result.worldId !== key.worldId || result.channelId !== key.channelId || result.mapId !== key.mapId || result.instanceId !== key.instanceId || result.baselineId !== key.baselineId || result.ownerEpoch !== key.ownerEpoch) throw new Error("포탈 결과의 현재 맵이 다르다.");
    if (portalTimer) clearTimeout(portalTimer);
    portalIntent = undefined;
    if (machine.leaving) return;
    machine.resume("portal"); worldView.completePortal();
    message(result.accepted ? "포탈을 이용했다. 새 맵에서 이동한다." : `포탈을 이용하지 못했다. ${result.code}다.`);
  });
  route(PacketId.CombatFull, decode.decodeCombatFull, result => combat.full(result));
  route(PacketId.AttackResult, decode.decodeAttackResult, result => { combat.attackResult(result); presentation.attackResult(result); });
  route(PacketId.PickupResult, decode.decodePickupResult, result => combat.pickupResult(result));
  route(PacketId.ReviveResult, decode.decodeReviveResult, result => combat.reviveResult(result, machine.leaving));
  route(PacketId.InventoryFull, decode.decodeInventoryFull, ({ raw, full }) => { inventory!.full(full); economy.inventory(raw.items!); worldAdmin?.assets("inventory", raw); });
  route(PacketId.InventoryDelta, decode.decodeInventoryDelta, result => inventory!.delta(result));
  route(PacketId.InventoryResult, decode.decodeInventoryResult, result => inventory!.result(result));
  route(PacketId.NpcFull, decode.decodeNpcFull, result => npc!.full(result));
  route(PacketId.NpcResult, decode.decodeNpcResult, result => npc!.result(result));
  route(PacketId.StorageFull, decode.decodeStorageFull, result => npc!.storage(result));
  route(PacketId.QuestFull, decode.decodeQuestFull, result => npc!.quest(result));
  route(PacketId.AbilityFull, decode.decodeAbilityFull, ({ raw, full }) => { ability!.full(full); if (ability!.ready) worldAdmin?.assets("ability", raw); });
  route(PacketId.AbilityResult, decode.decodeAbilityResult, result => ability!.result(result));
  route(PacketId.AbilityEvent, decode.decodeAbilityEvent, result => ability!.event(result));
  route(PacketId.DoorFull, generated(PacketId.DoorFull, DoorFull), result => door!.full(result));
  route(PacketId.DoorResult, generated(PacketId.DoorResult, DoorResult), result => door!.result(result));
  route(PacketId.ChairFull, generated(PacketId.ChairFull, ChairFull), result => chair!.full(result));
  route(PacketId.ChairResult, generated(PacketId.ChairResult, ChairResult), result => chair!.result(result));
  route(PacketId.CashPetFull, generated(PacketId.CashPetFull, CashPetFull), result => cashPet!.full(result));
  route(PacketId.CashPetResult, generated(PacketId.CashPetResult, CashPetResult), result => cashPet!.result(result));
  route(PacketId.EventFull, generated(PacketId.EventFull, EventFull), result => fieldEvent!.full(result));
  route(PacketId.EventResult, generated(PacketId.EventResult, EventResult), result => fieldEvent!.result(result));
  route(PacketId.EconomyFull, generated(PacketId.EconomyFull, EconomyFull), result => economy.full(result));
  route(PacketId.EconomyResult, generated(PacketId.EconomyResult, EconomyResult), result => economy.result(result));
  route(PacketId.RoomFull, generated(PacketId.RoomFull, RoomFull), result => rooms.full(result));
  route(PacketId.RoomResult, generated(PacketId.RoomResult, RoomResult), result => rooms.result(result));
  route(PacketId.CommunityFull, generated(PacketId.CommunityFull, CommunityFull), result => community.full(result));
  route(PacketId.CommunityResult, generated(PacketId.CommunityResult, CommunityResult), result => community.result(result));
  route(PacketId.WorldAdminFull, generated(PacketId.WorldAdminFull, WorldAdminFull), result => worldAdmin!.full(result));
  route(PacketId.WorldAdminResult, generated(PacketId.WorldAdminResult, WorldAdminResult), result => worldAdmin!.result(result));
  route(PacketId.SocialFull, generated(PacketId.SocialFull, SocialFull), result => social.full(result));
  route(PacketId.SocialResult, generated(PacketId.SocialResult, SocialResult), result => social.result(result));
  route(PacketId.SocialChat, generated(PacketId.SocialChat, SocialChat), result => social.chat(result));
  // CL03 표현용 S2C다. 개발 도구는 계약 검사만 하고 연출하지 않는다. 등록하지 않으면 미등록 packet으로 세션을 닫는다.
  route(PacketId.ActorEffectBatch, decode.decodeActorEffectBatch, () => {});
  route(PacketId.DropEventBatch, decode.decodeDropEventBatch, () => {});
  route(PacketId.CharacterInfoView, decode.decodeCharacterInfoView, () => {});

  const message = (text: string) => { status.textContent = text; };
  const explainError = (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    return /[.!?]$/.test(text) ? text : `${text}다.`;
  };
  const guidance: Record<string, string> = {
    invalid_credentials: "계정명·비밀번호·PIN을 확인한다.", login_locked: "로그인 시도가 반복돼 잠시 잠겼다. 잠시 뒤 다시 시도한다.",
    eula_required: "이용약관에 동의해야 계정을 등록할 수 있다.", account_exists: "이미 등록된 계정명이다. 다른 이름을 사용한다.",
    name_exists: "이미 사용 중인 캐릭터 이름이다. 다른 이름을 사용한다.", channel_full: "선택 채널이 만석이다. 채널 목록을 갱신하고 다시 선택한다.",
    character_active: "캐릭터가 이미 입장 중이다. 퇴장 저장이나 연결 정리를 기다린다.", account_active: "이 계정이 이미 입장 중이다. 기존 캐릭터의 퇴장을 기다린다.",
    channel_required: "입장 채널을 먼저 선택한다.", unauthenticated: "로그인 상태가 만료됐다. 다시 로그인한다."
  };
  const account = () => ({ username: element<HTMLInputElement>("account-name").value, password: element<HTMLInputElement>("account-password").value, pin: element<HTMLInputElement>("account-pin").value, eulaAccepted: element<HTMLInputElement>("account-eula").checked });
  const perform = async (action: () => Promise<void>) => {
    try { await action(); } catch (error) { message(explainError(error instanceof ApiError && error.code && guidance[error.code] ? new Error(guidance[error.code]) : error)); }
  };
  session.subscribe(state => { if (!state.loggedIn && !element("world-controls").hidden) { element("world-controls").hidden = true; selection(); } });
  const selection = () => {
    const state = session.get();
    const character = session.character;
    const loggedIn = !element("world-controls").hidden;
    const inWorld = machine.inWorld, entering = state.entering;
    element<HTMLButtonElement>("register-account").disabled = loggedIn;
    element<HTMLFormElement>("account-form").querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled = loggedIn;
    for (const id of ["account-name", "account-password", "account-pin", "account-eula"]) element<HTMLInputElement>(id).disabled = loggedIn;
    enter.disabled = inWorld || entering || !character || state.channelId === undefined;
    const recovery = state.recoveryTransfer;
    element<HTMLButtonElement>("resume-transfer").disabled = enter.disabled || !recovery || recovery.characterId !== characterSelect.value || recovery.worldId !== Number(worldSelect.value) || recovery.channelId !== state.channelId;
    element<HTMLButtonElement>("delete-character").disabled = inWorld || entering || !character;
    element<HTMLButtonElement>("create-character").disabled = inWorld || entering || !worldSelect.value || !state.appearances;
    element<HTMLButtonElement>("refresh-channels").disabled = inWorld || entering || !worldSelect.value;
    element<HTMLButtonElement>("refresh-characters").disabled = inWorld || entering;
    element<HTMLButtonElement>("logout-account").disabled = !loggedIn || inWorld || entering;
    worldSelect.disabled = inWorld || entering;
    characterSelect.disabled = inWorld || entering;
    element<HTMLParagraphElement>("entry-hud").textContent = inWorld ? `월드 ${worldSelect.value} · 채널 ${state.channelId} · ${character?.name} 입장 상태다.` : `선택 채널 ${state.channelId ?? "없음"}이다.`;
  };
  const renderChannels = () => {
    const state = session.get();
    element("channels").replaceChildren();
    for (const channel of state.channels) {
      const label = document.createElement("label"); label.className = "channel-option";
      const radio = document.createElement("input"); radio.type = "radio"; radio.name = "channel"; radio.value = channel.channelId.toString();
      radio.checked = state.channelId === channel.channelId;
      radio.disabled = machine.inWorld || state.entering || channel.state !== "open" || channel.active + channel.pending >= channel.capacity;
      const density = (channel.active + channel.pending) / channel.capacity;
      const text = document.createElement("span");
      text.textContent = `${channel.channelId}채널 · ${channel.active}+예약${channel.pending}/${channel.capacity} · ${{ open: "정상", maintenance: "점검", stopped: "중단" }[channel.state] ?? channel.state} · ${density >= 1 ? "만석" : density >= .8 ? "혼잡" : "원활"}`;
      radio.addEventListener("change", () => { session.selectChannel(channel.channelId); selection(); });
      label.append(radio, text); element("channels").append(label);
    }
  };
  const channels = async (resetSelection = true) => {
    if (resetSelection) session.selectChannel(undefined);
    element("channels").replaceChildren();
    selection();
    if (!worldSelect.value) return;
    const values = await session.refreshChannels(false);
    transfer!.configure(values);
    renderChannels();
  };
  const refreshCharacters = async () => {
    await session.selectWorld(worldSelect.value ? Number(worldSelect.value) : undefined);
    const characters = session.get().characters;
    characterSelect.replaceChildren(new Option("캐릭터를 선택한다.", ""), ...characters.map(value => new Option(`${value.name} · 임시 외형 ${value.appearance.gender}/${value.appearance.face}/${value.appearance.hair}`, value.characterId)));
    if (worldSelect.value) transfer!.configure(session.get().channels);
    renderChannels(); selection();
  };
  element("register-account").addEventListener("click", () => void perform(async () => {
    await session.register(account()); message("계정을 등록했다. 로그인한다.");
  }));
  element("account-form").addEventListener("submit", event => {
    event.preventDefault();
    void perform(async () => {
      await session.login(account());
      element<HTMLInputElement>("account-password").value = "";
      element<HTMLInputElement>("account-pin").value = "";
      element("world-controls").hidden = false;
      element<HTMLButtonElement>("logout-account").disabled = false;
      characterSelect.replaceChildren(new Option("캐릭터를 선택한다.", "")); element("channels").replaceChildren();
      const worlds = await session.loadWorlds();
      worldSelect.replaceChildren(new Option("월드를 선택한다.", ""), ...worlds.map(world => new Option(world.name, world.worldId.toString())));
      const appearances = await session.loadAppearances();
      for (const [field, values] of [["gender", appearances!.genders], ["skin", appearances!.skins], ["face", appearances!.faces], ["hair", appearances!.hairs]] as const) {
        element<HTMLSelectElement>(`appearance-${field}`).replaceChildren(...values.map(value => new Option(field === "gender" ? value === 0 ? "남성 임시 외형" : "여성 임시 외형" : value.toString(), value.toString())));
      }
      message("로그인했다. 월드와 캐릭터를 선택한 뒤 채널을 선택한다."); selection();
    });
  });
  worldSelect.addEventListener("change", () => void perform(refreshCharacters));
  characterSelect.addEventListener("change", () => { session.selectCharacter(characterSelect.value || undefined); panel.querySelectorAll<HTMLInputElement>('input[name="channel"]').forEach(radio => radio.checked = false); selection(); });
  element("refresh-characters").addEventListener("click", () => void perform(refreshCharacters));
  element("refresh-channels").addEventListener("click", () => void perform(channels));
  element("character-form").addEventListener("submit", event => {
    event.preventDefault();
    void perform(async () => {
      if (!session.get().appearances) throw new Error("서버에서 허용한 외형을 선택해야 한다.");
      const appearance = { gender: Number(element<HTMLSelectElement>("appearance-gender").value), skin: Number(element<HTMLSelectElement>("appearance-skin").value), face: Number(element<HTMLSelectElement>("appearance-face").value), hair: Number(element<HTMLSelectElement>("appearance-hair").value) };
      await api.createCharacter({ worldId: Number(worldSelect.value), name: element<HTMLInputElement>("character-name").value, ...appearance });
      await refreshCharacters(); message("캐릭터를 생성했다. 캐릭터와 채널을 선택한다.");
    });
  });
  element("delete-character").addEventListener("click", () => void perform(async () => {
    await api.deleteCharacter(characterSelect.value); await refreshCharacters(); message("선택 캐릭터를 삭제했다.");
  }));
  element("logout-account").addEventListener("click", () => void perform(async () => {
    if (machine.inWorld) throw new Error("퇴장·저장 후 로그아웃해야 한다.");
    machine.close(); await session.logout(); session.selectChannel(undefined);
    // 이전 계정의 월드·캐릭터 선택을 남기면 재로그인 뒤 월드 목록이 오기 전 옛 선택이 보이고, 목록이 오면서 선택이 사라진다(CL37).
    worldSelect.replaceChildren(new Option("월드를 선택한다.", "")); characterSelect.replaceChildren(new Option("캐릭터를 선택한다.", "")); element("channels").replaceChildren();
    element("world-controls").hidden = true; selection(); element<HTMLButtonElement>("logout-account").disabled = true; message("로그아웃했다. 신규 입장에는 채널을 다시 선택해야 한다.");
  }));
  enter.addEventListener("click", () => void perform(async () => {
    if (session.get().channelId === undefined) throw new Error("채널을 명시적으로 선택해야 한다.");
    session.setEntering(true);
    selection();
    panel.querySelectorAll<HTMLInputElement>('input[name="channel"]').forEach(radio => radio.disabled = true);
    try {
      const recovering = resumeRequested; resumeRequested = false;
      const ticket = await session.issueTicket(recovering);
      world.clear();
      machine.connect(ticket, recovering);
      message("선택 채널 ticket을 발급했다. Gateway 인증·GameNode load를 기다리는 중이다.");
    } catch (error) { session.setEntering(false); await channels(); throw error; }
  }));
  element<HTMLButtonElement>("resume-transfer").addEventListener("click", () => { if (!element<HTMLButtonElement>("resume-transfer").disabled) { resumeRequested = true; enter.click(); } });
  leave.addEventListener("click", () => {
    if (canSendWorld() && !fieldEvent?.ownPending) { machine.pause("leave"); leave.disabled = true; portalButton.disabled = true; machine.leave(); message("퇴장 저장 확정을 기다리는 중이다."); }
  });
  portalButton.addEventListener("click", () => {
    const portal = selectedPortal(), key = movement.binding;
    if (!portal || !key || portalIntent || inventory?.busy || fieldEvent?.ownPending || !canSendWorld()) return;
    if (portal.kind === "event-box") { fieldEvent?.boxPortal(portal.id); return; }
    if (distributedAvailable) { transfer!.portal(portal.targetMapId, portal.id); return; }
    portalIntent = crypto.randomUUID(); machine.pause("portal"); portalButton.disabled = true;
    worldView.loadingPortal("포탈 목적지 맵을 준비하는 중이다.");
    commands.portalUse({ intentId: portalIntent, portalId: portal.id, mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: movement.sessionGeneration });
    portalTimer = setTimeout(() => { portalTimer = undefined; portalRecovery = { baselineId: movement.binding?.baselineId ?? key.baselineId, acknowledged: false }; world.sequenceGap(); message("포탈 결과가 지연됐다. 현재 맵과 이동 상태를 다시 확인하는 중이다."); }, 5000);
  });
  worldHost.addEventListener("keydown", event => {
    if (event.target !== worldHost || event.code !== "ArrowUp" || event.repeat || selectedPortal()?.kind !== "event-box") return;
    event.preventDefault(); if (!portalButton.disabled) portalButton.click();
  });
}
