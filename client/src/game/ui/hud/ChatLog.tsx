// 채팅 로그(CL15 5번, 4.1절 하단 왼쪽 폭 380, 로그 높이 80~300 드래그 조절): 탭(전체/파티/친구/길드)으로 거르고 채널마다 색을 달리한다.
// 전체 흰색, 월드 연노랑, 귓속말 초록, 파티 주황, 친구 하늘, 시스템 노랑(길드 보라는 길드 채널이 생기면 쓴다).
// 로그는 SocialStore가 최근 1,000줄을 둔다. 입력창(ChatInput)과 분리해 글자를 칠 때 로그를 다시 그리지 않는다.
import { memo } from "preact/compat";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { ChatChannel, type ChatLine, type SocialStore } from "../../state/stores/SocialStore";
import { Tabs } from "../core/Tabs";
import { useStore } from "../useStore";
import { ChatInput, type ChatFocus } from "./ChatInput";

export type ChatTab = "all" | "party" | "buddy" | "guild";
export const CHAT_MIN_HEIGHT = 80;
export const CHAT_MAX_HEIGHT = 300;
const HEIGHT_KEY = "sirupsaga.chat.height";

const CHANNEL_CLASS: Record<string, string> = {
  [ChatChannel.Local]: "local", [ChatChannel.World]: "world", [ChatChannel.Whisper]: "whisper", [ChatChannel.Buddy]: "buddy", [ChatChannel.Party]: "party", system: "system"
};
const CHANNEL_PREFIX: Record<string, string> = {
  [ChatChannel.Local]: "", [ChatChannel.World]: "[월드] ", [ChatChannel.Whisper]: "[귓속말] ", [ChatChannel.Buddy]: "[친구] ", [ChatChannel.Party]: "[파티] ", system: ""
};

export function visibleIn(tab: ChatTab, line: ChatLine): boolean {
  if (tab === "all") return true;
  if (line.channel === "system" || line.channel === ChatChannel.Whisper) return true;
  return tab === "party" ? line.channel === ChatChannel.Party : tab === "buddy" ? line.channel === ChatChannel.Buddy : false;
}

function readHeight(): number {
  try { const value = Number(localStorage.getItem(HEIGHT_KEY)); if (value >= CHAT_MIN_HEIGHT && value <= CHAT_MAX_HEIGHT) return value; } catch { /* 저장소 없음 */ }
  return 120;
}

export function ChatPanel({ social, focusRef }: { social: SocialStore; focusRef: ChatFocus }) {
  const [tab, setTab] = useState<ChatTab>("all");
  const [height, setHeight] = useState(readHeight);
  const resize = (event: PointerEvent) => {
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const startY = event.clientY, startHeight = height;
    const scale = handle.getBoundingClientRect().height / Math.max(1, handle.offsetHeight) || 1;
    let next = startHeight;
    const move = (moveEvent: PointerEvent) => { next = Math.round(Math.min(CHAT_MAX_HEIGHT, Math.max(CHAT_MIN_HEIGHT, startHeight - (moveEvent.clientY - startY) / scale))); setHeight(next); };
    const up = () => {
      handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up);
      try { localStorage.setItem(HEIGHT_KEY, String(next)); } catch { /* 저장소 없음 */ }
    };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", up);
  };
  return (
    <div class="hud-chat" data-testid="hud-chat">
      <div class="hud-chat-resize" onPointerDown={event => resize(event as unknown as PointerEvent)} title="끌어서 높이 조절" />
      <Tabs label="대화 탭" active={tab} onChange={setTab} tabs={[
        { id: "all", label: "전체" }, { id: "party", label: "파티" }, { id: "buddy", label: "친구" }, { id: "guild", label: "길드", disabled: true }
      ]} />
      <ChatLog social={social} tab={tab} height={height} />
      <ChatInput social={social} focusRef={focusRef} />
    </div>
  );
}

const ChatLog = memo(function ChatLog({ social, tab, height }: { social: SocialStore; tab: ChatTab; height: number }) {
  const { log } = useStore(social);
  const list = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  const lines = log.filter(line => visibleIn(tab, line));
  // 맨 아래를 보고 있을 때만 새 줄을 따라 내려간다(위로 올려 읽는 중이면 그대로 둔다).
  useLayoutEffect(() => { const element = list.current; if (element && pinned.current) element.scrollTop = element.scrollHeight; }, [lines.length, tab, height]);
  return (
    <ol class="hud-chat-log" ref={list} style={{ height: `${height}px` }} aria-live="polite" data-testid="hud-chat-log"
      onScroll={event => { const element = event.currentTarget; pinned.current = element.scrollTop + element.clientHeight >= element.scrollHeight - 4; }}>
      {lines.map(line => <ChatRow key={line.id} line={line} />)}
    </ol>
  );
});

const ChatRow = memo(function ChatRow({ line }: { line: ChatLine }) {
  const channel = String(line.channel);
  return (
    <li class={`chat-line ${CHANNEL_CLASS[channel] ?? "local"}${line.own ? " own" : ""}`}>
      {CHANNEL_PREFIX[channel] ?? ""}{line.sender ? <b>{line.sender}: </b> : null}{line.text}
    </li>
  );
});
