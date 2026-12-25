// 소셜 HUD(CL19): 초대 팝업, 같은 맵 파티원 HP 막대, 지역 채팅 말풍선.
// - 초대 팝업: 새로 받은 친구·파티·길드 초대를 화면 아래 가운데 위쪽에 한 장씩 보인다(수락/거절/닫기). 닫아도 알림 열에는 남는다.
// - 파티 HP: 같은 맵·인스턴스의 다른 파티원(SocialFull partyMembers hp/maxHp)을 화면 왼쪽에 작은 막대로 보인다.
// - 말풍선(4.4절): 지역 채팅(bus chat, S6 SenderSlot/Generation)을 말한 캐릭터 머리 위에 흰 말풍선으로 약 5초, 최대 폭 180px로 줄바꿈한다.
//   같은 캐릭터의 새 말은 이전 것을 바꾼다. 글자를 선명하게 보이려고 WebGL 대신 DOM으로 그리고 매 프레임 위치만 옮긴다(계획 CL19 5번과 다른 점).
import { useEffect, useRef, useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { SocialMemberView } from "../../../generated/protocol/SocialMemberView";
import { EconomyAction } from "../../state/stores/EconomyStore";
import { EMPTY_GUID, SocialAction } from "../../state/stores/SocialStore";
import { useStore } from "../useStore";

interface Invite { id: string; label: string; accept(): void; decline(): void }

export function InvitePopup({ app }: { app: App }) {
  const social = useStore(app.client.state.social);
  const economy = useStore(app.client.state.economy);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const self = app.client.state.social.characterId;
  const invites: Invite[] = [];
  for (const invitation of social.full?.invitations ?? []) {
    if (!invitation || invitation.toCharacterId !== self) continue;
    const party = invitation.kind !== 0, id = invitation.invitationId;
    invites.push({ id, label: `${invitation.fromName ?? "?"}님의 ${party ? "파티" : "친구"} 초대`,
      accept: () => { app.client.state.social.submit(party ? SocialAction.PartyAccept : SocialAction.BuddyAccept, { invitationId: id }); },
      decline: () => { app.client.state.social.submit(party ? SocialAction.PartyDecline : SocialAction.BuddyDecline, { invitationId: id }); } });
  }
  for (const invitation of economy.full?.invitations ?? []) {
    if (!invitation || invitation.toId !== self) continue;
    const id = invitation.invitationId;
    invites.push({ id, label: invitation.creationContract ? `"${invitation.name}" 길드 창단 서명 요청` : `"${invitation.name || "길드"}" 길드 초대`,
      accept: () => { app.client.state.economy.submit(EconomyAction.GuildAccept, { groupId: invitation.guildId, invitationId: id }); },
      decline: () => { app.client.state.economy.submit(EconomyAction.GuildDecline, { groupId: invitation.guildId, invitationId: id }); } });
  }
  const current = invites.find(invite => !dismissed.has(invite.id));
  if (!current) return null;
  const close = () => setDismissed(new Set([...dismissed, current.id]));
  return (
    <div class="hud-invite" data-testid="invite-popup" role="alertdialog" aria-label={current.label}>
      <span>{current.label}</span>
      <button type="button" class="button small primary" onClick={() => { current.accept(); close(); }}>수락</button>
      <button type="button" class="button small" onClick={() => { current.decline(); close(); }}>거절</button>
      <button type="button" class="hud-fold" aria-label="닫기" onClick={close}>×</button>
    </div>
  );
}

export function PartyHpBars({ app }: { app: App }) {
  const social = useStore(app.client.state.social);
  const world = useStore(app.client.state.world);
  const full = social.full;
  const baseline = world.baseline;
  if (!full || full.partyId === EMPTY_GUID || !baseline) return null;
  const self = app.client.state.social.characterId;
  const near = (full.partyMembers ?? []).filter((m): m is SocialMemberView => Boolean(m) && m!.characterId !== self && m!.online && m!.mapId === baseline.mapId && m!.instanceId === baseline.instanceId);
  if (near.length === 0) return null;
  return (
    <div class="hud-party-hp" data-testid="party-hp">
      {near.map(member => (
        <div key={member.characterId} class="party-hp-row">
          <span class="party-hp-name">{member.name}</span>
          <div class="mini-gauge hp"><span style={{ width: `${member.maxHp > 0 ? Math.round(Math.max(0, Math.min(1, member.hp / member.maxHp)) * 100) : 0}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

const BALLOON_MS = 5000;
const HEAD_OFFSET = 78;

export function ChatBalloons({ app }: { app: App }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const balloons = new Map<string, { slot: number; generation: number; element: HTMLDivElement; until: number }>();
    const off = app.client.state.bus.on("chat", event => {
      if (!event.source || !layer.current) return;
      const key = `${event.source.slot}:${event.source.generation}`;
      let entry = balloons.get(key);
      if (!entry) {
        const element = document.createElement("div");
        element.className = "chat-balloon";
        layer.current.append(element);
        entry = { slot: event.source.slot, generation: event.source.generation, element, until: 0 };
        balloons.set(key, entry);
      }
      entry.element.textContent = event.text;
      entry.until = performance.now() + BALLOON_MS;
    });
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const camera = app.renderer?.camera;
      if (!camera || balloons.size === 0) return;
      const { baseline, actors } = app.client.state.world.get();
      const now = performance.now();
      const scaleX = app.ui.space.width / camera.viewWidth, scaleY = app.ui.space.height / camera.viewHeight;
      for (const [key, entry] of balloons) {
        const self = baseline && baseline.selfSlot === entry.slot && baseline.selfGeneration === entry.generation;
        const actor = self ? app.field?.scene.selfPose : actors.find(a => a.slot === entry.slot && a.generation === entry.generation);
        if (now > entry.until || !actor) { entry.element.remove(); balloons.delete(key); continue; }
        const p = camera.worldToScreen(actor.x, actor.y - HEAD_OFFSET);
        entry.element.style.transform = `translate(${Math.round(p.x * scaleX)}px, ${Math.round(p.y * scaleY)}px) translate(-50%, -100%)`;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => { off(); cancelAnimationFrame(frame); for (const entry of balloons.values()) entry.element.remove(); };
  }, []);
  return <div ref={layer} class="chat-balloons" aria-hidden="true" />;
}
