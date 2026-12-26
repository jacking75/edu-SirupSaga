# 성능 측정 (E09)

현재 프로젝트는 .NET 11을 대상으로 한다. 아래 수치는 전환 전에 개발 PC 한 대에서 측정했다. .NET 11에서는 성능을 다시 측정하지 않았다. 이 수치로 운영 용량이나 동시 접속 한도를 판단할 수 없다.

## 1. 측정 조건

| 항목 | 값 |
|---|---|
| 측정 코드 | `2c500b77`의 서버 코드 + Release 빌드 |
| 하드웨어 | Intel Core i7-13700H(논리 프로세서 20), 메모리 32 GB, Windows 11 |
| 측정 당시 런타임 | 10.0.14, 기본 ThreadPool 설정 |
| DB | SQLite 단일 구성, 매 실행 전 초기화 |
| 입력 | 봇 96개, seed 1, `Frame__VerificationSeed=1` |
| 맵 분포 | `spread`: 맵 3개에 32개씩. `hotspot`: `100000000` 한 맵의 x 80~199 |
| 봇 행동 | 50ms마다 이동 입력, 0.5초마다 방향 전환, 약 0.6초마다 75% 확률로 공격. 죽지 않도록 HP 5000 |
| 구간 | 준비 10초, 측정 30초, 조합마다 3회 |
| 관측 | `Frame__Profile=true`, GameNode `GET /performance` |
| 간섭 | 같은 PC에서 다른 프로젝트의 시험과 벤치마크가 함께 돌고 있었다. 통제하지 못했다. |
| 원자료 | [load-baseline.csv](data/load-baseline.csv)(틱별 표본). 실행별 요약은 `.runtime/load/base-*`(Git에 넣지 않는다) |

재현 명령은 다음과 같다.

```powershell
$env:Frame__Profile = 'true'; $env:Frame__VerificationSeed = '1'
$env:Api__AuthRequestsPerMinute = '100000'; $env:Api__TicketRequestsPerMinute = '100000'
dotnet build SirupSaga.slnx -c Release
tools/stop-local.ps1; tools/reset-practice-db.ps1
tools/start-local.ps1 -NoBuild -Configuration Release -FrameMode Graph
dotnet run -c Release --no-build --project tools/SirupSaga.PracticeClient -- load --layout spread --bots 96 --warmup 10 --seconds 30 --seed 1 --label spread-graph
```

## 2. 기준 측정

값은 3회의 중앙값이다. 시간 단위는 ms이고 틱 예산은 50ms다. 12회 모두 이동 입력이 전부 수락됐고 초당 20.0틱이었다.

| 실행기 | 분포 | frame p50 | p95 | p99 (3회 범위) | 50ms 초과 틱(회차별) | 송신 메시지/틱 | 송신 KiB/틱 | actor 변화분/틱 |
|---|---|---:|---:|---|---|---:|---:|---:|
| Graph | spread | 2.35 | 5.66 | 7.77 (7.43~8.34) | 0, 0, 0 | 357 | 482 | 2230 |
| Single | spread | 2.82 | 6.01 | 8.64 (8.40~8.83) | 0, 0, 0 | 357 | 481 | 2224 |
| Graph | hotspot | 3.77 | 7.51 | 9.34 (9.18~10.31) | 0, 0, 0 | 662 | 1489 | 8297 |
| Single | hotspot | 3.74 | 7.97 | 10.43 (10.20~10.50) | 0, 0, 0 | 662 | 1489 | 8296 |

페이즈별 값(p50 / p99)은 다음과 같다.

| 실행기 | 분포 | 0 Admin | B Spatial | D Deliver | B 작업 합 p50 | B 임계 경로 p50 | B 동시 워커 최대(회차별) |
|---|---|---|---|---|---:|---:|---|
| Graph | spread | 0.67 / 1.07 | 0.44 / 3.62 | 0.90 / 5.15 | 1.27 | 0.27 | 8, 8, 8 |
| Single | spread | 0.67 / 1.10 | 0.96 / 4.17 | 0.82 / 4.68 | 0.95 | 0.22 | 1 |
| Graph | hotspot | 0.59 / 0.91 | 0.98 / 5.08 | 1.86 / 6.37 | 0.90 | 0.90 | 5, 5, 5 |
| Single | hotspot | 0.58 / 0.92 | 0.86 / 4.78 | 1.99 / 8.15 | 0.86 | 0.85 | 1 |

GC 횟수(30초, gen0)는 `spread` 65~77회, `hotspot` 165~185회였고 gen2는 각각 12~20회, 51~66회였다. 틱당 평균 프로세스 할당은 `spread` 약 6MiB, `hotspot` 약 10~12MiB였다(`GC.GetTotalAllocatedBytes(false)` 근사값).

GameNode에서 진행 중인 저장 작업 수(`ioInFlight`, 상한 1024)는 다음과 같다. 틱마다 한 번 읽은 값이며 p50·p99는 3회의 중앙값, 최대는 3회 중 가장 큰 값이다.

| 실행기 | 분포 | p50 | p99 | 최대 |
|---|---|---:|---:|---:|
| Graph | spread | 14 | 45 | 70 |
| Graph | hotspot | 14 | 40 | 53 |
| Single | spread | 15 | 44 | 84 |
| Single | hotspot | 14 | 42 | 52 |

상한의 10%에 못 미친다. 저장 작업이 상한 때문에 밀린 구간은 이 조건에서 없었다.

읽는 방법:

- `spread`에서 Graph는 B p50을 0.96ms에서 0.44ms로, 틱 p50을 2.82ms에서 2.35ms로 줄였다. 틱 p99의 3회 범위(7.43~8.34ms와 8.40~8.83ms)도 겹치지 않는다.
- `hotspot`에서는 B 임계 경로가 작업 합과 같다. section이 순서대로 실행되므로 B에 병렬화 이득이 없다. 틱 p99 차이는 실행기 선택과 무관한 D에서 나오므로 Graph의 효과라고 말하지 않는다.
- 모든 조합에서 p99가 틱 예산 50ms보다 훨씬 작고 50ms를 넘긴 틱이 없다.

이 표보다 먼저 잰 12회는 버렸다. 봇이 도중에 죽어 이동 입력이 거절됐는데 수락 여부를 확인하지 않았다. 부하 도구는 이제 수락 수와 틱 진행을 함께 남긴다.

## 2.1 종합 과제의 반복 부하 (파티 의뢰)

`load --quest`는 반납 과제를 반복한다. 봇 48개가 둘씩 파티를 맺어 사냥하고, 6개가 제작 NPC에게 껍질을 계속 반납한다. 콘텐츠는 `collect-handin.mjs` 후보다. 준비 5초, 측정 20초, **조합마다 1회**(2026-12-26)이므로 편차를 알 수 없다.

| 실행기 | 분포 | frame p50 / p99 | B p50 / p99 | 처치(준비 포함) | 반납 성공 / 실패 |
|---|---|---|---|---:|---|
| Graph | spread | 1.62 / 6.22 | 0.36 / 3.38 | 26 | 306 / 0 |
| Single | spread | 1.75 / 7.14 | 0.51 / 3.37 | 28 | 306 / 0 |
| Graph | hotspot | 1.77 / 7.50 | 0.66 / 5.13 | 5 | 306 / 0 |
| Single | hotspot | 1.69 / 6.30 | 0.49 / 3.19 | 5 | 306 / 0 |

하드웨어는 1절과 같고 seed 1이다. 측정한 커밋과 DB 구성은 기록하지 않았다. 원자료는 [load-quest.csv](data/load-quest.csv)(틱별 표본)와 [load-quest-summary.md](data/load-quest-summary.md)(실행별 요약)다.

네 실행 모두 이동 입력 24,000개가 전부 수락됐고 초당 20.0틱, 50ms 초과 틱은 0이었다. `spread`에서는 Graph의 B p50이 0.51ms에서 0.36ms로, 틱 p50이 1.75ms에서 1.62ms로 낮았다. `hotspot`에서는 B 임계 경로가 작업 합과 같아 병렬화할 것이 없고, 이번 실행의 Graph는 더 느렸다. 1회 값이므로 이 차이를 실행기의 효과라고 말하지 않는다. 실행 방법:

```powershell
node tools/exercises/collect-handin.mjs --out .runtime/exercise/collect
tools/start-local.ps1 -Configuration Release -FrameMode Graph -ContentRoot .runtime/exercise/collect
dotnet run -c Release --project tools/SirupSaga.PracticeClient -- load --layout spread --bots 48 --warmup 5 --seconds 20 --seed 1 --label quest --quest
```

## 3. 후보별 확인

### 3.1 틱 주기: 목표 50ms, 실제 63.5ms (결함, 수정)

- **증상:** 종합 실습에서 봇의 이동이 거절되는 원인을 좇다가 `GET /health`의 `tick`을 10초 간격으로 읽었다. 접속이 없는 서버에서 초당 15.7회였다.
- **원인:** 루프가 `WaitOne(50 - 작업시간)`으로 쉬었다. Windows의 기본 타이머 해상도(약 15.6ms)에서는 대기가 늦게 깨어나고, 늦은 만큼을 다음 틱에서 갚지 않았다. 이동은 틱당 50ms씩 계산하므로 게임 전체가 약 78% 속도로 흘렀다.
- **수정:** 다음 틱 시각을 누적해 정한다(`FrameRuntime.Loop`). 한 주기 넘게 밀리면 놓친 틱을 버리는 규칙은 유지했다.
- **전후:** 같은 PC, Debug 빌드, SQLite, 접속 0. 수정 커밋은 `cd8e6da0`(앞 커밋 `62a31180`)이다. 측정에 쓴 빌드의 커밋과 원자료 파일은 남기지 않았다.

| | 10초 동안의 틱 | 초당 틱 | 평균 주기 |
|---|---|---|---|
| 수정 전 (2회) | 157, 158 | 15.65, 15.80 | 63.9ms, 63.3ms |
| 수정 후 (3회) | 200, 200, 200 | 19.95, 20.00, 19.99 | 50.1ms, 50.0ms, 50.0ms |

이 수정은 평균 주기를 맞춘 것이다. 개별 틱 간격은 타이머 해상도만큼 흔들릴 수 있으며 재지 않았다. 작업 시간(`FrameMs`)만 보는 측정과 `Overruns`로는 이 문제가 보이지 않았다. 틱 시간과 틱 주기는 따로 재야 한다.

### 3.2 저장 조회가 한꺼번에 몰림 (수정)

트랜잭션마다 SQL 수, writer 대기, 실행 시간을 임시 계측으로 남겨 봇 96개 `spread`의 정상 상태 구간(약 42초)을 보았다. 계측 코드는 측정 뒤 되돌려 저장소에 없다.

- 초당 트랜잭션 약 320개, SQL 약 5,000문. 플레이어가 아무것도 사고팔지 않아도 주기 조회가 돈다.
- writer(SQLite 한 개짜리 잠금)가 실제로 일하는 시간은 17~24%였다. 그런데 트랜잭션의 95% 안팎이 줄을 섰고 대기 p99가 수십~150ms였다.
- 앞 트랜잭션이 끝나고 다음이 시작하기까지의 인계 지연은 p99 0.18ms였다. 원인이 아니다.
- 도착이 몰렸다. 50ms 구간당 평균 16건인데 p95가 85건이었다. 1초 주기 조회가 다음 시각을 `now + 1000`으로 정해, 한 번 같은 틱에 시작한 것들이 계속 함께 돌았다고 본다.

요인 하나만 바꿨다. 경제·소셜 조회(트랜잭션의 60%)의 다음 시각을 세션 ID로 정한 위상에 맞춘다(`FrameRuntime.NextPollAt`). 같은 빌드에서 임시 환경 변수로 이전 동작을 켜고 끄며 번갈아 3회씩 쟀다.

조건은 봇 96개 `spread`, seed 1, 준비 10초, 측정 30초, Release, SQLite, 2026-12-25이고 하드웨어는 1절과 같다. 임시 계측을 넣은 커밋 전의 작업 트리라서 커밋 번호가 없다. 원자료는 [load-polling-transactions.csv.gz](data/load-polling-transactions.csv.gz)와 [load-polling-ticks.csv](data/load-polling-ticks.csv)(틱별 표본)다. 앞 파일은 트랜잭션별 대기·실행 시간과 SQL 수이며, `inWindow=1`이 정상 상태 구간이고 0은 구간 밖의 입장·종료 저장·처치·자연 회복이다. `variant=old`가 수정 전이다. 그 앞의 관찰(writer 사용률, 인계 지연 등)에 쓴 로그는 옮기지 않았다.

| 정상 상태 구간 (3회 범위) | 수정 전 | 수정 후 |
|---|---|---|
| writer 대기 p50 | 12.9~13.7ms | 5.3~5.5ms |
| writer 대기 p95 | 45~66ms | 16~17ms |
| writer 대기 p99 | 61~90ms | 26~28ms |
| 50ms당 도착 p95 | 86~100건 | 34~39건 |
| 초당 트랜잭션 | 316~320 | 319~321 |
| 틱 작업 시간 p99 | 9.2~14.0ms | 6.5~10.1ms |

"50ms당 도착"은 칸의 시작점에 따라 달라진다. 원자료를 다른 시작점(0·10·25·40ms)으로 다시 세면 수정 전 67~100건, 수정 후 33~41건이다. 표의 값은 측정한 날의 계산이며 그때의 시작점은 남기지 않았다.

하는 일의 양(트랜잭션 수)은 그대로이고 기다리는 시간이 줄었다. 틱 작업 시간은 회차 간 차이가 커서 이 변경의 효과라고 말하지 않는다. MySQL 구성은 writer 잠금이 없어 이 대기가 생기지 않는 구조이며 재지 않았다.

트랜잭션별 SQL 수(중앙값)는 다음과 같다.

| 트랜잭션 | SQL 수 | 언제 도는가 |
|---|---:|---|
| `RefreshSocialAsync`, `LoadEconomyAsync` | 17 | 세션마다 1초 |
| `RenewLeaseAsync` | 4 | 세션마다 약 2초 |
| `LoadCashPetAsync` | 22 | 세션마다 약 5초 |
| `LoadCommunityAsync`, `LoadWorldAdminAsync`, `LoadRoomsAsync` | 16~20 | 세션마다 5초(활성 상태면 더 자주) |
| `ActivateAndLoadCoreAsync` | 49 | 입장 |
| `SaveAsync` | 37 | 종료 저장 |
| `CommitPassiveRecoveryAsync` | 46 | 자연 회복 확정 |
| `CommitKillRewardAsync` | 56(기여자 1명은 55~56, 1명이 늘 때마다 약 43 증가) | 처치 보상 |

조회 주기를 늘리거나 조회를 합치는 것은 파티·교환 화면이 늦게 갱신되는 선택이라 하지 않았다.

### 3.3 section별 전투 목록 재구성 (바꾸지 않음)

`InstallCombatSections`는 매 틱 평균 `spread` 0.12~0.14ms·45KiB, `hotspot` 0.05~0.06ms·19KiB를 썼다(2절의 12회, 실행별 평균). 틱 작업 시간 p50의 6% 이하이고 틱 예산 50ms의 0.3% 이하다. 재사용 버퍼로 바꿀 근거가 없다.

### 3.4 노드 송신 대기 (바꾸지 않음)

추적한 공격 요청에서 `G2`(송신 큐에 넣음)부터 `G3`(TCP로 보냄)까지는 0.1~0.3ms였다([attack-trace.md](attack-trace.md)). 부하를 준 상태의 송신 대기는 재지 않았다.

### 3.5 송신량은 모일수록 제곱으로 는다 (바꾸지 않음)

봇 96개가 세 맵에 나뉠 때와 한곳에 모일 때 틱당 actor 변화분과 송신량이 크게 다르다(2절). 한곳에 모이면 변화분이 96×96에 가깝다. 총 송신량을 변화분 수로 나누면 하나에 약 180~220바이트다. `ActorDeltaBatch`의 항목마다 월드, 채널, 맵, instance, baseline, owner epoch가 반복되므로 batch 머리로 올리면 줄일 수 있다. protocol 변경과 클라이언트 재생성이 필요하고, 같은 PC의 loopback에서는 네트워크 비용을 잴 수 없어 하지 않았다.

## 4. 측정하지 않은 것

- MySQL 구성의 어떤 부하도. 분산(여러 GameNode·채널) 부하.
- 96명보다 큰 규모, 수십 분 이상의 실행(메모리 증가, 장기 GC 동작).
- 지연과 대역 제한이 있는 네트워크, 브라우저 클라이언트의 수신·렌더 비용.
- 부하 중의 노드 송신 대기와 Gateway 송신 큐 길이. 남긴 대기 길이는 GameNode의 진행 중 I/O 수(`ioInFlight`)뿐이다.
- 할당의 출처. 틱당 수 MiB를 할당하고 gen2 GC가 돌지만 어디서 나오는지 프로파일하지 않았다.
- GC 일시 정지 시간.
- 부하 중 응답 누락·중복. 부하 도구는 이동 입력의 수락만 센다. 공격의 중복·누락은 [failures.md](failures.md) 4번의 2인 시나리오에서만 확인했다.
- 개별 틱 간격의 흔들림.
- 다른 프로그램의 간섭을 없앤 측정.
