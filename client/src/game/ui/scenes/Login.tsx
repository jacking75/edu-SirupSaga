// 로그인(CL14 3번): 아이디·비밀번호(·2차 비밀번호 PIN), 계정 만들기(이용약관 동의·PIN 선택),
// 실패 문구(invalid_credentials·login_locked·rate_limited 등은 messages.ko). 로그인 버튼이 첫 사용자 동작이라 소리를 깨운다.
import { useState } from "preact/hooks";
import { unlockAudio } from "../../app/audioUnlock";
import { messageOf } from "../messages.ko";
import { useStore } from "../useStore";
import { run, useApp } from "./appContext";

export function Login() {
  const app = useApp();
  const notice = useStore(app.router).notice;
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [eula, setEula] = useState(false);
  const [busy, setBusy] = useState(false);
  const account = () => ({ username: username.trim(), password, pin, eulaAccepted: eula });
  const login = (event: Event) => {
    event.preventDefault();
    unlockAudio();
    void run(app, async () => {
      await app.client.session.login(account());
      setPassword(""); setPin("");
      await Promise.all([app.client.session.loadWorlds(), app.loadAppearances()]);
      app.router.go("world");
    }, setBusy);
  };
  const register = (event: Event) => {
    event.preventDefault();
    void run(app, async () => {
      await app.client.session.register(account());
      app.ui.toasts.notice("accountCreated");
      setMode("login");
    }, setBusy);
  };
  const valid = username.trim().length >= 3 && password.length >= 8 && (pin === "" || /^\d{4,6}$/.test(pin));
  return (
    <div class="lobby-center" data-testid="scene-login">
      <h1 class="logo small">Sirup<span>Saga</span></h1>
      <form class="lobby-panel narrow form" onSubmit={mode === "login" ? login : register}>
        <h2 class="window-title center">{mode === "login" ? "로그인" : "계정 만들기"}</h2>
        {notice && <p class="notice-line">{messageOf(notice.key)}</p>}
        <label>아이디<input class="input" autoComplete="username" minLength={3} maxLength={24} value={username} onInput={event => setUsername(event.currentTarget.value)} data-testid="login-id" /></label>
        <label>비밀번호<input class="input" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} maxLength={128} value={password} onInput={event => setPassword(event.currentTarget.value)} data-testid="login-password" /></label>
        <label>2차 비밀번호(PIN, 선택)<input class="input" type="password" inputMode="numeric" maxLength={6} autoComplete="off" value={pin} onInput={event => setPin(event.currentTarget.value.replace(/[^\d]/g, ""))} /></label>
        {mode === "register" && <label class="checkbox"><input type="checkbox" checked={eula} onChange={event => setEula(event.currentTarget.checked)} /> 이용약관에 동의합니다.</label>}
        <div class="modal-buttons">
          {mode === "login" ? <>
            <button type="submit" class="button primary" disabled={busy || !valid} data-testid="login-submit">로그인</button>
            <button type="button" class="button" onClick={() => setMode("register")}>계정 만들기</button>
          </> : <>
            <button type="submit" class="button primary" disabled={busy || !valid || !eula}>만들기</button>
            <button type="button" class="button" onClick={() => setMode("login")}>돌아가기</button>
          </>}
        </div>
      </form>
    </div>
  );
}
