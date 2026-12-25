# SirupSaga

로컬 Valhalla 글로벌 v28을 기준으로 만드는 C#/.NET 10 분산 게임 서버와 three.js 기반 2D 횡스크롤 HTML 클라이언트다. 게임 통신은 WebSocket Gateway와 MemoryPack, DB 접근은 SqlKata를 사용한다. 개발 DB는 SQLite이며 MySQL을 DI로 선택한다.

현재 사용자 지시에 따라 E2E 테스트와 P17은 작업 범위에서 제외한다. 남은 기능의 구현·코드 검토·로컬 빌드·정적 검사를 진행하고, 미실행 브라우저·서비스·DB 통합 수용은 미완료로 유지한다. 기존 실행 근거와 실패 자료는 단계별 문서에 보존한다.

P00~P07을 구현·검증했다. 콘텐츠 검사기, Gateway·MemoryPack·태스크 그래프, 계정·명시적인 채널 선택, 맵·AOI·이동·예측·포탈, 대표 몹 전투·드롭·성장, 영속 인벤토리·장비·소비·강화와 NPC·상점·창고·외형·퀘스트를 제공한다. 실제 SQLite/MySQL 서비스와 브라우저에서 재전송·응답 유실·자산 경합·재접속·서비스 재시작 복구를 확인했다. 대표 콘텐츠와 자체 재구성 수치의 결과이며 전체 원본 콘텐츠 복원 완료가 아니다.

P08의 원본146개·자체 제작 순간이동3개 스킬 효과와 전직·AP/SP·능력 UI·영속 복구를 구현했다. 개별 계산/영속 경로와 대표 실제 UI 검증은 [P08](docs_working/verification/P08.md)에 기록한다. P09 소셜과 P10 교환·개인상점·길드의 양 DB 실제 브라우저 수용, P11 분산 인계·복구 및 P13 펫·캐시 구현도 단계별 검증 문서에 기록했다. P12·P14·P15·P16의 잔여 구현과 미실행 수용은 [계획](docs/design-and-implementation-plan.md)에 구분한다. 원본 NX/WZ 없이 누락 수치·맵·상품을 직접 제작하며 정식 이미지는 현재 작업에서 제외한 P17 범위다.

후속 NPC·길드 서명·훈련/펫·10초 열차·Q03 발록·루디 상자/추첨 보상과 원본 드롭 정의를 운영 콘텐츠에 통합했다. 전체 빌드·프로토콜·SHA/참조 검사를 마쳤으며 원본 누락13개와 실제 수용 미검증은 [최종 구현 기록](docs_working/verification/P16-implementation-closeout.md)에 구분했다. 사용자 지시에 따라 E2E와 P17은 실행하지 않았다.

로그인 후 월드·캐릭터·채널을 선택해야 인게임에 들어간다. L4가 API/Gateway 연결을 분산하고, Gateway가 선택 채널의 맵을 소유한 GameNode로 게임 패킷을 중계한다.

- [설계와 단계별 구현 태스크](docs/design-and-implementation-plan.md)
- [전체·세부 서버 구조도와 태스크 그래프](docs/server-architecture.md)
- [프로토콜·DB·콘텐츠·클라이언트 계약](docs/contracts.md)
- [원본 분석·재구성 근거·미확정 범위](docs/source-analysis.md)
- [정식 게임 클라이언트 구현 계획(현대풍·Poe 경유 Gemini 그림 생성)](docs/client-implementation-plan.md)
- [설계 문서 검증 기록](docs_working/design-verification.md)
- [핵심 작업 지침](AGENTS.md)

![서버 배치 구조와 채널 분산](docs/diagrams/07-deployment.png)

![로그인 이후 채널 선택과 인게임 입장](docs/diagrams/08-channel-entry.png)

## 로컬 실행

.NET SDK10.0.400과 Node22 이상을 사용한다. 시작할 때 migration을 자동 실행하지 않는다. SQLite 기본 파일은 `.runtime/sirupsaga-p02.sqlite`이며 Git에서 제외한다.

```powershell
dotnet build SirupSaga.slnx
npm --prefix client ci
dotnet src/Server/SirupSaga.Api/bin/Debug/net10.0/SirupSaga.Api.dll --migrate
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-local.ps1 -NoBuild
npm --prefix client run dev
```

브라우저에서 `http://127.0.0.1:25041/`을 열면 정식 게임 클라이언트다(타이틀 → 로그인 → 월드 → 채널 → 캐릭터 → 필드). 채널을 고르기 전에는 입장할 수 없다. 기존 콘텐츠 검사기·테스트 도구는 `http://127.0.0.1:25041/dev/`에 있다(CL28 전환). 예전 주소 `/play/`는 같은 query로 `/`에 보낸다. 개발 장면은 `/?scene=<이름>`(map·controls·perf·physics 등, 개발 서버 전용)이다.

〈마지막 한 병〉 로컬 초대판은 .NET 빌드와 클라이언트 의존성 설치 뒤 `node tools/start-local-demo.mjs`로 실행한다. 전용 SQLite를 준비하고 `http://127.0.0.1:25041/demo/?source=invite`를 연다. [초대 플레이·관찰·집계 절차](docs_working/playtest.md)

정식 클라이언트 E2E(CL28 작성, CL30 실행): `dotnet run --project tools/SirupSaga.DbTool -- verify-sqlite-game-runtime`(MySQL은 `verify-mysql-game-runtime --connection-env <환경 변수>`)이 격리 DB·서비스·`vite --mode verification`을 띄우고 playwright-cli로 `client/scripts/game/verify-game-journey.js`를 실행한다. 시각 회귀는 `node client/scripts/game/compare-visual.mjs`(기준: `docs/verification/visual-baseline/`)다.

API 25042, Gateway 25043, 내부 TCP 25044, GameNode health 25045를 사용한다(아래 포트 표). `start-local.ps1`은 process 환경에서만 임의 service key를 공유하고 실행 PID·시각·경로를 기록한다. `stop-local.ps1`은 기록과 일치하는 서비스 프로세스를 종료한다. 실행 중 캐릭터는 UI 퇴장으로 저장한 뒤 서비스를 종료한다. 프로세스 강제 종료는 crash이며 확정 checkpoint와 SQL lease 만료/예약 회수로 복구한다.

### 포트

이 프로젝트가 여는 로컬 포트는 **25041~25049만** 쓴다(2026-10-05 사용자 결정). 새 서버·개발 서버·검증용 임시 서버도 이 범위에서 고른다.

| 포트 | 용도 |
|---|---|
| 25041 | 클라이언트 Vite dev·preview(`/` 정식 클라이언트, `/dev/` 기존 도구, CL28) |
| 25042 | API |
| 25043 | Gateway(WebSocket `/game`, Vite `/ws` 프록시 대상) |
| 25044 | GameNode(node-a) 내부 TCP |
| 25045 | GameNode(node-a) HTTP·health |
| 25046 | 분산 실행 node-b 내부 TCP |
| 25047 | 분산 실행 node-b HTTP |
| 25048 | World Coordinator |
| 25049 | 동시에 쓰지 않는 용도 공용: World 복제(`-CoordinatorReplica`), procart 도구 Vite(`tools/procart`), E2E 하네스 DB 프록시(`DbTool` 응답 유실 검사) |

MySQL은 `Database__Provider=MySql`과 `Database__ConnectionString` 환경 설정으로 선택한다. 연결 문자열에는 `UseAffectedRows=false`를 포함한다. 비밀값을 파일·명령 출력·Git에 기록하지 않는다. 기존 MySQL 서비스를 사용하며 별도 DB 서버를 설치·기동하지 않는다.

## 두 노드 분산 실행

World Coordinator와 GameNode 두 프로세스를 함께 기동한다. 두 node의 초기 맵 배치는 채널 1/2이며 SQL route가 권위다. 인게임에서 목적 채널을 직접 선택하면 같은 WebSocket에서 소유권을 인계한다. 분산 포탈·NPC 택시·다른 맵 부활도 채널을 유지한 인계 경로를 사용한다. 현재 구현과 실제 검증 범위는 [P11 영속](docs_working/verification/P11-persistence.md)과 [P11 프로세스](docs_working/verification/P11-runtime.md)에서 구분한다.

```powershell
$env:Database__Provider = 'Sqlite'
$env:Database__ConnectionString = 'Data Source=C:\github_dev\SirupSaga\.runtime\sirupsaga-distributed.sqlite'
dotnet src/Server/SirupSaga.Api/bin/Debug/net10.0/SirupSaga.Api.dll --migrate
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-distributed.ps1 -NoBuild
npm --prefix client run dev
```

`start-distributed.ps1`은 API 25042, Gateway 25043, node-a TCP 25044/HTTP 25045, node-b TCP 25046/HTTP 25047, World 25048(`-CoordinatorReplica`이면 복제 25049)을 사용한다. 환경의 DB provider/연결을 모든 프로세스가 공유하며 각 node는 별도 incarnation을 등록한다. migration은 위 명령으로 명시적으로 적용한다. 개발 서비스 키는 실행 환경으로 전달한다. 실행 기록은 기존 `stop-local.ps1`로 정리한다. UI 퇴장 저장을 먼저 확인한다. 분산 캐릭터는 SQL route가 남으므로 분산 실행으로 입장한다.

이동 중 연결이 끊기면 월드·캐릭터·확정 목적 채널을 다시 선택한다. 목적 node가 종료된 경우 `선택 채널의 이동 복구`가 원래 TransferId의 계정 소유권과 일회용 새 Gateway 세션 claim을 검사한다. 다른 채널을 자동 선택하지 않는다. 정상 연결 종료 후에는 `선택 채널 입장`으로 일반 재입장한다. 복구가 지연되면 lease와 채널 상태를 확인하고 같은 선택으로 재시도한다.

## 검증

공개 DTO를 변경한 경우 `dotnet run --project tools/SirupSaga.ProtocolTool -- generate`로 정식 TypeScript·manifest를 생성한 뒤 `check`로 비교한다. 일반 C# 빌드는 별도 `obj/typescript`를 사용하므로 클라이언트 생성물을 덮어쓰지 않는다. 아래 전체 검증 명령은 기존 개발 절차이며, 현재 작업에서는 사용자가 제외한 E2E·DB 통합·서비스·브라우저 시나리오를 실행하지 않는다.

```powershell
node tools/content/verify-content.mjs
node tools/verify-framework.mjs
dotnet run --project tools/SirupSaga.ProtocolTool -- check
node tools/verify-protocol.mjs
dotnet run --project tools/SirupSaga.RuntimeChecks --artifacts-path artifacts/runtime-build
dotnet run --project tools/SirupSaga.DbTool -- verify-sqlite
dotnet run --project tools/SirupSaga.DbTool -- verify-mysql
npm --prefix client run build
node tools/verify-physics.mjs
dotnet run --project tools/SirupSaga.MovementTool
dotnet run --project tools/SirupSaga.CombatTool
dotnet run --project tools/SirupSaga.CombatDbChecks
dotnet run --project tools/SirupSaga.CombatDbChecks -- mysql
dotnet run --project tools/SirupSaga.AbilityTool
dotnet run --project tools/SirupSaga.AbilityDbChecks -- sqlite
dotnet run --project tools/SirupSaga.AbilityDbChecks -- mysql
```

MySQL 검증 도구는 외부 환경의 연결 자격으로 `sirupsaga_verify_<random>` 또는 `sirupsaga_combat_verify_<random>` 전용 DB만 생성·검증·정리한다. 기존 애플리케이션 DB는 변경하지 않는다. 전체 서비스 실행 상태에서 `node tools/verify-transport.mjs --slow`와 실제 브라우저 검증을 수행한다. 상세 명령·결과·제한은 [P00](docs_working/verification/P00.md), [P01](docs_working/verification/P01.md), [P02](docs_working/verification/P02.md), [P03](docs_working/verification/P03.md), [P04](docs_working/verification/P04.md), [P05](docs_working/verification/P05.md)에 기록한다.
