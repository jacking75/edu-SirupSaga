# 검증 기록 (E10)

실행한 것과 실행하지 못한 것을 나눠 적는다. 환경은 Windows 11(10.0.26200), 논리 프로세서 20개의 개발 PC 한 대, .NET SDK 10.0.4xx(런타임 10.0.14), Node.js 26, 날짜는 2026-12-25~26이다. 최종 서버 코드는 `2c500b77`이고, 그 뒤의 커밋은 문서, 실습 도구, 책만 바꾼다.

## 1. 기존 검사 (SQLite)

`dotnet build SirupSaga.slnx`(Debug·Release) 경고 0, 오류 0 뒤에 `tools/<이름>`을 `dotnet run --no-build`로 실행했다. 기준은 최종 서버 코드(`2c500b77`)이며 2026-12-26에 전체를 다시 빌드해 실행했다.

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

## 4. 실행하지 못한 것

| 항목 | 이유와 영향 |
|---|---|
| MySQL 단일·다중 노드, DB 검사의 `mysql` 모드 | 이 PC에 MySQL이 없고 DB 서버를 임의로 설치하지 않았다. SQLite와 MySQL의 결과 일치는 확인하지 않았다. 7·8장의 MySQL 서술은 코드 읽기에 근거한다 |
| 사람이 두 브라우저를 조작하는 확인 | 자동화한 브라우저 여정만 실행했다. 조작감, 화면 가독성, 보정의 눈에 띄는 정도는 판단하지 않았다 |
| 호스트가 여러 대인 분산, L4, 실제 네트워크 지연 | 모든 프로세스를 한 PC의 loopback에서 띄웠다 |
| Windows 외 OS, Node 22 | 확인하지 않았다 |
| 원본 자료 비교(`verify-content`의 원본 폴더 모드) | 원본 폴더가 없다(`NOT_CHECKED`) |
