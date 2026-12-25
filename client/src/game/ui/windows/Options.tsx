// 옵션 창(CL24 사운드, CL25 화면·표시). 바꾸면 바로 적용하고 localStorage(`sirupsaga.settings`)에 저장한다.
// - 사운드: 마스터·BGM·효과음 음량, 다른 탭을 보는 동안 BGM 끄기.
// - 화면: 해상도(4.1절 옵션)·전체 화면(브라우저 Fullscreen API, 저장하지 않음)·최대 FPS.
// - 표시: 이름표(나·다른 플레이어·몹)·피해 숫자·화면 흔들림·이펙트 줄이기.
import { useEffect, useState } from "preact/hooks";
import type { App } from "../../app/App";
import { MAX_FPS_OPTIONS, type AudioSettings } from "../../app/settings";
import { RESOLUTION_OPTIONS } from "../../app/resolution";
import { useStore } from "../useStore";

const VOLUMES: { key: keyof Omit<AudioSettings, "muteWhenHidden">; label: string; test: string }[] = [
  { key: "master", label: "전체 음량", test: "sfx/levelup" },
  { key: "bgm", label: "배경 음악", test: "" },
  { key: "sfx", label: "효과음", test: "sfx/hit" }
];

export function OptionsWindow({ app }: { app: App }) {
  const settings = useStore(app.settings);
  const { audio, display } = settings;
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = () => {
    const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    void request?.catch(() => app.ui.toasts.show("이 브라우저에서는 전체 화면을 바꿀 수 없습니다."));
  };
  const check = (label: string, checked: boolean, change: (value: boolean) => void, testId: string) => (
    <label class="options-check"><input type="checkbox" checked={checked} data-testid={testId} onChange={event => change((event.currentTarget as HTMLInputElement).checked)} />{label}</label>
  );
  return (
    <div class="options-window" data-testid="options">
      <section class="options-section">
        <h4>사운드</h4>
        {VOLUMES.map(({ key, label, test }) => (
          <label key={key} class="options-row">
            <span>{label}</span>
            <input type="range" min={0} max={100} step={1} value={Math.round(audio[key] * 100)} data-testid={`volume-${key}`}
              onInput={event => app.settings.update({ audio: { [key]: Number((event.currentTarget as HTMLInputElement).value) / 100 } })}
              onChange={() => { if (test) app.audio?.playSfx(test, 0.8); }} />
            <span class="options-value">{Math.round(audio[key] * 100)}</span>
          </label>
        ))}
        {check("다른 탭을 보는 동안 배경 음악 끄기", audio.muteWhenHidden, value => app.settings.update({ audio: { muteWhenHidden: value } }), "mute-hidden")}
      </section>
      <section class="options-section">
        <h4>화면</h4>
        <label class="options-select"><span>해상도</span>
          <select class="input" value={display.resolution} data-testid="option-resolution" onChange={event => app.settings.update({ display: { resolution: (event.currentTarget as HTMLSelectElement).value } })}>
            {RESOLUTION_OPTIONS.map(option => { const value = `${option.width}x${option.height}`; return <option key={value} value={value}>{option.width} × {option.height}</option>; })}
          </select>
        </label>
        <label class="options-select"><span>최대 FPS</span>
          <select class="input" value={String(display.maxFps)} data-testid="option-fps" onChange={event => app.settings.update({ display: { maxFps: Number((event.currentTarget as HTMLSelectElement).value) } })}>
            {MAX_FPS_OPTIONS.map(value => <option key={value} value={String(value)}>{value === 0 ? "제한 없음" : `${value}`}</option>)}
          </select>
        </label>
        <div class="options-select"><span>전체 화면</span><button type="button" class="button small" data-testid="option-fullscreen" onClick={toggleFullscreen}>{fullscreen ? "창 모드로" : "전체 화면으로"}</button></div>
      </section>
      <section class="options-section">
        <h4>표시</h4>
        {check("내 이름표", display.nameTags.self, value => app.settings.update({ display: { nameTags: { self: value } } }), "tag-self")}
        {check("다른 플레이어 이름표", display.nameTags.others, value => app.settings.update({ display: { nameTags: { others: value } } }), "tag-others")}
        {check("몬스터 이름표", display.nameTags.mobs, value => app.settings.update({ display: { nameTags: { mobs: value } } }), "tag-mobs")}
        {check("피해 숫자", display.damageNumbers, value => app.settings.update({ display: { damageNumbers: value } }), "damage-numbers")}
        {check("맞을 때 화면 흔들림", display.screenShake, value => app.settings.update({ display: { screenShake: value } }), "screen-shake")}
        {check("이펙트 줄이기", display.reduceEffects, value => app.settings.update({ display: { reduceEffects: value } }), "reduce-effects")}
        {check("배경 움직임(parallax)", display.parallax, value => app.settings.update({ display: { parallax: value } }), "parallax")}
        {check("저해상도 그림(다음 접속부터)", display.lowTextures, value => app.settings.update({ display: { lowTextures: value } }), "low-textures")}
      </section>
    </div>
  );
}
