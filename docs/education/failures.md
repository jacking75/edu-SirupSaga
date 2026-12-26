# 실패 재현 기록 (E08)

재현하기 전에는 결함으로 단정하지 않는다. 항목마다 **재현 입력 → 기대 → 관찰 → 원인 → 수정 → 회귀 방지**를 묶는다. 실험은 `tools/SirupSaga.PracticeClient`와 기존 검사 프로그램으로 한다. 환경은 별도 표기가 없으면 Windows 11 개발 PC 한 대, SQLite 단일 구성, Debug 빌드, 2026-12-25이다.

## 1. 채널 없는 입장, 재사용 입장권, 접속 중 재입장

- **입력:** `dotnet run --project tools/SirupSaga.PracticeClient -- admission`
- **기대:** 채널 미선택·점검 채널·사용한 입장권·접속 중 재요청은 거절하고, 기존 세션은 유지한다.
- **관찰:**

| 입력 | 관찰 |
|---|---|
| 채널 없이 입장권 요청 | 400 `channel_required` |
| 점검 중인 채널 3 선택 | 400 `channel_closed` |
| 같은 입장권을 다시 사용 | `ticket_rejected` |
| 접속 중 같은 계정으로 채널 2 요청 | 400 `account_active_or_session_invalid` |
| 첫 접속 종료 뒤 다시 요청 | 210 ms 뒤 발급, 채널 2 입장 |

- **결론:** 결함이 아니다. 다만 접속 중 재요청의 코드는 `character_active`(409)가 아니라 계정 단위 예약에서 걸리는 `account_active_or_session_invalid`(400)다. 입장 예약은 계정마다 하나이기 때문이며, 이 코드를 기대하는 기존 검사(`DistributedDbChecks`, `DistributedRuntimeChecks`)가 있어 바꾸지 않았다. 클라이언트에는 두 코드의 안내 문구가 모두 있다.
- **선택과 다른 경로:** 입장권에 묶인 경로는 클라이언트가 바꿀 수 없다. 저장 계층에서 입장권의 경로가 아닌 GameNode가 활성화하려 하면 `admission_route_mismatch`로 거절한다(`DistributedDbChecks`, PASS).
- **다시 접속한 직후의 이전 연결:** 인계 도중 Gateway를 종료하고 같은 계정으로 새로 입장하면 이전 인계는 `Superseded`가 되고, 이전 연결의 늦은 attach·resume은 거절된다(`DistributedRuntimeChecks -- --supersession`, PASS).

## 2. 읽기를 멈춘 수신자

- **입력:** 30명이 계속 움직이는 맵에서 1명이 WebSocket 읽기를 멈춘다. `... -- slow-receiver`
- **기대:** 멈춘 세션만 끊기고 원인을 로그에서 알 수 있다.
- **관찰:** 12초 안에 세션 31 → 30. 나머지는 유지됐다. 로그는 `Gateway session ended: ConnectionAbortedException ... queuedBytes=108462`뿐이었다. 송신 큐 한도(512 KiB)에 닿지 않았으므로 끊은 것은 송신 5초 제한인데, 로그로는 알 수 없었다.
- **원인:** `GatewaySession.SendAsync`가 제한 시간에 취소한 송신을 기록하지 않았다. 수신 루프에는 결과인 연결 중단만 남는다.
- **수정:** 종료 요청이 아닌 송신 취소에 `Gateway send timed out: queued bytes N`을 남긴다.
- **수정 후:** 11초 안에 세션 31 → 30이고, `Gateway send timed out: queued bytes 108462`가 함께 남았다.
- **틱 주기 수정 후의 재실행:** 7초 안에 세션 31 → 30이었고 이번에는 `Gateway outbound queue saturated: queued bytes 467712`가 남았다. 송신량이 늘어 5초 제한보다 큐 한도에 먼저 닿았다. 어느 보호가 먼저 작동하는지는 송신량에 따라 달라지므로 두 경고를 모두 남겨야 한다.
- **회귀 방지:** `slow-receiver`가 송신 시간 초과 또는 큐 포화 경고가 없으면 실패한다.

## 3. 규칙 갱신 뒤 저장된 일시 효과가 입장을 막음 (결함, 수정)

- **입력:** HP가 낮은 캐릭터가 서 있어 회복 타이머가 저장된 뒤, 저장된 타이머의 규칙 버전을 이전 값으로 바꾸고 다시 입장한다. 능력 규칙 콘텐츠를 갱신한 상태와 같다. `... -- rules-update`
- **기대:** 입장한다.
- **관찰:** `auth_activation_failed`. 다시 시도해도 같다.
- **원인:** `AbilityRules.Validate`가 저장된 buff·회복 타이머·상태이상의 규칙 버전이 현재와 같을 것을 요구한다. 저장 행을 만료하는 경로가 없어 해당 캐릭터는 계속 거절된다.
- **수정:** 자산을 읽는 트랜잭션(`LoadAssets`)에서 버전이 다른 행을 삭제하고 `EffectRevision`을 올리고 HP/MP를 새 최대치에 맞춘다(`RetireStaleEffects`). 읽기 전용 경로는 그런 행이 있으면 쓰기 경로로 넘긴다.
- **수정 후:** 같은 조작 뒤 맵 `100000000`에 입장했다.
- **회귀 방지:** `AbilityDbChecks`의 `rules_update_retires_stale_buff`. buff로 늘어난 최대 HP까지 채운 캐릭터의 buff 버전을 바꾼다. 수정 전에는 `invalid_ability_identity`로 실패하고 수정 후 통과한다.
- **남은 한계:** 콘텐츠에서 스킬을 삭제하거나 최대 레벨을 낮추는 변경은 배운 스킬·재사용 대기 행 때문에 여전히 거절될 수 있다. 재현하지 않았고 이행(migration) 절차가 필요하다.

## 4. 두 플레이어가 section 경계를 넘으며 같은 몬스터를 동시 공격

- **입력:** `100010000`의 section 경계 양쪽에서 두 봇이 왕복하며 같은 몬스터를 같은 순간에 60초 공격한다. Graph와 Single에서 각각 실행한다. `... -- boundary --label graph`
- **기대:** 중복 spawn·잔상·이중 처치가 없고 DB 처치 기록이 처치 수와 같다.
- **관찰:**

| 실행기 | 동시 공격 | 그중 두 사람의 section이 다른 것 | 경계 통과 | 응답 | 처치 / DB 처치 기록 | 이중 처치·중복 spawn·잔상 |
|---|---:|---:|---:|---|---|---|
| Graph | 43쌍 | 12쌍 | 119회 | 86/86 | 24 / 24 | 0 · 0 · 0 |
| Single | 43쌍 | 14쌍 | 105회 | 86/86 | 25 / 25 | 0 · 0 · 0 |

- **결론:** 관찰 범위에서는 재현되지 않았다. 두 실행기는 입력 시각이 같지 않으므로 이 결과는 "두 실행기에서 불변식이 유지됐다"는 뜻이며 틱 단위의 결과 일치를 증명하지 않는다. 고정 입력은 `RuntimeChecks`의 전투·드롭·상태이상·펫 검사가 `Single`과 `Graph` 양쪽에서 같은 기대값으로 통과하는 것으로 확인했다. 두 실행의 상태를 값 전체로 비교한 것은 아니다.

## 5. 보상 확정 전후에 접속을 끊고 같은 요청을 다시 보냄

- **입력:** 두 캐릭터가 파티로 달팽이를 잡아 껍질 2개를 모은다. 제작 NPC의 확인을 보내고 30ms 뒤에 연결을 끊는다. 채널 2로 다시 들어가 같은 `OperationId`의 `NpcUse`를 다시 보내고 `NpcQuery`로 결과를 묻는다. `tools/exercises/collect-handin.mjs`가 만든 후보 콘텐츠 서버에서 `... -- handin`
- **기대:** 반납은 전부 반영되거나 전혀 반영되지 않는다. 다시 보내도 보상이 두 번 지급되지 않는다.
- **관찰:**

| 실행 | 끊은 뒤 다시 접속 | 같은 요청 재전송 | `NpcQuery` |
|---|---|---|---|
| 1차 | 영수증 0, 껍질 2, 포션 0 | 도구가 결과를 출력하기 전에 멈췄다 | 보내지 않았다 |
| 2차 | 영수증 1, 껍질 0, 포션 1 | `NpcConversationUnavailable`, 변화 없음 | 보내지 않았다 |
| 3차 | 영수증 1, 껍질 0, 포션 1 | `NpcConversationUnavailable`, 변화 없음 | `Committed (Applied)` |

- **결론:** 결함이 아니다. 30ms는 커밋 앞일 수도 뒤일 수도 있고 두 결과 모두 원자적이었다. 다시 접속한 뒤의 재전송은 저장된 결과를 돌려주지 않고 거절한다. 결과를 모르는 클라이언트는 `NpcQuery`나 소지품 조회로 확인해야 한다.
- **실습 도구에서 고친 것:** 봇이 `MoveInput.ClientTick`에 자기 송신 횟수를 넣어 서버 시계 창(과거 8틱, 미래 4틱)을 벗어나면 이동이 거절됐다. 브라우저처럼 받은 서버 틱을 따르게 했다. 1차 실행은 1초 안에 `InventoryRequest`를 두 번 보내 둘째가 버려졌으므로 1초를 기다리게 했다. 앞의 문제를 좇다가 서버 틱 주기 결함을 찾았다([성능 측정](performance.md) 3절).

## 6. 같은 공격 재전송

- **입력:** 같은 `AttackId`의 `AttackUse`를 0.7초 뒤 다시 보낸다. `... -- trace --scenario replay`
- **기대:** 피해는 한 번만 적용하고 같은 결과를 돌려준다.
- **관찰:** 첫 요청은 `Queued` 뒤 section에서 피해 1(남은 HP 7). 두 번째는 `N3.accept result=Replay`이고 `N4.spatial`이 없으며, 클라이언트는 첫 요청의 `ServerTick=137` 결과를 다시 받았다.
- **결론:** 결함이 아니다. 저장해 두는 결과는 전투자당 64개다.

## 7. 원본 정지, 대상 인수, 이전 소유자의 늦은 쓰기

- **입력:** `dotnet run --no-build --artifacts-path .runtime/p11-process --project tools/SirupSaga.DistributedRuntimeChecks -- --routes --crashes` (먼저 같은 `--artifacts-path`로 빌드한다). World·Gateway·API와 GameNode 두 개를 실제 프로세스로 띄우고 지점마다 프로세스를 종료한다.
- **기대:** 어느 지점에서 멈춰도 한 시점에 캐릭터를 쓰는 노드는 하나다.
- **관찰:** 커밋 뒤 원본 종료, 대상 종료와 재접속, Coordinator 재시작, `Prepared`·`TargetReady`에서 원본 종료의 확인 지점이 모두 통과했다. 옛 fence로 복구를 시도하면 `coordinator_lease_lost`로 거절됐다. 이전 소유자 epoch의 늦은 저장을 거절하는 것은 `DistributedDbChecks`와 `AbilityDbChecks`의 fence 검사가 확인하며 두 검사 모두 통과했다.
- **도중에 만난 검사 자체의 문제:** Coordinator를 재시작한 직후 fence 조회가 409였다. 새 프로세스는 죽은 프로세스의 lease(15초)가 만료돼야 소유자가 되는데 검사가 `/health`만 확인했다. 서버 동작은 설계대로이며, 검사가 lease 획득을 기다리게 고쳤다(`14af7819`).

## 8. 서버 순간이동을 일으킨 요청의 결과가 사라짐 (결함, 수정)

- **입력:** 위 분산 검사의 NPC 택시 구간. 비용을 내고 다른 노드의 맵으로 이동한다.
- **기대:** `NpcResult(Committed)`를 받은 뒤 새 맵에 입장한다.
- **관찰:** 비용은 DB에 확정되고 이동도 시작되지만 `NpcResult`가 끝내 오지 않았다(`websocket_timeout_waiting_NpcResult`). 서버 변경 전의 커밋(`d8468696`)에서도 같았다.
- **원인:** 결과는 기능별 응답 큐에 쌓였다가 D에서 나간다. 순간이동은 그보다 앞선 C에서 `TransferFrozen`을 켜고, D는 얼어 있는 세션의 기능 출력을 건너뛴다. 대상 노드의 상태에는 그 응답이 없다. 부활·귀환 아이템·문·리액터처럼 `BeginAssetTransfer`를 쓰는 다른 작업도 같은 구조다.
- **수정:** 순간이동을 시작한 틱에는 출발 노드가 아직 소유자이므로 D에서 기능 출력을 한 번 내보낸다(`TakeSourceOutputs`).
- **수정 후:** 택시·부활 구간을 포함해 `Distributed runtime sqlite PASS`.
- **회귀 방지:** 기존 `DistributedRuntimeChecks --routes`의 `taxi_cost_committed`. 새 검사를 더하지 않았다. 부활 외의 나머지 순간이동 경로는 개별로 재현하지 않았다.

## 9. 접속 하나의 폭주가 모든 접속을 끊음 (결함, 수정)

- **입력:** 플레이어 한 명이 접속한 상태에서 로그인하지 않은 접속이 60 KiB 메시지 16개를 보낸다. `... -- flood` (2026-12-26)
- **기대:** 보낸 접속만 끊긴다.
- **관찰:** 먼저 접속한 플레이어도 끊겼다. GameNode 로그는 `Internal peer closed: InvalidDataException`이다.
- **원인:** `NodeListener`가 세션 입력 한도(256 KiB)를 넘으면 예외를 던져 Gateway 연결 전체를 닫았다. Gateway는 65,536바이트까지의 메시지를 본문 검사 없이 넘기고 개수(초당 100개)만 제한했다.
- **수정:** `NodeListener`는 빈 packet을 돌려보내 그 접속만 닫게 한다. 종료 알림에는 세션 한도를 적용하지 않는다. Gateway는 접속당 1초에 64 KiB까지만 받는다(`1441f382`).
- **수정 후:** GameNode만 고쳐도 다른 플레이어는 유지됐고, Gateway까지 고치면 `Rate exceeded`로 Gateway에서 끝났다.
- **회귀 방지:** `flood`는 먼저 접속한 플레이어가 Ping에 응답하지 않으면 실패한다. 두 방어 가운데 하나만 남아도 통과하므로, 어느 한쪽의 제거는 잡지 못한다.
