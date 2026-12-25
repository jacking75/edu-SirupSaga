// BGM·효과음 재생(CL16 최소 범위 → CL24). DOM·store를 import하지 않는다. 화면·이벤트 연결은 App·SfxTable이 한다.
//
// - 소리 ID("bgm/town-forest-1", "sfx/hit") → visual index `audio`의 WAV 경로(manifest data). 없는 ID는 조용히 넘어간다.
// - AudioContext는 첫 사용자 동작(로그인 버튼)에서 만든 공유 context(app/audioUnlock.ts) 하나를 쓴다. 없으면 아무것도 하지 않는다.
// - 음량: 마스터·BGM·SFX GainNode 세 개(master ← bgm, master ← sfx). setVolumes로 바꾼다.
// - BGM: HTMLAudioElement → MediaElementAudioSourceNode로 연결해 큰 파일을 전부 decode하지 않는다. 같은 ID면 이어서 재생하고,
//   다르면 0.8초 교차 감쇠한다. 탭이 숨겨지면(설정) BGM 음량만 0으로 줄였다가 돌아오면 복원한다.
// - 효과음: decodeAudioData한 버퍼를 캐시한다. 같은 ID는 한 프레임(16ms)에 한 번만, 동시 재생은 16개까지다.
import { resolveAssetUrl, type AssetMeta } from "../assets/AssetManifest";

export interface AudioVolumes { master: number; bgm: number; sfx: number }

export const CROSSFADE_S = 0.8;
export const SFX_FRAME_MS = 16;
export const SFX_MAX_VOICES = 16;

interface Nodes { ctx: AudioContext; master: GainNode; bgm: GainNode; sfx: GainNode }
interface BgmTrack { id: string; element: HTMLAudioElement; source: MediaElementAudioSourceNode; gain: GainNode }

export class AudioManager {
  private volumes: AudioVolumes = { master: 0.8, bgm: 0.45, sfx: 0.7 };
  private nodes: Nodes | undefined;
  private readonly buffers = new Map<string, Promise<AudioBuffer | undefined>>();
  private readonly lastPlayed = new Map<string, number>();
  private voices = 0;
  private bgm: BgmTrack | undefined;
  private wantedBgm: string | undefined;
  private hidden = false;
  private muteWhenHidden = true;

  constructor(private readonly meta: AssetMeta, private readonly context: () => AudioContext | undefined) {}

  /** 지금 재생 중인 BGM ID(개발 overlay·검증용) */
  get currentBgm(): string | undefined { return this.bgm?.id; }
  get activeVoices(): number { return this.voices; }

  setVolumes(volumes: AudioVolumes, muteWhenHidden = this.muteWhenHidden): void {
    this.volumes = { ...volumes };
    this.muteWhenHidden = muteWhenHidden;
    this.applyGains();
  }

  /** 탭 숨김(visibilitychange). 설정이 켜져 있으면 BGM만 0으로 줄인다. */
  setHidden(hidden: boolean): void { this.hidden = hidden; this.applyGains(); }

  /** BGM을 바꾼다. undefined면 멈춘다. context가 아직 없으면 원하는 곡만 기억하고 resume() 때 시작한다. */
  playBgm(id: string | undefined): void {
    this.wantedBgm = id;
    if (this.bgm?.id === id) return;
    const nodes = this.ensureNodes();
    if (!nodes) return;
    this.fadeOutBgm(nodes);
    const path = id ? this.meta.index.audio?.[id] : undefined;
    if (!id || !path || !this.meta.manifest.data?.[path]) return;
    const element = new Audio(resolveAssetUrl(this.meta.baseUrl, path));
    element.loop = true;
    element.preload = "auto";
    const source = nodes.ctx.createMediaElementSource(element);
    const gain = nodes.ctx.createGain();
    const t = nodes.ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(1, t + CROSSFADE_S);
    source.connect(gain).connect(nodes.bgm);
    this.bgm = { id, element, source, gain };
    void element.play().catch(() => undefined);
  }

  /** 사용자 동작으로 context가 생긴 뒤 부른다: 기억한 BGM을 시작한다. */
  resume(): void {
    const id = this.wantedBgm;
    if (id && this.bgm?.id !== id) this.playBgm(id);
    else if (this.bgm && this.bgm.element.paused) void this.bgm.element.play().catch(() => undefined);
  }

  /** 효과음. 같은 ID는 프레임당 한 번, 동시 16개까지. 보냈으면 true */
  playSfx(id: string, volume = 1): boolean {
    const nodes = this.ensureNodes();
    if (!nodes || nodes.ctx.state !== "running") return false;
    const now = performance.now();
    if (now - (this.lastPlayed.get(id) ?? -Infinity) < SFX_FRAME_MS || this.voices >= SFX_MAX_VOICES) return false;
    this.lastPlayed.set(id, now);
    this.voices++;
    void this.buffer(id, nodes.ctx).then(buffer => {
      if (!buffer) { this.voices--; return; }
      const gain = nodes.ctx.createGain();
      gain.gain.value = volume;
      gain.connect(nodes.sfx);
      const source = nodes.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.onended = () => { this.voices--; gain.disconnect(); };
      source.start();
    });
    return true;
  }

  /** 미리 받아 두기(맵 입장 전 로딩 등) */
  preload(ids: readonly string[]): Promise<void> {
    const ctx = this.context();
    return ctx ? Promise.all(ids.map(id => this.buffer(id, ctx))).then(() => undefined) : Promise.resolve();
  }

  private ensureNodes(): Nodes | undefined {
    const ctx = this.context();
    if (!ctx) return undefined;
    if (this.nodes?.ctx === ctx) return this.nodes;
    const master = ctx.createGain(), bgm = ctx.createGain(), sfx = ctx.createGain();
    bgm.connect(master); sfx.connect(master); master.connect(ctx.destination);
    this.nodes = { ctx, master, bgm, sfx };
    this.applyGains();
    return this.nodes;
  }

  private applyGains(): void {
    const nodes = this.nodes;
    if (!nodes) return;
    const t = nodes.ctx.currentTime;
    nodes.master.gain.setTargetAtTime(this.volumes.master, t, 0.03);
    nodes.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.03);
    nodes.bgm.gain.setTargetAtTime(this.hidden && this.muteWhenHidden ? 0 : this.volumes.bgm, t, 0.08);
  }

  private fadeOutBgm(nodes: Nodes): void {
    const old = this.bgm;
    if (!old) return;
    this.bgm = undefined;
    const t = nodes.ctx.currentTime;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setValueAtTime(old.gain.gain.value, t);
    old.gain.gain.linearRampToValueAtTime(0, t + CROSSFADE_S);
    setTimeout(() => { old.element.pause(); old.source.disconnect(); old.gain.disconnect(); old.element.removeAttribute("src"); old.element.load(); }, CROSSFADE_S * 1000 + 100);
  }

  private buffer(id: string, ctx: AudioContext): Promise<AudioBuffer | undefined> {
    let promise = this.buffers.get(id);
    if (!promise) {
      const path = this.meta.index.audio?.[id];
      promise = id === "sfx/syrup-crack" ? Promise.resolve(syrupCrack(ctx))
        : !path || !this.meta.manifest.data?.[path] ? Promise.resolve(undefined)
        : fetch(resolveAssetUrl(this.meta.baseUrl, path))
          .then(response => response.ok ? response.arrayBuffer() : Promise.reject(new Error(`소리 파일을 받지 못했다: ${path}`)))
          .then(bytes => ctx.decodeAudioData(bytes))
          .catch(error => { console.warn(error); return undefined; });
      this.buffers.set(id, promise);
    }
    return promise;
  }
}

/** 굳은 시럽이 갈라질 때의 짧은 자체 합성음이다. */
function syrupCrack(ctx: AudioContext): AudioBuffer {
  const samples = Math.floor(ctx.sampleRate * 0.16);
  const audio = ctx.createBuffer(1, samples, ctx.sampleRate);
  const channel = audio.getChannelData(0);
  for (let i = 0; i < samples; i++) {
    const t = i / ctx.sampleRate;
    const pulse = 0.6 * Math.sin(2 * Math.PI * 2180 * t) + 0.25 * Math.sin(2 * Math.PI * 3450 * t);
    channel[i] = 0.16 * Math.min(1, t * 900) * Math.exp(-37 * t) * pulse;
  }
  return audio;
}
