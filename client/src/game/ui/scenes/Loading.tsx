// 로딩(CL14 9번): SessionMachine 진행(연결·인증·MapEnter·snapshot)과 자산 준비(맵 visual·공용 atlas)·자산 store 준비를 하나의 막대로
// 보인다. 모두 끝나야 필드로 간다(App.updateLoading). 30초를 넘기면 채널 선택으로 돌아간다.
// 배경은 목적지 맵 지역의 정식 로딩 그림(ui/art/loading-<지역>.webp, export-ui-art.mjs)이고, 지역을 아직 모르면 로비 배경이 비친다.
import { useStore } from "../useStore";
import { useApp } from "./appContext";

const LOADING_ART = import.meta.glob<string>("../art/loading-*.webp", { eager: true, import: "default", query: "?url" });
/** 지역 이름 → 로딩 그림 URL */
function loadingArt(region: string | undefined): string | undefined {
  return region ? LOADING_ART[`../art/loading-${region}.webp`] : undefined;
}

export function Loading() {
  const app = useApp();
  const loading = useStore(app.loading);
  const session = useStore(app.client.session);
  const channel = session.channels.find(value => value.channelId === session.channelId);
  return (
    <div class="lobby-loading" data-testid="scene-loading" data-region={loading.region}>
      {loadingArt(loading.region) && <div class="loading-art" style={{ backgroundImage: `url("${loadingArt(loading.region)}")` }} />}
      <div class="loading-card">
        <p class="loading-map">{loading.title ?? loading.mapName ?? "맵으로 이동하는 중"}</p>
        <div class="progress"><div class="progress-fill" style={{ width: `${loading.progress}%` }} data-testid="loading-progress" data-progress={loading.progress} /></div>
        <p class="progress-label">{loading.label}{channel ? ` · ${channel.number}채널` : ""}</p>
      </div>
    </div>
  );
}

/** 필드 안에서 맵이 바뀌는 동안(포탈·부활) 새 맵 그림을 준비하는 가림막 */
export function MapLoadingOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return <div class="map-loading" data-testid="map-loading"><div class="loading-card small"><p class="progress-label">맵을 불러오는 중</p></div></div>;
}
