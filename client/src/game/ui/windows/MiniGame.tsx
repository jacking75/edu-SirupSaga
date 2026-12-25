// 미니게임(CL20 5번): 오목(15×15)·같은 그림 찾기. 방 목록·만들기·입장·관전, 판 클릭 착수(Move)·카드 뒤집기(PickCard),
// 준비/시작/기권/무르기/무승부 요청·응답/차례 넘기기/게임 후 퇴장, 방 대화. 차례·승패·판은 RoomFull만 따르고 화면은 예측하지 않는다.
// 카드·오목 판·돌 그림은 정식 그림(ui/card/*·ui/omok/*, atlas poe-ui)이고, atlas를 받기 전에는 이모지·CSS로 그린다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { MiniGameRoomView } from "../../../generated/protocol/MiniGameRoomView";
import { MiniGameKind, RoomAction } from "../../state/stores/RoomStore";
import { useStore } from "../useStore";
import { useUi } from "../core/GameRoot";

import { sendRoom } from "./roomActions";

const CARD_FACES = ["🍎", "🍄", "⭐", "🌸", "🐚", "🍀", "🌙", "💎", "🔔", "🍯", "🦋", "🎈", "🍒", "🌻", "🐟"];
const CARD_PAIRS = [6, 10, 15];

export function MiniGameWindow({ app }: { app: App }) {
  const rooms = useStore(app.client.state.rooms);
  const room = app.client.state.rooms.myRoom();
  if (!rooms.full) return <p class="dim">미니게임 정보를 받는 중…</p>;
  return room ? <RoomView app={app} room={room} /> : <Lobby app={app} />;
}

function Lobby({ app }: { app: App }) {
  const rooms = useStore(app.client.state.rooms);
  const [kind, setKind] = useState<MiniGameKind>(MiniGameKind.Omok);
  const [size, setSize] = useState(0);
  const [title, setTitle] = useState("함께 하는 게임");
  const [password, setPassword] = useState("");
  const busy = Boolean(rooms.pending);
  const list = (rooms.full?.rooms ?? []).filter((r): r is MiniGameRoomView => Boolean(r));
  const join = async (room: MiniGameRoomView, action: RoomAction.Join | RoomAction.Watch) => {
    let pw = "";
    if (room.hasPassword && action === RoomAction.Join) {
      pw = await new Promise<string>(resolve => app.ui.modals.show<string>({ title: "비밀번호", cancel: "", buttons: [], body: close => <PasswordBody onDone={close} /> }).then(v => resolve(v ?? "")));
      if (!pw) return;
    }
    sendRoom(app, action, { roomId: room.roomId, generation: room.generation, expectedRevision: room.revision, password: pw });
  };
  const record = rooms.full!;
  return (
    <div class="minigame-window">
      <div class="social-head"><span>미니게임 방</span><span class="dim">전적 {record.wins}승 {record.losses}패 {record.draws}무 · 평점 {record.rating}</span></div>
      {(rooms.full?.invitations ?? []).filter(Boolean).map(invitation => (
        <div key={invitation!.roomId} class="social-row">
          <div class="social-text">{invitation!.fromName}님의 "{invitation!.title}" 초대</div>
          <button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, RoomAction.RejectInvitation, { roomId: invitation!.roomId, generation: invitation!.generation })}>거절</button>
        </div>
      ))}
      <div class="social-list" data-testid="room-list">
        {list.length === 0 && <p class="dim">열린 방이 없습니다. 아래에서 방을 만드세요.</p>}
        {list.map(room => (
          <div key={room.roomId} class="social-row">
            <span class="room-kind">{room.kind === MiniGameKind.Omok ? "오목" : "카드"}</span>
            <div class="social-text"><div class="social-name">{room.hasPassword ? "🔒 " : ""}{room.title}</div><div class="dim">{room.players?.map(p => p?.name).join(" · ")} · {room.active ? "게임 중" : `${room.players?.length ?? 0}/2`}</div></div>
            <div class="shop-buttons">
              <button type="button" class="button small" disabled={busy || room.active || (room.players?.length ?? 0) >= 2} onClick={() => void join(room, RoomAction.Join)}>입장</button>
              <button type="button" class="button small" disabled={busy} onClick={() => void join(room, RoomAction.Watch)}>관전</button>
            </div>
          </div>
        ))}
      </div>
      <form class="room-create" onSubmit={event => { event.preventDefault(); sendRoom(app, RoomAction.Create, { kind, boardType: kind === MiniGameKind.Cards ? size : 0, title: title.trim() || "함께 하는 게임", password }); }}>
        <select class="input" value={kind} onChange={event => setKind(Number((event.currentTarget as HTMLSelectElement).value))} aria-label="게임 종류"><option value={MiniGameKind.Omok}>오목</option><option value={MiniGameKind.Cards}>같은 그림 찾기</option></select>
        {kind === MiniGameKind.Cards && <select class="input" value={size} onChange={event => setSize(Number((event.currentTarget as HTMLSelectElement).value))} aria-label="카드 수">{CARD_PAIRS.map((pairs, i) => <option key={i} value={i}>{pairs}쌍</option>)}</select>}
        <input class="input" maxLength={64} value={title} aria-label="방 제목" onInput={event => setTitle((event.currentTarget as HTMLInputElement).value)} />
        <input class="input" type="password" maxLength={32} placeholder="비밀번호(선택)" value={password} onInput={event => setPassword((event.currentTarget as HTMLInputElement).value)} />
        <button type="submit" class="button small primary" disabled={busy}>방 만들기</button>
      </form>
    </div>
  );
}

function PasswordBody({ onDone }: { onDone(value: string | undefined): void }) {
  const [value, setValue] = useState("");
  return (
    <form onSubmit={event => { event.preventDefault(); onDone(value); }}>
      <input class="input" type="password" maxLength={32} value={value} autoFocus onInput={event => setValue((event.currentTarget as HTMLInputElement).value)} />
      <div class="modal-buttons"><button type="submit" class="button primary" disabled={!value}>확인</button><button type="button" class="button" onClick={() => onDone(undefined)}>취소</button></div>
    </form>
  );
}

function RoomView({ app, room }: { app: App; room: MiniGameRoomView }) {
  const rooms = useStore(app.client.state.rooms);
  const [chat, setChat] = useState("");
  const [invite, setInvite] = useState("");
  const self = app.client.state.rooms.characterId;
  const seat = room.players?.findIndex(p => p?.characterId === self) ?? -1;
  const busy = Boolean(rooms.pending);
  const players = room.players ?? [];
  const status = room.active ? `${players[room.turn]?.name ?? "?"} 차례` : room.winner >= 0 ? `${players[room.winner]?.name ?? "?"} 승리` : room.draw ? "무승부" : "대기 중";
  const myTurn = room.active && seat === room.turn;
  const otherRequested = (requester: number) => requester >= 0 && requester !== seat && seat >= 0;
  return (
    <div class="minigame-window" data-testid="room-view">
      <div class="room-head">
        <div><div class="social-name">{room.title}</div><div class="dim">{room.kind === MiniGameKind.Omok ? "오목" : "같은 그림 찾기"} · 관전 {room.observers?.length ?? 0}명</div></div>
        <div class="room-players">
          {players.map((p, i) => <span key={i} class={`room-player${room.active && room.turn === i ? " turn" : ""}`}>{i === 0 ? "●" : "○"} {p?.name}{p?.ready ? " ✓" : ""}{room.kind === MiniGameKind.Cards ? ` ${room.scores?.[i] ?? 0}점` : ""}</span>)}
        </div>
        <div class={`room-status${myTurn ? " mine" : ""}`} data-testid="room-status">{myTurn ? "내 차례" : status}</div>
      </div>
      <div class="room-body">
        {room.kind === MiniGameKind.Omok ? <OmokBoard app={app} room={room} enabled={myTurn && !busy} /> : <CardBoard app={app} room={room} enabled={myTurn && !busy} />}
        <div class="room-side">
          <div class="room-buttons">
            {seat === 0 && !room.active && <button type="button" class="button small primary" disabled={busy || players.length < 2 || !players[1]?.ready} onClick={() => sendRoom(app, RoomAction.Start)}>시작</button>}
            {seat === 1 && !room.active && <button type="button" class="button small primary" disabled={busy} onClick={() => sendRoom(app, players[1]?.ready ? RoomAction.Unready : RoomAction.Ready)}>{players[1]?.ready ? "준비 해제" : "준비"}</button>}
            {seat === 0 && !room.active && players.length > 1 && <button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, RoomAction.Kick, { targetId: players[1]!.characterId })}>내보내기</button>}
            {room.active && seat >= 0 && <>
              {room.kind === MiniGameKind.Cards && <button type="button" class="button small" disabled={busy || !myTurn} onClick={() => sendRoom(app, RoomAction.Skip)}>넘기기</button>}
              <button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, RoomAction.RequestUndo)}>무르기 요청</button>
              <button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, RoomAction.RequestTie)}>무승부 요청</button>
              <button type="button" class="button small" disabled={busy} onClick={() => void app.ui.modals.confirm("기권", "이 게임을 기권합니다.").then(ok => { if (ok) sendRoom(app, RoomAction.Forfeit); })}>기권</button>
              <button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, players[seat]?.exitRequested ? RoomAction.CancelExit : RoomAction.RequestExit)}>{players[seat]?.exitRequested ? "퇴장 취소" : "게임 후 퇴장"}</button>
            </>}
            {otherRequested(room.tieRequester) && <div class="room-request">상대가 무승부를 요청했습니다 <button type="button" class="button small primary" disabled={busy} onClick={() => sendRoom(app, RoomAction.ReplyTie, { accept: true })}>수락</button><button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, RoomAction.ReplyTie, { accept: false })}>거절</button></div>}
            {otherRequested(room.undoRequester) && <div class="room-request">상대가 무르기를 요청했습니다 <button type="button" class="button small primary" disabled={busy} onClick={() => sendRoom(app, RoomAction.ReplyUndo, { accept: true })}>수락</button><button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, RoomAction.ReplyUndo, { accept: false })}>거절</button></div>}
            {!room.active && <button type="button" class="button small" disabled={busy} onClick={() => sendRoom(app, RoomAction.Leave)}>방 나가기</button>}
          </div>
          {seat === 0 && !room.active && players.length < 2 && (
            <form class="social-add" onSubmit={event => { event.preventDefault(); if (invite.trim() && sendRoom(app, RoomAction.Invite, { targetName: invite.trim() })) setInvite(""); }}>
              <input class="input" maxLength={24} placeholder="초대할 이름" value={invite} onInput={event => setInvite((event.currentTarget as HTMLInputElement).value)} />
              <button type="submit" class="button small" disabled={busy || !invite.trim()}>초대</button>
            </form>
          )}
          <ol class="room-chat">{(room.chats ?? []).filter(Boolean).map(c => <li key={c!.messageId}><b>{c!.name}</b> {c!.text}</li>)}</ol>
          <form class="social-add" onSubmit={event => { event.preventDefault(); if (chat.trim() && sendRoom(app, RoomAction.Chat, { text: chat.trim() })) setChat(""); }}>
            <input class="input" maxLength={256} placeholder="방 대화" value={chat} onInput={event => setChat((event.currentTarget as HTMLInputElement).value)} />
          </form>
        </div>
      </div>
    </div>
  );
}

function OmokBoard({ app, room, enabled }: { app: App; room: MiniGameRoomView; enabled: boolean }) {
  // 판 나뭇결·돌은 정식 그림(ui/omok/*, atlas poe-ui)이다. atlas를 받기 전에는 CSS 그라데이션으로 그린다.
  const ui = useUi();
  useStore(ui.iconsVersion);
  const board = ui.icons?.stretch("ui/omok/board", 432, 432);
  const stone = (piece: number) => ui.icons?.style(piece === 1 ? "ui/omok/black" : "ui/omok/white", 22);
  return (
    <div class="omok-board" data-testid="omok-board" style={board ? { backgroundImage: board.backgroundImage, backgroundSize: board.backgroundSize, backgroundPosition: board.backgroundPosition } : undefined}>
      {Array.from({ length: 15 }, (_, y) => Array.from({ length: 15 }, (_, x) => {
        const piece = room.board?.[y]?.cells?.[x] ?? 0;
        return (
          <button key={`${x}:${y}`} type="button" class="omok-cell" aria-label={`${x + 1}, ${y + 1}`} data-x={x} data-y={y}
            disabled={!enabled || piece !== 0} onClick={() => sendRoom(app, RoomAction.Move, { x, y })}>
            {piece !== 0 && <span class={`omok-stone ${piece === 1 ? "black" : "white"}${stone(piece) ? " art" : ""}`} style={stone(piece)} />}
          </button>
        );
      }))}
    </div>
  );
}

function CardBoard({ app, room, enabled }: { app: App; room: MiniGameRoomView; enabled: boolean }) {
  // 카드 그림은 정식 그림(ui/card/<0~14>·back)이다. atlas를 받기 전에는 이모지·CSS 뒷면으로 그린다.
  const ui = useUi();
  useStore(ui.iconsVersion);
  const back = ui.icons?.style("ui/card/back", 56);
  const cards = room.cards ?? [];
  const columns = cards.length <= 12 ? 4 : cards.length <= 20 ? 5 : 6;
  return (
    <div class="card-board" style={{ gridTemplateColumns: `repeat(${columns}, 44px)` }} data-testid="card-board">
      {cards.map((card, index) => {
        const matched = (room.matched?.[index] ?? 0) > 0;
        const open = card >= 0;
        return (
          <button key={index} type="button" class={`match-card${open ? " open" : ""}${matched ? " matched" : ""}`} data-card={index}
            disabled={!enabled || matched || room.firstCard === index || open} onClick={() => sendRoom(app, RoomAction.PickCard, { card: index })}>
            {open ? <CardFace face={card % CARD_FACES.length} /> : back ? <i class="card-art back" style={back} /> : "?"}
          </button>
        );
      })}
    </div>
  );
}

function CardFace({ face }: { face: number }) {
  const ui = useUi();
  const style = ui.icons?.style(`ui/card/${face}`, 32);
  return style ? <i class="card-art" style={style} /> : <>{CARD_FACES[face]}</>;
}
