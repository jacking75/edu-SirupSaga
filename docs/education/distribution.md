# 배포 판정표 (E03·E04)

조사일은 2026-12-25이고 2026-12-26에 저작권자의 결정을 반영했다. 검토자는 작성자(Claude Code) 한 명이며 저자 외의 검토와 법률 검토는 하지 않았다. 판정은 **유지 · 고지 후 사용 · 교체 · 제외 · 검토 보류** 중 하나다.

## 결론

- 저장소 소스로 공개하는 데 필요한 고지는 [`client/public/third-party-notices.txt`](../../client/public/third-party-notices.txt)에 있고 게임 타이틀 화면과 초대 페이지에서 열린다.
- 이번 조사에서 두 가지를 **교체**했다. 화면에 원작 영문 그대로 나오던 택시·수리 NPC 대사와, Windows 글꼴을 구운 비트맵 숫자다.
- 검토 보류였던 항목은 2026-12-26에 저작권자가 모두 결정했다. 이 결정은 법률 검토를 대신하지 않는다. 상업 출판·판매 전에 권리 전문가의 확인을 받을지는 저작권자가 정한다.

## 저작권자 결정

| 항목 | 결정(2026-12-26) | 적용 | 남는 위험 |
|---|---|---|---|
| 자체 코드·원고의 이용 조건 | 코드는 MIT, 원고는 권리 보유 | [`LICENSE`](../../LICENSE), [`LICENSE-CONTENT.md`](../../LICENSE-CONTENT.md). 게임 데이터는 코드와 함께 MIT, 그림·음원·영상은 원고와 함께 권리 보유로 나눴다 | AI 결과물의 저작권 인정 범위는 나라마다 다를 수 있다 |
| 내부 식별자의 원작 고유명 | 그대로 유지 | 변경 없음 | 코드를 읽는 독자에게 원작 이름이 보인다 |
| 퀘스트·NPC 분기 구성, 가격·수치 | 그대로 유지. 저작권자 설명: 거의 새로 다시 만들었고 프로그래밍 언어도 다르다 | 변경 없음 | 다른 언어로 옮겨 만든 것이 원작 게임의 권리에 저촉되지 않는지는 조사하지 않았다 |
| 과거 Git 이력 | 그대로 둔다 | 출판 묶음은 작업 트리의 `git archive`로 만든다 | GitHub의 과거 커밋에 원작 영문 대사, 글꼴 비트맵, 저자 PC 경로가 남는다 |
| 달팽이형·버섯형 몹 도안 | 표지·홍보물에만 쓰지 않는다 | 초대 페이지의 영상·포스터에서 해당 몹이 보이던 가장자리를 잘라 다시 인코딩했다 | 게임과 책 본문에는 남는다. 전수 유사성 검토는 하지 않았다 |

## 사용처 구분

| 기호 | 사용처 |
|---|---|
| 소 | 저장소 소스 공개 |
| 실 | 빌드한 실행 파일·클라이언트 배포 |
| 책 | 기술서 본문·그림 |
| 홍 | 표지·홍보물 |

## 코드와 의존성

| 대상(경로) | 작성자·원출처 / 취득 | 이용 조건 원문·확인 | 허용 범위 | 변경 내역 | 판정과 근거 |
|---|---|---|---|---|---|
| `src/Framework/**` | MmoLogicThreads2(Choi HeungBae) 커밋 `2d86a4d`를 벤더링, 2026 | MIT, [`src/Framework/LICENSE`](../../src/Framework/LICENSE), 2026-12-25 | 소·실·책 | 코어 구현은 유지하고 [프로젝트별 빌드 설정](../../src/Framework/README.md)에 .NET 11 대상과 패키지 버전을 반영했다 | 고지 후 사용. MIT 고지를 보존한다 |
| Valhalla에서 옮긴 규칙·수치 (`src/Shared/SirupSaga.Content`, `content/rules`) | Hucaru의 Go 서버 [`third-party/Valhalla`](../../third-party/Valhalla/LICENSE) | MIT(2018), 2026-12-25 | 소·실·책 | Go 로직·스크립트를 C#·JSON으로 옮김 | 고지 후 사용. MIT는 Valhalla의 코드에 대한 허락이며 원작 게임의 권리는 아래 "콘텐츠" 행에서 따로 다룬다 |
| NuGet 직접·전이 29종 | nuget.org 복원(저장소에 미포함) | MIT: MemoryPack 1.21.4, Microsoft.*(아래 하나 제외), SqlKata 4.0.1, MySqlConnector 2.6.2, Humanizer.Core 2.8.26, NETStandard.Library 2.0.3, System.Buffers 4.5.1, System.Memory 4.5.5, System.Numerics.Vectors 4.5.0, System.Threading.Tasks.Extensions 4.5.4. Apache-2.0: Dapper 2.0.123, SQLitePCLRaw 2.1.13. Microsoft .NET Library 약관: Microsoft.NETCore.Platforms 1.1.0. 각 nuspec의 license 값(2026-12-25), 값 없이 licenseUrl만 있는 여섯 패키지는 패키지 안의 라이선스 파일(2026-12-26) | 소(참조만) | Microsoft.Data.Sqlite 10.0.0→10.0.13(SQLitePCLRaw 취약점 NU1903 해소) | 유지. 컴파일 결과를 배포하려면 각 고지를 동봉해야 한다(고지 후 사용) |
| npm 런타임: three 0.186.1, preact 11.0.0, @preact/signals 2.11.3, signals-core 1.14.4 | npm | 모두 MIT, `package-lock.json`, 2026-12-25 | 소·실·책 | 없음 | 고지 후 사용. 전문을 고지 파일에 수록했다 |
| npm 개발 의존성: vite, typescript, rollup, esbuild 등 | npm | MIT·Apache-2.0·ISC·BSD-3-Clause | 소(참조만) | 없음 | 유지. 배포물에 포함되지 않는다 |
| 도구 전용: sharp 0.35.5(Apache-2.0), libvips(LGPL-3.0-or-later), maxrects-packer(MIT) | npm (`tools/assets`, `tools/artgen`) | `package-lock.json` | 소(참조만) | 없음 | 유지. 저장소와 배포물에 바이너리를 넣지 않는다 |
| 서버·클라이언트·도구 자체 코드와 게임 데이터 | 이 저장소 | MIT, [`LICENSE`](../../LICENSE), 2026-12-26 | 소·실·책 | — | 고지 후 사용. MIT 고지를 보존한다 |
| 기술서 원고·설계 문서·자체 그림과 음원 | 이 저장소 | 권리 보유, [`LICENSE-CONTENT.md`](../../LICENSE-CONTENT.md), 2026-12-26 | 소·책 | — | 유지. 학습용 내려받기·빌드·실행은 허용한다 |

## 콘텐츠와 명칭

| 대상(경로) | 작성자·원출처 / 취득 | 조건·확인 | 허용 범위 | 변경 내역 | 판정과 근거 |
|---|---|---|---|---|---|
| NPC 대사·안내 (`assets-src/content/npc-dialogue-ko.json`, `content/rules/npcs.json`) | 자체 한국어 문장(CL38, E04) | 자체 작성 | 소·실·책 | 2026-12-25 택시·수리 안내 영문 원문 47개 필드를 자체 문장으로 교체. 표의 키를 원문 SHA-256으로 바꿔 원문 제거 | 교체 완료. `verify-content`가 content 안의 영문 문장을 거절한다 |
| 원본 분석 기록 (`content/evidence`, `content/npc-dialogue-compilation.json`) | Valhalla 소스 분석 | Valhalla MIT | 소 | 2026-12-25 원작 영문 문장 인용을 해시 표지로 교체 | 고지 후 사용 |
| 표시 이름(맵·몹·아이템·NPC) | 자체 결정(CL32) | 자체 작성 | 소·실·책 | — | 유지. `verify-content`가 원작 지명·고유명을 검사한다 |
| 내부 식별자의 원작 고유명 (`Zakum`, `Balrog`, `Ludibrium`, `Kerning` 등의 타입·파일·DB 값) | Valhalla 명칭 | 판단 근거 없음 | 소 | CL32에서 "표시 문구만 바꾸고 식별자는 유지"로 결정 | 유지(저작권자 결정). 독자가 코드를 읽으면 보인다 |
| 숫자 ID, 퀘스트·NPC 분기 구성, 가격·수치 | Valhalla 코드와 스크립트의 구조 | Valhalla MIT | 소·실 | 문장은 자체 작성, 분기·선택지 순서는 원본과 같음 | 유지(저작권자 결정). 이름과 문장은 새로 썼고 진행 구성은 같다 |
| 맵 지형 (`assets-src/maps`) | 자체 제작 | 자체 작성 | 소·실·책 | 원본 NX 데이터 없음 | 유지 |

## 그림·음원·도표

| 대상(경로) | 작성자·원출처 / 취득 | 조건 원문·확인일 | 허용 범위 | 변경 내역 | 판정과 근거 |
|---|---|---|---|---|---|
| `assets-src/art/approved` 중 Poe API 생성 88건 | `nano-banana-2`·`nano-banana-pro`, 2026-10-04~10-06 | [Poe 약관](https://poe.com/tos)(2026-11-16 갱신): "you retain ownership of Your Content and Your Creations," 단 제3자 모델·출력의 권리를 유보. [Gemini API 추가 약관](https://aistudio.google.com/docs/terms)(2026-03-23 시행): "Google won't claim ownership over that content." 확인 2026-12-25 | 소·실·책(AI 생성 고지) | 후처리(키 색 제거·분할) | 고지 후 사용. 사람이 그린 것처럼 표시하지 않는다 |
| 같은 폴더의 Codex CLI 생성 1,253건 | Codex CLI 내장 이미지 생성, 2026-10-09~11-25 | [OpenAI 이용 약관](https://openai.com/policies/terms-of-use/)(2026-01-01 시행): "you (a) retain your ownership rights in Input and (b) own the Output." 같은 결과가 다른 이용자에게도 나올 수 있고 AI 결과를 사람이 만든 것으로 표시할 수 없다. 확인 2026-12-25. [Sharing & Publication Policy](https://openai.com/policies/sharing-publication-policy/)(2022-11-14 갱신): "Indicate that the content is AI-generated in a way no user could reasonably miss or misunderstand." 그림과 게임 저장소는 직접 언급하지 않는다. 확인 2026-12-26 | 소·실·책(AI 생성 고지) | 후처리 | 고지 후 사용 |
| 파생 그림 284건(`source: derived`) | 위 결과의 가공, 2026-10-05~10-09 | 원본 행과 동일 | 원본과 동일 | 잔여 색 제거 등 | 고지 후 사용 |
| 도안의 유사성 | 프롬프트 1,341건에 원작 이름·브랜드 없음(전수 문자열 검사). 몹·NPC 프레임 80개 표본을 눈으로 확인 | — | 소·실·책 | — | 유지. **표지·홍보물에는 달팽이형·버섯형 몹을 쓰지 않는다**(저작권자 결정). 표본에서 직접 베낀 도안은 보이지 않았으나 해당 몹은 장르의 대표작을 연상시킬 수 있다. 전수 검토는 하지 않았다 |
| 피해 숫자·물음표 (`atlas/fx-digits*`, `atlas/fallback-*`) | 자체 획 경로 | [Microsoft 글꼴 FAQ](https://learn.microsoft.com/en-us/typography/fonts/font-faq)(2024-11-19 갱신): "format conversion itself is not allowed." 확인 2026-12-25 | 소·실·책 | 2026-12-25 Arial Black·맑은 고딕 비트맵을 교체 | 교체 완료 |
| 화면 글꼴 | CSS `font-family`로 시스템 글꼴 참조 | 글꼴 파일 미포함 | 소·실 | 없음 | 유지. 책 HTML도 글꼴을 내장하지 않는다 |
| 음원 21개 (`client/public/assets/audio`) | `tools/assets/build-audio.mjs` 합성 | 자체 작성([출처 표](../../assets-src/audio/SOURCES.md)) | 소·실·책·홍 | — | 유지 |
| 설계 도표 (`docs/diagrams`), 책의 그림 | 자체 작성 Mermaid·SVG | 자체 작성 | 소·책 | — | 유지 |
| 시각 기준 화면 (`docs/verification/visual-baseline`), 책의 게임 캡처 | 이 게임의 화면 | 위 그림 행을 따른다 | 소·책(AI 생성 고지) | — | 고지 후 사용 |
| 초대 페이지 영상·그림 (`client/public/playtest`) | `syrup-bridge.mp4`·포스터·장면 그림. 장면 그림은 Codex CLI(2026-11-25) | OpenAI 행과 동일 | 소·홍 | 2026-12-26 영상·포스터의 가장자리를 잘라 달팽이형·바위 모양 몹을 제외 | 고지 후 사용. 영상의 녹화 절차 기록은 찾지 못했다 |

## 사람과 운영 기록

| 대상 | 확인 결과 | 판정 |
|---|---|---|
| 플레이테스트 기록 | 참가 기록은 `.runtime/playtest`에만 쌓이고 Git에 없다. 수집은 동의한 브라우저의 임의 UUID만 쓴다 | 유지 |
| 계정·채팅·DB 예제 | 커밋된 DB 파일이 없다. 검사 도구는 실행 때마다 가상 계정을 만든다 | 유지 |
| 비밀값 | 저장소 검색에서 API 키·개인 키 형태 문자열을 찾지 못했다 | 유지 |
| 개인 경로 | 검증 스크립트·evidence의 `C:/github_dev/SirupSaga/…`를 상대 경로로 바꿨다 | 교체 완료 |
| `AGENTS.md` | 작업 지침에 저자 PC의 사용자 폴더 경로가 있다 | `.gitattributes`의 `export-ignore`로 출판 묶음에서 제외한다 |
| `docs_working/` | 개발 중 사용하는 로컬 작업 문서다 | `.gitignore`로 Git 추적에서 제외한다 |

## 과거 Git 이력

`b64ca268`부터의 이력에는 원작 영문 대사 문장, Windows 글꼴을 구운 비트맵, 저자 PC 경로가 남아 있다. 이력 재작성은 되돌릴 수 없고 공개 저장소의 복제본에 영향을 주므로 하지 않았다. 저작권자가 2026-12-26에 이력을 그대로 두기로 했다. 출판 묶음은 이력이 아니라 작업 트리의 `git archive`로 만든다.

## 다시 확인하는 방법

```powershell
node tools/content/verify-content.mjs      # 원작 영문 문장·원작 지명 검사
node tools/verify-framework.mjs            # 프레임워크 파일과 교육판 기준 해시 대조
node tools/assets/verify-assets.mjs        # 자산 manifest 정합(tools/assets에서 npm ci 필요)
git archive HEAD --worktree-attributes | tar -t   # 출판 묶음 목록
```
