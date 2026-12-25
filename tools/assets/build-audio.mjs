// 자체 제작 사운드(CL16 수직 단면: 맵 BGM 2곡과 주요 효과음)를 코드로 합성해 WAV로 쓴다. 외부 자료·글꼴·네트워크를 쓰지 않는다.
//
// 계획 6.6절: 사운드는 이미지 생성 파이프라인 밖이며 자체 제작 또는 CC0만 쓴다. 이 파일이 원본(악보·음색)이고 출력은 결정적이다
// (seed 난수만 쓰므로 같은 코드면 같은 WAV). 출처 기록은 assets-src/audio/SOURCES.md.
// 출력: client/public/assets/audio/<id의 '/'를 '-'로>.<sha6>.wav (22,050Hz 모노 16bit)
//       .runtime/assets/audio-build.json { sounds: { "bgm/town-forest-1": "audio/….wav" }, files: [{ path, source }] }
// build-visual-index.mjs가 보고서를 읽어 visual index `audio`와 manifest `data`에 넣는다.
// BGM은 끝에서 넘치는 꼬리를 앞쪽에 더해 이음매 없이 반복된다.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AUDIO_BUILD_REPORT, PUBLIC_ASSETS_DIR, RUNTIME_DIR } from "./lib/common.mjs";

const RATE = 22050;
const OUT_DIR = join(PUBLIC_ASSETS_DIR, "audio");

// ---------- 기본 도구 ----------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midi = n => 440 * Math.pow(2, (n - 69) / 12);
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "C4", "F#3", "Bb2" → MIDI */
function note(name) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`음 이름 오류: ${name}`);
  return NOTE[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (Number(m[3]) + 1) * 12;
}

class Track {
  constructor(seconds) { this.data = new Float32Array(Math.ceil(seconds * RATE)); this.loopLength = this.data.length; }
  /** 반복 곡: 끝을 넘는 소리는 앞쪽으로 접는다 */
  add(start, samples, gain = 1) {
    const s0 = Math.round(start * RATE);
    for (let i = 0; i < samples.length; i++) {
      let j = s0 + i;
      if (this.wrap) j %= this.loopLength;
      if (j < this.data.length) this.data[j] += samples[i] * gain;
    }
  }
}

function env(i, n, attack, release) {
  const t = i / RATE, total = n / RATE;
  const a = attack > 0 ? Math.min(1, t / attack) : 1;
  const r = release > 0 ? Math.min(1, (total - t) / release) : 1;
  return Math.max(0, Math.min(a, r));
}

// ---------- 음색 ----------

/** 부드러운 리드: 삼각파 + 약한 비브라토 */
function lead(freq, dur, rand) {
  const n = Math.round(dur * RATE), out = new Float32Array(n);
  const vib = 5 + rand() * 0.5;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = freq * (1 + 0.004 * Math.sin(2 * Math.PI * vib * t) * Math.min(1, t / 0.25));
    phase += f / RATE;
    const p = phase % 1;
    const tri = 4 * Math.abs(p - 0.5) - 1;
    const sq = p < 0.5 ? 0.3 : -0.3;
    out[i] = (tri * 0.85 + sq * 0.15) * env(i, n, 0.015, Math.min(0.12, dur * 0.4)) * Math.exp(-t * 1.2);
  }
  return out;
}

/** 뜯는 소리(Karplus-Strong, seed 잡음) */
function pluck(freq, dur, rand, damp = 0.996) {
  const n = Math.round(dur * RATE), out = new Float32Array(n);
  const period = Math.max(2, Math.round(RATE / freq));
  const buf = new Float32Array(period);
  for (let i = 0; i < period; i++) buf[i] = rand() * 2 - 1;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const next = (idx + 1) % period;
    const v = buf[idx];
    buf[idx] = (v + buf[next]) * 0.5 * damp;
    out[i] = v * env(i, n, 0, 0.05);
    idx = next;
  }
  return out;
}

/** 베이스: 사인 + 2배음, 감쇠 */
function bass(freq, dur) {
  const n = Math.round(dur * RATE), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    out[i] = (Math.sin(2 * Math.PI * freq * t) + 0.3 * Math.sin(4 * Math.PI * freq * t)) * env(i, n, 0.01, 0.06) * Math.exp(-t * 2.2);
  }
  return out;
}

/** 패드: 살짝 어긋난 삼각파 묶음, 느린 attack, 한 극 저역 통과 */
function pad(freqs, dur) {
  const n = Math.round(dur * RATE), out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let v = 0;
    for (const f of freqs) for (const d of [-0.003, 0.003]) {
      const p = (f * (1 + d) * t) % 1;
      v += 4 * Math.abs(p - 0.5) - 1;
    }
    lp += (v / (freqs.length * 2) - lp) * 0.08;
    out[i] = lp * env(i, n, 0.35, 0.4);
  }
  return out;
}

function kick() {
  const n = Math.round(0.18 * RATE), out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    phase += (50 + 90 * Math.exp(-t * 30)) / RATE;
    out[i] = Math.sin(2 * Math.PI * phase) * Math.exp(-t * 18);
  }
  return out;
}

function hat(rand, dur = 0.035) {
  const n = Math.round(dur * RATE), out = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    out[i] = (w - prev) * Math.exp(-(i / RATE) * 90);
    prev = w;
  }
  return out;
}

function noise(rand, dur, { from = 2000, to = 400, decay = 10, attack = 0.005 } = {}) {
  const n = Math.round(dur * RATE), out = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const cut = from + (to - from) * (t / dur);
    const a = Math.min(1, 2 * Math.PI * cut / RATE);
    lp += ((rand() * 2 - 1) - lp) * a;
    out[i] = lp * Math.min(1, t / attack) * Math.exp(-t * decay);
  }
  return out;
}

function tone(dur, freqAt, { wave = "sine", decay = 6, attack = 0.004 } = {}) {
  const n = Math.round(dur * RATE), out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    phase += freqAt(t) / RATE;
    const p = phase % 1;
    const v = wave === "square" ? (p < 0.5 ? 1 : -1) * 0.5 : wave === "triangle" ? 4 * Math.abs(p - 0.5) - 1 : Math.sin(2 * Math.PI * p);
    out[i] = v * Math.min(1, t / attack) * Math.exp(-t * decay) * env(i, n, 0, 0.01);
  }
  return out;
}

function mix(dur, parts) {
  const out = new Float32Array(Math.round(dur * RATE));
  for (const [start, samples, gain = 1] of parts) {
    const s0 = Math.round(start * RATE);
    for (let i = 0; i < samples.length && s0 + i < out.length; i++) out[s0 + i] += samples[i] * gain;
  }
  return out;
}

// ---------- 곡 ----------

/**
 * 진행(코드 이름 배열, 마디당 1개)으로 곡을 만든다. 멜로디는 코드 톤과 음계에서 seed로 고른다(같은 seed면 같은 곡).
 * style: { bpm, scale(MIDI 음 집합 0~11), seed, drums, arp, leadOctave }
 */
const CHORDS = {
  C: ["C3", "E3", "G3"], Am: ["A2", "C3", "E3"], F: ["F2", "A2", "C3"], G: ["G2", "B2", "D3"], Em: ["E2", "G2", "B2"], Dm: ["D3", "F3", "A3"],
  Bb: ["Bb2", "D3", "F3"], Gm: ["G2", "Bb2", "D3"], C7: ["C3", "E3", "Bb3"]
};

function song({ bpm, progression, seed, scale, drums, arpEighths, leadOctave, swing = 0 }) {
  const rand = rng(seed);
  const beat = 60 / bpm;
  const bar = beat * 4;
  const track = new Track(bar * progression.length);
  track.wrap = true;
  progression.forEach((name, b) => {
    const chord = CHORDS[name].map(note);
    const t0 = b * bar;
    track.add(t0, pad(chord.map(m => midi(m + 12)), bar + 0.3), 0.16);
    // 베이스: 1·3박(필드는 8분)
    const bassHits = drums ? [0, 1, 1.5, 2, 3, 3.5] : [0, 2];
    for (const h of bassHits) track.add(t0 + h * beat, bass(midi(chord[0] - 12 + (h === 3.5 ? 7 : 0)), beat * 0.9), 0.32);
    // 분산 화음(뜯는 소리)
    const arp = arpEighths ?? 8;
    for (let k = 0; k < arp; k++) {
      const m = chord[k % 3] + 12 + (k >= 4 && k % 3 === 0 ? 12 : 0);
      const sw = k % 2 === 1 ? swing * beat : 0;
      track.add(t0 + k * beat / 2 + sw, pluck(midi(m), beat * 1.2, rand), 0.13);
    }
    if (drums) {
      for (const h of [0, 2]) track.add(t0 + h * beat, kick(), 0.5);
      for (let k = 0; k < 8; k++) track.add(t0 + k * beat / 2, hat(rand), k % 2 ? 0.08 : 0.12);
      track.add(t0 + 1 * beat, noise(rand, 0.12, { from: 3500, to: 1500, decay: 28 }), 0.22);
      track.add(t0 + 3 * beat, noise(rand, 0.12, { from: 3500, to: 1500, decay: 28 }), 0.22);
    }
    // 멜로디: 마디마다 리듬 패턴 하나, 강박은 코드 톤
    const patterns = [[1, 1, 1, 1], [1.5, 0.5, 1, 1], [1, 0.5, 0.5, 2], [2, 1, 1], [0.5, 0.5, 1, 0.5, 0.5, 1], [3, 1]];
    const pattern = patterns[Math.floor(rand() * patterns.length)];
    let t = 0;
    let prev = chord[2] + leadOctave;
    for (const len of pattern) {
      const strong = t === 0 || t === 2;
      let m;
      if (strong) {
        const tones = chord.map(c => c + leadOctave).flatMap(c => [c, c + 12]);
        m = tones.reduce((best, c) => Math.abs(c - prev) < Math.abs(best - prev) ? c : best, tones[0]);
      } else {
        const step = [-2, -1, 1, 2][Math.floor(rand() * 4)];
        m = prev + step;
        while (!scale.includes(((m % 12) + 12) % 12)) m += step > 0 ? 1 : -1;
      }
      if (rand() > 0.12 || strong) track.add(t0 + t * beat, lead(midi(m), len * beat * 0.95, rand), 0.26);
      prev = m;
      t += len;
    }
  });
  return track.data;
}

// ---------- 효과음 ----------

function sfx() {
  const r = rng(7);
  return {
    // 무기 휘두르기: 내려가는 바람 소리
    "sfx/swing": mix(0.2, [[0, noise(r, 0.2, { from: 5000, to: 700, decay: 14, attack: 0.02 }), 0.9]]),
    // 타격: 둔탁한 저음 + 짧은 딸깍
    "sfx/hit": mix(0.16, [[0, tone(0.16, t => 180 - 500 * t, { decay: 22 }), 0.8], [0, noise(r, 0.05, { from: 6000, to: 3000, decay: 60 }), 0.5]]),
    // 몹 쓰러짐: 내려가는 사각파 두 음
    "sfx/mob-die": mix(0.36, [[0, tone(0.16, () => midi(note("E5")), { wave: "square", decay: 8 }), 0.35], [0.14, tone(0.22, t => midi(note("A4")) * (1 - t), { wave: "square", decay: 9 }), 0.35]]),
    // 레벨업: 올라가는 화음 분산 + 반짝임
    "sfx/levelup": mix(1.2, [
      ...["C5", "E5", "G5", "C6"].map((n, i) => [i * 0.09, tone(0.7, () => midi(note(n)), { wave: "triangle", decay: 3 }), 0.4]),
      ...[0.35, 0.45, 0.55, 0.7].map((t, i) => [t, tone(0.25, () => midi(note(["E6", "G6", "C7", "E7"][i])), { decay: 14 }), 0.18])
    ]),
    // 줍기: 짧은 두 음 상승
    "sfx/pickup": mix(0.18, [[0, tone(0.08, () => midi(note("A5")), { wave: "triangle", decay: 20 }), 0.45], [0.06, tone(0.12, () => midi(note("E6")), { wave: "triangle", decay: 18 }), 0.45]]),
    // 메소: 동전 딩
    "sfx/meso": mix(0.35, [[0, tone(0.35, () => midi(note("B6")), { decay: 10 }), 0.3], [0, tone(0.35, () => midi(note("E7")), { decay: 14 }), 0.18]]),
    // 포탈: 올라가는 바람 + 사인 스윕
    "sfx/portal": mix(0.6, [[0, noise(r, 0.6, { from: 400, to: 4000, decay: 4, attack: 0.15 }), 0.5], [0, tone(0.6, t => 300 + 900 * t, { decay: 4, attack: 0.1 }), 0.25]]),
    // 점프: 짧게 올라가는 사인
    "sfx/jump": mix(0.12, [[0, tone(0.12, t => 320 + 1400 * t, { decay: 18 }), 0.4]]),
    // 드롭 떨어짐: 짧은 톡
    "sfx/drop": mix(0.1, [[0, tone(0.1, t => 900 - 2000 * t, { decay: 30 }), 0.35]]),
    // UI 클릭
    "sfx/ui-click": mix(0.04, [[0, tone(0.04, () => 1800, { decay: 80 }), 0.3]]),
    // 창 열기
    "sfx/ui-open": mix(0.12, [[0, tone(0.12, t => 600 + 1200 * t, { wave: "triangle", decay: 20 }), 0.3]]),
    // 피격(내가 맞음)
    "sfx/hurt": mix(0.2, [[0, tone(0.2, t => 260 - 600 * t, { wave: "square", decay: 14 }), 0.3], [0, noise(r, 0.1, { from: 2500, to: 600, decay: 30 }), 0.35]]),
    // ---- CL24 추가 ----
    // 두손 무기 휘두르기: 낮고 긴 바람
    "sfx/swing-heavy": mix(0.3, [[0, noise(r, 0.3, { from: 2600, to: 300, decay: 9, attack: 0.04 }), 0.95]]),
    // 활·석궁 쏘기: 시위 튕김 + 짧은 바람
    "sfx/shoot": mix(0.22, [[0, tone(0.12, t => 140 + 60 * Math.sin(t * 90), { wave: "triangle", decay: 24 }), 0.45], [0.02, noise(r, 0.18, { from: 7000, to: 2500, decay: 18 }), 0.4]]),
    // 마법: 올라가는 반짝임
    "sfx/magic": mix(0.35, [...["E6", "B6", "E7"].map((n, i) => [i * 0.05, tone(0.22, () => midi(note(n)), { decay: 12 }), 0.22]), [0, noise(r, 0.3, { from: 3000, to: 8000, decay: 10, attack: 0.05 }), 0.15]]),
    // 몹 피격(다른 사람의 타격): 가벼운 퍽
    "sfx/mob-hit": mix(0.1, [[0, tone(0.1, t => 240 - 700 * t, { decay: 30 }), 0.5], [0, noise(r, 0.04, { from: 4000, to: 1500, decay: 70 }), 0.3]]),
    // 창 닫기: 내려가는 짧은 음
    "sfx/ui-close": mix(0.1, [[0, tone(0.1, t => 1500 - 1100 * t, { wave: "triangle", decay: 24 }), 0.28]]),
    // 퀘스트 완료: 짧은 팡파르(솔-도-미-솔)
    "sfx/quest-complete": mix(0.9, ["G4", "C5", "E5", "G5"].map((n, i) => [i * 0.12, tone(i === 3 ? 0.6 : 0.16, () => midi(note(n)), { wave: "square", decay: i === 3 ? 5 : 14 }), 0.24])),
    // 메신저·귓속말 알림: 두 번 딩동
    "sfx/notify": mix(0.4, [[0, tone(0.18, () => midi(note("A5")), { decay: 12 }), 0.35], [0.14, tone(0.25, () => midi(note("E5")), { decay: 10 }), 0.35]])
  };
}

// ---------- 출력 ----------

function wav(samples, peak = 0.8) {
  let max = 0;
  for (const v of samples) max = Math.max(max, Math.abs(v));
  const gain = max > 0 ? peak / max : 1;
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * gain * 32767))), 44 + i * 2);
  return buf;
}

const MAJOR = root => [0, 2, 4, 5, 7, 9, 11].map(s => (root + s) % 12);
const sounds = {
  // 마을: 느긋한 C장조, 드럼 없음
  "bgm/town-forest-1": { samples: song({ bpm: 92, seed: 11, scale: MAJOR(0), leadOctave: 24, drums: false,
    progression: ["C", "Am", "F", "G", "C", "Em", "F", "G", "Am", "F", "C", "G", "F", "G", "C", "C"] }), peak: 0.7 },
  // 사냥터: 경쾌한 F장조, 드럼·8분 베이스
  "bgm/field-forest-1": { samples: song({ bpm: 120, seed: 23, scale: MAJOR(5), leadOctave: 24, drums: true, swing: 0.04,
    progression: ["F", "Dm", "Bb", "C", "F", "Dm", "Gm", "C", "Dm", "Bb", "F", "C", "Bb", "C", "F", "F"] }), peak: 0.7 },
  ...Object.fromEntries(Object.entries(sfx()).map(([id, samples]) => [id, { samples, peak: 0.85 }]))
};

if (existsSync(OUT_DIR)) for (const f of readdirSync(OUT_DIR)) if (f.endsWith(".wav")) rmSync(join(OUT_DIR, f));
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(RUNTIME_DIR, { recursive: true });
const report = { sounds: {}, files: [] };
let bytes = 0;
for (const [id, { samples, peak }] of Object.entries(sounds)) {
  const data = wav(samples, peak);
  const hash = createHash("sha256").update(data).digest("hex").slice(0, 6);
  const path = `audio/${id.replaceAll("/", "-")}.${hash}.wav`;
  writeFileSync(join(PUBLIC_ASSETS_DIR, path), data);
  report.sounds[id] = path;
  report.files.push({ path, source: `tools/assets/build-audio.mjs#${id}` });
  bytes += data.length;
}
writeFileSync(AUDIO_BUILD_REPORT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`사운드 ${Object.keys(sounds).length}개(BGM 2, 효과음 ${Object.keys(sounds).length - 2}), ${bytes} bytes → client/public/assets/audio`);
