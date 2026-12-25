// 초대판에서 동의한 브라우저만 이벤트를 기록한다. 게임 상태나 입장에는 관여하지 않는다.
const key = "sirupsaga.playtest.v1";
export const playtestPath = "/__sirup-playtest";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const playtestSource = (value: string | null): string => /^[a-z0-9][a-z0-9-]{0,31}$/.test(value ?? "") ? value! : "direct";
export const playtestInvite = (value: string | null): string | undefined => uuid.test(value ?? "") ? value! : undefined;
type Milestone = "channel_selected" | "field_entered" | "first_bridge" | "first_return" | "replay";
type PartyEvent = "friend_joined" | "friend_bridge";
type EventName = Milestone | PartyEvent | "link_opened" | "video_started" | "game_clicked" | "friend_shared";
type Entry = { id: string; event: EventName; at: number; session?: string; token?: string; proof?: string };

interface Enrollment {
  participant: string;
  source: string;
  incoming?: string;
  outgoing: string;
  outgoingShared?: true;
  pending: Entry[];
}

function enrollment(): Enrollment | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as Enrollment : undefined;
  } catch {
    return undefined;
  }
}

function save(value: Enrollment): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장 실패는 플레이를 막지 않는다. */ }
}

export function playtestEnrolled(): boolean { return Boolean(enrollment()); }

export function enablePlaytest(source: string, incoming?: string): void {
  if (enrollment()) return;
  save({ participant: crypto.randomUUID(), source, incoming, outgoing: crypto.randomUUID(), pending: [] });
  enqueue("link_opened");
}

export function disablePlaytest(): void {
  try { localStorage.removeItem(key); } catch { /* 저장소를 차단한 브라우저에서도 플레이한다. */ }
}

function enqueue(event: EventName, token?: string, proof?: string, at = Date.now(), session?: string): void {
  const current = enrollment();
  if (!current) return;
  current.pending.push({ id: crypto.randomUUID(), event, at, session, token, proof });
  // 저장소와 keepalive 요청 크기를 제한한다.
  current.pending = current.pending.slice(-100);
  save(current);
  flushPlaytest();
}

let flushing = false;
export function flushPlaytest(): void {
  const current = enrollment();
  if (flushing || !current?.pending.length) return;
  const pending = current.pending.filter(entry => entry.at >= Date.now() - 7 * 86_400_000).slice(0, 20);
  if (pending.length === 0) { save({ ...current, pending }); return; }
  flushing = true;
  void fetch(playtestPath, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    body: JSON.stringify({ participant: current.participant, source: current.source, incoming: current.incoming, entries: pending })
  }).then(response => {
    if (response.status !== 204) return false;
    const latest = enrollment();
    if (latest?.participant !== current.participant) return false;
    const sent = new Set(pending.map(entry => entry.id));
    latest.pending = latest.pending.filter(entry => !sent.has(entry.id) && entry.at >= Date.now() - 7 * 86_400_000);
    save(latest);
    return latest.pending.length !== 0;
  }).catch(() => false).then(remaining => {
    flushing = false;
    if (remaining) flushPlaytest();
  });
}

let playSession: { id: string; fieldRecorded: boolean } | undefined;

// 같은 접속의 맵 인계·화면 변경에는 새 키를 만들지 않는다.
export function beginPlaytestSession(): void {
  playSession = playtestEnrolled() ? { id: crypto.randomUUID(), fieldRecorded: false } : undefined;
}

export function recordPlaytest(event: Milestone): void {
  if (event === "field_entered") {
    if (!playSession || playSession.fieldRecorded) return;
    playSession.fieldRecorded = true;
  }
  const session = event === "field_entered" || event === "first_return" ? playSession?.id : undefined;
  enqueue(event, undefined, undefined, Date.now(), session);
}
export function recordPlaytestVideo(): void { enqueue("video_started"); }
export function recordPlaytestClick(): void { enqueue("game_clicked"); }

export function playtestFriendLink(): string | undefined {
  const current = enrollment();
  if (!current) return undefined;
  save({ ...current, outgoingShared: true });
  enqueue("friend_shared", current.outgoing);
  const url = new URL("/demo/", location.origin);
  url.searchParams.set("source", "friend");
  url.searchParams.set("invite", current.outgoing);
  return url.toString();
}

export function recordPlaytestParty(event: PartyEvent, partyId: string): void {
  const current = enrollment();
  if (!current) return;
  const tokens = [current.incoming, current.outgoingShared ? current.outgoing : undefined];
  const at = Date.now();
  for (const token of tokens) {
    if (!token) continue;
    const material = new TextEncoder().encode(`${token}|${partyId}`);
    // 초대 토큰에 묶인 일회용 증거만 보낸다. 캐릭터·계정·파티 식별자는 전송하지 않는다.
    void crypto.subtle.digest("SHA-256", material).then(bytes => {
      if (enrollment()?.participant !== current.participant) return;
      const proof = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
      enqueue(event, token, proof, at);
    }).catch(() => undefined);
  }
}
