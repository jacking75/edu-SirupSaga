// 메신저(CL20 6번, Communication 창 최대 3명). 멤버마다 아바타(CommunityFull 외형·장비 ID로 CL09 리그 합성)와 이름·채널, 대화.
// 만들기·초대(이름)·나가기·외형 갱신, 받은 초대는 참가/거절(거절은 차단을 겸한다, 서버 RejectWindow).
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { CommunicationMemberView } from "../../../generated/protocol/CommunicationMemberView";
import type { CommunityIntent } from "../../../generated/protocol/CommunityIntent";
import { CommunityAction } from "../../state/stores/CommunityStore";
import { AvatarPortrait } from "../core/AvatarPortrait";
import { useStore } from "../useStore";

export function sendCommunity(app: App, action: CommunityAction, fields: Partial<CommunityIntent> = {}): boolean {
  if (app.client.state.community.submit(action, fields)) return true;
  app.ui.toasts.notice(app.client.state.community.get().full ? "busy" : "chatNotReady");
  return false;
}

export function MessengerWindow({ app }: { app: App }) {
  const community = useStore(app.client.state.community);
  const [text, setText] = useState("");
  const [target, setTarget] = useState("");
  const window = app.client.state.community.myWindow();
  const busy = Boolean(community.pending);
  const invitations = (community.full?.invitations ?? []).filter(Boolean);
  if (!community.full) return <p class="dim">메신저 정보를 받는 중…</p>;
  const members = (window?.members ?? []).filter((m): m is CommunicationMemberView => Boolean(m));
  return (
    <div class="messenger-window" data-testid="messenger">
      {invitations.map(invitation => {
        const view = community.full?.windows?.find(w => w?.windowId === invitation!.roomId);
        return (
          <div key={invitation!.roomId} class="social-row">
            <div class="social-text">{invitation!.fromName}님의 메신저 초대</div>
            <div class="shop-buttons">
              <button type="button" class="button small primary" disabled={busy || Boolean(window)} onClick={() => sendCommunity(app, CommunityAction.JoinWindow, { windowId: invitation!.roomId, expectedRevision: view?.revision ?? invitation!.generation })}>참가</button>
              <button type="button" class="button small" disabled={busy} onClick={() => sendCommunity(app, CommunityAction.RejectWindow, { windowId: invitation!.roomId, expectedRevision: view?.revision ?? invitation!.generation })}>거절</button>
            </div>
          </div>
        );
      })}
      {!window ? (
        <div class="window-footer"><span class="dim">메신저 창이 없습니다.</span><button type="button" class="button small primary" disabled={busy} onClick={() => sendCommunity(app, CommunityAction.CreateWindow)}>메신저 열기</button></div>
      ) : (
        <>
          <div class="messenger-members">
            {[0, 1, 2].map(i => {
              const member = members[i];
              const look = member ? { ...app.lookOf({ appearance: { skin: member.skin, face: member.face, hair: member.hair, gender: member.gender } }), equips: member.equipmentIds ?? [] } : undefined;
              return (
                <div key={i} class={`messenger-member${member ? "" : " empty"}`}>
                  {member ? <AvatarPortrait assets={app.assets} look={look} width={80} height={96} scale={1.5} /> : <div class="messenger-empty">빈 자리</div>}
                  <div class="social-name">{member?.name ?? ""}</div>
                  {member && <div class="dim">{member.channelId}채널</div>}
                </div>
              );
            })}
          </div>
          <ol class="room-chat messenger-chat">{(window.chats ?? []).filter(Boolean).map(c => <li key={c!.messageId}><b>{c!.name}</b> {c!.text}</li>)}</ol>
          <form class="social-add" onSubmit={event => { event.preventDefault(); if (text.trim() && sendCommunity(app, CommunityAction.WindowChat, { text: text.trim() })) setText(""); }}>
            <input class="input" maxLength={256} placeholder="대화" value={text} onInput={event => setText((event.currentTarget as HTMLInputElement).value)} />
          </form>
          <form class="social-add" onSubmit={event => { event.preventDefault(); if (target.trim() && sendCommunity(app, CommunityAction.InviteWindow, { targetName: target.trim() })) setTarget(""); }}>
            <input class="input" maxLength={24} placeholder="초대할 이름" value={target} onInput={event => setTarget((event.currentTarget as HTMLInputElement).value)} />
            <button type="submit" class="button small" disabled={busy || !target.trim() || members.length >= 3}>초대</button>
            <button type="button" class="button small" disabled={busy} onClick={() => sendCommunity(app, CommunityAction.RefreshAppearance)}>외형 갱신</button>
            <button type="button" class="button small" disabled={busy} onClick={() => sendCommunity(app, CommunityAction.LeaveWindow)}>나가기</button>
          </form>
        </>
      )}
    </div>
  );
}
