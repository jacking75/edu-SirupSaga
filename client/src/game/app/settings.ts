// 사용자 설정(CL24 사운드, CL25 화면·표시 옵션). 브라우저 localStorage `sirupsaga.settings`에 저장하고 시작할 때 복원한다.
// 저장소가 없거나(사생활 보호 창) 값이 깨졌으면 기본값으로 동작한다. 서버에 보내지 않는다. 전체 화면은 사용자 동작이 필요해 저장하지 않는다.
import { StoreBase } from "../state/Store";
import { RESOLUTION_OPTIONS } from "./resolution";

export interface AudioSettings { master: number; bgm: number; sfx: number; /** 탭이 숨겨지면 BGM을 끈다 */ muteWhenHidden: boolean }
export interface DisplaySettings {
  /** 논리 해상도 "1366x768"(resolution.ts 옵션) */
  resolution: string;
  nameTags: { self: boolean; others: boolean; mobs: boolean };
  damageNumbers: boolean;
  /** 내가 맞을 때 화면 흔들림 */
  screenShake: boolean;
  /** 입자·반짝임 연출 줄이기 */
  reduceEffects: boolean;
  /** 최대 FPS. 0이면 제한 없음(모니터 주사율) */
  maxFps: number;
  /** 배경 parallax(층별 다른 속도·구름 흐름). 끄면 배경 층을 화면에 고정한다(저사양·멀미 방지, CL27) */
  parallax: boolean;
  /** 저해상도 그림: 고배율 화면에서도 1x atlas를 쓴다(texture 메모리 약 1/4, 다음 접속부터, CL27) */
  lowTextures: boolean;
}
export interface Settings { audio: AudioSettings; display: DisplaySettings }

export const SETTINGS_KEY = "sirupsaga.settings";
export const MAX_FPS_OPTIONS = [0, 30, 60, 120] as const;
export const DEFAULT_SETTINGS: Settings = {
  audio: { master: 0.8, bgm: 0.45, sfx: 0.7, muteWhenHidden: true },
  display: { resolution: "1366x768", nameTags: { self: true, others: true, mobs: true }, damageNumbers: true, screenShake: true, reduceEffects: false, maxFps: 0, parallax: true, lowTextures: false }
};

const clamp01 = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
const bool = (value: unknown, fallback: boolean): boolean => typeof value === "boolean" ? value : fallback;
const object = <T>(value: unknown): Partial<T> => (value && typeof value === "object" ? value : {}) as Partial<T>;

/** 저장된 값(일부·옛 형식 포함)을 기본값과 합친다 */
export function normalizeSettings(raw: unknown): Settings {
  const value = object<Settings>(raw);
  const audio = object<AudioSettings>(value.audio), a = DEFAULT_SETTINGS.audio;
  const display = object<DisplaySettings>(value.display), d = DEFAULT_SETTINGS.display;
  const tags = object<DisplaySettings["nameTags"]>(display.nameTags);
  return {
    audio: { master: clamp01(audio.master, a.master), bgm: clamp01(audio.bgm, a.bgm), sfx: clamp01(audio.sfx, a.sfx), muteWhenHidden: bool(audio.muteWhenHidden, a.muteWhenHidden) },
    display: {
      resolution: RESOLUTION_OPTIONS.some(option => `${option.width}x${option.height}` === display.resolution) ? display.resolution! : d.resolution,
      nameTags: { self: bool(tags.self, d.nameTags.self), others: bool(tags.others, d.nameTags.others), mobs: bool(tags.mobs, d.nameTags.mobs) },
      damageNumbers: bool(display.damageNumbers, d.damageNumbers), screenShake: bool(display.screenShake, d.screenShake), reduceEffects: bool(display.reduceEffects, d.reduceEffects),
      maxFps: (MAX_FPS_OPTIONS as readonly number[]).includes(display.maxFps as number) ? display.maxFps! : d.maxFps,
      parallax: bool(display.parallax, d.parallax), lowTextures: bool(display.lowTextures, d.lowTextures)
    }
  };
}

export class SettingsStore extends StoreBase<Settings> {
  constructor(private readonly storage: Pick<Storage, "getItem" | "setItem"> | undefined = safeStorage()) {
    super(DEFAULT_SETTINGS);
    try { this.state = normalizeSettings(JSON.parse(this.storage?.getItem(SETTINGS_KEY) ?? "null")); } catch { this.state = DEFAULT_SETTINGS; }
  }

  update(patch: { audio?: Partial<AudioSettings>; display?: Partial<Omit<DisplaySettings, "nameTags">> & { nameTags?: Partial<DisplaySettings["nameTags"]> } }): void {
    const display = { ...this.state.display, ...patch.display, nameTags: { ...this.state.display.nameTags, ...patch.display?.nameTags } };
    const next = normalizeSettings({ audio: { ...this.state.audio, ...patch.audio }, display });
    this.publish(next);
    try { this.storage?.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* 저장소 없음: 이번 실행에만 적용 */ }
  }
}

function safeStorage(): Storage | undefined {
  try { return typeof localStorage !== "undefined" ? localStorage : undefined; } catch { return undefined; }
}
