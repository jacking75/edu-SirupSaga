# 틱의 실행 범위와 동기화 지점 (E06d)

코드 경로의 접두어는 GN=`src/Server/SirupSaga.GameNode`, FW=`src/Framework/Mmo.Core`다. `src/Framework`는 수정하지 않는다.

## 1. 누가 어느 thread에서 도는가

GameNode는 `LongRunning` thread 하나에서 50ms 틱 루프를 돈다(`GN FrameRuntime.ExecuteAsync`/`Loop`). 다음 틱 시각을 누적해 정하므로 대기가 늦게 깨어나도 평균 주기는 50ms이고, 한 주기 넘게 밀리면 놓친 틱을 버려 몰아서 돌리지 않는다([성능 측정](performance.md) 3절).

| 페이즈 | 실행 | 다음 페이즈로 넘어가는 조건 | 코드 |
|---|---|---|---|
| 0 Admin | 틱 thread 하나 | `Admin()` 반환 | `Admin`, `IoCompletionBridge.ApplyReady` |
| A NonSpatial | ThreadPool. `ExclusiveTask`가 선언한 자원마다 FIFO | `PhaseLatch.CloseAndWait()` 뒤 `ThrowIfFaulted()` | `ProcessPing`, `RunMapAbilities` |
| B Spatial | ThreadPool. section 의존 그래프(`Single`이면 틱 thread 하나) | `StaticGraph.RunFrame()` 반환 | `Spatial(section)`, `FW StaticGraph` |
| C Migrate | 틱 thread 하나 | 마지막 `PublishViewSnapshot()` 반환 | `Publish*` |
| D Deliver | `Parallel.ForEach(세션)`. 틱 thread도 참여한다 | `Parallel.ForEach` 반환 | `Deliver(session)` |

동기화 지점은 다섯 곳이다.

- **A**: `ExclusiveTask.Run`은 자원의 `Tail`을 `Interlocked.Exchange`로 바꿔 앞선 작업 뒤에 자신을 잇는다. 여러 자원을 잡을 때는 `ResourceId` 오름차순으로 잡아 교착을 막는다. 끝은 `PhaseLatch`가 센다.
- **B**: 노드가 끝나면 `OnNodeFinished`가 후행의 남은 선행 수를 `Interlocked.Decrement`로 줄여 0이 된 노드만 큐에 넣는다. 남은 노드 수가 0이 되면 `_frameDone`(`ManualResetEventSlim`)을 켜고, `RunFrame`의 호출자가 그것을 기다린다.
- **D**: 세션마다 `Deliver`를 `Parallel.ForEach`로 돌리고, 모두 반환해야 틱이 끝난다(`FrameRuntime.Loop`).
- **D → 틱 밖**: D는 만든 출력을 `NodePeer.Outbound`(`ByteQueue`)에 `TryWrite`만 하고, Gateway 연결마다 하나인 송신 task가 꺼내 보낸다.
- **틱 밖 → 0**: 네트워크 thread와 DB worker는 큐(`_input`, `_closed`, `IoCompletionBridge`)에 넣기만 한다.

## 2. 쓰기 대상과 충돌

- **0·C**: thread가 하나이므로 session 목록, membership, section 소속, 게시 view를 바꾼다.
- **A**: 선언한 자원만 쓴다. 현재 `ProcessPing`(세션 자원)과 맵 범위 기술(맵마다 `AbilityMapResource`)이 있다.
- **B**: 자기 section의 소유물과 주위 3×3 안의 대상을 쓴다. section (x, y)의 색은 `(x%3)+3*(y%3)`이고, 3×3이 겹치는 두 section은 색이 낮은 쪽이 선행이다(`FW WavefrontGrid.PredecessorsOf`). 겹치지 않으면 동시에 돈다. 간선은 전이적으로 중복인 것을 뺀다.
- **D**: 게시된 view를 읽고 자기 세션의 출력과 복제 기록만 쓴다.

```text
맵 6×3 section의 색          (0,0)이 끝나야 (1,0)·(0,1)… 가 시작한다
 0 1 2 0 1 2                 3칸 떨어진 (0,0)과 (3,0)은 같은 색 0 → 동시에 가능
 3 4 5 3 4 5
 6 7 8 6 7 8
```

같은 틱의 두 공격은 도착 순서가 아니라 **공격자 section의 색 순서**, 같은 section 안에서는 `Fighters` 배열 순서(세션 목록 순회 순)로 판정된다(`GN FrameCombat.StepCombat`). 도착 시각은 어느 틱에 들어가는지만 정한다. 버프·DarkSight 만료와 스킬 재사용 대기처럼 시각(ms)을 읽는 규칙은 같은 입력이라도 실행 시각에 따라 달라진다. 기본 공격 간격(`NextAttackTick`)은 틱 번호로 센다.

### 2.1 A에서 같은 세션과 다른 세션

`ProcessPing`은 세션을 자원으로 선언한다(`ExclusiveTask.Run(..., _latch, work.Session)`). 자원마다 마지막 작업(`Tail`)을 기억하고 새 작업을 그 뒤에 잇는다.

| 같은 틱의 두 작업 | 실행 |
|---|---|
| 같은 세션의 Ping 두 개 | 두 번째는 첫 번째가 끝난 뒤에 돈다. 순서는 `Run`을 부른 순서다 |
| 서로 다른 세션의 Ping 두 개 | 선행이 없으므로 다른 worker에서 동시에 돌 수 있다 |

선언하지 않은 것을 쓰면 이 보호가 적용되지 않는다. 두 세션이 함께 바꾸는 값이라면 두 자원을 모두 선언하거나 0으로 옮긴다.

예외는 이렇게 전달된다(`FW TaskNode.Execute`, `PhaseLatch`). 작업이 던진 첫 예외를 latch에 기록하고, 아직 시작하지 않은 작업은 본문을 건너뛴 채 완료 처리한다. 그래서 `CloseAndWait()`는 멈추지 않고 돌아오고, 이어진 `ThrowIfFaulted()`가 틱 thread에서 `TaskGraphExecutionException`을 던진다. B 이후는 실행되지 않는다. 반쯤 바뀐 상태를 게시하지 않는 대신 틱 루프가 멈추고 모든 연결이 끊긴다.

### 2.2 C와 D의 경계

B에서 캐릭터가 section 경계를 넘었을 때 그 자리에서 `_sections`의 목록을 바꾸면, 이웃 section 작업이 아직 읽는 목록이 바뀐다. 그 틱에 캐릭터가 두 section에서 모두 처리되거나 어느 쪽에서도 처리되지 않을 수 있다. 그래서 B는 위치만 계산하고, 소속 변경과 조회용 view 게시(`PublishViewSnapshot`)는 thread 하나인 C가 한다. D의 `Parallel.ForEach`는 게시된 view(`PublishedActors`)를 함께 읽기만 하고, 각 세션의 출력 목록·순번·복제 기록은 그 세션을 맡은 작업 하나만 쓴다.

### 2.3 DB 완료를 적용하기 전의 확인

저장 작업이 도는 동안 게임은 여러 틱을 더 진행한다. 그 사이에 세션이 닫히거나, 같은 캐릭터가 새 세대로 다시 들어오거나, 맵 소유권(epoch)이 넘어갈 수 있다. `IoCompletionBridge`는 완료를 다음 0에서만 적용하고, 적용하는 쪽이 `IoContext`의 세션 세대·owner epoch·요청 token을 다시 확인한다(`GN SessionLifecycle`, 자산 작업은 시도 token과 참가자의 작업 ID). 확인 없이 적용하면 이전 접속의 결과가 새 접속의 상태를 덮어쓴다.

## 3. `Single`이 바꾸는 것

`Frame:Mode=Single`은 B의 `_spatial.RunFrame()`을 `RunFrameSingleThreaded()`로 바꾸는 것뿐이다. A와 D는 그대로 병렬이고 0·C는 원래 하나다. 그래서 Single/Graph 비교로 말할 수 있는 것은 B의 병렬화 효과뿐이며, 틱 전체 시간의 변화는 B가 틱에서 차지하는 비율만큼이다.

## 4. 실험

### 4.1 실행 순서 (서버 없음)

```powershell
dotnet run -c Release --project tools/SirupSaga.PracticeClient -- graph --layout spread
dotnet run -c Release --project tools/SirupSaga.PracticeClient -- graph --layout hotspot
```

`graph`는 6×3 `WavefrontGrid`와 `StaticGraph`에 총 36ms의 가짜 작업을 올리고 section별 thread와 시작·끝 시각을 낸다. thread 번호와 순서는 실행마다 달라지므로 정답으로 고정하지 않는다. 확인하는 것은 **선행 위반 0, 3×3이 겹치는 section의 동시 실행 0**이다.

2026-12-25 실행 결과(논리 프로세서 20개, Debug 빌드)는 다음과 같다.

| 실행기 | 배치 | 전체 시간 | 사용한 thread | 선행 위반 | 겹치는 section 동시 실행 |
|---|---|---:|---:|---:|---:|
| Single | spread | 36.0 ms | 1 | 0 | 0 |
| Graph | spread | 18.2 ms | 2 | 0 | 0 |
| Single | hotspot | 36.0 ms | 1 | 0 | 0 |
| Graph | hotspot | 36.1 ms | 1 | 0 | 0 |

- `spread`에서 thread가 2개뿐인 것은 6×3 grid의 한계다. 가로로 3칸 이상 떨어진 section만 겹치지 않으므로 동시에 도는 section은 많아야 2개다.
- `hotspot`에서는 `(1,1)`이 36 ms를 쓰고 그 뒤의 section은 선행 조건 때문에 기다린다. 워커가 남아도 줄일 수 없다.
- Single의 시작 순서는 `3, 4, 5, 0, …`처럼 번호순이 아니었다. 위상 순서이기만 하면 되므로 특정 순서에 의존하는 코드를 두지 않는다.

### 4.2 실제 서버의 Single/Graph

봇 96개, Release 빌드, 3회 중앙값이다. 조건과 원자료는 [performance.md](performance.md)에 있다.

| 배치 | 실행기 | 틱 p50 / p99 | B p50 / p99 | B 동시 워커 최대 |
|---|---|---|---|---:|
| spread | Graph | 2.35 / 7.77 ms | 0.44 / 3.62 ms | 8 |
| spread | Single | 2.82 / 8.64 ms | 0.96 / 4.17 ms | 1 |
| hotspot | Graph | 3.77 / 9.34 ms | 0.98 / 5.08 ms | 5 |
| hotspot | Single | 3.74 / 10.43 ms | 0.86 / 4.78 ms | 1 |

실제 틱은 가짜 작업과 다르다. 세 맵에 나뉜 `spread`에서는 Graph가 B의 p50을 0.96ms에서 0.44ms로 줄였다. 한곳에 모인 `hotspot`에서는 B 임계 경로가 작업 합과 같아 이득이 없었다. 조건과 3회 범위는 [성능 측정](performance.md) 2절에 있다.

## 5. 새 상태 변경 작업을 둘 때

| 질문 | 예 | 둘 곳 |
|---|---|---|
| session 목록, membership, 소유권, DB 완료를 바꾸는가 | 입장·퇴장, 저장 완료 적용 | 0 |
| 대상이 자기 위치의 3×3 section 안에 있는가 | 근접 공격, 발판 충돌, 몬스터 AI | B |
| 넓지만 자원을 미리 셀 수 있는가 | 맵 전체 기술 | A (`ExclusiveTask`로 자원 선언) |
| B의 결과를 모두가 보게 게시하는가 | 위치·섹션 이동 | C |
| 게시된 것을 읽어 보내기만 하는가 | AOI 변화분 | D |
| DB·네트워크를 기다리는가 | 저장, World 호출 | 어느 페이즈도 아니다. 0에서 복사한 값으로 요청하고 다음 0에서 완료를 적용한다 |

선행 조건은 "앞 페이즈의 결과를 읽는가"로 정하고, 외부 효과는 `_io.Begin`으로만 낸다(용량 1024, `false`면 거절을 처리해야 한다). B·D의 작업에서 던진 예외는 페이즈 끝에서 다시 던져지고 틱 루프가 멈추며 모든 세션이 끊긴다(`Loop`의 `catch`). 예상 가능한 거절은 예외가 아니라 결과 코드로 만든다.

같은 입력에서 결과가 보존되는지는 `tools/SirupSaga.RuntimeChecks`의 Single/Graph 전투 비교로 확인한다. 새 작업을 더하면 이 비교에 그 작업을 거치는 입력을 넣는다.
