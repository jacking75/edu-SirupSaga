// 파티(P, CL19 3번). 멤버 목록(리더 표시·레벨·직업·HP·위치), 만들기(PartyCreate)·초대(PartyInvite)·추방(PartyKick, 리더)·탈퇴(PartyLeave).
// 같은 맵 파티원 HP는 화면 왼쪽 막대(PartyHpBars)와 미니맵 주황 점으로도 보인다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { SocialMemberView } from "../../../generated/protocol/SocialMemberView";
import { EMPTY_GUID, SocialAction } from "../../state/stores/SocialStore";
import { jobName } from "../jobNames";
import { useStore } from "../useStore";
import { placeOf, sendSocial } from "./BuddyList";

export function partyMembers(full: { partyMembers?: (SocialMemberView | null)[] | null } | undefined): SocialMemberView[] {
  return (full?.partyMembers ?? []).filter((m): m is SocialMemberView => Boolean(m));
}

export function PartyWindow({ app }: { app: App }) {
  const social = useStore(app.client.state.social);
  const [name, setName] = useState("");
  const full = social.full;
  const self = app.client.state.social.characterId;
  const inParty = Boolean(full && full.partyId !== EMPTY_GUID);
  const leader = full?.leaderCharacterId === self;
  const members = partyMembers(full);
  const busy = Boolean(social.pending);
  const invite = () => { if (name.trim() && sendSocial(app, SocialAction.PartyInvite, { targetName: name.trim() })) setName(""); };
  return (
    <div class="party-window">
      <div class="social-head"><span>{inParty ? `파티 ${members.length}명` : "파티에 속해 있지 않습니다"}</span>{leader && <span class="ap-left">파티장</span>}</div>
      <div class="social-list" data-testid="party-list">
        {members.map(member => {
          const ratio = member.maxHp > 0 ? Math.max(0, Math.min(1, member.hp / member.maxHp)) : 0;
          return (
            <div key={member.characterId} class={`social-row${member.online ? "" : " offline"}`}>
              <span class={`party-crown${member.characterId === full?.leaderCharacterId ? " on" : ""}`} title={member.characterId === full?.leaderCharacterId ? "파티장" : undefined}>★</span>
              <div class="social-text">
                <div class="social-name">{member.name}{member.characterId === self ? " (나)" : ""}</div>
                <div class="dim">Lv.{member.level} {jobName(member.job)} · {placeOf(app, member)}</div>
                {member.online && <div class="mini-gauge"><span style={{ width: `${Math.round(ratio * 100)}%` }} /></div>}
              </div>
              {leader && member.characterId !== self && (
                <button type="button" class="button small" disabled={busy} onClick={() => void app.ui.modals.confirm("파티 추방", `${member.name}님을 파티에서 내보냅니다.`).then(ok => { if (ok) sendSocial(app, SocialAction.PartyKick, { targetCharacterId: member.characterId }); })}>추방</button>
              )}
            </div>
          );
        })}
      </div>
      {inParty ? (
        <>
          {leader && (
            <form class="social-add" onSubmit={event => { event.preventDefault(); invite(); }}>
              <input class="input" maxLength={24} placeholder="초대할 캐릭터 이름" value={name} onInput={event => setName((event.currentTarget as HTMLInputElement).value)} />
              <button type="submit" class="button small primary" disabled={busy || !name.trim()}>초대</button>
            </form>
          )}
          <div class="window-footer"><span /><button type="button" class="button small" disabled={busy} onClick={() => void app.ui.modals.confirm("파티 탈퇴", "파티에서 나갑니다.").then(ok => { if (ok) sendSocial(app, SocialAction.PartyLeave); })}>파티 탈퇴</button></div>
        </>
      ) : (
        <div class="window-footer"><span class="dim">파티를 만든 뒤 다른 사람을 초대할 수 있습니다.</span><button type="button" class="button small primary" disabled={busy || !full} onClick={() => sendSocial(app, SocialAction.PartyCreate)}>파티 만들기</button></div>
      )}
    </div>
  );
}
