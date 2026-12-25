// 공지 띠(CL15 10번, 4.1절 위쪽 중앙): WorldAdminFull의 월드 메시지와 공지·확성기를 위쪽 띠에서 오른쪽 → 왼쪽으로 흘린다.
// 새로 들어온 공지를 먼저, 그다음 이미 본 공지와 월드 메시지를 차례로 한 번씩 흘린다(한 줄 TICKER_MS).
import { useEffect, useRef, useState } from "preact/hooks";
import type { WorldNotice } from "../../state/stores/WorldNoticeStore";

export const TICKER_MS = 14000;

export function NoticeTicker({ message, notices }: { message: string; notices: readonly WorldNotice[] }) {
  const items = [...notices].sort((a, b) => Number(b.createdAt - a.createdAt)).slice(0, 5).map(notice => ({ key: notice.id, text: notice.text, megaphone: /megaphone|확성기|speaker/i.test(notice.kind) }));
  if (message) items.push({ key: `message:${message}`, text: message, megaphone: false });
  const [index, setIndex] = useState(0);
  const firstKey = useRef<string | undefined>(undefined);
  // 새 공지가 오면 처음부터 다시 흘린다.
  useEffect(() => { if (items[0]?.key !== firstKey.current) { firstKey.current = items[0]?.key; setIndex(0); } }, [items[0]?.key]);
  useEffect(() => {
    if (items.length === 0) return;
    const handle = setTimeout(() => setIndex(value => (value + 1) % items.length), TICKER_MS);
    return () => clearTimeout(handle);
  }, [index, items.length]);
  const item = items[index % Math.max(1, items.length)];
  if (!item) return null;
  return (
    <div class={`hud-ticker${item.megaphone ? " megaphone" : ""}`} data-testid="hud-ticker" role="status">
      <span key={`${item.key}:${index}`} class="hud-ticker-text" style={{ animationDuration: `${TICKER_MS}ms` }}>{item.text}</span>
    </div>
  );
}
