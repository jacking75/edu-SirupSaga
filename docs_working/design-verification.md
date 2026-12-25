# 설계 문서 검증 기록

- [x] 로컬 원본 코드와 SDK·Node 환경을 확인한다.
- [x] 사용자 확정 v28·2D 횡스크롤·데이터 부재를 문서에 반영한다.
- [x] 이미지 본격 제작을 마지막 P17로 옮기고 이전 단계의 테스트용 임시 리소스 기준을 반영한다.
- [x] 변경한 Mermaid를 포함한 SVG 6개를 생성하고 구조를 확인한다.
- [x] 문서 링크·단계 태스크·민감값·Git diff 공백 오류를 확인한다.
- [x] 첨부 형태의 배치도와 필수 채널 선택 계약을 문서·P02/P11 태스크에 반영한다.
- [x] PNG 8개를 본문에 삽입하고 실제 Markdown 렌더링의 이미지 로딩을 확인한다.
- [x] 최신 원본·SVG·PNG hash manifest와 문서 검사를 확정한다.

이번 작업은 설계와 구현 계획 작성이다. 실행 가능한 SirupSaga 게임 프로젝트가 아직 없으므로 게임 build/test/성능/DB 접속 성공을 주장하지 않는다. CI 생성·수정·실행·진단과 DB 마이그레이션은 수행하지 않았다. 원본 저장소를 수정하지 않았다.

## 입력 확인

- `dotnet --list-sdks`에서 10.0.400을 확인했다.
- `node --version`은 v22.17.1이다.
- Valhalla의 `README.md`, `go.mod`, `LICENSE`, `nx/*`, 주요 channel handler·script·movement·damage·SQL, NPC/event 예시를 확인했다.
- MmoLogicThreads2의 FrameDriver·StaticGraph·ExclusiveTask·WavefrontGrid·AsyncBridge·IDbProvider·DbSession·PacketHeader·MigrationSystem·복제 계약을 확인했다.
- 원본 파일 hash와 확인한 프레임워크 HEAD는 [source-analysis.md](../docs/source-analysis.md)에 기록했다.
- 웹 검색·GitHub read-only API·yt-dlp metadata로 자료 후보를 찾았다. 영상 프레임 분석·게임 이미지 제작은 수행하지 않았다.

## 초기 구조도 생성 기록

로컬 npm cache에 설치된 `@mermaid-js/mermaid-cli` 12.0.0과 `C:\Program Files\Google\Chrome\Application\chrome.exe`를 사용했다. Chrome 실행 경로를 확인하고 temp에 Puppeteer 설정을 작성했다. 첫 호출의 `-w` 옵션이 지원되지 않아 `--help`를 확인한 후 `--size 1800`으로 수정했다.

실제 생성 호출은 각 `.mmd`에 아래 형태를 사용한다.

```powershell
node <설치된 mermaid-cli/src/cli.js> -i <mmd 절대 경로> -o <svg 절대 경로> -p <temp/sirupsaga-mermaid-puppeteer.json> -b white --size 1800 --no-font-embed
```

이미지 제작 순서가 바뀐 `06-content-client.mmd`를 재생성했다. 임시 자산과 P17 정식 이미지가 같은 visual 계약으로 들어가는 PNG preview를 실제로 열어 한국어 표시·연결·텍스트 경계를 확인했다. 전체 6개 SVG는 XML 파싱과 양수 viewBox를 확인했다. 나머지 5개는 개별 PNG 육안 검증을 수행하지 않았다.

| 구조도 | Mermaid SHA-256 | SVG SHA-256 |
|---|---|---|
| 01-overall | `5f09ae5fde9688df3845407d82691f794f4197ec7ddb0799872e74f0208cb60f` | `cfe6e5c9b4c52f9c6f624706e76ce65c35e6e6179c64d41061f26f4bdd7eb020` |
| 02-gateway | `a4c8c78290e52c734b7f47ef446e8050537f56193d8059f33f7c850d63aa87f7` | `319a0d108faa3eda35f942775fff469aec0a5b223132f141b638ee4aac6b4561` |
| 03-taskgraph | `14e975070d93fae525a0537e727ed3ba887ccd9b10bbde0ffacde6b67deba1b2` | `5b7e2cd9f9664d0415aea3cbb855da599738735e7276b3f1b44d778ec4059b72` |
| 04-transfer | `b4292a7a8ecd5e01ad7f25c7b09b32b58e098b576d46cf2be515a94bd9cc5bf9` | `42766370432a1edcbde1788bfb5ae718c908d6de53684065faff34663d29efe0` |
| 05-persistence | `18743e30564e50108351bab84765faedff32cee333345e2335df9301aedb17db` | `a4fcbf1697e87a14b3ee5e2f723fde4c05699d57f923b631531c7a028bc64105` |
| 06-content-client | `bbfd3426466e37f59bb89e44a15654976e12f82c74543903b977ac126d859f69` | `6a10e5030ab2184dcad5c104d66713a82d1f11dba6e690e71dcbb23b7d1362ef` |

## 초기 문서 검사 기록

- Python 임시 검사로 로컬 Markdown 링크 31개가 실제 파일을 가리키는지 확인했다.
- P00~P17 선두 체크박스와 각 단계의 상세 태스크 4개, 구현 항목의 미완료 표시를 확인했다. 구현 태스크는 전부 미완료다.
- 신규 미추적 파일을 포함한 작성 텍스트 20개의 trailing whitespace와 connection secret 패턴을 검사했다. 오류는 없었다. AGENTS.md는 사용자 지정 지침을 포함하여 37줄이다.
- `git diff --check`는 종료 코드 0이었다. README의 Git CRLF 변환 안내는 있었으며 공백 오류는 없었다. 신규 파일은 위의 별도 텍스트 검사로 확인했다.
- Git 상태는 README 수정과 AGENTS.md/docs 신규 파일이다. commit/push는 수행하지 않았다.

## 배치 구조도·채널 선택·본문 이미지 갱신

사용자가 제공한 참고 이미지의 상단 진입·역할별 서버 묶음·VM/Docker와 호스트별 복제본·오른쪽 DB 배치를 따르는 `07-deployment.svg`를 직접 작성했다. 게임 packet은 Gateway를 거쳐 선택 채널의 GameNode로 전달하며 L4는 API/Gateway 접속만 분산한다. USER/GAME 영역은 자산 transaction을 보존하는 논리 영역으로 그렸다.

로그인 후 월드·캐릭터·채널을 명시적으로 선택하는 흐름을 `08-channel-entry.mmd`에 그렸다. 선택 누락·만석·점검·중단 시 거절과 사용자 재선택, WorldId/CharacterId/ChannelId/AdmissionId ticket 바인딩, SQL 정원 예약, 인스턴스의 ChannelId 유지, 채널 변경의 source/target 슬롯 정리를 계약과 P02/P11 태스크에 추가했다. 구현 항목은 완료로 체크하지 않았다.

이번 변경으로 `01-overall`, `02-gateway`, `04-transfer` Mermaid도 갱신하고 SVG를 재생성했다. 전체 8개 SVG를 PNG로 렌더링하여 README·설계·계약·구조도 문서 본문에서 표시한다. 현재 파일별 source/SVG/PNG SHA-256·PNG 크기·SVG viewBox는 [최신 구조도 manifest](../docs/diagrams/manifest.json)에 기록한다. 위의 초기 hash 표는 갱신 전 최초 검증 기록이다.

PNG 생성에는 npm cache의 Puppeteer 25.12.0과 로컬 Chrome을 사용했다. 임시 `sirupsaga-render-doc-diagrams.mjs`에서 SVG를 페이지에 읽고 viewBox에 맞춘 viewport·font readiness를 확인한 후 PNG screenshot을 생성했다. 텍스트/foreignObject가 바깥으로 넘치지 않는지 전체 8개를 검사했다. 게임 이미지 제작은 수행하지 않았다.

마크다운은 설치된 `marked`로 **실제 문서 내용**을 HTML로 렌더링하고 임시 localhost 서버로 읽었다. Puppeteer에서 상대 이미지 경로의 `complete/naturalWidth/naturalHeight`를 검사했다. 해당 브라우저와 localhost 서버는 확인 후 닫았다.

| 문서 | 본문 PNG 수 | 결과 |
|---|---|---|
| README.md | 2 | 정상 로딩이다 |
| docs/server-architecture.md | 8 | 정상 로딩이다 |
| docs/design-and-implementation-plan.md | 2 | 정상 로딩이다 |
| docs/contracts.md | 1 | 정상 로딩이다 |
| docs/diagrams/README.md | 2 | 정상 로딩이다 |

배치도 PNG·채널 입장 PNG와 서버 구조 문서의 렌더링 screenshot을 실제로 열어 확인했다. 서로 다른 마크다운 앱의 모든 렌더러를 실행한 것은 아니며, 본문 PNG 상대 경로를 사용하는 일반 Markdown 표현과 실제 Chromium 렌더링을 확인했다. 전체 문서의 본문 이미지는 15개이고 실제 구조도는 8개다.

최신 검사에서 로컬 링크 40개, 본문 이미지 15개, 구조도 8개의 원본/SVG/PNG, 작성 텍스트 24개와 P00~P17 미완료 태스크를 확인했다. 구조도 hash·PNG signature/크기·SVG 파싱·본문 경로·공백·connection secret 패턴 검사에 통과했다. `git diff --check`도 종료 코드 0이었다. 게임 구현·서버 설치·DB 변경·CI 작업·commit/push는 수행하지 않았다.

## 미검증 범위

서버/브라우저 실행, MemoryPack C#/TS 왕복, SQLite/MySQL 실행·분산 인계, 프레임 병렬성·성능, 콘텐츠 전체 동일성, 실제 게임 그래픽 품질은 후속 P00~P17에서 검증한다. 생성된 서버 구조도는 실행·운영 성능의 증거가 아니다.

## main 반영 전 검증

2026-10-03 12:55 KST에 원격 main을 fetch하여 로컬과 같은 초기 commit이며 양쪽 추가 commit이 없음을 확인했다. 문서 링크 40개·본문 이미지 15개·구조도 8개의 원본/SVG/PNG hash 24개·P00~P17 미완료 태스크를 다시 검증했다. 구현·DB·CI 검증은 수행하지 않았다.

Windows의 `core.autocrlf=true`에서 구조도 파일의 byte hash가 바뀌지 않도록 `.gitattributes`에 Mermaid/SVG/manifest의 `eol=lf`와 PNG binary 속성을 명시했다. Git index에 저장되는 실제 파일도 manifest와 일치하는지 확인한다. 이 절의 기록은 커밋 전 준비 결과이며 실제 push와 원격 HEAD 일치 여부는 전달 결과에 보고한다.

## 이미지 생성 경로 변경(Q04-4)

2026-10-05 01:34 KST에 `09-client-architecture.mmd`의 그림 생성 노드를 Poe API·`POE_API_KEY`로 바꾸고 SVG·PNG를 다시 만들었다. 변경 전 원본으로 Mermaid CLI 12.0.0·로컬 Chrome·`-b white --size 1800 --no-font-embed`를 실행해 기존 SVG·PNG와 같은 SHA-256이 나오는 것을 먼저 확인했다. 변경 후 PNG는 1058×1800, viewBox는 `4 4 1466.34375 2495`로 이전과 같고 새 hash는 [manifest](../docs/diagrams/manifest.json)에 기록했다. PNG를 열어 라벨을 확인했고 `git diff --check`는 통과했다. 다른 구조도와 문서 링크 전체 검사는 다시 실행하지 않았다.

## Poe 예산 상한과 절차적 임시 그림(Q04-5)

2026-10-05 Q04-5(Poe 누적 $15 상한, 예산 밖 그림은 three.js 절차적 임시 그림)에 따라 `09-client-architecture.mmd`에 `tools/procart` 노드와 atlas 연결을 추가하고 Q04-4 절과 같은 Mermaid CLI 인자로 SVG·PNG를 다시 만들었다. PNG는 1025×1800, viewBox는 `4 4 1425.96875 2503`이며 hash는 [manifest](../docs/diagrams/manifest.json)에 갱신했다. PNG를 열어 두 생성 도구 노드와 연결선 라벨을 확인했다. 다른 구조도와 문서 링크 전체 검사는 다시 실행하지 않았다.
