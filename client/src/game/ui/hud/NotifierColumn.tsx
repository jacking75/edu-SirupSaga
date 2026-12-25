// 알림 아이콘 열(CL15 7번, 4.1절 미니맵 아래 왼쪽 세로): 받은 친구·파티 초대(SocialFull invitations), 새로 받을 수 있는 퀘스트.
// - 초대 아이콘을 누르면 수락/거절 메뉴를 연다(SocialUse BuddyAccept·Decline, PartyAccept·Decline). 친구·파티 창(CL21) 전에도 응답할 수 있게 했다.
// - 퀘스트 아이콘은 레벨 조건을 채웠고 아직 받지 않은 퀘스트 수다(npcs rule pack quests). 누르면 퀘스트 창(CL20)을 연다.
// - 이벤트 알림은 이벤트 창(CL24)과 함께 붙인다.
import type { SocialFull } from "../../../generated/protocol/SocialFull";
import { SocialAction } from "../../state/stores/SocialStore";
import { useUi } from "../core/GameRoot";

export interface Notification { id: string; kind: "buddy" | "party" | "quest" | "returns" | "pending"; label: string; activate(x: number, y: number): void }

export function invitationNotifications(full: SocialFull | undefined, self: string, respond: (action: SocialAction, invitationId: string) => void, menu: (x: number, y: number, title: string, accept: () => void, decline: () => void) => void): Notification[] {
  const list: Notification[] = [];
  for (const invitation of full?.invitations ?? []) {
    if (!invitation || invitation.toCharacterId !== self) continue;
    const party = invitation.kind !== 0;
    const id = invitation.invitationId;
    list.push({
      id, kind: party ? "party" : "buddy", label: `${invitation.fromName ?? "?"}님의 ${party ? "파티" : "친구"} 초대`,
      activate: (x, y) => menu(x, y, `${invitation.fromName ?? "?"}님의 ${party ? "파티" : "친구"} 초대`,
        () => respond(party ? SocialAction.PartyAccept : SocialAction.BuddyAccept, id),
        () => respond(party ? SocialAction.PartyDecline : SocialAction.BuddyDecline, id))
    });
  }
  return list;
}

const ICON_TEXT: Record<Notification["kind"], string> = { buddy: "친", party: "파", quest: "!", returns: "반", pending: "…" };

export function NotifierColumn({ items }: { items: readonly Notification[] }) {
  const ui = useUi();
  if (items.length === 0) return null;
  return (
    <ul class="hud-notifier" data-testid="hud-notifier">
      {items.map(item => (
        <li key={item.id}>
          <button type="button" class={`hud-notify ${item.kind}`} title={item.label} aria-label={item.label} {...ui.tooltip.handlers(() => <div class="tooltip-simple">{item.label}</div>)}
            onClick={event => { const at = ui.toLogical(event.clientX, event.clientY) ?? { x: 0, y: 0 }; item.activate(at.x + 12, at.y); }}>{ICON_TEXT[item.kind]}</button>
        </li>
      ))}
    </ul>
  );
}
