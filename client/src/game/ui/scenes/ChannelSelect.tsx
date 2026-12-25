// 채널 선택(CL14 5번, D1 순서의 둘째 단계): 채널마다 번호·인원 막대(population/capacity)·혼잡도 색·상태 문구.
// - 사용자가 명시적으로 고르기 전에는 "다음"이 비활성이다. 권장 채널은 표시만 하고 자동 선택하지 않는다(자동 우회 금지).
// - 열려 있는 동안 5초마다 갱신하고 마지막 갱신 시각을 보인다. 갱신해도 고른 채널은 유지한다.
// - 만석·점검·예약 만료로 돌아왔으면 그 문구를 위에 보인다.
import { useEffect, useState } from "preact/hooks";
import type { ChannelView } from "../../../generated/api";
import { messageOf, noticeText } from "../messages.ko";
import { useStore } from "../useStore";
import { recordPlaytest } from "../../playtest";
import { useApp } from "./appContext";

export const CHANNEL_REFRESH_MS = 5000;

export function ChannelSelect() {
  const app = useApp();
  const session = useStore(app.client.session);
  const scene = useStore(app.router);
  const [shown, setShown] = useState<ChannelView[]>(session.channels);
  const [refreshedAt, setRefreshedAt] = useState(() => new Date());
  // 목록을 다시 받는 동안(빈 목록) 이전 목록을 보여 깜박이지 않게 한다.
  useEffect(() => { if (session.channels.length > 0) setShown(session.channels); }, [session.channels]);
  useEffect(() => {
    const refresh = () => { void app.client.session.refreshChannels(false).then(() => setRefreshedAt(new Date())).catch(() => undefined); };
    if (session.channels.length === 0) refresh();
    const handle = setInterval(refresh, CHANNEL_REFRESH_MS);
    return () => clearInterval(handle);
  }, []);
  const world = session.worlds.find(value => value.worldId === session.worldId);
  const usable = (channel: ChannelView) => channel.state === "open" && channel.population < channel.capacity;
  const recommended = [...shown].filter(usable).sort((a, b) => a.population / a.capacity - b.population / b.capacity || a.channelId - b.channelId)[0]?.channelId;
  const selected = shown.find(channel => channel.channelId === session.channelId);
  const notice = scene.notice ? noticeText(scene.notice) : "";
  return (
    <div class="lobby-center" data-testid="scene-channel">
      <div class="lobby-panel wide">
        <h2 class="window-title center">{world?.name ?? "월드"} · 채널 선택</h2>
        {notice && <p class="notice-line bad-text" data-testid="channel-notice">{notice}</p>}
        <div class="channel-grid" role="radiogroup" aria-label="입장 채널">
          {shown.map(channel => {
            const ratio = Math.min(1, channel.population / Math.max(1, channel.capacity));
            const open = usable(channel);
            const status = channel.state !== "open" ? (channel.state === "maintenance" ? "점검" : "중단") : channel.congestion === "full" ? "만석" : channel.congestion === "busy" ? "혼잡" : "원활";
            return (
              <button key={channel.channelId} type="button" role="radio" aria-checked={channel.channelId === session.channelId} disabled={!open}
                class={`channel-cell ${channel.congestion}${channel.channelId === session.channelId ? " selected" : ""}`} data-testid={`channel-${channel.channelId}`}
                onClick={() => app.client.session.selectChannel(channel.channelId)}>
                <span class="channel-number">{channel.number}채널{channel.channelId === recommended ? <span class="badge">추천</span> : null}</span>
                <span class="population"><span style={{ width: `${(ratio * 100).toFixed(1)}%` }} /></span>
                <span class="channel-status">{status}</span>
              </button>
            );
          })}
          {shown.length === 0 && <p class="dim">채널 목록을 받는 중입니다.</p>}
        </div>
        <p class="dim refresh-line">마지막 갱신 {refreshedAt.toLocaleTimeString("ko-KR")} · 5초마다 갱신</p>
        <div class="modal-buttons">
          <button type="button" class="button" onClick={() => app.router.go("world")}>월드 선택</button>
          <button type="button" class="button primary" disabled={!selected || !usable(selected)} data-testid="channel-next"
            onClick={() => { recordPlaytest("channel_selected"); app.router.go("character"); }}>다음</button>
        </div>
      </div>
    </div>
  );
}
