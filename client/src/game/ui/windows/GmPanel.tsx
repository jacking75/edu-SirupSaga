// 운영(GM) 도구 창(CL25 3번). 권한 계정(WorldAdminFull authorized·commands)에만 시스템 메뉴에 보이고, 이 파일은 그때 지연 로딩한다
// (일반 계정 번들에 넣지 않는다, registerWindows의 LazyGmPanel). 명령 목록·인자·대상 이름을 입력해 보내고 결과 줄을 보인다.
// 권한 판단과 명령 실행은 서버가 한다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import { useStore } from "../useStore";

export function GmPanelWindow({ app }: { app: App }) {
  const store = app.client.state.admin;
  const admin = useStore(store);
  const commands = (admin.full?.commands ?? []).filter((name): name is string => Boolean(name)).sort();
  const [name, setName] = useState(commands[0] ?? "");
  const [args, setArgs] = useState("");
  const [target, setTarget] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  if (!store.authorized) return <div class="gm-panel"><p class="dim">운영 권한이 없습니다.</p></div>;
  const command = commands.includes(name) ? name : commands[0];
  const busy = admin.pendingState !== "settled";
  const send = () => {
    if (!command) return;
    if (!store.submit(command, args.trim(), target.trim())) { app.ui.toasts.notice("busy"); return; }
    setHistory(current => [`${command} ${args.trim()}${target.trim() ? ` → ${target.trim()}` : ""}`, ...current].slice(0, 8));
  };
  const result = admin.lastResult;
  return (
    <div class="gm-panel" data-testid="gm-panel">
      <form class="gm-form" onSubmit={event => { event.preventDefault(); send(); }}>
        <label>명령
          <select class="input" value={command} data-testid="gm-command" onChange={event => setName((event.currentTarget as HTMLSelectElement).value)}>
            {commands.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>인자<input class="input" value={args} data-testid="gm-args" placeholder="예: 100000000" onInput={event => setArgs((event.currentTarget as HTMLInputElement).value)} onKeyDown={event => event.stopPropagation()} /></label>
        <label>대상 이름<input class="input" value={target} data-testid="gm-target" placeholder="비우면 나" onInput={event => setTarget((event.currentTarget as HTMLInputElement).value)} onKeyDown={event => event.stopPropagation()} /></label>
        <button type="submit" class="button primary" data-testid="gm-send" disabled={busy || !command}>{busy ? "처리 중…" : "실행"}</button>
      </form>
      {result && (
        <div class="gm-result" data-testid="gm-result">
          <div class={result.accepted ? "good-text" : "bad-text"}>{result.accepted ? "실행했습니다." : `거절: ${result.code}`}</div>
          <ol>{(result.lines ?? []).filter(Boolean).map((line, index) => <li key={index}>{line}</li>)}</ol>
        </div>
      )}
      {admin.pendingState === "notFound" && <div class="window-status">처리 결과를 찾지 못했습니다. <button type="button" class="button small" onClick={() => store.retry()}>다시 보내기</button> <button type="button" class="button small" onClick={() => store.cancel()}>취소</button></div>}
      {history.length > 0 && <div class="gm-history"><h4>보낸 명령</h4><ol>{history.map((line, index) => <li key={index}>{line}</li>)}</ol></div>}
    </div>
  );
}
