// 타이틀(CL14·4.2절): 자체 제작 글자 로고, 준비 진행(자산 메타·콘텐츠·공용 그림·배경), 버전(protocol·content hash·asset version).
// 자산 묶음이 지금 content hash로 만들어지지 않았으면 새로고침을 안내한다.
import { useStore } from "../useStore";
import { useApp } from "./appContext";

export function Title() {
  const app = useApp();
  const boot = useStore(app.boot);
  return (
    <div class="lobby-center" data-testid="scene-title">
      <h1 class="logo">Sirup<span>Saga</span></h1>
      <p class="logo-sub">시럽 사가</p>
      {boot.error ? (
        <div class="lobby-panel narrow">
          <p class="modal-text">{boot.label}<br /><span class="dim">{boot.error}</span></p>
          <div class="modal-buttons"><button type="button" class="button primary" onClick={() => location.reload()}>다시 시도</button></div>
        </div>
      ) : boot.done ? (
        <div class="lobby-panel narrow">
          {boot.assetsOutdated && <p class="modal-text bad-text" data-testid="assets-outdated">게임 파일이 최신이 아닙니다. 새로고침하세요.</p>}
          <div class="modal-buttons">
            {boot.assetsOutdated && <button type="button" class="button" onClick={() => location.reload()}>새로고침</button>}
            <button type="button" class="button primary" data-testid="title-start" onClick={() => app.router.go("login")}>시작하기</button>
          </div>
        </div>
      ) : (
        <div class="progress-block">
          <div class="progress"><div class="progress-fill" style={{ width: `${boot.progress}%` }} /></div>
          <p class="progress-label">{boot.label}</p>
        </div>
      )}
      <p class="version-line">protocol {boot.versions.protocol} · content {boot.versions.content ?? "-"} · assets {boot.versions.assets ?? "-"} · <a href="/third-party-notices.txt" target="_blank" rel="noreferrer" data-testid="notices-link">고지·크레딧</a></p>
    </div>
  );
}
