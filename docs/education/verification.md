# 검증 기록 (E10)

## .NET 11 전환

SDK 11.0.100에서 `dotnet build SirupSaga.slnx --no-incremental`이 경고 0개, 오류 0개로 완료됐다. 전환 후 확인 범위는 솔루션 빌드까지다. 아래 실행·성능·안정성 기록은 모두 전환 전 결과다.

## 전환 전 검증 환경

2026-12-25~26에 Windows 11(10.0.26200), 논리 프로세서 20개의 개발 PC 한 대에서 SDK 10.0.4xx(런타임 10.0.14)와 Node.js 26을 사용했다. MySQL은 같은 PC의 8.4.9(127.0.0.1)다.

서버 코드는 두 번 확정했다. 대부분의 SQLite 결과는 `2c500b77`에서 얻었다. 그 뒤 `1441f382`가 GameNode와 Gateway의 입력 한도 처리를 고쳤고, 그 뒤 `c845887f`가 클라이언트의 401 처리를 고쳤고, 다른 커밋은 문서, 검사 도구, 실습 도구, 책만 바꾼다. 아래 표의 기준 열이 어느 코드의 결과인지 나타낸다.

## 1. 기존 검사 (SQLite)

`dotnet build SirupSaga.slnx`(Debug·Release) 경고 0, 오류 0 뒤에 `tools/<이름>`을 `dotnet run --no-build`로 실행했다. 기준은 서버 코드 `2c500b77`이며 2026-12-26에 전체를 다시 빌드해 실행했다.

| 검사 | 인자 | 결과 |
|---|---|---|
| CombatDbChecks, InventoryDbChecks, SackDbChecks, DistributedDbChecks | — | PASS |
| AbilityDbChecks | `sqlite` | PASS |
| BoatDbChecks, ChairDbChecks, EconomyDbChecks, EventDbChecks, NpcDbChecks, NpcScriptDbChecks, P14DbChecks, ReactorDbChecks, SocialDbChecks, TeleportRockDbChecks, WorldNpcDbChecks | — | PASS |
| AbilityTool, CombatTool, ItemTool, MovementTool, NpcTool, EventTool | — | PASS |
| DbTool | `verify-sqlite` | PASS |
| RuntimeChecks | 없음, `--party`, `--social` | PASS |
| ProtocolTool | `check` | PASS |

`PhysicsTool`은 말뭉치 인자가 필요해 아래의 `verify-physics`로 실행한다. SackDbChecks 가운데 몬스터가 없는 콘텐츠에 의존하는 항목은 건너뛴다.

## 2. 스크립트 검사와 클라이언트

| 명령 | 결과 |
|---|---|
| `node tools/verify-framework.mjs` | PASS, 25개 파일의 고정 SHA |
| `node tools/verify-protocol.mjs` | PASS |
| `node tools/verify-physics.mjs` | PASS, 36개 사례·855프레임의 C#/TS 일치 |
| `node tools/content/verify-content.mjs content` | PASS. 원본 비교는 `NOT_CHECKED`(원본 폴더 없음) |
| `npm run build`(client, vite 7.3.8) | PASS |
| `npm audit`(client) | 취약점 0건 |

## 3. 실제 서버와 브라우저

| 항목 | 결과 | 기준 |
|---|---|---|
| 새 복제본에서 빌드·첫 접속(E02) | PASS, 두 번째 복제본에서 재현 | [environment.md](environment.md), `9a009c5d` |
| `DbTool verify-sqlite-game-runtime`(Edge 두 창) | PASS(`game-journey-passed`). 가입·사냥·장비·NPC 퀘스트·상점·파티·거래·캐시샵·채널 이동·재접속. 상점 단계는 이동 시간 초과로 한 번 다시 시도했다 | `2c500b77` |
| `DistributedRuntimeChecks --routes --crashes` | PASS. 원본·대상·coordinator 프로세스를 실제로 종료하는 항목 포함 | `2c500b77` |
| `DistributedRuntimeChecks --commit-response-hold --supersession --instances` | PASS. 커밋 응답 지연, Gateway 종료 뒤 재입장, 옛 주인 거절 | `2c500b77` |
| `node tools/verify-transport.mjs`(`--slow` 포함) | PASS | `2c500b77` |
| `start-distributed.ps1` | 다섯 프로세스 정상, 전송 검사와 공격 추적 한 건 통과. 채널 2 이동은 위의 분산 검사가 확인한다 | `2c500b77` |
| `EventRuntimeChecks`(`EventContentRoot`, `EventArtifactsRoot` 지정) | PASS | `2c500b77` |
| `SackRuntimeChecks`(`SackContentRoot`, `SackArtifactsRoot` 지정) | PASS | `2c500b77` |
| `ServiceReplicaChecks` | PASS | `2c500b77` |
| `P14RuntimeChecks`(`P14ArtifactsRoot` 지정), 기본 실행 | PASS | `4a606fb3` |
| `P14RuntimeChecks`의 `P14RuntimeLifecycle`(4회 연속), `P14RuntimeRecovery`, `P14RuntimeGuidRecovery`, `P14RuntimeEventRecovery` | PASS | `4a606fb3` |
| 분산 구성에서 World만 종료한 뒤 새 입장 | 입장 실패(Gateway가 WebSocket을 닫음). GameNode 틱은 계속 | `2c500b77` |
| 실습 도구 `handin`, 장애 시나리오, `skill`, `shop`, `pickup`(2회), `party`, `foothold`(추가 전·후) | PASS | [failures.md](failures.md), 책 5~7장 |
| 공격 추적(정상·거절·지연) | 관찰 기록 | [attack-trace.md](attack-trace.md) |
| 부하 측정 12회 | 이동 입력 전부 수락, 초당 20.0틱 | [performance.md](performance.md) |
| 파티 의뢰 부하 4회(Graph·Single × spread·hotspot) | 이동 입력 전부 수락, 초당 20.0틱, 반납 306건씩 실패 0 | [performance.md](performance.md) 2.1절 |
| `correction` | PASS(버린 입력 뒤 125px 보정, 멈춘 뒤 차이 0) | 5장 |
| `c837b711`의 새 복제본 | 빌드 경고 0, 책 검사 PASS, 14쪽 화면 검사에서 외부 요청·오류·넘침 없음, 명암비 최소 5.38 | — |

브라우저 여정 도구는 `@playwright/cli`를 전역에서 찾는다. 다른 곳에 설치했으면 `SIRUP_PLAYWRIGHT_CLI`로 `playwright-cli.js`를 지정한다. 이번 실행은 창이 보이는 Edge였다.

`P14RuntimeChecks`는 처음에 `p14_actual_gm_native_exp_rate_two`로 실패했고 변경 전 커밋 `9a009c5d`에서도 같았다. 서버가 아니라 검사의 문제였으며 `4a606fb3`에서 고쳤다.

| 실패 | 원인 | 고친 것 |
|---|---|---|
| `gm_native_exp_rate_two` | 대기열의 가장 오래된 `WorldAdminFull`의 설정 버전으로 요청해 `world_settings_version_conflict`를 받았다 | DB의 현재 버전으로 요청 |
| 생명주기 모드의 `instance_original_query_no_rewarp` | 순간이동 응답 수정(`62a31180`) 뒤로 도착하기 시작한 첫 결과를 조회 응답으로 읽었다. 수정 전에는 그 결과가 유실됐다 | 첫 결과를 먼저 받아 확인 |
| 생명주기 모드의 `TransferResult` 시간 초과(간헐) | 운영 명령의 100ms 간격 제한(`admin_rate_limited`)에 걸렸다 | 이동 명령 앞에 160ms 대기 |

### 입력 한도 수정 뒤의 재실행

`1441f382`의 서버 코드와 클라이언트 수정 `c845887f`에서 SQLite로 다시 실행했다. 3절의 다른 항목(`EventRuntimeChecks`, `SackRuntimeChecks`, `ServiceReplicaChecks`, `P14RuntimeChecks`, `start-distributed.ps1`)은 다시 실행하지 않았다.

| 항목 | 결과 |
|---|---|
| `DistributedRuntimeChecks --routes --crashes` | PASS(111초) |
| `DistributedRuntimeChecks --commit-response-hold --supersession --instances` | PASS(57초) |
| `verify-transport.mjs`, `--slow` | 검사의 전송량을 줄인 뒤 PASS |
| `DbTool verify-sqlite-game-runtime`(headless Edge) | 검사 스크립트를 두 번 고친 뒤 PASS. 여정 10단계, 재시도 0 |

| 실패 | 원인 | 고친 것 |
|---|---|---|
| `verify-transport.mjs --slow` | 검사가 초당 약 310 KB를 보내 새 한도(64 KiB)에서 먼저 끊겼다. 수정 때 이 검사를 다시 실행하지 않아 뒤늦게 알았다 | 초당 약 59 KB로 줄인다 |
| 여정의 착용 단계 시간 초과 | 사냥터에 선 채 착용을 바꾸는 사이 캐릭터가 쓰러졌다(실패 화면으로 확인). 게임 결함이 아니다 | 마을에서 바꾸고 쓰러지면 부활해 다시 한다 |
| 여정의 사냥 중 걷기 시간 초과 | 원인은 확인하지 못했다. 캐릭터는 살아 있었고 연결은 정상이었다 | 반복문의 다른 이동처럼 다음 회차에 다시 시도한다 |
| 여정 실패 사유가 출력되지 않음 | `DbTool`이 `GAME_JOURNEY_FAILED` 진단을 읽지 않았다 | 읽어 출력한다 |

## 4. MySQL

SQLite와 같은 검사와 실습을 MySQL로 실행해 결과를 대조했다. 접속 문자열은 환경 변수로만 넘겼고 검사 도구는 전용 DB를 만들어 썼다.

| 항목 | 결과 | 기준 |
|---|---|---|
| `DbTool verify-mysql`, DB 검사 16종의 `mysql` 모드, `RuntimeChecks --cashpet-mysql` (18개) | PASS. `InventoryDbChecks`는 첫 실행이 실패해 검사를 고친 뒤 통과 | `decd010a` |
| `DistributedRuntimeChecks mysql --routes --crashes` | PASS(107초) | `1441f382` |
| `DistributedRuntimeChecks mysql --commit-response-hold --supersession --instances` | PASS(68초) | `1441f382` |
| `DbTool verify-mysql-game-runtime`(headless Edge) | PASS(`game-journey-passed`), 여정 10단계 | `1441f382` |
| 실습 `shop`, `handin`의 SQLite·MySQL 대조 | 구매 실패·중복 요청의 자산이 같고, 반납은 두 DB 모두 전부 반영되거나 전혀 반영되지 않았다. 표는 7장 | `4eda90e8` |

`handin`은 반납 확인 30ms 뒤에 접속을 끊는다. SQLite 실행은 커밋 뒤였고 MySQL 실행은 반영이 없었으며, MySQL에서 `--cut-ms 500`은 커밋 뒤였다. 두 결과 모두 원자적이었다. 영수증 0은 재로그인이 저장 커밋보다 먼저 끝나 `lease_lost`로 거절된 것이며 SQLite에서도 나온다. 두 DB의 차이로 해석하지 않는다.

| 실패 | 원인 | 고친 것 |
|---|---|---|
| `InventoryDbChecks mysql` 실패 | 검사의 가방 준비가 한 건씩 트랜잭션을 열어 캐릭터 lease 15초를 넘겼다. 서버 문제가 아니다 | 한 트랜잭션으로 넣는다(`decd010a`) |
| `handin`이 정상 지급을 `불일치`로 출력 | 레벨이 오르면 `Exp` 열이 줄어드는데 열의 증가분을 셌다. 실습 도구의 문제다 | 누적 EXP로 센다(`4eda90e8`) |

## 5. 입력 폭주 결함의 수정 확인

| 항목 | 결과 | 기준 |
|---|---|---|
| `flood`, 수정 전 | 먼저 접속한 플레이어가 끊겼다(종료 코드 1) | `decd010a` |
| `flood`, 수정 후 | PASS | `1441f382` |
| `admission` 8행 | PASS(2회) | `1441f382` |
| `RuntimeChecks`(SQLite) | PASS | `1441f382` |

## 6. AI 검토

사람의 감수와 독자 시험은 하지 않았다(2026-12-26 저작권자 결정). 작성 맥락을 공유하지 않는 AI가 검토했다.

| 검토 | 한 일 | 반영 커밋 |
|---|---|---|
| 현업 개발자 관점의 기술 감수 | 그림과 서술을 코드와 대조했고 실행은 하지 않았다. 22건. 읽기로 입력 폭주 결함을 찾았다 | `1441f382`, `d8ed92f1` |
| 입문자 관점의 새 복제본 실습 | 책 안내로 첫 실행과 장별 실습, 출판 묶음 확인 | `d8ed92f1` |
| 교정·접근성·인쇄 | 원고 전체 읽기, headless Edge로 320~1280px·다크 모드·키보드·인쇄 검사 | `623daf4a` |
| 출판 묶음 | `git archive` 묶음의 파일 대조, 비밀값·개인정보, 빌드, 링크, 라이선스 고지 | `0355b775`, `623daf4a` |
| 독자 실습 | 입문자 재시험(첫 실행·재접속)과 실패 지점을 바꾼 예측·대조, MySQL 절 따라 하기 | 이 문서를 고친 커밋 |
| 구조도 역추적 감수 | `.mmd` 9개의 화살표 120개를 코드의 호출자로 역추적했고 실행은 하지 않았다. 일치 112, 불일치 8. 빠진 흐름과 본문 서술을 합친 지적 20건을 코드·원자료로 다시 확인해 반영했다 | `801fb13d` |
| 실습 전체 재현 | 새 복제본에서 `866ec080`의 실습 시나리오 11개를 한 번씩 실행해 문서의 표와 대조했다. 모두 종료 코드 0, 표와 어긋난 관찰 없음, 문서 불일치 4건 | `0ec959c7`, `7925d6c8` |
| 학습서 개정의 초심자 검토 | AI 둘이 초심자 역할로 첫 화면~9장과 부록을 나눠 읽고 직접 고쳤다. 실습 명령은 실행하지 않았다 | `7925d6c8` |
| 개정판 화면·인쇄 검수 | 15쪽을 390px·어두운 화면·키보드·인쇄로 검사했다. 지적 8건을 반영했다 | `7925d6c8` |
| 개정판 사실 검증 | 코드 해설·그림·표·문제의 답을 코드와 대조했고 실행은 하지 않았다. 영수증 설명 등 코드와 다른 곳을 고쳤다 | `a01a761b` |
| 개정판 1장 따라 하기 | 새 복제본(`7925d6c8`)에서 AI가 차례 쪽과 1장만 보고 첫 실행, 두 창 접속, 이동 반영, 새로고침 뒤 재접속, GameNode 종료를 따라 해 모두 성공했다. 초심자가 헷갈릴 곳을 고쳤고 고친 문장은 다시 따라 하지 않았다 | `e70aec69` |
| 개정판 교정 | 원고의 오타·문체·표기·단위를 교정했다 | 이 문서를 고친 커밋 |
| 최종 묶음 확인 | `e70aec69`에서 그림·음원 원본 폴더를 뺀 `git archive` 묶음의 책 검사, 상대 링크 908개, 내장 글꼴, 비밀값, 개인정보(라이선스의 저작권자 표기만 있음)를 확인했다. 전체 묶음의 파일 대조와 빌드는 `866ec080`에서 했고 그 뒤 제품 코드는 바뀌지 않았다 | — |

2026-12-26의 학습서 개정(`7925d6c8`)은 장마다 그림, 단계별 순서도, 줄 해설 코드, 설계 참고서를 더해 분량이 장별로 2.5~4배가 됐다. 장별 예상 시간은 개정 뒤에 다시 잡았다. 본문 분당 400자, 코드 발췌 하나당 2분, 그림 하나당 1분, 실습 15~30분(AI 독자 실습에서 잰 명령 대기 시간 포함), 확인 문제와 과제 10분을 더해 15분 단위로 올림했다. 사람의 소요 시간은 재지 않았다. 개정판의 2~9장을 책만 보고 따라 하는 실습은 다시 하지 않았다(실습 명령은 바꾸지 않았다).

마지막 독자 실습에서 확인한 것은 다음과 같다. `handin --cut-ms 0`의 예측은 틀렸고 원인은 위의 재로그인이었다. Gateway를 끄면 걸은 위치가 저장되고 GameNode를 끄면 저장되지 않는다. 로그인한 접속이 해석할 수 없는 패킷을 보내면 노드의 세션만 지워지고 WebSocket은 열린 채 남는다(고치지 않았다. 브라우저 클라이언트는 `ProtocolError`를 받으면 스스로 닫는다).

## 7. 실행하지 못한 것

| 항목 | 이유와 영향 |
|---|---|
| MySQL의 부하와 장시간 실행 | 재지 않았다. 성능 수치는 SQLite 단일 구성의 것이다 |
| 사람이 두 브라우저를 조작하는 확인 | 자동화한 브라우저 여정만 실행했다. 조작감, 화면 가독성, 보정의 눈에 띄는 정도는 판단하지 않았다 |
| 호스트가 여러 대인 분산, L4, 실제 네트워크 지연 | 모든 프로세스를 한 PC의 loopback에서 띄웠다 |
| Windows 외 OS, Node 22 | 확인하지 않았다 |
| 원본 자료 비교(`verify-content`의 원본 폴더 모드) | 원본 폴더가 없다(`NOT_CHECKED`) |
