# 검증 기록 (E10)

실행한 것과 실행하지 못한 것을 나눠 적는다. 환경은 Windows 11(10.0.26200), 논리 프로세서 20개의 개발 PC 한 대, .NET SDK 10.0.4xx(런타임 10.0.14), Node.js 26, 날짜는 2026-12-25다.

## 1. 기존 검사 (SQLite)

`dotnet build SirupSaga.slnx`(Debug·Release) 경고 0, 오류 0 뒤에 `tools/<이름>`을 `dotnet run --no-build`로 실행했다. 기준은 E07 변경을 적용한 트리(`b0ec6285`의 서버 코드)다.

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

| 항목 | 결과 | 시점 |
|---|---|---|
| 새 복제본에서 빌드·첫 접속(E02) | PASS, 두 번째 복제본에서 재현 | [environment.md](environment.md) |
| 브라우저 접속 여정 | PASS | E02 |
| 공격 추적(정상·거절·지연) | 관찰 기록 | [attack-trace.md](attack-trace.md) |
| 실패 재현 | [failures.md](failures.md) | E08 |
| 부하 측정 | [performance.md](performance.md) | E09 |

<!--verification-runtime-->

## 4. 실행하지 못한 것

| 항목 | 이유와 영향 |
|---|---|
| MySQL 단일·다중 노드, DB 검사의 `mysql` 모드 | 이 PC에 MySQL이 없고 DB 서버를 임의로 설치하지 않았다. SQLite와 MySQL의 결과 일치는 확인하지 않았다. 7·8장의 MySQL 서술은 코드 읽기에 근거한다 |
| 사람이 두 브라우저를 조작하는 확인 | 자동화한 브라우저 여정만 실행했다. 조작감, 화면 가독성, 보정의 눈에 띄는 정도는 판단하지 않았다 |
| 호스트가 여러 대인 분산, L4, 실제 네트워크 지연 | 모든 프로세스를 한 PC의 loopback에서 띄웠다 |
| Windows 외 OS, Node 22 | 확인하지 않았다 |
| 원본 자료 비교(`verify-content`의 원본 폴더 모드) | 원본 폴더가 없다(`NOT_CHECKED`) |
