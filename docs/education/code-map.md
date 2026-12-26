# 첫 지도: 입력 하나가 지나가는 코드 (E07)

브라우저의 입력이 화면에 되돌아오기까지의 대표 경로다. 화살표마다 실제 타입·메서드, 누가 실행하는지, 실패하면 누가 처리하는지를 적었다. 서버를 띄워 이 경로를 눈으로 따라가려면 [공격 추적](attack-trace.md)을 먼저 해 본다.

![대표 경로 지도](diagrams/edu-07-codemap.png)

| # | 구간 | 타입·메서드 | 실행 주체 | 실패와 책임자 |
|---:|---|---|---|---|
| 1 | 입력 → 의도 | `ControlSystem.attack` → `CombatStore.attack` → `commands.attackUse` | 브라우저 main thread | 간격·중복은 클라이언트가 먼저 거르지만 판정은 서버가 한다 |
| 2 | 입장권 발급 | `POST /api/game-tickets`(`/api/admissions`도 같은 처리) → `GameRepository.IssueTicketAsync` | API 요청 thread | 채널이 없으면 `channel_required`. 브라우저 로비가 오류를 보여 준다 |
| 3 | 접속과 인증 | `GatewaySession.RunAsync` → `AdmissionApi.ConsumeAsync` → API `/internal/tickets/consume` | Gateway 연결 task, API | 입장권은 한 번만 쓴다. 거절되면 Gateway는 신원 없이 `Authenticate`를 넘기고 GameNode가 `ticket_rejected`를 돌려준다 |
| 4 | 중계 | `NodeRelay.Send` → `NodeLane.Send` → `NodeLane.SendLoop` | 세션 task → lane 송신 task | `Send`가 `false`면 `GatewaySession`이 처리한다. 쓰기가 5초를 넘으면 lane이 연결을 버리고 1초 뒤 다시 맺는다. 그 lane의 세션은 닫힌다 |
| 5 | 노드 수신 | `NodeListener` → `FrameRuntime.TryEnqueue` | 노드의 연결 task | 한도 초과면 `NodeListener`가 그 세션만 끊는다. 전체 대기열이 차 종료 알림까지 못 넣으면 연결을 닫는다 |
| 6 | 입력 확정 | `FrameRuntime.Admin` → `PacketCodec.Decode` → 기능별 `Accept*` | 틱 thread, 0 | 순번 역행·해석 불가는 `ProtocolViolationException`. 세대·epoch가 다르면 버린다 |
| 7 | 입장 저장 | `AuthenticateSession` → `IoCompletionBridge.Begin` → `GameRepository.ActivateAndLoadAsync` | ThreadPool worker | 예외는 completion의 `Error`로 돌아온다. 커밋 여부가 모호하면 같은 admission ID로 다시 확인한다 |
| 8 | 계산 | `StaticGraph` → `StepCombat` → `CombatSystem.Attack` | worker(섹션 의존 순서), B | 거절은 결과 코드다. 예외는 틱 루프를 멈추고 모든 연결을 끊는다 |
| 9 | 게시 | `PublishCombat`, `PublishViewSnapshot` | 틱 thread, C | — |
| 10 | 보상 저장 | `AdminCombat` → `IoCompletionBridge.Begin` → `CombatRepository.CommitKillRewardAsync` → `ApplyAsset` | 0에서 요청, worker 저장, 다음 0에서 적용 | 결과가 모호하면 같은 `KillRewardId`로 조회한 뒤 재시도한다 |
| 11 | 출력 | `FrameRuntime.Deliver` → `CollectCombatOutputs` → `Peer.Outbound` → `NodeListener.SendAsync` | D의 worker, 노드 송신 task | 인코딩할 수 없는 메시지는 로그를 남기고 예외를 다시 던져 틱 루프가 멈추고 모든 연결이 끊긴다. 노드 송신 큐가 차면 그 Gateway 연결 전체를 끊는다 |
| 12 | 브라우저 반영 | `NodeRelay.Receive` → `GatewaySession.SendAsync` → `decodeAttackResult` → `CombatStore.attackResult` | lane 수신 task, Gateway 송신 task, 브라우저 | Gateway 출력 큐(256개·512 KiB)가 차면 그 세션만 끊는다. 늦은 세대의 응답은 버린다 |

## 읽는 순서

1. `GatewaySession.RunAsync`와 [NodeRelay](../../src/Server/SirupSaga.Gateway/NodeRelay.cs), [NodeLane](../../src/Server/SirupSaga.Gateway/NodeLane.cs): 상태가 없는 중계. 수명과 실패 반환을 먼저 본다.
2. [FrameRuntime](../../src/Server/SirupSaga.GameNode/FrameRuntime.cs)의 `Loop`와 `Admin`: 입력을 닫는 시점.
3. [IoCompletionBridge](../../src/Server/SirupSaga.GameNode/IoCompletionBridge.cs): 저장 결과가 돌아오는 유일한 길.
4. [FrameCombat](../../src/Server/SirupSaga.GameNode/FrameCombat.cs)의 `AcceptAttack`·`StepCombat`·`CollectCombatOutputs`.

## 설계와 코드의 차이

- [서버 구조](../server-architecture.md)의 L4 부하 분산기는 로컬 실행에 없다.
- 입력 큐 한도를 넘으면 처음에는 세션 하나가 아니라 Gateway와의 연결 전체를 닫았다(5번). `1441f382`에서 그 세션만 끊도록 고쳤다([실패 기록](failures.md) 9절). 설계 문서에는 이 범위가 적혀 있지 않다.

## 읽기 쉽게 고친 범위 (E07)

결함 수정, 성능 최적화와 섞지 않았다. 대표 경로만 다뤘고 나머지 파일의 밀집한 형식은 그대로다.

| 대상 | 종류 | 바꾼 것 | 동작이 같다는 확인 |
|---|---|---|---|
| `NodeLane`, `NodeRelay` | 형식·주석 | 압축된 한 줄을 풀고 lane·연결·큐의 수명과 실패 반환을 적었다 | 변경 전후 `SirupSaga.Gateway.dll`이 바이트까지 같다(Release, 디버그 정보 제외) |
| `FrameRuntime`, `IoCompletionBridge` | 형식·주석 | 입력 마감, 페이즈 경계, 완료 적용 조건을 한 흐름으로 보이게 했다 | 같은 방법으로 `SirupSaga.GameNode.dll`이 같다 |
| `FrameAbility.AcceptAbility` | 동작 보존 리팩터링 | 검증(`ValidateCast`), 투사체 계산(`SelectProjectile`), 명령 구성(`TryAddSkillTargets`), 저장 요청(`ReserveCast`)으로 나눴다. 검사 순서와 거절 코드는 그대로다 | 기존 `RuntimeChecks`, `AbilityTool`, `AbilityDbChecks` |
| `InventoryRepository.ExecuteInventoryAsync` | 동작 보존 리팩터링 | 트랜잭션 골격과 "의도 하나의 계획·쓰기"를 나누고 호출자가 구분할 네 가지 결과를 적었다. SQL과 순서는 그대로다 | `InventoryDbChecks`, `SackDbChecks` |
| `GameRepository.TransactionAsync`, `DistributedTransferRepository` | 주석 | 트랜잭션 경계, 재시도 조건, 인계 상태와 재호출 결과 | 코드 변경 없음 |

줄 수를 줄이거나 파일을 나누는 것은 목표로 하지 않았다.
