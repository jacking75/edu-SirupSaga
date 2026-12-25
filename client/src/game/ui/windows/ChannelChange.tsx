// 채널 변경 창(CL23 1번). 메뉴 → 채널 변경. 같은 월드의 채널 목록(혼잡도)을 보이고 현재 채널을 강조한다.
// 분산 실행이면 고른 채널로 TransferUse 인계를 보내고(로딩 장면은 App이 띄운다), 단일 실행이면 저장 후 채널 선택 장면으로 간다(D1).
// 만석·점검 채널은 고를 수 없다. 서버 거절(channel_full 등)이면 현재 맵에 남고 원인을 알린다. 다른 채널로 자동 우회하지 않는다.
import { useEffect, useState } from "preact/hooks";
import type { App } from "../../app/App";
import { useUi } from "../core/GameRoot";
import { useStore } from "../useStore";

export function ChannelChangeWindow({ app }: { app: App }) {
  const ui = useUi();
  const session = useStore(app.client.session);
  const transfer = useStore(app.client.transfer);
  useStore(app.client.state.world);
  const [selected, setSelected] = useState<number | undefined>(undefined);
  const current = app.client.state.world.get().baseline?.channelId;
  useEffect(() => {
    void app.client.session.refreshChannels(false).then(channels => app.client.transfer.configure(channels)).catch(() => ui.toasts.notice("channelChangeUnavailable"));
  }, []);
  const channels = session.channels;
  const pick = channels.find(channel => channel.channelId === selected);
  const usable = (channel: typeof channels[number]) => channel.state === "open" && channel.active + channel.pending < channel.capacity && channel.channelId !== current;
  const go = () => {
    if (!pick) return;
    if (transfer.enabled) {
      if (!app.client.transfer.changeChannel(pick.channelId)) ui.toasts.notice(app.client.transfer.busy ? "busy" : "channelChangeUnavailable");
      else ui.windows.close("channelChange");
      return;
    }
    void ui.modals.confirm("채널 변경", `저장하고 채널 선택으로 이동합니다. ${pick.number}채널을 다시 골라 입장하세요.`).then(ok => { if (ok) app.leaveField("channel"); });
  };
  return (
    <div class="channel-change" data-testid="channel-change">
      <div class="channel-change-grid" role="radiogroup" aria-label="채널">
        {channels.map(channel => {
          const isCurrent = channel.channelId === current;
          const ratio = channel.capacity > 0 ? (channel.active + channel.pending) / channel.capacity : 1;
          return (
            <button key={channel.channelId} type="button" role="radio" aria-checked={channel.channelId === selected} disabled={!usable(channel)} data-testid={`change-channel-${channel.number}`}
              class={`channel-change-cell${isCurrent ? " current" : ""}${channel.channelId === selected ? " selected" : ""}`} onClick={() => setSelected(channel.channelId)}>
              <span class="channel-number">{channel.number}채널</span>
              <span class="channel-state">{isCurrent ? "현재 채널" : channel.state !== "open" ? "점검" : ratio >= 1 ? "만석" : ratio >= 0.7 ? "혼잡" : "원활"}</span>
            </button>
          );
        })}
      </div>
      {channels.length === 0 && <p class="dim">채널 목록을 받는 중입니다.</p>}
      <p class="dim">{transfer.enabled ? "고른 채널로 캐릭터와 상태를 옮깁니다. 이동하는 동안 잠시 조작할 수 없습니다." : "이 서버는 채널 이동을 지원하지 않아 저장 후 채널 선택으로 돌아갑니다."}</p>
      <div class="window-footer">
        <button type="button" class="button primary" data-testid="channel-change-go" disabled={!pick || transfer.phase !== "idle"} onClick={go}>이동</button>
      </div>
    </div>
  );
}
