// 획득 메시지 표시(4.1절, CL12 8번·CL15): 상태 패널 위 오른쪽에 아래에서 위로 쌓는다. 최대 6줄, 줄마다 4초.
// 목록 모델은 render/effects/GainMessages.ts다.
import { useEffect, useState } from "preact/hooks";
import { GAIN_LINE_MS, type GainLine, type GainMessages } from "../../render/effects/GainMessages";

export function GainLog({ gains }: { gains: GainMessages }) {
  const [lines, setLines] = useState<readonly GainLine[]>(() => gains.visible());
  useEffect(() => {
    const off = gains.subscribe(next => setLines(next));
    // 만료된 줄을 지우려고 주기적으로 다시 읽는다.
    const handle = setInterval(() => setLines(gains.visible()), 250);
    return () => { off(); clearInterval(handle); };
  }, [gains]);
  const now = performance.now();
  return (
    <ol class="gain-log" aria-live="polite">
      {lines.map(line => {
        const age = now - line.at;
        const fading = age > GAIN_LINE_MS - 600;
        return <li key={line.id} class={`gain-line gain-${line.kind}${fading ? " fading" : ""}`}>{line.text}</li>;
      })}
    </ol>
  );
}
