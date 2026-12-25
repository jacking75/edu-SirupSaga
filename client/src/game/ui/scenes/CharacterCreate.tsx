// 캐릭터 생성(CL14 7번): 이름 입력(중복은 생성 요청 결과로 판단), 성별·피부·얼굴·헤어·헤어 색을 좌우 화살표로 고르면
// 받침대의 미리보기 아바타가 바로 바뀐다. 선택지는 서버 appearance-options만 쓴다(헤어 ID = 형태 + 색 자리).
// 원작의 능력치 주사위는 생성 API에 없어 표시하지 않는다(범위 밖, CL14.md). 초기 장비는 서버가 준다(미리보기는 맨몸).
import { useEffect, useMemo, useState } from "preact/hooks";
import { useStore } from "../useStore";
import { run, useApp } from "./appContext";

const HAIR_COLOR_NAME: Record<number, string> = { 0: "검정", 1: "빨강", 2: "주황", 3: "금색", 4: "초록", 5: "파랑", 6: "보라", 7: "갈색" };

export function CharacterCreate() {
  const app = useApp();
  const session = useStore(app.client.session);
  const options = session.appearances;
  const hairStyles = useMemo(() => [...new Set((options?.hairs ?? []).map(hair => Math.floor(hair / 10) * 10))], [options]);
  const [name, setName] = useState("");
  const [index, setIndex] = useState({ gender: 0, skin: 0, face: 0, hairStyle: 0, hairColor: 0 });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!options) void app.loadAppearances().catch(() => undefined); }, []);
  const hairStyle = hairStyles[index.hairStyle] ?? 30000;
  const colors = (options?.hairs ?? []).filter(hair => Math.floor(hair / 10) * 10 === hairStyle).map(hair => hair % 10);
  const appearance = options && {
    gender: options.genders[index.gender] ?? 0, skin: options.skins[index.skin] ?? 0, face: options.faces[index.face] ?? 0,
    hair: hairStyle + (colors[index.hairColor % Math.max(1, colors.length)] ?? 0)
  };
  useEffect(() => {
    if (appearance) app.backdrop?.setCharacters([{ key: "create-preview", name: name.trim() || "새 캐릭터", selected: true, look: app.lookOf({ appearance }) }]);
  }, [appearance?.gender, appearance?.skin, appearance?.face, appearance?.hair, name]);
  const step = (field: keyof typeof index, count: number, delta: number) => setIndex(current => ({ ...current, [field]: (current[field] + delta + count) % Math.max(1, count) }));
  const row = (label: string, field: keyof typeof index, count: number, value: string) => (
    <div class="choice-row">
      <span class="choice-label">{label}</span>
      <button type="button" class="button small" aria-label={`${label} 이전`} onClick={() => step(field, count, -1)}>◀</button>
      <span class="choice-value" data-testid={`create-${field}`}>{value}</span>
      <button type="button" class="button small" aria-label={`${label} 다음`} onClick={() => step(field, count, 1)}>▶</button>
    </div>
  );
  const valid = name.trim().length >= 3 && name.trim().length <= 24 && Boolean(appearance);
  const create = (event: Event) => {
    event.preventDefault();
    if (!appearance || !valid) return;
    void run(app, async () => {
      await app.client.session.createCharacter({ name: name.trim(), ...appearance }, true);
      app.ui.toasts.notice("characterCreated");
      app.router.go("character");
    }, setBusy);
  };
  return (
    <div class="lobby-character" data-testid="scene-create">
      <form class="lobby-panel side form" onSubmit={create}>
        <h2 class="window-title center">캐릭터 만들기</h2>
        <label>이름<input class="input" minLength={3} maxLength={24} value={name} onInput={event => setName(event.currentTarget.value)} data-testid="create-name" /></label>
        {options ? <>
          {row("성별", "gender", options.genders.length, (options.genders[index.gender] ?? 0) === 1 ? "여성" : "남성")}
          {row("피부", "skin", options.skins.length, `${index.skin + 1}`)}
          {row("얼굴", "face", options.faces.length, `${index.face + 1}`)}
          {row("헤어", "hairStyle", hairStyles.length, `${index.hairStyle + 1}`)}
          {row("헤어 색", "hairColor", colors.length, HAIR_COLOR_NAME[colors[index.hairColor % Math.max(1, colors.length)] ?? 0] ?? "-")}
        </> : <p class="dim">외형 선택지를 받는 중입니다.</p>}
        <div class="modal-buttons">
          <button type="submit" class="button primary" disabled={!valid || busy} data-testid="create-submit">만들기</button>
          <button type="button" class="button" onClick={() => app.router.go("character")}>취소</button>
        </div>
      </form>
    </div>
  );
}
