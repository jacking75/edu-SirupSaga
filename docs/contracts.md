# 프로토콜·DB·콘텐츠·클라이언트 구현 계약

- [x] 브라우저와 서버의 MemoryPack wire 계약을 정의한다.
- [x] 로그인 API·내부 인증·세션 상태를 정의한다.
- [x] SQLite/MySQL DI와 영속 상태 불변식을 정의한다.
- [x] 콘텐츠 재구성과 three.js projection 계약을 정의한다.
- [x] P01 이후 생성된 DTO·실제 SQL·브라우저 왕복으로 계약을 검증한다.

P01~P05의 패킷·DB·브라우저 계약은 실제 코드와 단계별 검증으로 확정했다. 이후 기능의 표와 메시지 예시는 해당 단계에서 구현·검증할 설계이며 전체 기능 완료를 뜻하지 않는다. 현재 결과는 `docs_working/verification/Pxx.md`를 따른다.

## 1. 외부 패킷

게임 통신은 binary WebSocket과 MemoryPack body를 사용한다. WebSocket message 하나에는 packet 하나만 넣는다. 텍스트 JSON은 게임 패킷에 사용하지 않는다. 로그인 API는 별도 HTTPS JSON을 사용하며 API 응답 DTO는 OpenAPI에서 TypeScript 타입을 생성한다.

기반 프레임워크의 TCP용 5byte 헤더는 전체 길이 16bit와 packet ID만 가진다. 새 게임에는 버전·request correlation·입력 순서를 넣기 위해 별도 24byte 헤더를 정의한다. 이것은 기존 프레임워크 패킷과 호환하지 않는다.

| offset | 필드 | 형식 | 의미 |
|---|---|---|---|
| 0 | TotalSize | u32 LE | 헤더 포함 길이다. 허용 범위는 24~65536 byte다 |
| 4 | PacketId | u16 LE | C2S/S2C 등록된 번호다 |
| 6 | ProtocolVersion | u16 LE | 초기 1이다 |
| 8 | Sequence | u32 LE | 연결·방향별 순번이다. wrap 전에 재연결한다 |
| 12 | RequestId | u64 LE | 요청·응답 상관관계다. event는 0을 허용한다 |
| 20 | Flags | u16 LE | v1은 0이다. 미지원 값은 거절한다 |
| 22 | Reserved | u16 LE | 0이어야 한다 |
| 24 | Body | MemoryPack | PacketId에 고정된 DTO다 |

인증된 session과 character는 Gateway 내부 envelope에서 전달한다. 외부 header에는 신뢰할 node/owner 정보가 없다. 초기 Hello에서 ProtocolVersion, protocol manifest hash와 content pack hash를 교환하고 불일치하면 게임 입장을 거절한다. 버전 번호가 같다는 이유만으로 schema hash 차이를 허용하지 않는다.

RequestId는 연결 내 correlation이고 OperationId는 재접속까지 살아 있는 durable operation 식별자다. OperationId는 Guid이며 payload에 둔다. 이동은 InputSequence와 마지막 반영 sequence를 사용하며 Gateway 전달만으로 반영됐다고 ACK하지 않는다. 재접속 후 입력 sequence 공간은 새 session generation으로 바뀐다.

### DTO 생성

공식 [MemoryPack TypeScript 문서](https://github.com/Cysharp/MemoryPack#typescript-and-aspnet-core-formatter)의 C# 생성 경로를 사용한다. 공개 wire DTO는 `[MemoryPackable]`, `[GenerateTypeScript]`가 붙은 partial class로 정의한다. 일반 C# 빌드는 프로젝트별 `obj/typescript`에 reader/writer를 생성한다. `dotnet run --project tools/SirupSaga.ProtocolTool -- generate`는 별도 임시 경로에서 재빌드를 마친 뒤 `client/src/generated/protocol`과 manifest를 게시한다. `check`는 독립 재생성과 전체 파일을 비교한다. 병렬 C# 빌드가 클라이언트 생성물을 덮어쓰지 않으며 생성물을 손으로 수정하지 않는다.

- 공용 필드는 bool, int/uint, short/ushort, float/double, string, Guid, long/ulong, 배열과 명시적 class DTO로 한정한다.
- long/ulong은 TypeScript bigint로 다룬다. SQL/API JSON의 64bit ID는 문자열로 표현하고 Number로 변환하지 않는다.
- wire에 decimal, char, open generic, 임의 object, 내부 actor struct, System.Numerics 타입을 노출하지 않는다. 날짜는 UTC Unix milliseconds long으로 명시한다.
- 필드 순서·nullable·배열 null/empty 구분을 계약에 고정한다. 기본 MemoryPack의 일부 버전 허용 동작에 schema 배포 호환을 맡기지 않는다.
- PacketId enum과 header layout manifest는 같은 protocol 도구에서 C#/TS 출력으로 생성한다. 숫자를 양쪽에서 수동 유지하지 않는다.
- protocol 도구는 별도 임시 디렉토리에 재생성하고 체크인 출력과 비교한다. incremental build가 우연히 generator를 건너뛰었다는 이유로 일치라고 보고하지 않는다.

헤더 검사만으로 body가 안전한 것은 아니다. GameNode의 bounded decoder는 역직렬화 전/중 collection length·문자열 byte 수·중첩 깊이·허용 enum·packet별 최대 객체 수를 검사한다. 64 KiB 입력에 거대 배열 길이를 쓰는 공격도 검증한다. 정상 framework MemoryPackDeserializer를 크기 검증 없이 그대로 호출하지 않는다. TypeScript 생성 reader의 hostile S2C 입력도 실패 시 session을 닫고 무한 할당하지 않게 한다.

P01 계약 검증은 실제 C#→TS→C# 왕복, UTF-8 한글·null/empty·bigint·Guid·배열을 포함한 실제 게임 DTO, schema 불일치, WS fragment, 초과 길이·거짓 배열 길이를 대상으로 한다. 라이브러리 자체를 다시 테스트하는 대신 프로토콜에서 필드·순서·숫자 손실·할당 결함을 잡는다.

### 메시지군

| 단계 | C2S 예시 | S2C 예시 | 필수 식별자 |
|---|---|---|---|
| P01 | Hello, Authenticate, Ping | HelloResult, AuthResult, Pong, ProtocolError | protocol/content hash, session generation |
| P02 | EnterWorld, LeaveWorld | EnterResult, SessionClosed | character owner epoch |
| P03/P04 | MoveInput, PortalUse, BaselineRequest | MapEnter, SnapshotChunk, ActorSpawn/Delta/Despawn, MoveAck | MapInstanceKey, actor generation, baseline, server tick |
| P05 | AttackUse, DropPickup, ReviveUse | AttackResult, CombatFull, PickupResult, ReviveResult | AttackId, KillRewardId, OperationId, source/target handle |
| P06 | InventoryUse, InventoryQuery, InventoryRequest, PickupQuery | InventoryFull/Delta, InventoryResult, PickupResult | OperationId, inventory revision, map/baseline/session/owner |
| P07 | NpcOpen, NpcUse, NpcQuery, NpcRequest | NpcFull, NpcResult, StorageFull, QuestFull | ConversationId, StepId, OperationId, opening baseline, 자산별 revision |
| P08 | AbilityUse/Query/Request | AbilityFull/Result/Event | AP/SP/cast/cancel, immutable operation, 현재 네 revision과 server timing이다 |
| P09/P10 | Chat, BuddyCommand, PartyCommand, GuildCommand, TradeCommand, PersonalShopCommand | social projection, message, trade state/result | membership revision, MessageId, TradeId/OperationId |
| P11/P12 | ChangeChannel, EventJoin, ReactorInteract | TransferState, MapEnter, EventView, Countdown | TransferId, route epoch, instance generation |
| P13/P14 | PetCommand, CashPurchase, MinigameMove | PetState, CashInventory, MinigameState | OperationId, game/turn revision |
| CL03 | EmotionUse, CharacterInfoQuery | ActorEffectBatch, DropEventBatch, CharacterInfoView | actor slot/generation, map instance, baseline, AttackId/DropId |

기능별로 명시적인 Full/Delta를 구현하고 UI 상태를 각 계약에 맞게 갱신한다.

현재 구현된 PacketId는 Hello1/HelloResult2/Ping3/Pong4/ProtocolError5/Authenticate6/AuthResult7/LeaveWorld8/LeaveResult9, MapEnter10/SnapshotChunk11/ActorSpawn12/ActorDelta13/ActorDespawn14/BaselineRequest15, MoveInput16/MoveAck17/PortalUse18/PortalResult19, AttackUse20/AttackResult21/CombatFull22/DropPickup23/PickupResult24/ReviveUse25/ReviveResult26, InventoryUse27/InventoryResult28/InventoryFull29/InventoryDelta30/InventoryQuery31/InventoryRequest32/PickupQuery33, NpcOpen34/NpcUse35/NpcQuery36/NpcRequest37/NpcFull38/NpcResult39/StorageFull40/QuestFull41, AbilityUse42/AbilityQuery43/AbilityRequest44/AbilityFull45/AbilityResult46/AbilityEvent47이다. `tools/SirupSaga.ProtocolTool`이 생성한 manifest가 실제 번호·필드·schema hash의 기준이다. P06/P07의 대표 운영·양 DB·실제 브라우저·재시작을 검증했다. P08의 전달 범위와 검증은 [P08](../docs_working/verification/P08.md)을 따른다. P09 이후 예시는 아직 등록된 wire가 아니다.

CL03 표현용 보강으로 ActorEffectBatch85(S2C)·DropEventBatch86(S2C)·EmotionUse87(C2S)·CharacterInfoQuery88(C2S)·CharacterInfoView89(S2C)를 추가하고 Gateway 허용 목록에 넣었다. 기존 DTO에는 ActorView/ActorDelta.Facing(−1/1), AttackResult.Critical/Miss, SocialChat.SenderSlot/SenderGeneration을 마지막 필드로 추가했고 AttackUse.TargetSlot/TargetGeneration은 0/0(대상 없는 헛스윙)을 허용한다. ActorEffectBatch와 DropEventBatch는 연출 전용이다. 재전송·순서를 보장하지 않으며 HP는 ActorDelta, 드롭은 CombatFull, 성장은 CombatFull.Stats가 권위다. 서버는 D에서 수신자의 현재 baseline view에 같은 slot·generation으로 보이는 출처·대상만 넣고, 수신자별 프레임당 효과32개·효과당 대상15개·대상당 피해 줄15개를 넘는 피해는 대상별 합계(Kind7) 하나로 보낸다. 드롭 사건은 수신자 주변 ±600/±400px에서 프레임당128개까지다. 클라이언트는 baseline·map instance·actor generation이 다르면 항목을 버리고 자기 AttackResult와 같은 AttackId의 효과는 중복 연출하지 않는다. 세부 필드와 검증은 [CL03](../docs_working/verification/CL03.md)을 따른다.

P04 MoveInput은 long InputSequence/ClientTick·SessionGeneration/OwnerEpoch·MapId/BaselineId·각각−1~1의 수평/수직 입력·Jump/DropThrough를 가진다. sequence는1~9e12, clientTick은0~9e12이며 최초 입력의 시간 원점을 서버 tick에 바인딩하고−8/+4tick 범위를 검사한다. 프레임당4개를 합쳐 B의 한50ms tick만 계산하고4tick 초과 입력 공백은 중립으로 바꾼다. MoveAck는 확정 last accepted sequence·전체 fixed PhysicsFrame·physics/content version과 동일한 map/baseline/session/owner 식별자를 가진다. portal의 intent receipt는 최근32개를 유지하며 새 맵의 MapEnter/chunk 이후에 result/ack를 전달한다.

P05 AttackUse는 AttackId·단조 증가 AttackSequence·대상 slot/generation·방향·근접/원거리 종류와 map/baseline/session/owner를 포함한다. 피해·명중·접촉 피해는 서버가 계산하며 클라이언트 피해 숫자를 입력받지 않는다. ActorView/Delta에 HP/MaxHP/action을 포함한다. CombatFull은 같은 식별자와 content hash·StatsRevision·성장·드롭 snapshot을 전송하고 최대64chunk에 각128drop을 제한한다. 브라우저는 모든 chunk의 식별자·수치가 일치한 경우 성장과 드롭을 함께 설치한다. 누락되면 BaselineRequest로 복구한다. long 성장 수치는 wire bigint와 API 문자열로 보존한다. KillRewardId·pickup OperationId·death ID·revive IntentId는 SQL receipt에 남고 성공 전 자산·성장을 확정한다. 부활은 대상 MapEnter/chunk 설치 후 ReviveResult를 전달한다.

P06의 CombatFull은 InventoryRevision을 함께 전송한다. 브라우저가 설치한 인벤토리와 같은 revision일 때만 성장·HUD·드롭을 게시한다. 미래 revision의 전투 묶음은 보류하고 InventoryFull을 요청하며, 과거 revision은 무시한다. InventoryFull/Delta는 전체 chunk 또는 연속 revision을 원자 설치한 뒤 해당 revision의 보류 전투 상태를 확정한다. 자산 변경과 관련 없는 접촉 피해·처치·사망의 전투 갱신은 현재 inventory revision에서 즉시 반영한다. 처리 중인 자산 명령은 포탈과 충돌하며 서버는 AssetBusy PortalResult를 반환한다. 포탈 결과 유실 복구는 새 baseline의 MoveAck·InventoryFull·CombatFull을 확인한 뒤 입력을 재개한다.

## 2. API·채널 선택과 연결 상태

![로그인 후 필수 채널 선택](diagrams/08-channel-entry.png)

신규 입장 순서는 `로그인 → 월드 → 필수 채널 선택 → 캐릭터 → ticket 발급 → WSS 인증 → 인게임`이다. 2026-10-05 사용자 결정 D1에 따라 정식 클라이언트는 원작처럼 채널을 캐릭터보다 먼저 고른다. ticket은 세 값을 모두 고른 뒤 한 번에 발급하므로 서버 계약은 같다. 클라이언트는 채널 번호·현재 인원·정원·혼잡도·정상/혼잡/만석/점검/중단 상태를 표시한다. 사용자가 채널을 선택하기 전에는 입장 요청을 만들지 않는다. 서버는 필수 ChannelId 누락을 별도로 거절하며 숨은 기본 채널을 적용하지 않는다.

ChannelId는 WorldId에 속한 논리 공간의 식별자다. nodeId/GatewayId와 동일하지 않으며, 같은 ChannelId 안의 일반 맵·인스턴스를 여러 GameNode로 분산할 수 있다. 입장 ticket은 WorldId/CharacterId/ChannelId/AdmissionId에 바인딩한다. body의 임의 ChannelId로 인증된 route를 바꾸지 않는다. MapEnter/baseline은 확정 WorldId/ChannelId/MapInstanceKey를 포함하고 브라우저가 선택 값과 일치하는지 확인한다.

채널 목록의 인원은 최신 timestamp를 가진 표시 정보이며 실제 정원 판단은 SQL reservation으로 한다. `PendingAdmission + ActiveAdmission <= Capacity`를 원자적으로 보증하고 예약·ticket을 같은 transaction에서 만든다. 채널 상태/revision을 확인하고 제한한 conditional update의 affected row가 1인 경우만 예약한다. API 동시 호출과 다른 node의 입장도 이 경로를 따른다. 실패 시 `ChannelSelectionRequired`, `ChannelFull`, `ChannelUnavailable`, `AdmissionExpired`처럼 원인을 반환한다.

pending 예약은 ticket 만료 또는 입장 실패 때 한 번만 해제한다. Active 전환·퇴장·crash 복구·채널 변경은 admission state/revision과 character owner epoch로 확인한다. 오래된 heartbeat/지연 close가 새 예약이나 현재 활성 슬롯을 해제하지 못하게 한다. 현재 슬롯 수는 admission 기록으로 재검증할 수 있게 하며 process 내 counter만으로 정원을 보증하지 않는다.

신규 로그인에는 다시 선택을 요구한다. 연결 장애 복구는 기존 확정 채널을 복구하며 복구 불가 시 선택 화면으로 돌아간다. 추천 채널을 표시할 수 있지만 만석/중단 시 자동으로 다른 채널에 입장시키지 않는다. 채널 변경은 사용자가 목적 채널을 선택하고 target admission과 transfer를 거친다.

| API 초안 | 책임 | 보호 조건 |
|---|---|---|
| `POST /api/accounts` | 계정 생성이다 | 명시적 등록·입력 규칙·호출 제한이다 |
| `POST /api/auth/login` | 로그인 session을 만든다 | salt가 있는 password hash, 실패 제한이다 |
| `POST /api/auth/logout` | 인증 session을 폐기한다 | 현재 session 소유 검증이다 |
| `GET /api/worlds` | 살아 있는 월드 목록을 반환한다 | stale world 표시와 새 접속 차단이다 |
| `GET /api/worlds/{worldId}/channels` | 선택 월드의 채널 번호·인원/정원·혼잡도·상태·updatedAt을 반환한다 | 표시 정보와 권위 admission 판단을 구분한다 |
| `GET/POST /api/characters` | 계정의 캐릭터 조회/생성이다 | 계정 소유·이름 uniqueness·생성 option manifest 검증이다 |
| `DELETE /api/characters/{id}` | 비활성 캐릭터를 삭제한다 | 활성 lease·진행 operation·guild/party 연관 처리다 |
| `POST /api/game-tickets` | WorldId/CharacterId/필수 ChannelId를 받아 AdmissionId와 일회용 ticket을 만든다 | 계정/월드 소유·채널 상태·원자 정원 예약·만료·단일 소비다 |
| `POST /internal/tickets/consume` | Gateway가 ticket을 소비한다 | 서버 신원과 SQL 원자 소비다 |
| `/internal/nodes`, `/internal/routes`, `/internal/transfers` | node 등록·route·인계 control이다 | node/Gateway service identity와 epoch 검증이다 |

same-origin HTTPS 배치를 기본으로 하고 로그인 session은 HttpOnly/Secure/SameSite cookie로 유지한다. 상태 변경 API는 CSRF 검증을 한다. Gateway는 허용 Origin을 검사한다. 개발 localhost 예외는 development 설정에만 둔다. service identity는 개발 환경의 외부 secrets와 배포 시 TLS 인증으로 교체할 수 있게 한다. game ticket·password·DB connection secret은 로깅하지 않는다.

연결 상태는 `Connected → Authenticating → Entering → Active → Transferring/Recovering → Closing → Closed`다. 상태별 허용 PacketId가 다르다. DB load 완료 전 MoveInput을 받아 actor를 만들지 않는다. logout과 WS close는 별도 사건이며, close 후 durable operation·최종 저장이 끝나기 전 캐릭터 lease를 즉시 반환하지 않는다.

기존 로그인 EULA/PIN·world ribbon/status의 표시·설정 기능도 원본 범위로 목록화한다. API/브라우저로 표현하되 기존 Windows 클라이언트 DLL·IE 검사·AES 패킷 형식은 새 클라이언트에 이식하지 않는다.

## 3. DB 모델과 DI

설정은 `Database:Provider = Sqlite|MySql`, `Database:ConnectionString`이다. provider에 따라 IDbProvider와 SqlKata compiler를 DI로 선택한다. 나머지 repository 호출자는 provider를 직접 판별하지 않는다. 필요한 방언별 SQL은 provider 내부 또는 migration 파일에 둔다.

연결 정보는 .NET user-secrets 또는 프로세스 환경 변수로 공급한다. 사용자가 제공한 로컬 MySQL 계정 정보를 공개 문서·appsettings·명령 출력에 복사하지 않는다. MySQL 전용 데이터베이스 이름 초안은 `sirupsaga`다. 기존 PC의 MySQL/Redis를 사용하며 접속 실패 시 사용자에게 요청한다. 별도 DB 서버를 임의 설치·기동하지 않는다. SQLite 파일·wal/shm은 Git에 넣지 않는다.

| 테이블군 초안 | 주요 키/필드 | 핵심 불변식 |
|---|---|---|
| Accounts, AuthSessions, GameTickets | AccountId, PasswordHash, SessionId, TicketHash, ExpiresAt/ConsumedAt | ticket 소비는 한 번이며 계정 삭제/폐기와 동기화한다 |
| Channels, ChannelAdmissions | WorldId+ChannelId, Capacity, State/Revision, AdmissionId, CharacterId, Pending/Active/Released, ExpiresAt | 예약+활성이 정원을 넘지 않으며 ticket/owner/채널 변경과 일관된다 |
| Characters, CharacterStats | CharacterId, AccountId, WorldId, NameKey, Revision | AccountId 소유와 이름 uniqueness를 보증한다 |
| CharacterItems, CharacterSkills, CharacterQuests, QuestKills, CharacterBuffs | item instance ID, slot, quantity, skill/quest ID, revision | 수량/메소 음수와 slot 중복을 막는다 |
| AccountStorage, CashStorage, Pets, CashBalances | account와 inventory revision | 계정 캐릭터 간 이동도 같은 operation으로 확정한다 |
| BuddyEdges, Parties, PartyMembers, Guilds, GuildMembers, FameLog | relation ID, role, revision | 탈퇴·삭제·재접속 후 projection이 SQL과 수렴한다 |
| Nodes, MapLeases, CharacterLeases | node incarnation, owner epoch, lease until | 유효 owner 하나와 old epoch 거절을 보증한다 |
| Transfers | TransferId, character, src/dst, snapshot/version, state | 전환 커밋 이후 source 재개를 막는다 |
| Operations, SaveReceipts | OperationId/SaveId, payload hash, result, commit revision | 동일 요청 재실행과 다른 payload 충돌을 구분한다 |
| Trades, ShopListings, EventInstances | state, participants, revision, escrow | 내구성 자산 변화와 상태 전환을 함께 확정한다 |
| Outbox, ConsumerReceipts, SchemaVersions | EventId, aggregate revision, checksum | 중복 전달과 migration 파일 변경을 탐지한다 |

기존 Valhalla 테이블명을 전부 그대로 복사하지 않는다. 콘텐츠 ID는 유지하고 인증·분산 소유권·자산 instance ID는 새 계약으로 정의한다. character stat의 max HP/MP, mesos, exp, level, job, fame와 AP/SP를 명시하며 범위·overflow·사용 가능성을 서버에서 검증한다.

DB invariant는 affected row 수를 확인하는 CAS, unique constraint, transaction으로 보증한다. 이름 비교는 MySQL collation과 SQLite 비교의 차이를 막기 위해 서버가 동일 NameKey 정규화 정책을 적용한다. MySQL의 잠금/교착은 전용 실제 DB 검증으로 확인한다. `.mysql.sql`과 `.sqlite.sql` migration을 별도로 버전 관리하고 migration 실행 권한은 배포 절차와 분리한다.

수용 테스트는 실제 provider를 바꾼 동일 자산/lease 시나리오를 실행한다. SQLite 테스트만 성공한 단계는 MySQL 경로 미검증으로 기록한다. 등록한 operation이 `Unknown`이면 무조건 실패로 바꾸거나 새 ID로 재시도하지 않고 receipt 확인으로 결론을 낸다.

## 4. 콘텐츠 pack

원본 Data.nx/WZ가 없으므로 P00부터 코드·스크립트·JSON과 웹 관찰을 입력으로 하는 reconstruction pack을 만든다. NX converter는 현재 필수 작업이 아니다. 나중에 데이터가 제공되면 동일 normalized schema를 출력하는 importer를 추가하고 기존 근거/수치 변경을 diff로 검토한다.

사용자 확정에 따라 P00~P16은 테스트용 임시 visual pack을 사용하고 정식 이미지 제작은 P17 마지막 품질 개선에서 수행한다. 2026-10-05 Q04로 정식 이미지는 [클라이언트 계획](client-implementation-plan.md)의 Poe 경유 Gemini 이미지 생성 파이프라인(누적 $15 상한)으로 P17 이전에 만들고 예산 밖 그림은 three.js 절차적 임시 그림으로 만들며, visual 자산은 contentHash와 분리한 asset manifest로 관리한다. 임시 pack은 대략적인 형태·크기·anchor·장비 부착점·레이어와 최소 action 구분을 갖춘다. 상세한 원화·질감·완성 프레임·UI 이미지 품질은 이전 단계의 완료 조건으로 요구하지 않는다.

`VisualBounds`, `CollisionBounds`, `Hitbox`, `Origin/Anchor`, `AttachmentPoints`, `Layer`, `AnimationAction`을 별도로 정의한다. visual pack의 temporary/final 표시는 콘텐츠 규칙의 verified/inferred 상태와 분리한다. P17의 정식 이미지 교체는 기존 content ID와 물리/판정 계약을 유지하고 visual hash만 필요한 범위에서 갱신한다. 크기 변경이 필요하면 서버/클라이언트의 영향부터 검토한다.

| pack | 필드 초안 | 검증 |
|---|---|---|
| MapRules | mapId, returnMap, limits, portals, footholds, ladders/ropes, spawns, event refs | 발판 연결·포탈 목적지·음수 좌표·spawn ID 유효성이다 |
| Items/Mobs/Skills/Quests | 원본 ID·규칙·레벨별 수치·조건·보상·드롭 | 참조 누락·범위·값 근거·순환/진행 불능을 검사한다 |
| MapVisual | layers, atlas frames, origins, parallax, ordering, camera bounds | P00~P16은 임시 지형과 충돌/포탈 overlay를 맞추고 정식 배경/이미지 비교는 P17에 수행한다 |
| CharacterVisual | body/head/hair/face/equipment frame, anchor, attach point, z order | 임시 형태로 크기·결합점을 검증하고 정식 레이어/프레임은 P17에 제작한다 |
| Animations | action, frames, duration, effect anchors, audio cues | 앞 단계는 상태·타이밍의 최소 표시를 검증하고 정식 이미지 프레임은 P17에 완성한다 |
| EvidenceManifest | URL/path, version evidence, timestamp, confidence, missing properties | verified 근거 누락과 임시값의 완료 오인을 막는다 |

게임 화면을 통째로 한 장 배경으로 붙이는 것은 실제 플레이 맵 복원이 아니다. 지형 충돌·레이어·동적 오브젝트·포탈·카메라 이동을 함께 만든다. 지도 영역마다 근거 범위와 보이지 않는 영역을 표시한다. PNG atlas 또는 생성된 vector/code 도형은 visual asset으로만 관리한다. 사진/스프라이트 생성이 필요할 때 별도 imagegen 스킬을 적용하되 원본 관찰과 생성 결과를 구분한다.

NPC 대화는 원본의 색·굵기·아이템/스킬/맵 이름·아이콘·선택지 표현을 markup AST로 변환하고 HTML을 직접 실행하지 않는다. 대화 상태는 `ConversationId + StepId + Selection + actor generation`으로 검증한다. 효과는 `GiveItem/GiveMesos/QuestChange/Warp/Spawn/EventChange` 명령으로 제한하고 durable 효과에는 안정적인 operation key를 부여한다.

P07 wire는 일반 자산 작업을 NpcUse의 명시적인 Action과 사용 필드로 표현한다. ConversationId·단조 StepId·NPC handle/generation·opening baseline·map/session/owner를 검증한다. Back도 새 Step을 발급한다. 내부 자동 종료는 캡처 Step 이후 같은 opening binding의 최신 DB Step을 CAS로 닫으며 클라이언트 Cancel은 정확한 Step을 요구한다. 이미 확정된 과거 영수증과 현재 소유자의 자산·대화 projection을 분리해 조회한다. 택시는 비용과 저장 목적지를 같은 transaction에서 확정하고 새 효과의 matching completion만 이동한다.

NpcFull은 Inventory/Stats/Quest/Storage/Appearance revision을 참조한다. StorageFull과 QuestFull은 동일 fence·snapshot·revision의 전체 chunk를 설치해야 확정된다. 큰 퀘스트 묶음은 객체1024·배열128·packet65536byte 상한 안에서 가변 분할하고 프레임마다 송신량을 제한한다. migration005는 NpcOperations/NpcConversations/NpcCharacterMetadata, AccountStorage/AccountStorageItems, CharacterQuests/CharacterQuestKills/QuestKillCredits를 등록한다. generic 처치 credit는 원래 KillReward transaction과 unique kill/character/quest/mob key를 사용하며 포기·재시작 generation을 검증한다. 이 운영 연결의 실제 검증 상태는 [P07](../docs_working/verification/P07.md)을 따른다.

초기에는 원본 스크립트를 기능 단위로 명시적 C# 상태 머신 또는 검증된 declarative content로 옮긴다. JVM/Goja API를 흉내 내는 거대 범용 엔진은 만들지 않는다. 각 script ID의 입력·분기·효과·완료/취소 동작을 기록하여 전체 이전 여부를 추적한다. PQ의 map properties와 timer는 별도 EventInstance state로 관리한다.

## 5. 브라우저 상태와 UI

화면은 [three.js OrthographicCamera](https://threejs.org/docs/pages/OrthographicCamera.html)를 사용한 2D 구성이다. DOM UI와 WebGL 장면을 함께 사용한다. 렌더 속도와 서버 tick은 분리한다.

클라이언트 디렉토리는 초기 `features/auth`, `features/world`, `features/combat`, `features/inventory` 등 기능별로 시작한다. transport·generated protocol·content loader·projection은 공통 코드로 두되 내부 계층을 불필요하게 늘리지 않는다. Vite/TypeScript 빌드 도구와 npm lock을 P01에서 고정한다.

자기 이동은 `input → prediction → server snapshot → 미반영 input replay`로 처리한다. 서버와 클라이언트는 같은 collision pack과 물리 상수/algorithm version을 사용한다. C#과 TS 구현은 충돌 예제 replay corpus로 차이를 검사한다. 화면 효과는 예측할 수 있으나 HP·아이템·보상 권위는 서버다. 탭 비활성화로 쌓인 delta를 빠르게 재생하지 않고 새 baseline을 요청한다.

개인 상태 Full은 owner epoch/baseline과 revision을 가진다. Delta는 FromRevision/ToRevision을 가져 정확한 이전 revision에서만 적용한다. 순번 누락은 full 재요청으로 해결한다. Map snapshot은 SnapshotId/ChunkIndex/ChunkCount/content hash를 가져 모든 chunk를 받은 후 한 번에 화면에 설치한다. 로딩 실패/timeout은 조작 가능한 반쪽 맵을 만들지 않는다.

P08의 AbilityFull과 InventoryFull/Delta·CombatFull은 Inventory/Stats/Skill/Effect 네 revision을 함께 참조한다. 확정 결과와 같은 revision의 전체 snapshot을 받은 뒤 능력·잔액·HP/MP를 함께 표시한다. Recovery와 자동 만료도 능력 revision이 바뀌면 인벤토리 Full을 다시 게시한다. MoveAck/PortalResult의 권위 SpeedPercent/JumpPercent와 능력 revision을 사용하며 미래 효과 ACK는 해당 능력 표시가 확정될 때까지 보류한다. `fixed-3`의 기본 속도100과 하스트·만료는 C#/TS replay로 비교했다. 버프 Bonus는 signed15개 필드이며 장비 Stats의 비음수 계약과 분리한다.

AOI에서 actor를 제거하고 slot을 재사용할 때 handle generation이 바뀐다. old generation delta, old map instance event, 과거 lease epoch S2C는 버린다. 맵 이동 후 기존 캐릭터가 잠깐 두 번 보이는 문제를 baseline 설치 시 검증한다.

브라우저 진입점(CL28): `/`는 정식 게임 클라이언트(`client/index.html` → `src/game/main.ts`), `/dev/`는 기존 콘텐츠 검사·테스트 도구(`client/dev/index.html` → `src/main.ts`, `verify-*.js` 회귀 스크립트와 window hook 보존), `/play/`는 예전 주소를 같은 query로 `/`에 보내는 이동 페이지다. 검증 hook은 `vite --mode verification`에서만 있다: 정식 클라이언트의 읽기 전용 `window.sirupSagaGame`(store snapshot·좌표 변환)과 UI의 `data-testid`. 운영 빌드는 `data-testid`를 소스 단계에서 지우고(`vite.config.ts` stripTestIds) bridge 모듈을 넣지 않는다. E2E 시나리오는 화면 조작으로 행동하고 hook으로는 서버 확정 결과만 읽는다.

데스크톱 키보드·마우스가 기본이다. 화면 크기 변경, 텍스트 가독성, 포커스/단축키 충돌은 실제 브라우저로 검증한다. 모바일 터치 UI는 현재 별도 요구가 없으므로 추가 범위로 남긴다. 그래픽·문구·가격·직업/몬스터 목록은 source manifest의 근거를 따른다.

## 6. 검증과 기록

각 단계는 `docs_working/verification/Pxx.md`에 실행 명령·입력 소스 hash·provider·브라우저·시나리오·결과·오류·미검증 범위를 남긴다. working_log.md를 사용하지 않는다. CI는 요청이 있을 때만 다룬다.

선별한 핵심 회귀 검증은 중복 reward/교환·old epoch 저장·인계 응답 유실·과거 generation 적용·발판 뚫림·NPC 단계 재실행 같은 실제 결함을 대상으로 한다. UI 검증은 실제 서버를 통과하는 browser E2E를 포함한다. 기능 성공 로그와 시각 품질 검증, bot 부하와 실제 브라우저 렌더 성능은 별도로 보고한다.

프레임워크와 SqlKata/MemoryPack/ASP.NET Core의 패키지 버전은 P01에서 실제 restore/build와 generator 검증 후 고정한다. 로컬 Directory.Packages.props에 적힌 숫자를 미래 호환성 보증으로 사용하지 않는다. [SqlKata compiler 문서](https://sqlkata.com/docs/compilers)는 SQLite/MySQL 지원을 확인하는 근거이며, provider 간 transaction·잠금 동등성은 실제 실행으로 검증한다. [ASP.NET Core WebSocket 문서](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/websockets?view=aspnetcore-10.0)는 Gateway transport 구현 근거로 사용한다.
