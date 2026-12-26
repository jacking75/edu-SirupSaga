# 주요 콘텐츠의 구현 흐름과 추가 실습 (E06e)

각 기능을 **규칙 데이터 → 클라이언트 의도 → 서버 검증 → 상태 변경 → 저장·복제 → 실패와 복구** 순서로 적었다. 코드 경로의 접두어는 다음과 같다. GN=`src/Server/SirupSaga.GameNode`, PS=`src/Server/SirupSaga.Persistence`, CT=`src/Shared/SirupSaga.Content`.

근거의 종류를 표에 적었다. **검사**는 저장소의 기존 검증 프로그램이 그 동작을 확인한다는 뜻이고, **실습**은 `tools/SirupSaga.PracticeClient`로 실행 서버에서 관찰했다는 뜻이고, **코드**는 소스를 읽어 판단했으며 실행으로 확인하지 않았다는 뜻이다.

## 1. 이동과 포탈 (5장)

| 단계 | 내용 |
|---|---|
| 규칙 데이터 | `content/preview.json`(서버 실행본)과 `content/rules/maps.json`의 발판·사다리·포탈. 설계 원본은 `assets-src/maps/designs/<mapId>.json` |
| 의도 | `MoveInput`(가로·세로·점프·내려가기 + 입력 순번, 클라이언트 tick), `PortalUse`(intent ID, 포탈 ID) |
| 검증 | 이전 baseline·세대·epoch 입력은 조용히 버린다. `MovementSystem`의 `Duplicate`·`RateLimited`는 클라이언트에 알리지 않는다. 포탈은 `PortalTooFar`(가로 48, 세로 72 초과), `AssetBusy`, `UnknownPortal` 등(단일 구성). 분산 구성의 포탈은 인계라서 세로 96까지이고, 거리·대상이 맞지 않으면 `portal_destination_invalid`다 |
| 상태 | 세션의 물리 상태를 B에서 시뮬레이션(`PhysicsEngine`, 1/256 px, 틱당 5 substep)하고 C에서 위치·섹션을 게시, D에서 `MoveAck` |
| 저장 | 위치는 매 틱 저장하지 않는다. 종료 저장(`GN SessionLifecycle`)과 맵을 옮기는 트랜잭션(포탈, 인계, NPC 이동, 부활 등)에서 남는다 |
| 복구 | 클라이언트는 `MoveAck`와 다르면 되돌린 뒤 이후 입력을 다시 적용한다(`MovementStore`). 같은 포탈 intent는 영수증으로 재응답한다 |

| 입력 하나 | 이전 | 이후 | 실패하면 그대로인 값 | 근거 |
|---|---|---|---|---|
| 시작 위치에서 오른쪽 `MoveInput` | x=0, idle | x 증가, walk, `LastAcceptedInput` 갱신 | — | 실습(추적·부하 봇), 검사 `--movement` |
| 포탈에서 먼 곳에서 `PortalUse` | map 100000000 | 변화 없음 | 맵, 위치, baseline | 검사 `--movement` |
| 시계가 40틱 늦은 `MoveInput` 20개 뒤 정상 입력 | 예측 x 93, 서버 x -26 | 다음 ACK에서 125px 보정, 멈춘 뒤 차이 0 | 서버 위치 | 실습(`correction`) |

**과제: 발판 하나 더하기.** 운영 콘텐츠를 건드리지 않고 후보를 만든다.

```powershell
Copy-Item assets-src/maps/designs/100000000.json .runtime/my-map.json   # footholds에 겹치지 않는 id(예: 950. 908은 연습 다리가 쓴다)로 한 줄 추가
node tools/content/apply-map-design.mjs .runtime/my-map.json --out .runtime/exercise/foothold
node tools/content/verify-content.mjs .runtime/exercise/foothold
dotnet run --project tools/SirupSaga.EventTool -- --reach .runtime/exercise/foothold 100000000
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-local.ps1 -ContentRoot .runtime/exercise/foothold
```

코드 변경은 없다. 두 화면에서 새 발판에 오르내리고, 서로의 거리가 좌우 600px 또는 상하 400px를 넘나들 때 상대 화면에서 캐릭터가 사라지고 나타나는지 본다(기준은 섹션 경계가 아니라 거리다). 타이틀에 "게임 파일이 최신이 아닙니다" 안내가 뜬다. 그림 묶음을 만들 때의 콘텐츠 hash와 다르다는 뜻이며 그대로 시작할 수 있다. 지형 그림은 발판 좌표에서 그린다. 5장 과제도 같은 출력 폴더를 쓰므로 둘을 이어서 할 때는 `.runtime/exercise/foothold`를 먼저 지운다.

## 2. 몬스터, 공격, 스킬 (6장)

| 단계 | 내용 |
|---|---|
| 규칙 데이터 | `content/rules/combat.json`(몬스터 속도·접촉·재등장, 드롭), `content/rules/abilities.json`(스킬), 맵 `spawns`의 `mob:<id>` |
| 의도 | `AttackUse`(대상 handle, 방향, AttackId, 순번), `AbilityUse`(operation ID, cast 순번, 대상, 기대 revision 4종) |
| 검증 | 접수 `QueueAttack`: `Replay`·`AttackConflict`·`AttackBusy`·`StaleAttack`·`AssetBusy`. 판정 `Attack`: `Cooldown`·`OutOfRange`·`TargetDead`·`Dead` 등. 스킬: `ability_cooldown`, `stale_cast_sequence`, `insufficient_ability_resources`, `ability_target_out_of_range` 등 |
| 상태 | 몬스터는 섹션 소유로 B에서 움직이고(가로로 가장 가까운 생존 플레이어를 추적, 접촉 피해만 있다) C에서 게시 |
| 저장 | 처치는 다음 0에서 `CommitKillRewardAsync`(EXP·드롭·영수증, 키는 `KillRewardId`). 스킬 비용·쿨다운·버프는 `AbilityOperations` 영수증과 함께 한 트랜잭션 |
| 복구 | 모호한 커밋은 영수증을 조회한 뒤 같은 ID로 재시도. `lease_lost`는 3초 뒤 새 ID로 다시 평가 |

| 입력 하나 | 이전 | 이후 | 실패하면 그대로인 값 | 근거 |
|---|---|---|---|---|
| 사거리 안 `AttackUse` | 달팽이 HP 8 | HP 2(피해 6, 무작위 범위) | — | 실습(추적) |
| 사거리 밖 `AttackUse` | HP 2 | HP 2, `OutOfRange` | 몬스터 HP | 실습(추적) |
| 같은 `AttackId` 재전송 | 처리 끝남 | 이전 결과를 다시 받음 | 몬스터 HP | 실습(`trace --scenario replay`) |
| 쿨다운 중 스킬 | MP m | MP m, `ability_cooldown` | MP, 아이템, 쿨다운 만료 시각 | 검사 `AbilityTool` |

**스킬 학습.** `AbilityUse`의 동작 `AllocateSp`다. 한 트랜잭션에서 `Characters.Sp`, `CharacterAbilities.SkillRevision`, `CharacterSkills`, `AbilityOperations` 영수증을 쓴다. `insufficient_sp` 같은 규칙의 거절도 영수증으로 남긴다(`AbilityExecutionRepository`, `AbilityOperationRepository`).

**몬스터 한 마리의 한 살이.** 처치 경험치와 재등장이 서로 다른 페이즈에서 정해진다. 코드를 읽어 정리했고, 처치와 재등장 뒤의 재공격은 `boundary` 실습에서 관찰했다([실패 재현 기록](failures.md) 4번).

| 단계 | 일어나는 일 | 페이즈·코드 |
|---|---|---|
| 탐색 | 주위 3×3 section의 살아 있는 플레이어 중 높이 차 64 이내에서 가로로 가장 가까운 대상을 고르고, 24보다 멀면 그쪽으로 방향을 바꾼다 | B, `CombatSystem.StepMob` |
| 이동 | 발판을 따라 걷고 끝에서 이어진 발판이 없으면 돌아선다 | B, `StepWalk` |
| 공격 | 가로 30·세로 48 안의 플레이어에게 접촉 피해를 주고 대상마다 재사용 간격을 둔다. 따로 시전하는 공격 동작은 없다 | B, `StepMob` |
| 사망 | HP가 0이 되면 처치(`CombatKill`)와 `RewardId`가 정해진다. 2틱 뒤 화면에서 뺀다(`Retired`) | B 판정, C `FrameCombat` |
| 보상 | 기여자의 자산을 예약하고 DB에 확정한다. 확정하거나 버린 시점에 재등장 틱을 정한다(5초 뒤) | 0, `ReserveReward`·`CommitReward` |
| 재등장 | 보상이 해결됐고 화면에서 빠진 몬스터만 새 handle로 만들고 HP·기여도를 초기화한다. 옛 handle을 향한 공격은 새 개체에 맞지 않는다 | C, `Respawn` |

**과제: 재사용 대기시간이 있는 공격 스킬 추가.** `tools/exercises/add-skill.mjs`가 운영 content를 바꾸지 않고 `.runtime` 아래 후보에 초보자 근접 스킬(1901, 고정 피해 5, 재사용 3초) 하나를 더한다. 새 메시지·서버 코드·DB migration은 필요 없다. `tools/SirupSaga.PracticeClient skill`이 두 사람의 동시 시전, 같은 operation 재전송, 드롭 소유, 재사용 대기, 사거리 밖, 버프 만료를 실행 서버에서 확인한다(**실습**). 후보를 운영 content에 정식으로 넣으려면 `build-ability-rules.mjs`의 보충 블록, `verify-content`의 보충 ID 목록, pack hash를 함께 고쳐야 하며 이 경로는 실행해 보지 않았다(**코드**).

> 능력 규칙을 바꾸면 규칙 버전이 달라진다. 저장돼 있던 buff·회복 타이머·상태이상은 다음 자산 읽기에서 만료로 확정된다. 이 처리가 없을 때 캐릭터가 입장하지 못한 재현과 수정은 [실패 재현 기록](failures.md) 3번에 있다. 배운 스킬을 삭제하거나 최대 레벨을 낮추는 변경은 이행 절차가 따로 필요하다.

## 3. 드롭 획득과 인벤토리 (6·7장)

| 단계 | 내용 |
|---|---|
| 규칙 데이터 | `combat.json` 드롭 표(소유 30초, 소멸 120초), `items.json`의 묶음 한도, 종류별 24칸 |
| 의도 | `DropPickup`(operation ID, drop ID). 클라이언트는 40×30 안에서만 보낸다 |
| 검증 | `AssetBusy`·`Pending`은 메모리에서, 나머지는 DB에서: `drop_owner_or_map`, `drop_too_far`(48·72), `drop_unavailable`, `inventory_full` |
| 저장 | 조건부 `UPDATE … WHERE PickedBy IS NULL`, 인벤토리 지급, 영수증을 **한 트랜잭션**으로 |
| 복구 | 메모리의 드롭은 커밋 영수증을 0에서 적용할 때만 지운다. 모호하면 Find 후 재시도 |

| 상황 | 이전 | 이후 | 실패 쪽에서 그대로인 값 | 근거 |
|---|---|---|---|---|
| 두 캐릭터가 같은 드롭 | 드롭 1, 가방 A·B | 한 명만 지급, 다른 한 명 `drop_unavailable` | 진 쪽의 가방과 revision | 검사 `CombatDbChecks` |
| 가방이 가득 참 | 24칸 사용 | `inventory_full` | 드롭은 남고 영수증 없음, 부분 지급 없음 | 검사 `InventoryDbChecks` |

실행 서버에서는 `pickup` 실습이 두 캐릭터로 확인한다(2026-12-26, 2회). 가방이 가득 찬 주인은 `inventory_full`, 소유 시간 안의 다른 사람은 `drop_owner_or_map`이었다. 33초 뒤 같은 메소를 동시에 주우면 한 명만 수락되고 다른 한 명은 `drop_unavailable`이었으며 메소 증가 합은 드롭 수량과 같았다. 승자는 실행마다 달랐다.

## 4. NPC, 퀘스트, 상점, 거래 (7장)

| 단계 | NPC 대화·상점·제작·퀘스트 | 플레이어 상점·교환 |
|---|---|---|
| 규칙 데이터 | `content/rules/npcs.json`(`scripts`, `crafts`, `quests`) | 없음(가격은 판매자가 정함). 수수료는 코드 |
| 의도 | `NpcOpen`, `NpcUse`(conversation, 기대 step, action, choice, number, 기대 revision) | `EconomyUse`(action, group, item, 수량, mesos, 기대 revision) |
| 검증 | `NpcOutOfRange`, `npc_step_conflict`, `inventory_revision_conflict`, `insufficient_mesos`, `npc_material_missing`, `inventory_full`, `quest_not_ready` | `economy_asset_busy`, `economy_revision_conflict`, `mesos_insufficient`, `inventory_full`, `trade_terminal` |
| 저장 | 영수증 `NpcOperations`. 거절도 영수증으로 남긴다 | 영수증 `EconomyOperations`, world 잠금 아래 한 트랜잭션 |
| 복구 | 대화가 살아 있는 동안 같은 `OperationId`는 저장된 결과를 돌려준다. 대화가 끝났거나 다시 접속한 뒤의 `NpcUse`는 `NpcConversationUnavailable`로 거절하며 결과는 `NpcQuery`로 확인한다. 끝난 대화의 새 요청은 `npc_step_conflict`·`npc_conversation_closed` | 접속 종료 시 걸어 둔 아이템·재화는 가방이 아니라 반환함으로 간다. 맵 이동만으로는 교환이 취소되지 않는다 |

| 입력 하나 | 이전 | 이후 |
|---|---|---|
| 상점에서 50메소 칼 구매 | 100메소, 칼 1개 | 50메소, 칼 2개(재전송해도 같음) |
| 제작 NPC에 껍질 2개 반납 | 껍질 2, 포션 0, 영수증 0 | 껍질 0, 포션 1, 영수증 1 |

| 상황 | 실패하면 그대로인 값 | 근거 |
|---|---|---|
| Roger 퀘스트 수락·완료(HP 비용, 보상 사과와 EXP) | 조건 미달이면 HP·가방·퀘스트 상태 | 검사 `NpcDbChecks`, RuntimeChecks NPC |
| 같은 단계의 동시 완료 | 두 번째는 `npc_step_conflict`, 보상 1회 | 검사 `NpcTool`, `NpcDbChecks` |
| NPC 상점 잔액 부족, 같은 구매 요청 재전송 | mesos·가방 | 실습(`shop`) |
| 두 구매자가 같은 매물 | 진 쪽 mesos·가방 | 검사 `EconomyDbChecks` |
| 교환 중 가방이 가득 찬 상태의 취소 | 아이템은 반환함으로, mesos는 즉시 | 검사 `EconomyDbChecks` |

**데이터만으로 새 수집 퀘스트를 만들 수 있는가?** 없다. 퀘스트를 "진행 중"으로 만드는 노드가 대화 규칙에 없고(Roger와 이벤트 퀘스트만 코드에 있다), 목표 종류도 처치 수뿐이다. 데이터만으로 가능한 것은 **반복 가능한 반납**이며, 아래 종합 실습이 그것이다. 수락·진행·완료 상태가 있는 퀘스트는 `NpcRules`에 규칙을, 필요하면 메시지(C# DTO → TypeScript 생성 → 서버 분기 → 브라우저)를 더해야 한다.

## 5. 파티 경험치 (6·8장)

- 분배 대상은 **타격 시점이 아니라 처치 뒤 다음 0에서 보상을 예약할 때** 정해진다(`GN FrameCombat.PreparePartyReward`). 보상 ID마다 한 번만 계산하므로 첫 계산이 확정이다.
- 살아 있는 대상의 조건: 같은 파티, lease 정상, 종료 중이 아님, 생존, **같은 채널·맵·instance**. 2명 미만이면 나누지 않는다.
- 처치 경험치는 먼저 기여자마다 정해진다. 몬스터 최대 HP의 60%를 넘게 때렸으면 전액, 아니면 4분의 1(최소 1)이다(`GN CombatSystem`).
- 파티원 기여분을 합쳐 살아 있는 파티원에게 균등 분배하고 나머지는 ID가 가장 작은 캐릭터에게 준다(`WorldSocialRules.SplitExperience`).
- 처치가 저장되기 전에는 기여자의 맵 이동이 `AssetBusy`로 미뤄진다.
- 예약과 커밋 사이에 탈퇴 등으로 구성원이 바뀌면 저장 트랜잭션이 파티 revision을 대조해 `party_reward_membership_conflict`로 거절한다. 서버는 옛 분배 계획을 버리고 1.2초 뒤 원래 기여자에서 다시 계산한다(`GN FrameCombat`, **코드**와 검사 `SocialDbChecks`). 예약과 커밋 사이의 짧은 구간을 실행 서버에서 겹쳐 보지는 않았다.
- 탈퇴, 맵 이동, 재접속이 **처치 전에** 일어난 경우는 `party` 실습으로 확인했다. 그 시점의 파티와 맵으로 분배했고 이전 파티 정보를 쓰지 않았다.
- 저장할 때 파티 정보가 바뀌었으면(`party_reward_membership_conflict`) 전부 되돌리고 다시 계산한다.

| 상황 | 결과 | 근거 |
|---|---|---|
| 2인 파티가 달팽이(EXP 3) 처치, 한 명만 공격 | 2와 1로 나뉨 | 검사 `--party`, 실습 `handin` |
| 파티원이 탈퇴한 뒤 처치 | 공격한 사람이 3, 탈퇴한 사람 0 | 실습 `party` |
| 파티원이 다른 맵에서 처치 | 남은 사람이 3, 다른 맵 0 | 실습 `party` |
| 파티원이 같은 맵으로 재접속한 뒤 처치 | 다시 2와 1 | 실습 `party` |
| 파티 구성이 저장 직전에 바뀜 | 다시 계산 후 1회 지급 | 검사 `SocialDbChecks` |

## 종합 실습: 두 사람의 사냥과 반납

두 캐릭터가 파티를 맺고 달팽이를 잡아 **껍질 2개**를 모아 제작 NPC에게 **빨간 포션**으로 바꾼다. 새 메시지와 서버 코드 없이 규칙 데이터 한 건으로 만든다. 먼저 스스로 해 보고 해설을 본다.

1. `crafts`의 group 2(수량을 고르는 조합식)에 무엇이 있는지 읽고 조합식 하나를 설계한다.
2. 콘텐츠 후보를 만들어 검증하고 그 후보로 서버를 띄운다. 운영 `content/`는 바꾸지 않는다.
3. 두 화면에서 파티 → 사냥 → 줍기 → 반납을 한다.
4. 마지막 확인 직후 연결을 끊고 다른 채널로 들어가 소지품을 확인한다. **몇 가지 결과가 허용되는가?**

<details>
<summary>해설과 자동 실행</summary>

해설은 `tools/exercises/collect-handin.mjs`다. 실행 방법과 기대 결과:

```powershell
node tools/exercises/collect-handin.mjs --out .runtime/exercise/collect
node tools/content/verify-content.mjs .runtime/exercise/collect
powershell -NoProfile -ExecutionPolicy Bypass -File tools/reset-practice-db.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-local.ps1 -ContentRoot .runtime/exercise/collect
dotnet run --project tools/SirupSaga.PracticeClient -- handin
powershell -NoProfile -ExecutionPolicy Bypass -File tools/stop-local.ps1
```

허용되는 결과는 둘뿐이다. 영수증이 있고 껍질 −2·포션 +1이거나, 영수증이 없고 둘 다 그대로다. 같은 `OperationId`를 다시 보내도 포션은 한 번만 늘어난다. 도구는 사다리를 오르는 대신 접속을 끊고 저장 위치를 NPC 앞으로 옮긴다. 채널을 옮겨도 재료와 보상, 영수증은 DB에 있으므로 따라온다.
</details>

9장에서는 `load --quest`로 파티 사냥과 반납을 반복하는 부하를 건다([성능 측정](performance.md)).
