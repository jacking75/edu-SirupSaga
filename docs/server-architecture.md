# 서버 전체 구조와 세부 구조

- [x] 전체 배치와 서비스 책임을 설계한다.
- [x] Gateway의 인증·중계·역압 경계를 설계한다.
- [x] MmoLogicThreads2 태스크 그래프와 상태 소유권을 설계한다.
- [x] 서버 간 인계·DB 효과·클라이언트 복원 경계를 설계한다.
- [x] 첨부 형태의 배치 구조도·필수 채널 선택·PNG 본문 표시를 반영하고 검증한다.
- [ ] P01~P17 실제 구현과 장애·동시성·성능·최종 이미지 교체 증거로 설계를 검증한다.

이 문서의 모든 구조는 목표 설계다. 현재 실행되는 SirupSaga 서버를 설명하지 않는다. PNG를 마크다운 본문에 직접 삽입한다. Mermaid 원본과 SVG는 편집·확대용으로 함께 제공한다.

## 1. 전체 구조

![서버 배치 구조와 채널 분산](diagrams/07-deployment.png)

첨부한 예시와 같은 상단 접속 경로·역할별 서버 묶음·호스트 복제본·오른쪽 DB 배치로 그린 전체 구조다. API/Gateway/GameNode는 VM 또는 Docker 프로세스로 실행한다. 호스트 A/B와 서버 번호는 배치 예시이며 복제본 개수·운영 HA가 이미 구현된 상태를 뜻하지 않는다.

CDN은 HTML과 콘텐츠 pack을 제공하고 배포·패치 Origin은 버전별 정적 파일을 공급한다. HTML 클라이언트에는 기존 Windows 실행 파일 패치 방식이 필요하지 않다. 로컬 개발에서는 정적 파일 서버가 이 역할을 맡을 수 있다. 방화벽/L4도 운영 진입 구조이며 로컬에서 새 장비를 구성하지 않는다.

USER/GAME은 MySQL의 논리 데이터 영역이다. 자산·lease·ticket·operation의 transaction 경계를 유지하므로 별도 물리 DB 서버 분리를 필수로 하지 않는다. 테스트 DB는 운영 데이터와 분리하고, 백업 저장소는 복구 검증에 사용한다. DB I/O worker 박스는 작업 경계를 나타내며 실제 worker는 각 서비스에 소속한다.

### 서비스 연결 상세

![서비스 연결 전체 구조](diagrams/01-overall.png)

[Mermaid 원본](diagrams/01-overall.mmd)

| 실행 단위 | 책임 | 권위 상태 |
|---|---|---|
| WebClient | three.js 2D 화면·입력·로컬 예측·UI·상태 projection | 화면 상태만 가진다 |
| Api | ASP.NET Core Web API 로그인·계정·캐릭터 목록/생성/삭제·월드 목록·접속 ticket | SQL 계정과 비활성 캐릭터 관리다 |
| Gateway | ASP.NET Core WebSocket 인증·세션 바인딩·패킷 전달·역압·연결 종료 | 연결 상태와 인증된 라우트 cache다 |
| WorldCoordinator | node 등록·맵 배치·route 조회·lease·인계 복구·월드 소셜 명령 처리 | SQL route/lease/transfer와 소셜 revision이다 |
| GameNode | 맵·플레이어·몬스터·전투·5개 페이즈·브라우저 복제 | lease를 소유한 맵의 런타임 상태다 |
| DB I/O worker | 저장·경제 operation·로드·outbox 처리 | 최종 커밋은 SQL이다 |
| 콘텐츠 빌드 도구 | 코드/웹 근거→맵·규칙·atlas·manifest | 버전과 해시가 고정된 산출물이다 |
| SQLite / MySQL | 계정·자산·퀘스트·소셜·epoch·operation receipt | 영속 상태의 단일 진실 원천이다 |
| Redis 선택 | presence·route cache·이벤트 알림·호출 제한 보조 | 영속 자산·소유권의 권위가 아니다 |

GameNode는 맵 인스턴스 단위로 분산한다. MapInstanceKey는 `WorldId + ChannelId + MapId + InstanceId`이며, 한 인스턴스는 한 GameNode만 소유한다. 한 맵을 두 프로세스가 동시에 시뮬레이션하는 기능은 초기 범위에 넣지 않는다. 그 대신 한 GameNode 안에서 여러 맵·섹션을 태스크 그래프로 병렬 처리한다.

채널은 사용자가 선택하는 논리적인 게임 공간이며 node와 1:1이 아니다. 동일 MapId라도 ChannelId가 다르면 actor·몬스터·드롭·지역 채팅 공간이 분리된다. 계정/캐릭터 자산과 월드 친구·길드·귓속말은 원본 규칙에 따라 공유한다. 한 채널의 여러 맵을 여러 GameNode에 나누고, 일반 맵과 PQ/보스 인스턴스는 같은 GameNode 실행 코드의 배치 역할로 구분한다. 인스턴스도 입장한 WorldId/ChannelId를 유지한다.

### 로그인 이후 필수 채널 선택

![필수 채널 선택과 인게임 입장](diagrams/08-channel-entry.png)

`로그인 → 월드 선택 → 채널 선택 → 캐릭터 선택 → 입장 ticket → Gateway 인증 → 선택 채널 맵` 순서다. 2026-10-05 사용자 결정 D1에 따라 정식 클라이언트는 원작처럼 채널을 캐릭터보다 먼저 고른다. ticket은 세 값을 모두 고른 뒤 한 번에 발급하므로 서버 계약은 같다. 로그인 성공이나 캐릭터 선택만으로 인게임에 들어가지 않는다. 채널 목록에 번호·접속 인원·정원·혼잡도·입장 상태를 표시하고 사용자가 채널을 명시적으로 선택한다. 만석/점검/중단이면 목록 갱신과 재선택을 제공하며 다른 채널로 자동 우회하지 않는다.

API는 채널 정원에 입장 대기 예약도 포함해 SQL로 원자 예약하고, WorldId/CharacterId/ChannelId/AdmissionId에 묶인 ticket을 발급한다. 선택된 채널이 속한 WorldId와 캐릭터의 WorldId가 일치해야 한다. ticket 소비·실제 node admission에서 상태와 예약 유효성을 다시 확인하고 실패/만료/퇴장 예약은 idempotent하게 해제한다. 채널 상태 cache의 과거 인원으로 실제 입장을 확정하지 않는다.

L4는 API/Gateway 복제본의 연결을 분산한다. Gateway는 인증된 ticket의 ChannelId로 Coordinator route를 조회하여 해당 맵의 owner GameNode에 전달한다. 사용자가 node나 VM 주소를 선택하지 않는다. 신규 로그인은 채널 선택부터 진행하고 WS 장애 복구는 확정된 기존 채널로 돌아간다. 복구할 수 없으면 재선택으로 안내한다. 인게임 채널 변경은 대상 채널 선택·입장 예약 후 4절의 인계를 수행한다.

개발은 SQLite 파일 하나를 사용하는 API/Gateway/Coordinator/GameNode 별도 프로세스 조합 또는 같은 프로세스의 로컬 transport를 지원한다. 두 경우도 Gateway를 통과하고 GameNode FrameDriver는 하나다. 분산 수용 검증은 같은 MySQL을 사용하는 최소 두 GameNode와 실제 내부 transport로 수행한다. 로컬 in-process 결과를 분산 검증이라고 보고하지 않는다.

## 2. Gateway 세부 구조

![Gateway 패킷 경로](diagrams/02-gateway.png)

[Mermaid 원본](diagrams/02-gateway.mmd)

1. API는 로그인한 계정의 캐릭터·월드·명시적으로 선택한 ChannelId를 검증하고 채널 슬롯을 원자 예약한 뒤 이에 묶인 일회용 ticket을 SQL에 기록한다. 접속 ticket과 pending admission의 잠정 만료는 30초다. 채널 미선택/만석/점검/중단은 거절한다.
2. 브라우저는 WSS를 열고 제한된 최초 Authenticate 패킷에 ticket을 넣는다. URL query에 token을 넣지 않는다. Gateway는 API 내부 인증 경로를 통해 SQL ticket을 원자 소비하고 신원을 받는다.
3. Coordinator가 선택 WorldId/ChannelId의 맵 route를 조회하고 캐릭터 lease 획득을 중재한다. GameNode는 admission을 확인하고 성공 시 Active로 확정한다. GameNode의 입장 성공 이전에는 Entering이며 게임 명령을 전달하지 않는다.
4. Gateway는 바이트 길이·버전·허용 PacketId·빈도·세션 단계만 검사한다. 일반 게임 payload는 역직렬화하지 않고 그대로 넘긴다. 서버가 받은 SessionId/CharacterId/OwnerEpoch는 인증된 Gateway 바인딩에서 온다.
5. GameNode가 body를 해석하고 권한·거리·현재 맵·revision·재실행 여부를 검사한다. 브라우저가 보내는 nodeId나 CharacterId로 라우트를 선택하지 않는다.
6. S2C는 GameNode→내부 송신 큐→Gateway 세션별 큐→WSS 한 sender 순서로 전달한다. socket SendAsync를 프레임 워커에서 기다리지 않는다.

내부 data transport는 TLS TCP의 길이 prefix와 MemoryPack 내부 envelope를 사용한다. Gateway–node 연결을 여러 session이 공유하며 envelope는 SessionId, GatewayId, SessionGeneration, CharacterOwnerEpoch, RouteEpoch, 전체 외부 packet bytes를 포함한다. 연결별 순서와 단일 writer를 유지한다. 초기에는 node별 소수 connection lane을 두고 slow client의 큐가 lane을 독점하지 않게 round-robin으로 제한한다. control RPC는 ASP.NET Core 내부 HTTP 경로를 사용하고, 영속 operation 상태를 조회하여 응답 유실을 해결한다.

Gateway는 콘텐츠 규칙이나 전투·인벤토리 로직을 가지지 않는다. TCP 내부 연결이 끊겼을 때 옛 command queue를 새 node에 무조건 재생하지 않는다. 입력은 baseline 재동기화로 해결하고 경제 요청은 OperationId로 결과를 조회한다.

### 잠정 상한

| 항목 | 초깃값 | 포화 시 처리 |
|---|---|---|
| 외부 packet 전체 | 64 KiB | 수신 중 초과를 확인하면 종료한다 |
| session 수신 대기 | 256 packet 또는 256 KiB 중 먼저 도달한 값 | 새 명령을 제한하고 지속 포화는 종료한다 |
| session 송신 대기 | 512 KiB | 명시적으로 대체 가능한 위치 snapshot만 합친다. 나머지는 버리지 않고 재접속 대상으로 종료한다 |
| 최초 인증 대기 | 5초 | 종료한다 |
| lease heartbeat | 2초, 만료 10초 | 응답이 불명확하면 신규 변경을 중지한다 |

모든 값은 P01/P11/P15 실측으로 조정하는 설정이다. WS fragment는 EndOfMessage까지 합산하며 중간에 크기 상한을 확인한다. 프레임과 message의 경계를 동일하게 취급하지 않는다. 한 WS message에는 한 외부 packet만 허용한다. snapshot은 여러 packet으로 나눈다.

## 3. GameNode 태스크 그래프

![5개 페이즈와 상태 소유권](diagrams/03-taskgraph.png)

[Mermaid 원본](diagrams/03-taskgraph.mmd)

재사용 대상은 `Mmo.Core`의 동적/정적 DAG와 큐, 분석기, 프레임·완료 처리 패턴이다. 로컬 원본은 [source-analysis.md](source-analysis.md)에 고정한다. 최초 도입에서는 코드를 버전 고정 복사하여 `src/Framework`에 넣고 출처를 기록한다. 외부 절대 경로 ProjectReference로만 연결하지 않는다. 도메인 시스템은 `src/Server/SirupSaga.GameNode`에서 구현하여 기반 엔진과 게임 규칙을 구분한다.

| 페이즈 | 작업 | 쓰기 소유권 | 외부 효과 |
|---|---|---|---|
| 0 Admin | 연결·입장·퇴장·timer·spawn·DB 완료·lease 확인·그래프 설치 | 월드 registry와 session·owner·membership 변경 | 불변 I/O 요청을 발행한다 |
| A NonSpatial | inventory intent·대화·파티/길드 로컬 projection·교환 조정·광역 전투 명령 | ExclusiveTask가 선언한 actor/party/map event 자원 | effect intent만 만든다 |
| B Spatial | 입력 이동·발판 충돌·AI·근거리 공격·drop·지역 이벤트 | 정적 DAG가 보장하는 섹션 3×3 footprint | mutable 월드만 계산한다 |
| C Migrate | 로컬 섹션 이동·arrival/departure·membership 재구성 | 각 노드가 자기 섹션 목록만 변경한다 | 원격 인계를 동기 호출하지 않는다 |
| D Deliver | AOI full/delta·개인 결과·불변 저장 snapshot 준비 | session별 송신 buffer·읽기 projection | 큐 enqueue만 수행한다 |

각 페이즈가 끝나야 다음 페이즈가 시작된다. DB worker는 월드 객체 참조를 받지 않고 복사한 값만 받는다. 완료는 다음 0에서 세대·epoch·request token 검증 후 적용한다. 0의 새 입력은 frame cutoff에서 고정하여 같은 프레임 처리 여부가 worker timing에 좌우되지 않게 한다.

`FrameDriver.CurrentPhase`, SharedResource ID와 옵션 등 프로세스 전역 상태를 감안하여 프로세스당 프레임 루프 하나로 고정한다. 각 맵의 DAG를 전역 section index로 합치되 서로 다른 맵 사이에는 공간 간선을 만들지 않는다. 맵·인스턴스 증설은 0에서 요청을 등록하고 모든 워커가 끝난 경계에서 새 graph snapshot을 설치한다. 실행 중 DAG나 section 배열을 바꾸지 않는다.

### 횡스크롤 공간과 긴 사거리

맵 데이터의 x는 오른쪽, y는 아래쪽인 화면 좌표로 유지한다. 음수 좌표와 여러 층 발판을 지원한다. 논리 좌표는 고정 소수점 정수로 정의하고, 렌더링에서만 y 부호를 바꾼다. 섹션은 가로·세로 격자로 나누어 발판 번호와 독립적으로 색인한다.

기존 WavefrontGrid는 각 공간 작업이 3×3 블록만 접근한다는 조건에서 안전하다. 정상 공격의 최대 접근 거리를 콘텐츠 검증으로 확인하고 이를 수용하는 섹션 크기를 정한다. 스킬 사거리를 줄여 조건을 맞추지 않는다.

장거리·맵 전체 스킬은 0에서 입력을 분류하고 A에서 `MapCombatResource`와 영향받는 actor 자원을 선언한 작업으로 처리한다. A의 다른 actor 작업도 같은 actor resource를 선언해야 한다. 후보 목록은 0의 membership snapshot을 기준으로 만들고 실행 시 생존·세대·거리·비용을 재확인한다. B에서 발생한 광역 AI intent는 불변 명령으로 다음 A에 전달하며, 허용된 한 틱 지연을 애니메이션 계약에 기록한다. 이를 통해 기존 3×3 안전 조건을 유지한다. A의 광역 작업은 같은 맵에서 직렬화될 수 있으므로 건수·대기·프레임 비중을 측정한다.

광역 스킬이 병목이면 P15에서 실제 footprint 기반 DAG를 검토하되 겹치는 쓰기 영역의 순서를 증명하고 같은 입력·RNG 결과를 단일 실행과 대조한 뒤 변경한다. lock이나 Task.Run을 추가하는 것으로 병렬화 완료를 주장하지 않는다. 전역 RNG 대신 actor/map별 결정적 RNG stream을 사용한다.

### 성능 수용 기준

초기 서버 틱은 잠정 20Hz/50ms이며 브라우저 렌더는 별도 requestAnimationFrame으로 동작한다. 이동 물리는 한 tick을 최대 5개의 10ms substep으로 처리하는 초안이며 wall elapsed·overrun에 대한 bounded 정책을 고정하여 순간 텔레포트를 막는다. 물리 정책의 최종 값은 P04에서 조작 영상·서버/브라우저 비교로 정한다.

P01에서 같은 operational frame loop의 Single/Graph 모드를 마련한다. P15에서 충분한 독립 맵·섹션을 가진 동일 workload를 대상으로 B 평균·전체 frame p50/p95/p99·worker 이용률·ready wait·critical path·GC·할당·큐 지연을 비교한다. Graph/Single의 B 시간 비율 0.8 이하를 잠정 목표로 두고 hardware·코어수·분포를 함께 기록한다. 한 hotspot에 몰린 액터가 병렬 이득을 제한하는 결과도 숨기지 않는다.

잠정 용량 실험은 실제 WS bot 500개·GameNode 2개·여러 맵과 단일 맵 100명 집중 시나리오다. node frame p99 35ms 이하, tick overrun 비율 1% 미만, 자산 불변식·소유권 위반·처리되지 않은 예외 0을 목표로 둔다. 숫자는 제품 CCU 약속이 아니다. 브라우저는 기준 PC/브라우저/해상도를 고정하고 별도 조작·렌더링 성능을 측정한다. 프레임워크 원본의 벤치 수치를 이 게임의 성능으로 인용하지 않는다.

## 4. 분산 소유권과 맵 이동

![서버 간 인계](diagrams/04-transfer.png)

[Mermaid 원본](diagrams/04-transfer.mmd)

SQL의 MapLease와 CharacterLease는 `OwnerNodeId, OwnerEpoch, LeaseUntil, Revision`을 가진다. 임대 획득·갱신은 DB 서버 시간과 CAS 조건을 사용한다. epoch는 재획득 시 단조 증가한다. heartbeat 성공 응답에 기반한 보수적인 로컬 만료 시한을 함께 계산하고, 갱신 응답 유실이나 DB 단절 시 변경·복제를 중지한다. 새로운 소유자는 SQL lease 만료/CAS가 허용한 뒤 활성화하며 Gateway는 옛 epoch packet을 거절한다. GameNode 재시작마다 NodeIncarnation도 새로 발급한다.

원격 포탈·채널 이동은 같은 Gateway WS 연결을 유지하며 다음 순서로 처리한다.

채널 변경에서는 사용자가 선택한 목적 채널의 슬롯을 먼저 예약하고 TransferId에 SourceChannelId/TargetChannelId/AdmissionId를 묶는다. 같은 채널의 원격 포탈 이동은 기존 admission을 유지한다. 목적 채널 활성화 후 source 슬롯을 한 번만 해제한다. 전환 전 실패하면 target 예약을 해제하고 source 슬롯을 유지한다. 전환 이후 복구도 같은 admission/transfer 기록을 이어가 정원 중복 계산과 누수를 막는다.

1. Source는 해당 캐릭터의 새 경제·이동 명령을 막고 진행 중 durable operation과 저장을 확정한다. Map lease와 Character lease를 확인한다.
2. SQL에 TransferId와 불변 character snapshot/version, source/target, desired map/portal, source epoch, 상태 `Prepared`를 기록한다.
3. Target는 맵 lease·capacity·content hash를 확인하고 `TargetReady`를 기록한다. 아직 actor를 활성화하지 않는다.
4. 한 SQL transaction에서 CharacterLease의 owner·epoch와 transfer 상태를 `OwnerTransferred`로 바꾼다. 이 커밋이 소유권 전환의 선형화 지점이다. map lease는 캐릭터 포탈 이동과 별개다.
5. Target가 epoch/version을 재확인한 뒤 0에서 actor를 추가하고 `Activated`를 기록한다. 동일 TransferId 재요청은 새 actor를 만들지 않는다.
6. Coordinator의 확정 route를 받은 Gateway가 바인딩을 바꾸고 새 baseline을 전송한다. Source는 old epoch 요청을 거절하고 tombstone을 유지한다. 브라우저는 기존 맵 actor와 예측 입력을 비우고 새 baseline 뒤 조작을 재개한다.

전환 전에는 target 예약을 취소하고 source를 재개할 수 있다. 전환 이후에는 source로 임의 rollback하지 않고 target 또는 새로운 복구 owner가 기록을 이어받는다. 복구 Coordinator도 자기 lease/epoch를 검증한다. 포탈 요청 중복·target 준비 후 crash·전환 커밋 응답 유실·활성화 후 Gateway 유실을 각각 실제 프로세스로 검증한다.

node 장애는 마지막 **확정 checkpoint**로 복구한다. 이동·HP·AI는 잠정 주기 checkpoint 사이 변화가 유실될 수 있다. 메소·아이템·성장 보상·퀘스트 보상처럼 가치 있는 변경은 durable operation 커밋을 성공 경계로 하여 중복·유실 없이 확인한다. 동일 전투 reward가 crash 후 다시 발행되지 않도록 map incarnation을 포함한 KillRewardId와 receipt를 기록한다. 초기에는 진행 중 PQ의 무중단 이어하기를 보증하지 않고 퇴장/재입장 정책을 P12에 명시한다.

MapLease 이동을 통한 부하 재배치는 P11에서 신규 맵 배치·drain 후 재배치까지 다룬다. 실행 중인 맵 전체의 무중단 live migration은 별도 후속 범위다. WorldCoordinator의 복수 replica lease failover는 P16에서 실제로 검증한다.

## 5. DB·외부 효과 세부 구조

![DB 작업과 프레임 복귀](diagrams/05-persistence.png)

[Mermaid 원본](diagrams/05-persistence.mmd)

일반 이동·전투 계산은 메모리에서 수행한다. 저장은 캐릭터당 활성 요청 하나를 유지하고 후속 dirty를 합친다. 저장에는 OwnerEpoch, ExpectedDbRevision, SaveId, 필드별 captured revision과 불변 snapshot을 포함한다. SQL 커밋 응답이 유실되면 SaveId receipt를 조회하고 결과가 확인될 때까지 과거 snapshot으로 후속 저장하지 않는다.

경제·성장 보상 변경은 캐릭터/계정별 operation gate를 먼저 예약하고, A가 validation과 효과 명령을 만들고, 다음 0에서 I/O를 발행한다. `OperationId + payloadHash`가 같은 요청은 기존 receipt를 돌려주고 같은 ID의 다른 payload는 오류다. 자산·퀘스트·경험치와 operation receipt를 같은 SQL transaction으로 확정한다. 온라인 캐릭터의 economic field는 API가 직접 바꾸지 않는다.

완료 적용은 0에서 해당 필드·revision만 변경한다. 이동 중인 캐릭터를 과거 전체 snapshot으로 되돌리지 않는다. 두 캐릭터 교환은 같은 MySQL에서 두 자산과 receipt를 한 transaction으로 변경한다. 서버 간 transaction이나 Redis lock을 자산 확정 기준으로 쓰지 않는다. DB 커밋과 클라이언트 응답은 원자적이지 않으므로 receipt 재조회와 full projection으로 수렴시킨다.

DB transaction 내부에서 socket·Redis·HTTP를 호출하지 않는다. SQL outbox로 기록한 소셜/route 이벤트는 커밋 이후 발행하고, consumer는 EventId/revision으로 중복을 제거한다. Redis가 없을 때 SQL outbox polling으로 동작한다. 장애 동안 큐를 무한 확대하지 않고 새 operation을 Busy 또는 RecoveryRequired로 돌려준다.

SqlKata Compiler/IDbProvider만 singleton으로 두고 DbConnection/QueryFactory/transaction은 작업 단위로 만든다. SQLite는 WAL·foreign_keys·busy_timeout을 연결별 설정하고, MySQL은 InnoDB·utf8mb4·Read Committed를 사용한다. SQL 방언 차이가 있는 DDL·잠금·upsert·ID 반환은 provider별로 작성한다. SQLite 잠금 성공을 MySQL 분산 CAS 성공으로 대신 검증하지 않는다.

## 6. 콘텐츠와 브라우저 세부 구조

![콘텐츠 재구성과 클라이언트](diagrams/06-content-client.png)

[Mermaid 원본](diagrams/06-content-client.mmd)

서버는 rules pack과 collision pack을, 클라이언트는 visual pack과 필요한 collision prediction pack을 읽는다. 공통 manifest에 content version과 각각의 SHA-256을 기록한다. 접속·맵 전환 시 호환하지 않는 client/rules/collision 조합은 명시적으로 거절한다. 이미지가 없으면 임시 도형으로 실행할 수 있지만 콘텐츠 복원은 미완료로 남긴다.

사용자 확정에 따라 P00~P16에서는 형태·크기·anchor·부착점·레이어가 맞는 임시 리소스를 사용한다. 2026-10-05 Q04에 따라 정식 이미지는 [클라이언트 계획](client-implementation-plan.md) 순서로 P17 이전에 만들며 아래 P17 기술은 남은 교체·회귀로 읽는다. 정식 이미지 제작과 고품질 atlas/프레임 교체는 마지막 P17에 수행한다. visual bounds와 collision/hitbox는 별도 데이터이며 이미지 교체로 서버 판정이 바뀌지 않아야 한다. P15의 임시 자산 성능 검증 이후 P17에서 정식 자산의 브라우저 성능·서버 appearance/action 계약·플레이 회귀를 다시 확인한다.

three.js의 OrthographicCamera, 평면 mesh/atlas, z 레이어로 2D 횡스크롤을 구현한다. HTML/CSS로 로그인·채팅·인벤토리 등 UI를 그린다. 입력, transport, projection, 물리 예측, 장면 표시를 구분하되 처음부터 범용 ECS·게임 엔진을 만들지 않는다. 서버 authoritative snapshot으로 자신의 예측을 보정하고 타 플레이어는 지연 buffer로 보간한다. 보상·인벤토리는 예측 성공으로 표시하지 않고 서버 확정 결과를 적용한다.

전환·재접속·탭 비활성화 복귀 시 baseline을 새로 받는다. handle/generation, baseline, revision, lastAcceptedInput으로 과거 패킷·예측을 버린다. snap 후 알 수 없는 actor delta를 임의 spawn으로 바꾸지 않는다. AOI 변경은 Spawn→baseline→delta/event→Despawn 순서를 보장한다.

## 7. 문서와 다음 계약

외부 패킷·API·DB 테이블·클라이언트 규칙은 [contracts.md](contracts.md), 구현 순서와 단계별 완료 조건은 [design-and-implementation-plan.md](design-and-implementation-plan.md)를 따른다. 구조도는 설계이며 실제 수용 결과는 각 단계의 `docs_working/verification/Pxx.md`에 작성한다.
