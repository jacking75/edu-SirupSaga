// 친구 목록(B, CL19 2번). 온라인(채널·맵)/오프라인, 이름으로 추가(BuddyInvite), 삭제(BuddyRemove), 귓속말.
// 받은 친구 초대는 알림 열·초대 팝업(InvitePopup)에서 수락/거절한다. 결과는 SocialFull 확정 뒤에만 목록에 반영된다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { SocialMemberView } from "../../../generated/protocol/SocialMemberView";
import { SocialAction } from "../../state/stores/SocialStore";
import { jobName } from "../jobNames";
import { useStore } from "../useStore";

/** 친구·파티 요청. 막혀 있으면 안내하고 false */
export function sendSocial(app: App, action: SocialAction, fields: { targetName?: string; targetCharacterId?: string; invitationId?: string } = {}): boolean {
  if (app.client.state.social.submit(action, fields)) return true;
  app.ui.toasts.notice(app.client.state.social.get().full ? "busy" : "chatNotReady");
  return false;
}

export function placeOf(app: App, member: Pick<SocialMemberView, "online" | "channelId" | "mapId">): string {
  if (!member.online) return "오프라인";
  // 맵 visual 이름(미니맵과 같은 이름)이 있으면 그것을, 없으면 content 이름을 쓴다
  const map = app.assets?.index.data.maps[String(member.mapId)]?.minimapName ?? app.client.content.map(member.mapId)?.name ?? `맵 ${member.mapId}`;
  return `${member.channelId}채널 · ${map}`;
}

export function BuddyListWindow({ app }: { app: App }) {
  const social = useStore(app.client.state.social);
  const [name, setName] = useState("");
  const buddies = (social.full?.buddies ?? []).filter((b): b is SocialMemberView => Boolean(b)).sort((a, b) => Number(b.online) - Number(a.online) || (a.name ?? "").localeCompare(b.name ?? ""));
  const capacity = social.full?.buddyCapacity ?? 0;
  const busy = Boolean(social.pending);
  const invite = () => { if (name.trim() && sendSocial(app, SocialAction.BuddyInvite, { targetName: name.trim() })) setName(""); };
  return (
    <div class="buddy-window">
      <div class="social-head"><span>친구 {buddies.filter(b => b.online).length} / {buddies.length}</span><span class="dim">최대 {capacity}명</span></div>
      <div class="social-list" data-testid="buddy-list">
        {buddies.length === 0 && <p class="dim">친구가 없습니다. 아래에 이름을 입력해 친구 신청을 보내세요.</p>}
        {buddies.map(buddy => (
          <div key={buddy.characterId} class={`social-row${buddy.online ? "" : " offline"}`}>
            <span class={`online-dot${buddy.online ? " on" : ""}`} aria-hidden="true" />
            <div class="social-text"><div class="social-name">{buddy.name}</div><div class="dim">Lv.{buddy.level} {jobName(buddy.job)} · {placeOf(app, buddy)}</div></div>
            <div class="shop-buttons">
              <button type="button" class="button small" disabled={!buddy.online} onClick={() => app.chatUi?.whisper(buddy.name ?? "")}>귓속말</button>
              <button type="button" class="button small" disabled={busy} onClick={() => void app.ui.modals.confirm("친구 삭제", `${buddy.name}님을 친구 목록에서 지웁니다.`).then(ok => { if (ok) sendSocial(app, SocialAction.BuddyRemove, { targetCharacterId: buddy.characterId }); })}>삭제</button>
            </div>
          </div>
        ))}
      </div>
      <form class="social-add" onSubmit={event => { event.preventDefault(); invite(); }}>
        <input class="input" maxLength={24} placeholder="캐릭터 이름" value={name} onInput={event => setName((event.currentTarget as HTMLInputElement).value)} />
        <button type="submit" class="button small primary" disabled={busy || !name.trim()}>친구 신청</button>
      </form>
    </div>
  );
}
