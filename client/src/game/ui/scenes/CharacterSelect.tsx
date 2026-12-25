// 캐릭터 선택(CL14 6번, D1 순서의 셋째 단계): 받침대 위 아바타 리그(장비 포함, 서 있는 애니메이션)와 이름 목록.
// - 장비는 GET /api/characters/{id}/inventory의 착용 칸이다. 고른 캐릭터는 이름·레벨·직업·능력치 요약을 보인다.
// - 삭제는 확인 창을 거친다. 서버 삭제 API에 PIN 확인이 없어 캐릭터 이름을 다시 입력해 확인한다(CL14.md).
//   접속 중인 캐릭터 삭제 거절(character_active)은 문구로 보인다.
// - "게임 시작"은 선택 채널 ticket(POST /api/game-tickets {worldId, characterId, channelId})이다.
// - 이전 접속의 채널 이동 복구 기록이 있으면 안내하고, 같은 캐릭터·채널이면 "이동 복구로 입장"을 보인다(CL23과 연결).
import { useEffect, useState } from "preact/hooks";
import type { CharacterView } from "../../../generated/api";
import { jobName } from "../jobNames";
import { useStore } from "../useStore";
import { run, useApp } from "./appContext";

export function CharacterSelect() {
  const app = useApp();
  const session = useStore(app.client.session);
  const [equips, setEquips] = useState<Record<string, number[]>>({});
  const [busy, setBusy] = useState(false);
  const characters = session.characters;
  // 로그인 때 받은 목록은 월드에서 나온 뒤(채널 변경·로그아웃·끊김) 레벨·HP가 예전 값이다. 화면에 들어올 때 다시 받는다(CL30에서 발견).
  useEffect(() => { void app.client.session.reloadCharacters().catch(() => undefined); }, []);
  // 착용 장비를 캐릭터마다 받는다(실패하면 장비 없이 그린다).
  useEffect(() => {
    for (const character of characters) {
      if (equips[character.characterId]) continue;
      void app.equipmentOf(character).then(list => setEquips(current => ({ ...current, [character.characterId]: list }))).catch(() => setEquips(current => ({ ...current, [character.characterId]: [] })));
    }
  }, [characters]);
  useEffect(() => {
    app.backdrop?.setCharacters(characters.map(character => ({ key: character.characterId, name: character.name, selected: character.characterId === session.characterId, look: app.lookOf(character, equips[character.characterId] ?? []) })));
  }, [characters, equips, session.characterId]);
  const selected = session.characters.find(value => value.characterId === session.characterId);
  const channel = session.channels.find(value => value.channelId === session.channelId);
  const recovery = session.recoveryTransfer;
  const recoverable = recovery && recovery.characterId === session.characterId && recovery.worldId === session.worldId && recovery.channelId === session.channelId;
  const remove = (character: CharacterView) => void (async () => {
    const name = await app.ui.modals.show<string | undefined>({
      title: "캐릭터 삭제", text: `${character.name} 캐릭터를 삭제합니다. 되돌릴 수 없습니다.\n확인하려면 캐릭터 이름을 입력하세요.`, cancel: undefined, buttons: [],
      body: close => <DeleteConfirm name={character.name} onDone={close} />
    });
    if (name !== character.name) return;
    await run(app, async () => { await app.client.session.deleteCharacter(true); app.ui.toasts.notice("characterDeleted"); }, setBusy);
  })();
  return (
    <div class="lobby-character" data-testid="scene-character">
      <div class="lobby-panel side">
        <h2 class="window-title center">캐릭터 선택</h2>
        <p class="dim">{channel ? `${channel.number}채널` : "채널 미선택"} · {characters.length}명</p>
        <ul class="char-list">
          {characters.map(character => (
            <li key={character.characterId}>
              <button type="button" class={`char-row${character.characterId === session.characterId ? " selected" : ""}`} data-testid={`character-${character.name}`}
                onClick={() => app.client.session.selectCharacter(character.characterId, true)}>
                <span>{character.name}</span><span class="dim">Lv.{character.state.level} {jobName(character.state.job)}</span>
              </button>
            </li>
          ))}
          {characters.length === 0 && <li class="dim">캐릭터가 없습니다. 새로 만드세요.</li>}
        </ul>
        <div class="modal-buttons">
          <button type="button" class="button" onClick={() => app.router.go("create")} disabled={busy}>캐릭터 만들기</button>
          <button type="button" class="button" onClick={() => selected && remove(selected)} disabled={!selected || busy}>삭제</button>
        </div>
      </div>
      {selected && (
        <div class="lobby-panel info" data-testid="character-info">
          <h3 class="window-title">{selected.name}</h3>
          <dl class="stat-grid">
            <dt>레벨</dt><dd>{selected.state.level}</dd><dt>직업</dt><dd>{jobName(selected.state.job)}</dd>
            <dt>HP</dt><dd>{selected.state.hp} / {selected.state.maxHp}</dd><dt>MP</dt><dd>{selected.state.mp} / {selected.state.maxMp}</dd>
            <dt>STR</dt><dd>{selected.state.strength}</dd><dt>DEX</dt><dd>{selected.state.dexterity}</dd>
            <dt>INT</dt><dd>{selected.state.intelligence}</dd><dt>LUK</dt><dd>{selected.state.luck}</dd>
          </dl>
        </div>
      )}
      <div class="lobby-bottom">
        {recovery && <p class="notice-line">이전 접속에서 채널 이동이 끝나지 않았습니다. 같은 캐릭터와 {recovery.channelId}채널을 고르면 이어서 입장합니다.</p>}
        <button type="button" class="button" onClick={() => app.router.go("channel")}>채널 선택</button>
        {recoverable && <button type="button" class="button" disabled={busy} onClick={() => void run(app, () => app.startGame(true), setBusy)}>이동 복구로 입장</button>}
        <button type="button" class="button primary big" data-testid="start-game" disabled={!selected || !channel || busy || session.entering}
          onClick={() => void run(app, () => app.startGame(false), setBusy)}>게임 시작</button>
      </div>
    </div>
  );
}

function DeleteConfirm({ name, onDone }: { name: string; onDone(value: string | undefined): void }) {
  const [text, setText] = useState("");
  return (
    <div>
      <input class="input" style={{ width: "100%", marginBottom: "10px" }} value={text} placeholder={name} onInput={event => setText(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === "Enter" && text === name) onDone(text); }} />
      <div class="modal-buttons">
        <button type="button" class="button primary" disabled={text !== name} onClick={() => onDone(text)}>삭제</button>
        <button type="button" class="button" onClick={() => onDone(undefined)}>취소</button>
      </div>
    </div>
  );
}
