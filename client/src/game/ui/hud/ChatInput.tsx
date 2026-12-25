// 채팅 입력(CL15 5번): 왼쪽 대상 선택(전체·월드·귓속말·친구·파티), 귓속말이면 받는 사람 이름.
// - 명령: `/w 이름 내용`(귓속말), `/p 내용`(파티), `/f 내용`(친구), `/a 내용`(전체), `/world 내용`(월드).
// - 보내기는 SocialUse Chat(SocialStore). 보내는 동안 입력 내용을 비우지 않고, 서버가 확정하면 비운다. 거절되면 시스템 줄로 문구를 보이고 내용을 남긴다.
// - Enter: 게임 중이면 입력창을 연다(ControlSystem → focusRef). 입력 중 Enter는 보내고 게임으로 돌아간다. Esc는 입력을 닫는다.
import { useEffect, useRef, useState } from "preact/hooks";
import { ChatChannel, SocialAction, type SocialStore } from "../../state/stores/SocialStore";
import { messageOf } from "../messages.ko";
import { useStore } from "../useStore";

export interface ParsedChat { channel: ChatChannel; text: string; target: string }

/** 입력 줄을 명령으로 푼다. 명령이 아니면 고른 대상으로 보낸다. */
export function parseChat(input: string, channel: ChatChannel, target: string): ParsedChat {
  const match = /^\/(w|p|f|a|world)\s+(.*)$/s.exec(input.trim());
  if (!match) return { channel, text: input.trim(), target };
  const rest = match[2].trim();
  switch (match[1]) {
    case "w": { const space = rest.search(/\s/); return space < 0 ? { channel: ChatChannel.Whisper, text: "", target: rest } : { channel: ChatChannel.Whisper, target: rest.slice(0, space), text: rest.slice(space).trim() }; }
    case "p": return { channel: ChatChannel.Party, text: rest, target: "" };
    case "f": return { channel: ChatChannel.Buddy, text: rest, target: "" };
    case "world": return { channel: ChatChannel.World, text: rest, target: "" };
    default: return { channel: ChatChannel.Local, text: rest, target: "" };
  }
}

export interface ChatFocus { current: (() => boolean) | null; blur: (() => boolean) | null; whisper?: ((name: string) => void) | null }

export function ChatInput({ social, focusRef }: { social: SocialStore; focusRef: ChatFocus }) {
  const { pending, lastResult, ready } = useStore(social);
  const [channel, setChannel] = useState<ChatChannel>(ChatChannel.Local);
  const [target, setTarget] = useState("");
  const [text, setText] = useState("");
  const sent = useRef<string | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  focusRef.current = () => { input.current?.focus(); return Boolean(input.current); };
  // 친구 창·플레이어 메뉴의 귓속말(CL19): 대상을 귓속말·이름으로 바꾸고 입력창을 연다.
  focusRef.whisper = name => { setChannel(ChatChannel.Whisper); setTarget(name); setTimeout(() => input.current?.focus(), 0); };
  focusRef.blur = () => { if (document.activeElement && input.current?.parentElement?.contains(document.activeElement)) { (document.activeElement as HTMLElement).blur(); return true; } return false; };
  // 보낸 요청의 결과: 확정이면 비우고, 거절이면 문구를 남긴다(입력 내용 유지).
  useEffect(() => {
    if (!lastResult || lastResult.operationId !== sent.current || lastResult.action !== SocialAction.Chat) return;
    sent.current = undefined;
    if (lastResult.accepted) setText("");
    else social.system(messageOf(lastResult.code));
  }, [lastResult]);
  const send = (): boolean => {
    const parsed = parseChat(text, channel, target);
    if (!parsed.text) return false;
    if (parsed.channel === ChatChannel.Whisper && !parsed.target) { social.system(messageOf("chatTargetRequired")); return false; }
    if (!ready) { social.system(messageOf("chatNotReady")); return false; }
    if (!social.sendChat(parsed.channel, parsed.text, parsed.target)) return false;
    sent.current = social.get().pending?.operationId;
    if (parsed.channel !== channel) setChannel(parsed.channel);
    if (parsed.channel === ChatChannel.Whisper) setTarget(parsed.target);
    // 명령으로 보낸 내용은 결과 확정 뒤 비우는 대상이 입력 줄 전체다.
    return true;
  };
  return (
    <form class="hud-chat-input" onSubmit={event => { event.preventDefault(); if (send() || !text.trim()) input.current?.blur(); }}>
      <select class="input chat-channel" value={channel} aria-label="대화 대상" onChange={event => setChannel(Number(event.currentTarget.value) as ChatChannel)}>
        <option value={ChatChannel.Local}>전체</option>
        <option value={ChatChannel.World}>월드</option>
        <option value={ChatChannel.Whisper}>귓속말</option>
        <option value={ChatChannel.Buddy}>친구</option>
        <option value={ChatChannel.Party}>파티</option>
      </select>
      {channel === ChatChannel.Whisper && <input class="input chat-target" maxLength={24} placeholder="받는 사람" value={target} onInput={event => setTarget(event.currentTarget.value)} />}
      <input ref={input} class="input chat-text" maxLength={256} autoComplete="off" placeholder="Enter로 대화" value={text} data-testid="chat-text"
        onInput={event => setText(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); input.current?.blur(); } }} />
      {pending?.action === SocialAction.Chat && <span class="chat-sending" aria-label="보내는 중" />}
    </form>
  );
}
