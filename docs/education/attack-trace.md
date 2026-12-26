# 공격 패킷 한 건의 여행 (E06c)

2026-12-25에 SQLite 단일 구성(Graph 모드)에서 실제 서버를 띄우고 `tools/SirupSaga.PracticeClient`로 관찰했다. 브라우저 대신 같은 WebSocket 프로토콜을 쓰는 콘솔 클라이언트가 보냈다. 서버 단계는 `SIRUP_TRACE_ATTACK=1`일 때만 켜지는 추적(`SirupSaga.Transport/AttackTrace.cs`)이 남긴다. ticket, 패킷 본문, 계정 정보는 기록하지 않는다.

아래 시간은 틱 주기를 고치기 전(`4a4ff5fc`)의 서버에서 얻었다. 그때는 틱이 평균 63.5ms마다 돌아서 입력 마감을 놓친 요청의 대기가 50ms를 넘는다. 지금은 50ms마다 돈다([성능 측정](performance.md) 3.1절).

![공격의 정상·거절·지연 순서](diagrams/edu-06-attack.png)

## 직접 해 보기

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/reset-practice-db.ps1
$env:SIRUP_TRACE_ATTACK = '1'
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-local.ps1
dotnet run --project tools/SirupSaga.PracticeClient -- trace --scenario normal   # reject, delay
powershell -NoProfile -ExecutionPolicy Bypass -File tools/stop-local.ps1
```

`start-local.ps1`의 출력을 파이프(`| Out-Null` 등)로 넘기지 않는다. 서비스가 파이프 핸들을 물려받아 명령이 끝나지 않는다.

## 관찰 지점

| 단계 | 페이즈 | 코드 | 무엇이 바뀌는가 |
|---|---|---|---|
| C0 | — | 클라이언트 `commands.attackUse` → `GameSocket.send` | 송신 순번 부여 |
| G1 | — | `GatewaySession.RunAsync`: header 확인 | 순번·상태·빈도 검사 |
| G2 | — | `NodeRelay.Send` → `NodeLane.Send` | 노드 송신 큐(`ByteQueue`)에 넣음 |
| G3 | — | `NodeLane.SendLoop`: `EnvelopeCodec.WriteBatchAsync` | TCP로 내보냄 |
| N1 | 틱 밖 | `NodeListener`: `FrameRuntime.TryEnqueue` | 세션당 256개·256 KiB, 전체 8192개 한도 |
| N2 | 0 | `FrameRuntime.Admin` | **0에서 그 시점까지 온 입력만** 꺼낸다 |
| N3 | 0 | `FrameCombat.AcceptAttack` → `CombatFighter.QueueAttack` | fence(맵·baseline·세션 세대·epoch), 재전송, 순번, 저장 중 여부 |
| N4 | B | `FrameCombat.StepCombat` → `CombatSystem.Attack` | B: 사거리·쿨다운·대상 판정, 피해, 처치 |
| — | C | `FrameCombat.PublishCombat` | 몬스터의 HP를 `WorldProjection`에 게시. D가 `ActorDelta`로 보낸다(추적 지점 없음) |
| N5 | D | `FrameCombat.CollectCombatOutputs` | D: `AttackResult` 생성 |
| N6 | 틱 밖 | `NodeListener.SendAsync` | TCP로 내보냄 |
| G4·G5 | — | `GatewaySession.ReceiveBound`·`SendAsync` | binding 검사, 출력 순번 재부여 |
| N7·N8 | 0 | `FrameCombat.AdminCombat`·`ApplyAsset` | 처치 보상 예약(0)과 DB 완료 적용(다음 0) |

`AttackResult`의 header `RequestId`는 0이다. 요청과 응답은 `AttackId`로 짝지어야 한다.

## 코드에서 확인한 계약

**브라우저(C0).** `ControlSystem.attack()`이 공격 간격을 스스로 지키고 대상을 고른 뒤 `CombatStore.attack()`이 `AttackId`(UUID)와 증가하는 `AttackSequence`를 붙인다. `commands.attackUse()`가 MemoryPack 본문을 만들고 `GameSocket`이 24바이트 헤더(패킷 ID, 순번, 요청 ID)를 붙여 보낸다. 클라이언트가 보내는 것은 **의도**(대상 handle, 방향, 종류)뿐이다. 피해량·사거리·쿨다운·대상의 생존은 서버가 판정한다. 화면은 누른 즉시 공격 자세만 예측 재생하고(`presenter.localAttack`), 피해 숫자와 거절 사유는 결과를 받은 `CombatStore.attackResult()` 이후에 나온다.

**Gateway(G1·G2).** `GatewaySession.RunAsync`는 `EndOfMessage`까지 WebSocket 조각을 모으고 버퍼를 넘으면 끊는다. 헤더의 순번은 반드시 증가해야 하고, 연결 상태마다 허용하는 패킷 ID가 정해져 있으며, 1초에 100개 또는 64 KiB를 넘으면 끊는다. `Hello`는 GameNode로 넘기고 GameNode가 protocol·content 해시를 검사한다. `Authenticate`는 Gateway가 ticket을 Api에서 소비한 뒤 같은 패킷을 GameNode로 넘긴다. 월드 안의 패킷은 `TransferUse`를 빼고 본문을 해석하지 않고 현재 경로의 GameNode로 넘긴다. **공격마다 World나 API를 거치지 않는다.**

**노드 전달(G3·N1).** 내부 봉투(`NodeEnvelope`)에 세션 ID·세션 세대·admission·소유권 버전이 붙는다. GameNode 입력은 세션당 256개·256 KiB, 전체 8192개로 제한한다. 한도를 넘으면 `NodeListener`가 빈 packet을 돌려보내 Gateway가 그 접속만 닫는다. Gateway는 접속마다 1초에 100개와 64 KiB를 넘지 못하게 하므로 세션 한도에는 틱이 2초 안팎으로 멈춰야 닿는다([실패 재현 9](failures.md)).

**입력 확정(N2·N3).** 0은 시작 시점의 대기 건수만큼만 꺼낸다. `AcceptAttack`은 맵·baseline·세션 세대·소유권 버전이 현재와 다르면 응답 없이 버린다(`FenceRejected`). `QueueAttack`의 분기는 다음과 같다.

| 결과 | 조건 | 응답 |
|---|---|---|
| `Queued` | 새 공격 | B에서 판정한 결과 |
| `Replay` | 같은 `AttackId`, 같은 내용 | 저장해 둔 이전 결과(64개까지) |
| `AttackConflict` | 같은 `AttackId`, 다른 내용 | 거절 |
| `AttackBusy` | 이번 틱에 이미 다른 공격이 있음 | 거절 |
| `StaleAttack` | 순번이 뒤로 가거나 128 넘게 건너뜀 | 거절 |
| `AssetBusy` | 저장 완료를 기다리는 중 | 거절 |
| `InvalidAttack`·`StaleMap` | 값이 범위를 벗어남, 이전 맵의 ID | 거절 |

**게시(N5).** 공격자에게는 `AttackResult`가 간다. 주변 플레이어에게는 결과 메시지가 아니라 복제 상태(몬스터 HP의 `ActorDelta`, 연출용 `ActorEffectBatch`)가 간다.

**처치(N7·N8).** `AttackResult`의 `Killed`와 `KillRewardId`는 판정의 결과이지 DB 성공의 증거가 아니다. 경험치·재화가 확정됐는지는 이후의 자산 갱신 메시지로만 알 수 있다.

## 결과 1: 몬스터가 살아남는 공격

대조군 Ping→Pong 40.7 ms. 아래 시각은 클라이언트가 보낸 순간을 0으로 한 ms이다.

| +ms | 프로세스 | 단계 | 세대 | tick | 내용 |
|---:|---|---|---:|---:|---|
| 0.00 | Client | C0.send | 1 | — | target=13 kind=0 |
| 2.00 | Gateway | G1.ws-recv | 1 | — | |
| 13.03 | Gateway | G2.lane-enqueued | 1 | — | |
| 13.31 | Gateway | G3.tcp-sent | 1 | — | |
| 14.54 | GameNode | N1.inbox-enqueued | 1 | — | |
| 36.17 | GameNode | N2.inbox-dequeued | 1 | 4985 | 대기열에서 21.6 ms 대기 |
| 39.83 | GameNode | N3.accept | 1 | 4985 | result=Queued |
| 48.03 | GameNode | N4.spatial | 1 | 4985 | section=45 Accepted damage=6 hp=2 |
| 49.04 | GameNode | N5.deliver | 1 | 4985 | Accepted |
| 56.39 | GameNode | N6.tcp-sent | 1 | 4985 | |
| 57.07 | Gateway | G4.node-recv | 1 | 4985 | |
| 57.27 | Gateway | G5.ws-sent | 1 | 4985 | |
| 59.08 | Client | C1.recv | 1 | 4985 | Accepted damage=6 hp=2 |

## 결과 2: 사거리 밖 거절

| +ms | 프로세스 | 단계 | 세대 | tick | 내용 |
|---:|---|---|---:|---:|---|
| 0.00 | Client | C0.send | 2 | — | target=13 |
| 2.44 | Gateway | G3.tcp-sent | 2 | — | |
| 2.53 | GameNode | N1.inbox-enqueued | 2 | — | |
| 59.50 | GameNode | N2.inbox-dequeued | 2 | 5079 | 대기열에서 57 ms 대기(직전 틱의 입력 마감을 놓침) |
| 59.88 | GameNode | N3.accept | 2 | 5079 | result=Queued |
| 60.47 | GameNode | N4.spatial | 2 | 5079 | section=46 OutOfRange damage=0 hp=2 |
| 60.90 | GameNode | N5.deliver | 2 | 5079 | OutOfRange |
| 63.92 | Client | C1.recv | 2 | 5079 | OutOfRange |

거절은 접수(N3)가 아니라 B의 판정(N4)에서 나온다. N3의 `Queued`는 "이번 틱에 판정한다"는 뜻일 뿐 성공이 아니다.

## 결과 3: 처치와 느린 저장

처치 공격 직전에 실습 DB에 쓰기 잠금(`BEGIN IMMEDIATE`)을 1.5초 걸었다. 앞의 두 공격은 생략하고 처치 구간만 옮긴다.

| +ms | 프로세스 | 단계 | tick | 내용 |
|---:|---|---|---:|---|
| 738.39 | Client | C0.send | — | 처치 공격 |
| 770.57 | GameNode | N3.accept | 5172 | Queued |
| 773.05 | GameNode | N4.spatial | 5172 | hp=0, reward=c3248645… |
| 774.31 | Client | C1.recv | 5172 | hp=0 (응답은 저장을 기다리지 않는다) |
| 819.48 | GameNode | N7.reward-reserved | 5173 | 같은 reward |
| 927.88 | Client | C0.send | — | 헛스윙(대상 없음) |
| 994.05 | GameNode | N3.accept | 5176 | result=**AssetBusy** |
| 2391.74 | GameNode | N8.reward-applied | 5198 | 잠금이 풀린 뒤 적용 |

`KillRewardId`가 판정(N4), 예약(N7), 적용(N8)을 잇는다. 저장이 끝나기 전의 다음 공격은 `QueueAttack`에서 `AssetBusy`로 거절된다. 보상을 예약한 바로 그 0에서 접수한 공격은 예약보다 먼저 접수됐으므로 B(`CombatSystem.Attack`)에서 `AssetBusy`가 된다. 저장이 끝났다는 사실이 아니라 **0에서 완료를 관찰한 순간**부터 다음 행동이 허용된다.

## 이 관찰이 말해 주지 않는 것

- 같은 PC의 QueryPerformanceCounter이므로 호스트가 다르면 시각을 이렇게 비교할 수 없다.
- 콘솔 클라이언트 기준이다. 브라우저의 화면 반영·애니메이션 시간은 포함하지 않는다.
- 한 번씩의 관찰이다. 지연 분포는 [9장의 측정](performance.md)에서 다룬다.
- 추적 자체가 로그를 쓰므로 켠 상태의 시간은 끈 상태보다 조금 길 수 있다.
