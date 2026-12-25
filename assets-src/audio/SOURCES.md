# 사운드 출처

계획 6.6절에 따라 사운드는 자체 제작 또는 CC0 자료만 쓴다. 현재 모든 사운드는 `tools/assets/build-audio.mjs`가 코드로 합성한 자체 제작물이다. 외부 음원·샘플·글꼴·네트워크를 쓰지 않으며, seed 난수만 쓰므로 같은 코드면 같은 WAV가 나온다. 원작 음원을 쓰거나 흉내 내어 옮기지 않았다.

| 소리 ID | 용도 | 출처 | 추가 |
|---|---|---|---|
| `bgm/town-forest-1` | 마을·로비 BGM(C장조, 드럼 없음) | 자체 합성 | CL16 |
| `bgm/field-forest-1` | 사냥터 BGM(F장조, 드럼·8분 베이스) | 자체 합성 | CL16 |
| `sfx/swing` | 한손 무기 휘두르기 | 자체 합성 | CL16 |
| `sfx/hit` | 내 공격 타격 | 자체 합성 | CL16 |
| `sfx/hurt` | 내가 맞음 | 자체 합성 | CL16 |
| `sfx/mob-die` | 몹 쓰러짐 | 자체 합성 | CL16 |
| `sfx/levelup` | 레벨업 | 자체 합성 | CL16 |
| `sfx/pickup` | 아이템 줍기 | 자체 합성 | CL16 |
| `sfx/meso` | 메소 줍기 | 자체 합성 | CL16 |
| `sfx/portal` | 맵 이동 | 자체 합성 | CL16 |
| `sfx/jump` | 점프 | 자체 합성 | CL16 |
| `sfx/drop` | 드롭 떨어짐 | 자체 합성 | CL16 |
| `sfx/ui-click` | UI 버튼 | 자체 합성 | CL16 |
| `sfx/ui-open` | 창 열기 | 자체 합성 | CL16 |
| `sfx/swing-heavy` | 두손 무기 휘두르기 | 자체 합성 | CL24 |
| `sfx/shoot` | 활·석궁·원거리 스킬 | 자체 합성 | CL24 |
| `sfx/magic` | 마법 스킬·완드/스태프 | 자체 합성 | CL24 |
| `sfx/mob-hit` | 다른 사람의 몹 타격 | 자체 합성 | CL24 |
| `sfx/ui-close` | 창 닫기 | 자체 합성 | CL24 |
| `sfx/quest-complete` | 퀘스트 완료 | 자체 합성 | CL24 |
| `sfx/notify` | 귓속말·메신저 알림 | 자체 합성 | CL24 |

다시 만들기: `node tools/assets/build-audio.mjs && node tools/assets/build-visual-index.mjs`
