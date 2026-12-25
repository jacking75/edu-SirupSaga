// 길드(G, CL19 4번). 경제 store(EconomyFull guild·invitations·players)를 쓴다.
// - 길드원(직급 이름·직급 변경·추방), 공지(GuildNotice), 문장 편집기(배경 모양·색 + 무늬·색 조합, GuildEmblem), 관리(초대·직급 이름·탈퇴·해산).
// - 길드가 없으면 받은 초대·창단 계약(서명)을 보이고, 이름을 정해 만들 수 있다(GuildCreate). NPC 창단 흐름(서명 계약)도 같은 초대 목록으로 온다.
// - 권한 판정은 서버가 한다. 화면은 길드장이 아닌 사람에게 길드장 전용 버튼을 숨기기만 한다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { EconomyGuildInvitationView } from "../../../generated/protocol/EconomyGuildInvitationView";
import type { EconomyGuildMemberView } from "../../../generated/protocol/EconomyGuildMemberView";
import { EconomyAction, type EconomyFields } from "../../state/stores/EconomyStore";
import { EMBLEM_BACKGROUND_COLORS, EMBLEM_COLORS, EMBLEM_SHAPES, EMBLEM_SYMBOLS, GuildEmblem } from "../core/GuildEmblem";
import { Tabs } from "../core/Tabs";
import { useStore } from "../useStore";
import { formatNumber } from "./common";

export function sendEconomy(app: App, action: EconomyAction, fields: EconomyFields = {}): boolean {
  if (app.client.state.economy.submit(action, fields)) return true;
  app.ui.toasts.notice(app.client.state.economy.get().full ? "busy" : "chatNotReady");
  return false;
}

type Tab = "members" | "notice" | "emblem" | "manage";

export function GuildWindow({ app }: { app: App }) {
  const economy = useStore(app.client.state.economy);
  const [tab, setTab] = useState<Tab>("members");
  const guild = economy.full?.guild ?? undefined;
  const self = app.client.state.economy.characterId;
  const busy = Boolean(economy.pending);
  const name = (id: string) => app.client.state.economy.nameOf(id) ?? (id === self ? app.client.state.self()?.name : undefined) ?? "길드원";
  if (!guild) return <NoGuild app={app} invitations={(economy.full?.invitations ?? []).filter((i): i is EconomyGuildInvitationView => Boolean(i))} busy={busy} ready={economy.ready} />;
  const leader = guild.leaderId === self;
  const members = (guild.members ?? []).filter((m): m is EconomyGuildMemberView => Boolean(m)).sort((a, b) => a.role - b.role);
  const titles = (guild.titles ?? []).map(t => t ?? "");
  const title = (role: number) => titles[role - 1] || `직급 ${role}`;
  return (
    <div class="guild-window">
      <div class="guild-head">
        <GuildEmblem background={guild.emblemBackground} symbol={guild.emblemSymbol} color={guild.emblemColor} size={40} />
        <div><div class="social-name">{guild.name}</div><div class="dim">길드원 {members.length}명 · 길드 포인트 {formatNumber(guild.points)}</div></div>
      </div>
      <Tabs tabs={[{ id: "members", label: "길드원" }, { id: "notice", label: "공지" }, { id: "emblem", label: "문장" }, { id: "manage", label: "관리" }]} active={tab} onChange={setTab} label="길드" />
      {tab === "members" && (
        <div class="social-list" data-testid="guild-members">
          {members.map(member => (
            <div key={member.characterId} class="social-row">
              <span class={`party-crown${member.characterId === guild.leaderId ? " on" : ""}`}>★</span>
              <div class="social-text"><div class="social-name">{name(member.characterId)}{member.characterId === self ? " (나)" : ""}</div><div class="dim">{title(member.role)}</div></div>
              {leader && member.characterId !== self && (
                <div class="shop-buttons">
                  <button type="button" class="button small" disabled={busy} onClick={event => {
                    const at = app.ui.toLogical(event.clientX, event.clientY);
                    if (at) app.ui.menu.show(at.x, at.y, [2, 3, 4, 5].map(role => ({ label: title(role), disabled: role === member.role, action: () => { sendEconomy(app, EconomyAction.GuildRole, { groupId: guild.guildId, targetCharacterId: member.characterId, role }); } })), "직급 변경");
                  }}>직급</button>
                  <button type="button" class="button small" disabled={busy} onClick={() => void app.ui.modals.confirm("길드 추방", `${name(member.characterId)}님을 길드에서 내보냅니다.`).then(ok => { if (ok) sendEconomy(app, EconomyAction.GuildKick, { groupId: guild.guildId, targetCharacterId: member.characterId }); })}>추방</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {tab === "notice" && <NoticeEditor app={app} notice={guild.notice ?? ""} guildId={guild.guildId} busy={busy} />}
      {tab === "emblem" && <EmblemEditor app={app} guildId={guild.guildId} initial={{ background: guild.emblemBackground, symbol: guild.emblemSymbol, color: guild.emblemColor }} busy={busy || !leader} />}
      {tab === "manage" && <GuildManage app={app} guildId={guild.guildId} titles={titles} leader={leader} busy={busy} />}
    </div>
  );
}

function NoticeEditor({ app, notice, guildId, busy }: { app: App; notice: string; guildId: string; busy: boolean }) {
  const [text, setText] = useState(notice);
  return (
    <div class="guild-notice">
      <div class="guild-notice-view">{notice || <span class="dim">공지가 없습니다.</span>}</div>
      <textarea class="input" maxLength={256} rows={3} value={text} onInput={event => setText((event.currentTarget as HTMLTextAreaElement).value)} />
      <div class="window-footer"><span class="dim">{text.length} / 256</span><button type="button" class="button small primary" disabled={busy || text === notice} onClick={() => sendEconomy(app, EconomyAction.GuildNotice, { groupId: guildId, text })}>공지 저장</button></div>
    </div>
  );
}

/** 문장 편집기: 배경 모양(4)·배경 색(16) → emblemBackground = 색 × 4 + 모양, 무늬(16)·무늬 색(16) */
function EmblemEditor({ app, guildId, initial, busy }: { app: App; guildId: string; initial: { background: number; symbol: number; color: number }; busy: boolean }) {
  const [shape, setShape] = useState(initial.background % EMBLEM_SHAPES);
  const [bgColor, setBgColor] = useState(Math.floor(initial.background / EMBLEM_SHAPES) % EMBLEM_BACKGROUND_COLORS);
  const [symbol, setSymbol] = useState(initial.symbol % EMBLEM_SYMBOLS);
  const [color, setColor] = useState(initial.color % EMBLEM_COLORS);
  const background = bgColor * EMBLEM_SHAPES + shape;
  const row = (label: string, value: number, count: number, set: (update: (v: number) => number) => void) => (
    <div class="emblem-row"><span class="ap-label">{label}</span>
      <button type="button" class="button small" onClick={() => set(v => (v + count - 1) % count)} aria-label={`${label} 이전`}>◀</button>
      <span class="emblem-value">{value + 1} / {count}</span>
      <button type="button" class="button small" onClick={() => set(v => (v + 1) % count)} aria-label={`${label} 다음`}>▶</button></div>
  );
  return (
    <div class="emblem-editor">
      <GuildEmblem background={background} symbol={symbol} color={color} size={72} />
      <div class="emblem-controls">
        {row("배경 모양", shape, EMBLEM_SHAPES, setShape)}
        {row("배경 색", bgColor, EMBLEM_BACKGROUND_COLORS, setBgColor)}
        {row("무늬", symbol, EMBLEM_SYMBOLS, setSymbol)}
        {row("무늬 색", color, EMBLEM_COLORS, setColor)}
        <button type="button" class="button small primary" disabled={busy} onClick={() => void app.ui.modals.confirm("문장 저장", "길드 문장을 바꿉니다. 1,000,000 메소가 듭니다(길드장).").then(ok => { if (ok) sendEconomy(app, EconomyAction.GuildEmblem, { groupId: guildId, emblemBackground: background, emblemSymbol: symbol, emblemColor: color }); })}>문장 저장(100만 메소)</button>
      </div>
    </div>
  );
}

function GuildManage({ app, guildId, titles, leader, busy }: { app: App; guildId: string; titles: string[]; leader: boolean; busy: boolean }) {
  const [target, setTarget] = useState("");
  const [names, setNames] = useState(() => [0, 1, 2, 3, 4].map(i => titles[i] ?? ""));
  return (
    <div class="guild-manage">
      <form class="social-add" onSubmit={event => { event.preventDefault(); if (target.trim() && sendEconomy(app, EconomyAction.GuildInvite, { groupId: guildId, targetName: target.trim() })) setTarget(""); }}>
        <input class="input" maxLength={24} placeholder="초대할 캐릭터 이름" value={target} onInput={event => setTarget((event.currentTarget as HTMLInputElement).value)} />
        <button type="submit" class="button small primary" disabled={busy || !target.trim()}>길드 초대</button>
      </form>
      {leader && (
        <div class="guild-titles">
          {names.map((value, i) => <input key={i} class="input" maxLength={12} value={value} aria-label={`직급 ${i + 1} 이름`} onInput={event => { const next = names.slice(); next[i] = (event.currentTarget as HTMLInputElement).value; setNames(next); }} />)}
          <button type="button" class="button small" disabled={busy || names.some(n => !n.trim() || n.includes("|"))} onClick={() => sendEconomy(app, EconomyAction.GuildTitles, { groupId: guildId, text: names.map(n => n.trim()).join("|") })}>직급 이름 저장</button>
        </div>
      )}
      <div class="window-footer">
        <button type="button" class="button small" disabled={busy || leader} title={leader ? "길드장은 해산만 할 수 있습니다" : undefined} onClick={() => void app.ui.modals.confirm("길드 탈퇴", "길드에서 나갑니다.").then(ok => { if (ok) sendEconomy(app, EconomyAction.GuildLeave, { groupId: guildId }); })}>탈퇴</button>
        {leader && <button type="button" class="button small" disabled={busy} onClick={() => void app.ui.modals.confirm("길드 해산", "길드를 해산합니다. 되돌릴 수 없습니다.").then(ok => { if (ok) sendEconomy(app, EconomyAction.GuildDisband, { groupId: guildId }); })}>해산</button>}
      </div>
    </div>
  );
}

function NoGuild({ app, invitations, busy, ready }: { app: App; invitations: EconomyGuildInvitationView[]; busy: boolean; ready: boolean }) {
  const [name, setName] = useState("");
  return (
    <div class="guild-window">
      <p class="dim">{ready ? "길드에 속해 있지 않습니다." : "길드 정보를 받는 중…"}</p>
      {invitations.length > 0 && <div class="social-list">
        {invitations.map(invitation => (
          <div key={invitation.invitationId} class="social-row">
            <div class="social-text">
              <div class="social-name">{invitation.name || "길드"}</div>
              <div class="dim">{invitation.creationContract ? `창단 계약 · ${invitation.signedCount}/${invitation.requiredSignatures}명 서명` : `${app.client.state.economy.nameOf(invitation.fromId) ?? "길드원"}님의 초대`}</div>
            </div>
            <div class="shop-buttons">
              <button type="button" class="button small primary" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.GuildAccept, { groupId: invitation.guildId, invitationId: invitation.invitationId })}>{invitation.creationContract ? "서명" : "수락"}</button>
              <button type="button" class="button small" disabled={busy} onClick={() => sendEconomy(app, EconomyAction.GuildDecline, { groupId: invitation.guildId, invitationId: invitation.invitationId })}>거절</button>
            </div>
          </div>
        ))}
      </div>}
      <form class="social-add" onSubmit={event => { event.preventDefault(); const value = name.trim(); if (value) void app.ui.modals.confirm("길드 만들기", `"${value}" 길드를 만듭니다. 5,000,000 메소가 듭니다.`).then(ok => { if (ok && sendEconomy(app, EconomyAction.GuildCreate, { text: value })) setName(""); }); }}>
        <input class="input" maxLength={12} placeholder="길드 이름" value={name} onInput={event => setName((event.currentTarget as HTMLInputElement).value)} />
        <button type="submit" class="button small primary" disabled={busy || !ready || !name.trim()}>길드 만들기</button>
      </form>
      <p class="dim small">길드 창단 NPC와의 대화로 시작한 창단 계약도 위 목록에 서명 요청으로 옵니다.</p>
    </div>
  );
}
