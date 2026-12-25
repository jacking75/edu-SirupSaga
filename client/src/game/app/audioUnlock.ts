// 브라우저 자동 재생 정책: 첫 사용자 동작(로그인 버튼)에서 AudioContext를 만들고 resume한다(CL14 3번).
// 소리 재생(BGM·효과음·음량)은 CL24 AudioManager가 이 context를 이어 쓴다.
let context: AudioContext | undefined;
const unlockListeners = new Set<() => void>();

export function sharedAudioContext(): AudioContext | undefined { return context; }

/** context가 처음 생기거나 다시 resume될 때 부른다(AudioManager가 기다리던 BGM을 시작한다). */
export function onAudioUnlocked(listener: () => void): () => void {
  unlockListeners.add(listener);
  return () => unlockListeners.delete(listener);
}

export function unlockAudio(): void {
  try {
    context ??= new AudioContext();
    const ctx = context;
    const notify = () => { for (const listener of unlockListeners) listener(); };
    if (ctx.state === "suspended") void ctx.resume().then(notify);
    else notify();
  } catch {
    // 소리를 쓸 수 없는 환경이면 조용히 넘어간다.
  }
}
