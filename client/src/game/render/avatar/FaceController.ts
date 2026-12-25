// 얼굴 표정 상태(CL09)다. 순수 계산이며 seed 난수만 쓴다(같은 seed·같은 시각이면 같은 표정).
// - 눈 깜박임: 3~6초 무작위 간격으로 BLINK_MS 동안 감는다.
// - 피격: HIT_FACE_MS 동안 `hit` 표정(눈 감기 + 놀란 입).
// - 표정(S8 EmotionUse 1~7 → S2 Kind5): EMOTION_MS 동안 재생한다. 피격 표정이 표정보다 우선한다.
// 값은 원작 관찰 전 자체 결정값이다.

export type FaceEyes = "open" | "blink" | "happy" | "angry";
export type FaceMouth = "default" | "smile" | "open" | "frown" | "o" | "cat";
export interface FaceState { eyes: FaceEyes; mouth: FaceMouth }

export const BLINK_MIN_MS = 3000;
export const BLINK_MAX_MS = 6000;
export const BLINK_MS = 140;
export const HIT_FACE_MS = 700;
export const EMOTION_MS = 5000;

/** F1~F7 표정(자체 결정): 1 웃음, 2 크게 웃음, 3 놀람, 4 화남, 5 슬픔, 6 장난, 7 졸림 */
export const EMOTIONS: Readonly<Record<number, FaceState>> = {
  1: { eyes: "happy", mouth: "smile" },
  2: { eyes: "happy", mouth: "open" },
  3: { eyes: "open", mouth: "o" },
  4: { eyes: "angry", mouth: "frown" },
  5: { eyes: "blink", mouth: "frown" },
  6: { eyes: "open", mouth: "cat" },
  7: { eyes: "blink", mouth: "smile" }
};

const HIT_FACE: FaceState = { eyes: "blink", mouth: "o" };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class FaceController {
  private readonly random: () => number;
  private nextBlinkMs: number;
  private hitUntil = -Infinity;
  private emotion: { state: FaceState; until: number } | null = null;

  constructor(seed: number, startMs = 0) {
    this.random = mulberry32(seed);
    this.nextBlinkMs = startMs + this.interval();
  }

  private interval(): number {
    return BLINK_MIN_MS + this.random() * (BLINK_MAX_MS - BLINK_MIN_MS);
  }

  hit(nowMs: number): void {
    this.hitUntil = nowMs + HIT_FACE_MS;
  }

  /** 표정 1~7. 범위 밖이면 무시한다. */
  emote(emotion: number, nowMs: number): void {
    const state = EMOTIONS[emotion];
    if (state) this.emotion = { state, until: nowMs + EMOTION_MS };
  }

  /** 시각을 진행하고 지금 표정을 돌려준다. 시각은 줄어들지 않는다고 본다. */
  update(nowMs: number): FaceState {
    if (nowMs < this.hitUntil) return HIT_FACE;
    if (this.emotion && nowMs < this.emotion.until) return this.emotion.state;
    this.emotion = null;
    while (nowMs >= this.nextBlinkMs + BLINK_MS) this.nextBlinkMs += BLINK_MS + this.interval();
    const blinking = nowMs >= this.nextBlinkMs;
    return { eyes: blinking ? "blink" : "open", mouth: "default" };
  }
}
