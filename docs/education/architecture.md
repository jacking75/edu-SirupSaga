# 구조 기록: 배포 구성, GameNode 내부, 서버 간 흐름

코드 기준 커밋은 `9ad2b98a`이며(DB 지연의 실행 관찰은 [1장](../book/01-first-session.html)의 장애 범위 표에 있다), 그 뒤의 서버 수정(틱 주기, 순간이동 응답, 조회 위상, 입력 한도 `1441f382`)은 여기 적은 구조를 바꾸지 않으며 바뀐 한도는 본문에 반영했다. 설계 문서(`docs/server-architecture.md`)의 의도가 아니라 현재 소스에서 확인한 동작만 적는다. 그림 원본은 `docs/education/diagrams/*.mmd`이고, PNG·SVG는 Mermaid CLI 12.0.0으로 만들었다.

## 1. 실습에서 실행되는 배포 구성

`tools/start-local.ps1`이 띄우는 것은 API, GameNode, Gateway 세 프로세스이고, 브라우저 화면은 `npm --prefix client run dev`의 Vite가 띄운다. World(Coordinator)는 띄우지 않으므로 Gateway는 route 조회를 건너뛰고 설정된 GameNode 하나(`127.0.0.1:25044`)로 보낸다.

![단일 실습 구성](diagrams/edu-01-single.png)

## 2. 분산 검증 구성

World와 GameNode 두 개를 함께 띄우는 구성은 두 가지다. 사람이 직접 띄워 채널을 옮겨 볼 때는 `tools/start-distributed.ps1`(포트 25042~25048, 분산용 DB는 [README](../../README.md)의 분산 실행 절차를 따른다)을 쓰고, 장애를 주입하는 자동 검증은 `tools/SirupSaga.DistributedRuntimeChecks`(포트 6500대)가 만든다. 그림의 L4 로드밸런서는 어느 쪽에도 없다.

![분산 검증 구성](diagrams/edu-02-distributed.png)

**프로세스 하나가 멈출 때 미치는 범위**

| 멈춘 것 | 영향 | 근거 |
|---|---|---|
| Api | 로그인과 새 입장권 발급이 안 된다. 접속 중인 세션은 Api를 거치지 않으므로 이어진다 | 코드 |
| Gateway | 그 Gateway를 지나는 모든 WebSocket이 끊긴다. GameNode의 상태와 DB는 남고, 새 입장권으로 다시 들어온다 | 코드 |
| GameNode (단일 구성) | 접속 중인 화면이 모두 끊기고 입장이 실패한다. 다시 띄우면 저장된 상태에서 시작한다 | 실행(1장 실패 재현) |
| GameNode 하나 (분산 구성) | 그 노드의 세션만 끊긴다. 맵 소유권은 lease 만료 뒤 다른 실행 세대가 가져간다 | 검사(DistributedRuntimeChecks --crashes) |
| World | 새 입장과 채널 이동이 안 된다. 분산 구성의 맵 포탈도 인계라서 누른 접속의 입력이 동결된다. 인계 중이 아닌 접속의 플레이는 이어진다 | 실행(2026-12-26), 포탈 동결은 코드 |
| DB | 저장과 lease 갱신이 늦어지거나 실패한다. 갱신이 실패하면 그 세션은 닫힌다. SQLite 쓰기 잠금 3초는 견뎠고, 12초 잠금에서는 7초쯤부터 응답이 멈춘 뒤 닫혔으며 저장하지 못한 이동은 사라졌다 | 코드, 실행(2026-12-26, 각 1회) |

## 3. GameNode 내부

![GameNode 내부 구조](diagrams/edu-03-gamenode.png)

### 3.1 모듈 책임과 의존 방향

| 위치 | 책임 | 의존하는 것 |
|---|---|---|
| `GameNode/NodeListener.cs` | Gateway의 TCP 연결 수락, 인증, envelope 수신과 배치 송신 | `SirupSaga.Transport`, `FrameRuntime.TryEnqueue` |
| `GameNode/FrameRuntime*.cs` (`Frame*.cs`) | 틱 구동, 단계별 호출, 세션 registry, 입력 판정 | `Mmo.Core`, `GameRepository`, 아래 계산 모듈 |
| `GameNode/WorldProjection.cs` | 맵 instance별 actor, 섹션·AOI 인덱스 | `SirupSaga.Content` |
| `GameNode/CombatSystem.cs`, `MovementSystem.cs` | 판정 계산(전투·이동). I/O가 없다 | `SirupSaga.Content`, `SirupSaga.Physics` |
| `GameNode/IoCompletionBridge.cs` | 저장소 작업을 작업자에서 실행하고 완료를 다음 0에 전달 | 없음 |
| `GameNode/NodeMembership.cs` | node·맵 lease 등록·갱신, 불변 상태 게시 | `GameRepository` |
| `Server/SirupSaga.Persistence` | SqlKata 트랜잭션, lease·인계·영수증 | `Mmo.Data` |
| `Server/SirupSaga.Transport` | envelope 직렬화, ByteQueue, 서비스 인증·호출 | MemoryPack |
| `Shared/SirupSaga.Protocol`, `.Content`, `.Physics` | 패킷 DTO, 규칙 데이터, 발판 충돌 | 없음(서버·도구 공용) |
| `Framework/Mmo.Core` | 태스크 그래프(`StaticGraph`, `ExclusiveTask`) | 없음. 교육판에서는 수정하지 않는 고정 소스이다 |

### 3.2 상태를 누가 언제 쓰는가

틱은 `0(Admin) → A(NonSpatial) → B(Spatial) → C(Migrate) → D(Deliver)` 순서이고, 각 단계가 끝난 뒤에 다음 단계를 시작한다. 근거는 `FrameRuntime.Loop`이다.

| 상태 | 쓰는 단계 | 실행 주체 | 주의 |
|---|---|---|---|
| `_sessions` | 0 | 드라이버 스레드 | 병렬 단계에서는 바꾸지 않는다 |
| `_sections`(section별 세션 목록) | 0, C(`SetSection`) | 드라이버 스레드 | B는 읽기만 한다 |
| 이동 입력 대기열, `Fighter.Attack` intent | 0에서 기록 | 드라이버 | B가 읽고 소비한다 |
| 캐릭터 위치, mob HP·기여도·처치 | B. 맵 범위 기술의 mob 피해는 A(`RunMapAbilities`) | 섹션 작업. A는 맵마다 하나의 `ExclusiveTask` | B는 이웃 3×3 섹션까지 쓴다. 겹치는 섹션은 `StaticGraph` 선행 관계로 순서를 정한다 |
| `WorldProjection` actor 상태 | 0, C | 드라이버 | D는 읽기만 한다 |
| 세션의 `Results`, `OutSequence` | `Results`는 0·A·C·D에서 추가하고 D에서 비운다. `OutSequence`는 D에서만 올린다 | D는 세션 하나를 한 작업자만 맡는다 | |
| 자산 작업(`AssetOperation`) | 0에서 예약·적용 | 드라이버 | DB 결과는 worker가 만들지만 적용은 0에서만 한다(`IoCompletionBridge.AssertAdmin`) |
| `NodeMembership` 상태 | 별도 태스크 | `BackgroundService` | 0은 `Volatile.Read`한 불변 snapshot만 읽는다 |

## 4. 서버 간 통신

| 출발 → 도착 | 프로토콜·경로 | 방식 | 실패할 때 |
|---|---|---|---|
| 브라우저 → Api | HTTP `/api/*`, 쿠키 + CSRF | 요청·응답 | 오류 코드와 메시지 |
| 브라우저 → Gateway | WebSocket `/game` (개발 시 Vite `/ws`), MemoryPack 24바이트 header | 순번이 증가하는 비동기 메시지 | 연결 종료 후 ticket부터 다시 |
| Gateway → Api | HTTP `POST /internal/tickets/consume`, `/internal/admissions/cancel`, HMAC 서명 | 동기 | 인증 거절 또는 세션 종료 |
| Gateway ↔ GameNode | TCP `NodeEnvelope`. 연결할 때 nonce HMAC 확인(개발), 그 밖에는 상호 TLS도 필요 | 큐(`ByteQueue` 4096개·8 MiB, 배치 64개·128 KiB, 송신 제한 5초) | GameNode의 송신 큐가 차면 그 Gateway 연결 전체를 끊고 lane은 1초 뒤 재연결한다. Gateway의 lane 큐가 차면 그 접속만 닫는다 |
| Gateway → World | HTTP `/internal/routes/*`, `/internal/transfers/query` | 동기 | 세션 종료 |
| GameNode → DB | SqlKata, `IoCompletionBridge` worker | 비동기, 결과는 다음 0에서 적용 | 재시도 전에 영수증 조회 |
| GameNode → World | HTTP `/internal/coordinator/fence`, `/internal/transfers/commit` | 동기(worker 안) | 1초 뒤 같은 `TransferId`로 재시도 |
| 원본 GameNode → 대상 GameNode | HTTP `/internal/transfers/ready` | 동기(worker 안) | `target_not_ready`이면 인계 취소 |
| Api → World | HTTP `/internal/transfers/recover-for-account` | 동기 | 재개 ticket 발급 실패 |

GameNode는 lease·Prepare·Ready·Activate를 `GameRepository`로 DB에 직접 쓰고, 소유권을 옮기는 commit만 World를 통한다. World의 역할은 Coordinator fence(어느 Coordinator가 현재 소유자인지)와 commit·복구이다.

### 4.1 노출된 경로와 실제 호출자

`/internal/*` 경로를 서버 소스에서 모두 뽑아 호출자를 대조했다(2026-12-26).

| 노출한 서비스 | 다른 서버 프로세스가 호출하는 경로 | 서버 호출자가 없는 경로(검사·운영 도구만 호출하거나 호출자 없음) |
|---|---|---|
| Api | `tickets/consume`, `admissions/cancel` (Gateway) | — |
| World | `routes/admission`·`routes/bootstrap`·`routes/map`·`transfers/query` (Gateway), `coordinator/fence`·`transfers/commit` (GameNode), `transfers/recover-for-account` (Api) | `nodes/register`·`nodes/heartbeat`·`nodes/drain`·`maps/release`·`transfers/prepare`·`ready`·`load`·`activate`·`cancel`·`recover`·`recover-committed` |
| GameNode | `transfers/ready` (원본 GameNode, World), `admin/execute` (다른 GameNode의 운영 명령 전달) | `world/place`·`node/drain` |

GameNode는 노드 등록, heartbeat, 인계 준비·활성화를 World의 HTTP가 아니라 `GameRepository`로 DB에 직접 한다. World의 같은 이름 경로는 검사 도구가 저장 계약을 확인할 때 쓴다. 인터넷에 여는 구성을 만든다면 쓰지 않는 경로를 닫는 것부터 검토해야 한다.

### 4.2 노드 등록과 맵 점유의 네 값

| 값 | 뜻 | 바뀌는 때 |
|---|---|---|
| `Incarnation` | 노드 프로세스의 실행 세대. 같은 `NodeId`로 다시 띄워도 다른 값이다 | 프로세스를 시작할 때 |
| `HeartbeatUntil` | 노드가 살아 있다고 보는 기한 | `NodeMembership`이 2초마다 갱신한다 |
| `LeaseUntil` | 맵 점유 기한(15초). 지나면 다른 노드가 가져갈 수 있다 | heartbeat와 함께 갱신한다 |
| `OwnerEpoch` | 맵 소유권의 판 번호. 옛 번호의 쓰기는 거절한다 | 소유자가 바뀌거나 만료 뒤 다시 잡을 때 1 증가 |

근거는 `NodeMembership`, `DistributedLeaseRepository`다.

## 5. 접속

![접속 순서](diagrams/edu-04-join.png)

- 채널 선택은 필수이다. `POST /api/game-tickets`는 `channelId`가 없으면 `channel_required`로 거절한다(`AdmissionsRepository.IssueTicketAsync`). ticket과 admission은 고른 채널에 묶인다.
- Gateway는 상태 기계를 가진다(`GatewaySession.RunAsync`): Hello 전에는 다른 패킷을 거절하고, 순번이 증가하지 않거나 1초에 100개 또는 64 KiB를 넘으면 연결을 끊는다.
- Gateway는 ticket을 직접 검사하지 않고 Api에서 한 번만 소비하게 한다.

## 6. 채널 이동

![채널 이동 순서](diagrams/edu-05-transfer.png)

- `TransferId`는 처음부터 끝까지 같다. 재시도는 새 인계를 만들지 않고 `QueryTransferAsync`로 상태를 확인한 뒤 이어간다(`FrameTransfer.RunTransfer`).
- 상태 순서는 `Prepared → TargetReady → OwnerTransferred → Activated`이다. 커밋 전(`Prepared`, `TargetReady`)에만 취소할 수 있고 `OwnerTransferred` 이후의 취소는 `transfer_commit_irreversible`이다.
- `Prepared`와 `TargetReady`의 lease 주인은 원본(epoch n)이지만 원본의 자산 저장과 최종 저장은 `character_transferring`으로 거절된다(lease 갱신은 계속된다). 커밋 뒤의 주인은 대상(epoch n+1)이고 `Activated` 뒤에 입력을 받는다.
- 분산 구성의 맵 포탈도 인계다. 원본은 인계를 저장소에 요청하기 전에 세션의 입력을 동결한다.

## 7. 중단·재접속

아래 표는 "어느 지점에서 원본이 멈추거나 응답이 사라지는가"에 따른 동작이다. 근거는 `DistributedTransferRepository`, `CoordinatorOwner`(2초마다 `RecoverTransfersAsync`), `FrameTransfer`이다.

| 중단 지점 | 그 순간 쓸 수 있는 주체 | 무엇이 다시 시도하는가 | 클라이언트가 보는 것 |
|---|---|---|---|
| Prepare 직후 원본 프로세스 종료 | 원본 lease가 남아 있는 동안은 아무도 아니다(원본은 없고 대상은 커밋 전) | Coordinator가 만료(`ExpiresAt`, 10초) 지난 기록을 `Cancelled`로 바꾼다 | Gateway가 원본 연결 끊김으로 세션을 닫는다. 원본 채널 ticket으로 다시 들어가야 한다 |
| commit 응답 유실(DB에는 커밋됨) | 대상(epoch+1). 원본의 옛 epoch 쓰기는 fence에서 거절 | 원본이 1초 뒤 `RunTransfer`를 다시 실행하고 조회에서 `OwnerTransferred`를 확인해 성공으로 처리 | `Pending` 다음에 `OwnerTransferred`, 같은 WebSocket 유지 |
| `Activated` 이후 대상 종료 | 없음(대상 lease 만료까지) | 클라이언트가 같은 채널을 골라 `POST /api/transfers/{transferId}/resume`로 재개 ticket(30초)을 받아 새 WebSocket으로 다시 붙는다 | 연결 종료, 채널 선택 뒤 같은 자산으로 복귀 |
| Coordinator 일시 무응답 | 진행 중인 인계가 없는 세션은 계속 플레이한다(lease 갱신은 DB에 직접 한다). 인계를 시작한 세션(분산 구성의 맵 포탈 포함)은 입력이 동결된다 | 원본이 1초마다 `RunTransfer`를 다시 시도한다. 만료 기록의 취소는 Coordinator가 돌아온 뒤에 일어난다 | 채널·맵 이동이 `Pending`에서 멈추고 신규 입장은 실패 |

직접 관찰하는 방법은 `tools/SirupSaga.DistributedRuntimeChecks`이다. 실제 5개 프로세스를 띄우고 지점마다 프로세스를 종료하거나 응답을 붙잡는다. 2026-12-25 SQLite 실행에서 표의 각 행을 다음 확인 지점이 통과했다.

| 표의 행 | 실행 인자 | 통과한 확인 지점 |
|---|---|---|
| Prepare 직후 원본 종료 | `--crashes` | `Prepared source crash/expiry rollback/new incarnation/explicit source reentry/assets` (`TargetReady`도 같음) |
| commit 응답 유실 | `--commit-response-hold` | 응답을 붙잡은 동안 원본 heartbeat가 유예되고 `same WebSocket target Activated` |
| `Activated` 이후 대상 종료 | `--crashes` | `target crash/new incarnation/explicit-channel resume/new WS/claim/asset preservation` |
| Coordinator 무응답 | `--crashes` | World를 종료한 동안 기존 세션의 `Ping` 응답, 재시작 뒤 `fence advancement/pending same WS handoff recovery` |

2026-12-26에는 `start-distributed.ps1` 구성에서 World 프로세스만 종료하고 새 계정으로 입장해 보았다. Gateway가 WebSocket을 닫아 입장이 실패했고 GameNode의 틱은 계속 돌았다. 접속해 있던 봇 4개는 World를 종료한 뒤에도 약 25초 동안 이동이 수락됐다(실행 전체에서 보낸 이동 입력 2,640개 모두 수락, 초당 20.0틱). 새 입장은 실패했고 접속해 있던 플레이는 이어졌다. 봇은 이동 입력만 보내 인계를 시작하지 않았으므로 인계 중인 세션은 이 관찰에 없다. 부분 실행의 조합과 실행하지 않은 것은 [검증 기록](verification.md)에 적는다.
