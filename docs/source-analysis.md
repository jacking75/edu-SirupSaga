# 원본 분석과 콘텐츠 재구성 경계

- [x] 로컬 Valhalla의 버전·소스·데이터 의존성을 확인한다.
- [x] MmoLogicThreads2의 재사용 대상과 새로 만들 부분을 구분한다.
- [x] 원본 데이터 부재와 웹 자료 기반 재구성 방침을 반영한다.
- [x] P00 기능·ID·스크립트 전체 목록과 파일별 해시를 기계적으로 추출한다.
- [x] P00 대표 맵·캐릭터·몬스터·UI의 형태·크기·배치 근거를 수집하고 테스트용 임시 리소스를 비교한다.
- [ ] P17 마지막 품질 개선에서 정식 클라이언트 이미지를 제작하고 시각 품질을 검증한다.

## 1. 확인한 입력과 사용자 결정

분석일은 2026-10-03이다. 구현 저장소는 `C:\github_dev\SirupSaga`이며 초기에는 README와 .gitignore만 있었다. 현재 P00~P07을 구현·검증했고 P08의 직업·AP/SP·스킬·버프 운영 연결을 진행하고 있다. 대표 NPC8개의 실제 양 DB 브라우저·재접속·서비스 재시작이 통과했으며 전체 script·NX 콘텐츠 복원으로 보고하지 않는다. 이후 단계는 [계획](design-and-implementation-plan.md)과 개별 검증 문서에서 진행 상태를 추적한다.

| 항목 | 확인 결과 | 근거 |
|---|---|---|
| 콘텐츠 기준 | 로컬 Valhalla 글로벌 v28과 해당 코드에 구현된 기능이다 | 사용자 확정, 원본 `README.md`, `go.mod` |
| 원본 서버 | Go 구현이며 login/world/channel/cashshop으로 구분한다 | `server_*.go`, 각 서버 디렉토리 |
| 원본 클라이언트 | 소스가 없다. 완전히 새로 만든다 | 사용자 지시 |
| 원본 데이터 | Data.nx/Data.wz·게임 이미지·사운드는 없다고 사용자가 확인했다 | 사용자 답변, Valhalla 폴더 재귀 파일 검사 |
| 누락 콘텐츠 제작 | 원본 없이 스킬 레벨 수치·맵·상품을 직접 제작한다. 코드 근거와 자체 재구성 수치를 분리한다 | 사용자의 추가 답변: 원본이 없다 직접 만들어야 한다 |
| 화면 | 2D 횡스크롤을 유지한다 | 사용자 확정 |
| 채널 선택 | 로그인 후 인게임 입장 전 사용자가 채널을 선택하며 ticket/route에 바인딩한다 | 사용자 추가 지시 |
| 이미지 제작 순서 | 마지막 P17에서 정식 제작하며 이전 단계는 형태·크기를 맞춘 테스트용 임시 리소스를 사용한다 | 사용자 추가 지시 |
| 서버 실행 기반 | `C:\github_dev\mmo-taskgraph\MmoLogicThreads2`이다 | 사용자 지시 |
| 개발 환경 | .NET SDK 10.0.400과 Node 22.17.1이 설치되어 있다 | `dotnet --list-sdks`, `node --version` |
| DB | 개발 SQLite, 분산 실행·검증 MySQL이다. 필요 시 Redis를 사용한다 | 사용자 지시. 설계 분석 당시에는 실행하지 않았으며 이후 각 구현 단계에서 격리 DB의 migration·실제 서비스·재시작을 검증했다 |

원본 서버와 프레임워크의 로컬 LICENSE는 모두 MIT다. 실제 코드를 가져오는 P01에서 각각의 고지와 출처를 보존한다. 서버 코드의 라이선스는 별도 게임 데이터의 제공 여부를 설명하지 않으므로 콘텐츠 출처는 별도로 기록한다.

### 입력 고정

Valhalla 폴더에는 `.git`이 없어 로컬 commit을 확인할 수 없다. 최신 공개 저장소의 commit을 로컬 파일 버전이라고 적지 않는다. 이번 분석의 주요 파일 SHA-256은 아래와 같다. P00에서 전체 소스 manifest를 만든다.

| 파일 | SHA-256 |
|---|---|
| `Valhalla-master/go.mod` | `7BCB21E82CF697FA245576A9EF90E59B38A106F4B74A2102799A29EBD0D97C54` |
| `Valhalla-master/sql/maplestory.sql` | `541F9E9828023F569FE8EBB24C6C9102668F2C40C6EF62F0549699983C165555` |
| `Valhalla-master/nx/load.go` | `0D46C326DF77329F31AC3601FBFD74DD81B1DA232743CDFC2E5DEB3903BD6286` |
| `Valhalla-master/channel/handlers_client.go` | `D7BD7526B1C9A3A6368E84A78BB7E5E73F590DFAD976ABAF8BF18B8E815B20F8` |

프레임워크의 확인한 HEAD는 `2d86a4d1d32a555fd52ab44abf23aaa2dbc57000`이다. 실제 도입 시 HEAD와 파일 해시를 다시 확인하여 채택 버전을 고정한다.

## 2. 콘텐츠 동일성의 정의

목표는 v28의 콘텐츠와 플레이 흐름을 유지하면서 실행 구조와 클라이언트를 교체하는 것이다. 현재 입력으로는 전체 원본 데이터와 픽셀 단위 동일성을 증명할 수 없다. 이를 목표 축소나 임의 콘텐츠 추가로 해결하지 않고 다음 네 가지 상태로 추적한다.

| 상태 | 정의 | 완료 판단 |
|---|---|---|
| `verified` | 확인한 코드·스크립트 또는 버전이 확인된 자료에서 해당 규칙을 직접 확인했다 | 근거와 재현 시나리오를 연결한다 |
| `inferred` | 자료를 비교하여 추정한 좌표·시간·수치·모양이다 | 추정 범위·근거·비교 결과를 남긴다 |
| `provisional` | 진행을 위한 임시 수치·도형·동작이다 | 콘텐츠 복원 완료로 세지 않는다 |
| `missing` | 자료나 구현이 없다 | 누락으로 유지한다 |

코드에서 데이터의 **필드**를 확인한 것과 데이터의 **값**을 확보한 것은 다르다. 예를 들어 `nx/skill.go`가 Damage·Range·Cooltime을 읽는다고 모든 스킬의 레벨별 값이 검증된 것은 아니다. 같은 기능에 코드 규칙은 verified, 수치는 inferred, 그래픽은 provisional처럼 속성별 상태를 둔다.

콘텐츠 manifest는 `contentId, category, sourcePaths, referenceUrls, referenceTimestamp, gameVersionEvidence, observation, valueConfidence, reconstructionStatus, implementationStage, verificationEvidence`를 가진다. 맵·스킬·퀘스트 전체 개수는 Data.nx가 없으므로 지금 단정하지 않는다. P00에서 코드에 등장하는 ID와 스크립트의 동적 참조를 목록화하고, 후속 수집으로 늘어난 항목을 추적한다.

## 3. 기능별 코드 지도

아래는 대표 구현 위치를 확인한 지도다. 파일 존재와 README 표시만으로 실제 동작 완료를 보증하지 않는다. P00의 호출 경로·의존 데이터 확인과 각 P 단계의 실행 검증으로 확정한다.

| 콘텐츠/기능 | Valhalla 근거 | 새 구현 단계 |
|---|---|---|
| 로그인·월드·채널·캐릭터 생성/삭제 | `login/handlers.go`, `models.go`, `packets.go` | P02 |
| 월드 목록·접속 인원·서버 간 이벤트 | `world/server.go`, `handlers.go` | P02, P09, P11 |
| 맵·포탈·발판·영역·스폰 | `nx/map.go`, `channel/field.go`, `pos.go` | P03, P04 |
| 이동·점프·텔레포트·낙하 | `channel/movement.go`, `handlers_client.go` | P04 |
| 근접·원거리·마법·피해 검증 | `channel/damage_calc.go`, `handlers_client.go`, `constant/damage.go` | P05, P08 |
| 몬스터·스킬·보스·드롭·소환 | `channel/monster.go`, `pools.go`, `boss.go`, `summons.go`, `mist.go`, `nx/mob.go`, `drops.json` | P05, P08, P12 |
| 아이템·장비·소비·강화·메소 | `channel/item.go`, `player.go`, `nx/item.go` | P06 |
| NPC 대화·상점·창고·외형 | `channel/script.go`, `npc.go`, `storage.go`, `scripts/npc/*.js` | P07 |
| 퀘스트·전직·성장·AP/SP·명성 | `channel/quests.go`, `fame.go`, `nx/quest.go`, `nx/skill.go`, `constant/skill/class.go` | P07, P08 |
| 채팅·귓속말·친구·파티 | `channel/message.go`, `party.go`, `world/handlers.go` | P09 |
| 교환·개인상점 | `channel/room_trade.go`, `room_shop.go`, `room.go` | P10 |
| 길드·문장·직급·공지 | `channel/guild.go`, `world/handlers.go` | P10 |
| 채널 변경·맵 인스턴스 | `channel/handlers_server.go`, `field.go`, `world/handlers.go` | P11, P12 |
| 파티 퀘스트·반응 오브젝트·배 | `scripts/event/*.js`, `channel/event.go`, `boats.go`, `nx/reactors.go`, `reactors.json`, `reactor_drops.json` | P12 |
| 펫·캐시 아이템·캐시 보관함 | `channel/pets.go`, `cashshop/*`, `nx/commodity.go`, `packages.go` | P13 |
| 미니게임·커뮤니케이션 창 | `channel/room_game.go`, `room.go` | P14 |
| GM·운영 명령·제재 | `channel/commands.go`, `anticheat/*` | P14, P16 |
| 영속 데이터 | `sql/maplestory.sql`, `channel/saver.go` | P02부터 각 단계 |

로컬 `scripts/npc`에는 286개 파일이 있으며 `default.js`도 포함한다. 이것을 286명의 NPC 또는 286개 완성 콘텐츠라고 계산하지 않는다. `scripts/event`에는 `kerning_pq.js`, `ludibrium_pq.js`, `zakum_pq.js` 세 파일이 있다. 특히 Zakum 파일의 존재만으로 해당 보스와 전체 퀘스트 데이터가 갖춰졌다고 판단하지 않는다.

원본 SQL에는 accounts, characters, items, skills, character_quests, character_quest_kills, buddy, guilds, guild_invites, fame_log, account_storage와 캐시 보관함·pets·제재 관련 테이블 등이 있다. 기존 DB를 실행하거나 덮어쓰지 않고 새 SirupSaga 스키마를 설계한다.

## 4. 새 클라이언트에 필요한 추가 복원

`nx/load.go`는 `gonx.Parse`의 노드와 문자열을 이용해 아이템·맵·몹·스킬·퀘스트·캐시 상품·리액터 데이터를 만든다. 데이터 파일 없이 이 로더를 호출해도 콘텐츠가 생기지 않는다. 현재 경로는 이미지·사운드를 브라우저용 atlas로 내보내는 기능도 아니다.

`channel/movement.go`는 클라이언트의 위치·속도·발판·stance와 이동 fragment를 읽는다. `channel/monster.go`는 플레이어를 몬스터 controller로 지정하고 이동 확인을 돌려주는 경로를 가진다. `handlers_client.go`는 클라이언트가 보낸 대상·피해를 분석하며 `damage_calc.go`로 검증/상한 처리한다. 새 구현에서는 입력 의도만 받고 서버가 이동·충돌·몬스터 AI·피해를 결정한다. 콘텐츠 규칙을 유지하되 클라이언트 신뢰 방식은 교체한다.

따라서 다음은 서버 패킷을 TypeScript로 옮기는 것만으로 완성되지 않는다.

- 발판 경사·단방향 충돌·사다리·로프·점프다운·물속 이동을 재구성한다.
- 캐릭터 body/head/hair/face/장비의 프레임·anchor·레이어·가림 순서를 재구성한다.
- 몬스터 행동·공격 모션·피격·사망·스킬 이펙트와 사운드를 재구성한다.
- NPC 대화 코드·단축키·창 이동·툴팁·인벤토리·스킬·퀘스트 창을 새로 구현한다.
- 서버 데이터 ID와 화면용 atlas ID를 별도로 연결하여 그래픽 변경이 게임 규칙을 바꾸지 않게 한다.

NPC JavaScript는 Goja의 `npc`, `plr`, `map` API와 대화 중단·상태 재실행 모델에 의존한다. 다른 JS 엔진에 넣는 것만으로 동일 동작이 보장되지 않는다. 새 대화 상태 머신과 명시적인 효과 명령으로 옮기고, 과거 대화 단계 재실행으로 메소·보상이 두 번 지급되지 않게 한다. 이벤트의 `ctrl` API도 별도 매핑한다.

## 5. 프레임워크 재사용 경계

| 구분 | 확인한 코드 | 적용 방침 |
|---|---|---|
| 동적 DAG | `Mmo.Core/ExclusiveTask.cs`, `TaskNode.cs`, `SharedResource.cs` | 자원을 선언하는 비공간 작업에 사용한다 |
| 정적 DAG | `StaticGraph.cs`, `WavefrontGrid.cs` | 맵별 섹션 간 충돌 의존성을 결합한다 |
| 입력 큐·진단 | `MpscInbox.cs`, `RaceReport.cs`, `LogicPhaseAttribute.cs`, `Mmo.Analyzers` | 상태 소유권 위반과 큐 상한을 유지한다 |
| 5개 페이즈 | `Mmo.Server/Frame/FrameDriver.cs` | 0/A/B/C/D와 완료 배리어를 유지한다 |
| 비동기 경계 | `Async/AsyncBridge.cs`, `CompletionRegistry.cs` | 0에서 불변 요청을 발행하고 0에서 완료를 적용한다 |
| DB provider | `Mmo.Data/IDbProvider.cs`, `DbSession.cs`, `SqliteDbProvider.cs`, `MySqlDbProvider.cs` | 작업별 연결·QueryFactory와 DI 교체를 재사용한다 |
| 로컬 섹션 이동 | `Systems/Migrate/MigrationSystem.cs` | 자기 섹션 목록만 변경한다. 원격 서버 인계와 구분한다 |
| 복제 | `Systems/Deliver/*`, `Docs/replication-contract.md` | baseline·generation·revision 계약을 참조해 새 브라우저 계약으로 확장한다 |
| TCP | `Mmo.Net/*` | 내부 transport의 입력 큐·송신 buffer 계약을 활용한다. 외부 WS Gateway는 새로 만든다 |
| 기존 게임 도메인 | `World/*`, `Systems/*` | 게임 프레임 경계만 선별 도입한다. 기존 이동·스킬·아이템 숫자를 메이플 콘텐츠로 사용하지 않는다 |
| 프로토콜 | `Mmo.Protocol/Messages/*` | TypeScript 생성 가능한 별도 SirupSaga DTO를 만든다 |

중요한 제약은 `WavefrontGrid`가 섹션의 3×3 접근 범위를 전제로 하고, `FrameDriver.CurrentPhase`와 Core 옵션 등이 프로세스 전역 상태라는 점이다. 초기에는 GameNode 프로세스당 FrameDriver 하나를 두고 여러 맵을 단일 결합 DAG로 실행한다. 프로세스 내부에 프레임 루프를 여러 개 만들지 않는다.

프레임워크의 기존 S2C 메시지 중 struct가 있다. 브라우저 계약은 MemoryPack TypeScript 생성에 맞는 class DTO를 사용한다. 외부 메시지와 내부 액터 저장 형태를 동일 타입으로 강제하지 않는다.

## 6. 웹 자료 수집과 시각 재구성

사용자 지시에 따라 웹 스크린샷·영상을 근거로 직접 재구성한다. 아래는 이번에 찾은 **참고 후보**이며, v28 동일 버전의 확정 데이터로 채택한 목록은 아니다.

| 후보 | 확인 수준 | 사용 계획 |
|---|---|---|
| [Maple Memories 소개](https://www.maplememories.com/about.php) | 2005~2009 스크린샷 아카이브라고 소개한다 | 촬영 연도·서버·맵·해상도가 확인되는 개별 화면을 P00에서 선택한다 |
| [빅뱅 전 헤네시스 탐방](https://www.inven.co.kr/board/maple/2316/1535) | 오래된 헤네시스 맵 이미지 후보를 찾았다 | 발판·사다리·집·배경 레이어의 화면 비교 자료로 사용한다. GMS v28 일치 여부는 미확정이다 |
| [Maplestory GM appears in Henesys](https://www.youtube.com/watch?v=qAMLdQBNsZY) | yt-dlp 검색으로 제목·39초 길이·채널 메타데이터를 확인했다 | 영상 재생·업로드 시기·버전·타임스탬프 확인 후 후보를 채택한다 |
| [Hucaru/Valhalla](https://github.com/Hucaru/Valhalla) | 공개 저장소 설명과 MIT를 API로 확인했다 | 콘텐츠 규칙은 공개 최신본보다 로컬 고정 소스를 우선한다 |

영상 본편의 프레임 분석과 그래픽 제작은 이번 문서 작업에서 수행하지 않았다. 검색 제목에 2006이 등장하거나 빅뱅 전 화면이라는 이유만으로 v28로 확정하지 않는다. EMS·KMS·MapleLand와 후대 콘텐츠가 섞이면 별도 표기하고 참고 모양으로만 사용한다.

재구성 작업은 `근거 수집 → 버전 분류 → 형태·크기·배치/시간 관찰 → 서버 규칙·충돌과 테스트용 임시 visual 작성 → 기능 검증 → P17 정식 이미지 제작·교체·시각 비교` 순서다. 이전 단계에는 최소 형태와 크기가 맞는 도형/임시 atlas로 테스트한다. 화면 픽셀 좌표에 카메라 위치·배율을 보정하여 발판과 포탈을 추정한다. 정지 화면으로 보이지 않는 공간·사운드·충돌·스킬 레벨별 수치는 missing 또는 inferred로 유지한다. 시각 자료만으로 드롭 확률·경험치·상점 가격을 결정하지 않는다.

## 7. 남은 불확실성

- 정확한 데이터가 없는 스킬·아이템·몬스터·퀘스트 값은 자료 조사와 대조가 필요하다.
- 전체 콘텐츠 목록은 정적 코드의 동적 ID 참조까지 분석해야 확정할 수 있다.
- JavaScript 전체 API와 예외 동작은 P00/P07/P12에서 호출 경로별로 확인해야 한다.
- 목표 CCU·맵 집중 인원·브라우저 기준 사양은 아직 사용자 요구로 확정되지 않았다. 계획의 수치는 잠정 실험 조건이다.
- 전체 콘텐츠의 완전 동일 복원은 현재 자료로 보증하지 않는다. 기능 구현 완료와 복원 확실성을 각각 보고한다.
- 상점 되팔기(CL33): 원본 NPC shop Sell은 상점 목록과 무관하게 NX `Price`를 지급한다(장비 1개 값, 그 밖 값×수량, 표창·탄환 묶음 전체). 구조는 원본을 따르고, NX `Price`가 없어 판매가 수치는 자체 산식(`items.json` `sellPolicy`)이다.
- 자연 회복(CL34): 원본 `playerPassiveRegen`은 클라이언트가 보낸 회복량을 HP 400·MP 1000 이하로만 받는다. 주기·양은 클라이언트 값이라 missing이며, 기본 회복(10초, 최대치 1/40)은 자체 정책이다.
- 몹 접촉 피해(CL34): 원본은 클라이언트가 계산한 피해량을 받으므로 서버 산식 근거가 없다. 서버 산식 `max(1, physicalAttack - floor(STR/8))`과 달팽이 공격력 12는 시험 정책·추정값이다.
