# SirupSaga 설계와 단계별 구현 계획

- [x] D01 원본 서버·콘텐츠 의존성과 프레임워크 재사용 경계를 분석한다.
- [x] D02 전체·세부 서버 구조와 태스크 그래프·분산 소유권을 설계한다.
- [x] D03 프로토콜·DB·브라우저·콘텐츠 변환 계약을 설계한다.
- [x] D04 모든 구현 단계를 서버·클라이언트 쌍과 검증 기준으로 구체화한다.
- [x] D05 짧은 AGENTS.md, 문서 링크와 구조도를 검증한다.
- [x] D06 첨부 형식의 배치 구조도·필수 채널 선택·마크다운 본문 이미지 표시를 반영하고 검증한다.
- [x] Q01 콘텐츠 버전·원본 데이터·화면 표현에 대한 사용자 답변을 반영한다.
- [x] Q02 정식 이미지 제작을 마지막 품질 개선으로 미루고 이전 단계는 형태·크기가 맞는 테스트 리소스로 진행하도록 반영한다.
- [x] Q03 원본 NX/WZ 데이터 없이 누락 수치·맵·상품을 직접 제작하는 사용자 결정을 반영한다.
- [x] Q04 현대풍 정식 클라이언트·Gemini 이미지 생성·정식 이미지 선행 제작(수직 단면 우선) 사용자 결정을 [클라이언트 계획](client-implementation-plan.md)과 2절에 반영한다. 2026-10-05 Q04-4로 호출 경로를 Poe API(`POE_API_KEY`)로 바꿨고, Q04-5로 Poe 사용액을 누적 $15로 제한하고 나머지 그림은 three.js 절차적 임시 그림으로 정했다.
- [x] P00 원본 콘텐츠 목록과 서버·브라우저 콘텐츠 검사기를 만든다.
- [x] P01 프레임워크·Gateway·MemoryPack·three.js 연결을 함께 만든다.
- [x] P02 API 로그인·캐릭터·입장·퇴장과 브라우저 흐름을 만든다.
- [x] P03 테스트 맵·캐릭터·AOI·카메라를 만든다.
- [x] P04 횡스크롤 물리·포탈과 클라이언트 예측·보정을 만든다.
- [x] P05 몬스터·기본 전투·드롭·성장 보상을 만든다.
- [x] P06 인벤토리·장비·소비·강화·획득의 영속 흐름을 만든다.
- [x] P07 NPC·상점·창고·퀘스트의 서버·UI를 만든다.
- [x] P08 전직·AP/SP·직업별 스킬·버프를 만든다.
- [x] P08-R 전직·AP/SP·대표 스킬 20개 rule pack·능력 UI·영속/복구 기반을 구현하고, 검증된 범위와 남은 UI 통합 검증을 문서화한다.
- [x] P09 채팅·친구·파티의 월드 소셜 상태 동기화와 UI를 만든다. 실제 cross-node 전달과 World HA는 P11에서 검증한다.
- [x] P10 교환·개인상점·길드의 자산·상태·UI를 만든다.
- [x] P11 실제 분산 배치·채널 이동·인계·장애 복구를 만든다.
- [ ] P12 파티 퀘스트·보스·리액터·배 이동을 만든다.
- [x] P13 펫·캐시 상품·보관함과 UI를 만든다.
- [ ] P14 미니게임·커뮤니케이션 창·GM 기능을 만든다.
- [ ] P15 태스크 그래프·Gateway·실제 브라우저의 성능을 검증하고 개선한다.
- [ ] P16 전체 기능·콘텐츠 목록·분산 복구·DB 양쪽을 통합 검증한다.
- [ ] P17 마지막 품질 개선에서 정식 이미지 리소스를 제작·교체하고 회귀 검증한다. Q04 이후 제작은 클라이언트 계획 CL05·CL16·CL26에서 수행하고 P17은 남은 교체와 회귀를 맡는다.

**현재 작업 범위는 사용자 후속 지시에 따라 E2E 테스트와 P17을 제외한다.** 2026-10-05 이후 정식 클라이언트 작업은 [클라이언트 계획](client-implementation-plan.md)을 따르며, E2E는 그 계획의 마지막 CL30에서 일괄 실행하고 각 태스크는 사전 검증을 수행한다. 사용자 결정에 따라 클라이언트 계획을 먼저 진행하고, 아래 미완료 서버 단계(P12·P14·P15·P16 잔여)는 그 이후에 진행한다. 클라이언트 계획의 CL29는 공유 물리를 `sirupsaga-fixed-5`(R3 조정 후 `fixed-6`)로 개정하므로 P04 이동 수용은 CL30에서 다시 수행한다. 남은 기능의 구현·코드 검토·로컬 빌드·정적 검사를 진행한다. 실제 서비스·브라우저·DB 통합·재시작·crash·부하 시나리오는 추가 실행하지 않는다. 이전 실행 근거는 보존하며, 미실행 수용 항목과 P17은 미완료로 유지한다. 구현 세목과 실행 수용을 분리하고 새 코드의 실행 검증 결과는 `AI 검증 못함`으로 기록한다.

설계를 기준으로 P00부터 순차 구현·검증 중이다. D 항목은 설계 산출물이며 Q 항목은 사용자 결정이다. 아래 P 항목은 실행·검증 증거를 갖춘 경우에만 완료 처리한다. 단계별 현재 결과는 `docs_working/verification/Pxx.md`에 기록한다.

2026-10-04의 후속 요청에 따라 미완료 항목의 구현을 재개한다. P08의 개별 스킬 효과·전직·실제 양 DB 브라우저 복구 검증을 먼저 진행하며, P09 소셜 계약과 영속 구현은 독립 작업으로 병행한다. 단계 의존 관계와 공통 완료 조건을 유지하고, 각 세부 태스크의 구현과 검증을 끝내는 즉시 체크를 갱신한다. 원본 없는 콘텐츠를 직접 제작하는 Q03 결정은 이후 작업에도 적용한다.

## 1. 확정한 목표와 기술

로컬 `C:\WorkingDev\Valhalla-master`의 글로벌 v28 콘텐츠와 플레이 흐름을 기준으로 C#/.NET 10 분산 서버와 three.js/TypeScript HTML 클라이언트를 새로 만든다. 게임 통신은 WebSocket Gateway와 MemoryPack을 사용한다. DB는 SqlKata로 접근하며 EF를 사용하지 않는다. SQLite와 MySQL은 DI 설정으로 선택한다. 로그인은 ASP.NET Core Web API로 구현한다.

태스크 그래프를 통한 멀티스레드 활용은 핵심 수용 기준이다. `C:\github_dev\mmo-taskgraph\MmoLogicThreads2`의 실행 엔진·소유권·5개 페이즈를 활용하고 게임 도메인을 별도로 구현한다. 프로세스 내부 병렬성과 여러 GameNode의 분산 처리를 각각 검증한다.

원본 데이터와 클라이언트 소스는 없다. 코드·스크립트·JSON에서 확인한 콘텐츠 규칙을 보존하고, 빠진 지형·수치·시각 정보는 웹 자료로 재구성한다. 완전한 원본 동일성을 보증할 수 없는 항목은 `verified/inferred/provisional/missing`으로 추적한다. 관련 근거와 제약은 [source-analysis.md](source-analysis.md)에 기록한다.

사용자는 원본 NX/WZ 데이터가 없으며 직접 제작하도록 확정했다. 없는 스킬 레벨표·선행 조건·맵 지형·상품 수치와 시각 정보는 자체 재구성 규칙으로 작성한다. 원본 코드에서 확인한 ID·효과·흐름과 새로 정한 수치를 구분하며, 데이터 부재 자체를 기능 구현 중단 사유로 삼지 않는다. 원본 데이터는 missing으로 보존할 수 있지만 실행 기능의 완료는 서버·클라이언트·영속·복구·검증을 실제로 마친 경우에만 표시한다.

## 2. 이미지 제작 순서 — 사용자 확정

**정식 클라이언트 이미지 리소스 제작은 P17 마지막 품질 개선에서 수행한다. P00~P16은 테스트에 사용할 수 있는 형태·크기의 임시 리소스로 진행한다.**

> 2026-10-05 사용자 결정 Q04로 이 절을 변경한다. 정식 클라이언트는 현대 메이플스토리풍이며, 정식 이미지는 Poe API를 경유한 Gemini 이미지 모델(`POE_API_KEY` 환경 변수, 같은 날 Q04-4로 변경)로 [클라이언트 계획](client-implementation-plan.md)의 CL05 스타일 기준 → CL16 수직 단면 순서로 P17 이전에 만든다. 같은 날 Q04-5로 Poe 사용액은 누적 $15 이하로 제한했고, 예산 밖 그림은 three.js 절차적 임시 그림(CL31)으로 만든다. 따라서 CL26 이후에도 임시 그림이 남으며 P17의 교체 범위에 포함된다. 아래 표와 문단의 "P17에서 제작"은 "클라이언트 계획 순서로 제작"으로 읽는다. P17은 남은 임시 자산 교체와 전체 시각·성능 회귀로 범위가 줄어든다. 그림 크기와 무관한 판정 계약 분리 원칙은 그대로 유지한다.

이전 단계에는 단색 평면·단순 실루엣·낮은 상세도의 임시 sprite/atlas를 사용한다. 캐릭터·몬스터·NPC·아이템을 구분할 수 있고, 발판·사다리·포탈·피격 범위·장비 부착점이 실제 게임 테스트에 맞으면 충분하다. 고품질 원화·세부 질감·완성 애니메이션 프레임·장식 이펙트·정식 UI 스킨을 각 기능 단계의 선행 조건으로 두지 않는다.

| 이전 단계에서 맞출 것 | 마지막 P17에서 제대로 만들 것 |
|---|---|
| 대략적인 형태·폭/높이·anchor·바닥 접점·장비 부착 위치 | 캐릭터 body/head/hair/face와 장비의 정식 이미지다 |
| 맵 발판·사다리·로프·포탈의 위치와 조작 가능한 지형 | 맵 tile·배경·오브젝트·parallax 장식이다 |
| idle/walk/jump/attack/hit/dead 상태를 식별하는 최소 표시 | 자연스러운 전체 프레임·모션·피격·사망 표현이다 |
| 스킬의 대상 범위·방향·발동 시점을 보여주는 단순 표시 | 스킬·버프·소환·보스·리액터·펫의 정식 시각 리소스다 |
| 읽을 수 있는 이름·수량·버튼·tooltip·임시 아이콘 | 아이콘·창·버튼·HUD의 정식 이미지와 일관된 스타일이다 |

그래픽 크기를 충돌 판정으로 사용하지 않는다. `VisualBounds`, `CollisionBounds`, `Hitbox`, `Origin/Anchor`, `Layer`, `AttachmentPoints`, `AnimationAction`을 별도 계약으로 둔다. 정식 atlas를 교체해도 content ID·발판·피격 범위·스킬 범위·서버 물리 상수가 바뀌지 않아야 한다. 이미지마다 `temporary/final` 상태를 기록한다. 기능은 통과할 수 있어도 이미지 완성은 P17 전까지 미완료다.

웹 조사는 계속 수행한다. 앞 단계에서는 형태·크기·배치·충돌·동작 타이밍을 파악하는 자료만 확보한다. 정식 이미지 제작을 위한 집중 수집·정밀 비교·일괄 제작은 P17로 미룬다. 임시 자산의 draw call/메모리 결과는 최종 자산 성능을 보증하지 않으므로 P17에서도 렌더링 부하를 다시 측정한다.

## 3. 서버 배치와 필수 채널 선택

![서버 배치 구조와 채널 분산](diagrams/07-deployment.png)

첨부 예시처럼 상단에는 클라이언트·CDN·방화벽·L4를, 중앙에는 로그인/로비 API·Gateway·일반 맵 GameNode·인스턴스 GameNode와 호스트별 복제본을, 오른쪽에는 DB 영역을 배치한다. 아래에는 월드 조정 역할과 I/O 작업 경계를 표시한다. 이는 목표 운영 배치이며 호스트 A/B와 복제본 수가 확정된 운영 용량을 뜻하지 않는다.

![로그인 이후 채널 선택과 인게임 입장](diagrams/08-channel-entry.png)

사용자 흐름은 `로그인 → 월드 선택 → 채널 선택 → 캐릭터 선택 → 입장 요청 → Gateway 인증 → 선택 채널 맵 진입`이다. 2026-10-05 사용자 결정 D1에 따라 정식 클라이언트는 원작처럼 채널을 캐릭터보다 먼저 고른다. ticket은 세 값을 모두 고른 뒤 한 번에 발급하므로 서버 계약은 같다. 로그인 성공만으로 인게임에 들어가지 않으며, 채널 선택은 필수다. 채널별 현재 인원·정원·혼잡도·상태를 보여주고 사용자가 선택을 확정한다. 권장 채널을 표시할 수 있지만 다른 채널로 자동 입장시키지 않는다.

API는 WorldId/CharacterId/ChannelId를 검증한 뒤 SQL에서 입장 슬롯을 원자 예약하고 선택 채널에 묶인 일회용 ticket을 발급한다. 만석·점검·중단·선택 누락이면 ticket을 만들지 않고 사용자가 채널을 다시 선택하게 한다. 목록 조회 후 동시에 여러 명이 입장하는 경우도 예약을 포함한 정원으로 판단한다. Gateway와 GameNode는 ticket의 ChannelId를 변경하지 않는다.

L4가 고르는 것은 API/Gateway 연결 대상이다. 사용자가 고르는 채널은 논리 공간이며, `WorldId + ChannelId + MapId + InstanceId`를 소유한 GameNode로 Gateway가 명령을 보낸다. 한 채널의 여러 맵은 여러 GameNode에 나뉠 수 있고 각 GameNode 안에서는 태스크 그래프가 섹션을 병렬 처리한다. P02는 한 node에 여러 채널을 두어 채널 선택/격리를 먼저 검증하고, P11은 실제 여러 node 배치를 검증한다.

로그아웃·재로그인으로 새로 입장할 때도 채널을 선택한다. 연결 장애 복구는 기존 캐릭터의 확정 채널을 복구하며 불가하면 채널 선택 화면으로 돌아간다. 인게임 채널 변경은 사용자가 새 채널을 선택하고 P11의 안전한 인계를 거친다. PQ/보스 인스턴스는 원래 WorldId/ChannelId를 유지한다.

## 4. 문서와 목표 디렉토리

- [server-architecture.md](server-architecture.md)는 전체·세부 구조도, DAG, lease, 인계, DB 효과 경계를 정의한다.
- [contracts.md](contracts.md)는 packet/header, API, DB, 콘텐츠 pack, 브라우저 상태 계약을 정의한다.
- [source-analysis.md](source-analysis.md)는 코드 근거·자료 누락·참고 후보를 기록한다.
- [client-implementation-plan.md](client-implementation-plan.md)는 테스트 도구를 대체할 원작풍 정식 게임 클라이언트의 구현 계획(CL00~CL26)이다.
- [AGENTS.md](../AGENTS.md)는 이후 작업의 핵심 지침이다.

목표 구조는 다음과 같다. 기능 추가 시 응집도를 기준으로 확장하며 모든 디렉토리를 지금 생성하지 않는다.

```text
src/
  Framework/                  # 버전 고정 Mmo.Core/Data와 필요한 기반 코드
  Shared/SirupSaga.Protocol/   # C# wire DTO·PacketId·manifest
  Server/
    SirupSaga.Api/             # 로그인·계정·캐릭터·ticket·콘텐츠 preview
    SirupSaga.Gateway/         # WSS와 내부 바이트 transport
    SirupSaga.World/           # Coordinator·소셜·route/transfer 복구
    SirupSaga.GameNode/        # Frame·기능별 Domain/Systems·projection
    SirupSaga.Persistence/     # DB provider·repository·migration
client/
  src/features/               # auth/world/combat/inventory/quest/social 등
  src/generated/protocol/     # MemoryPack 생성물
  src/content/                # manifest·atlas·임시/정식 visual pack
content/
  rules/ collision/ visuals/ evidence/
tools/                        # source manifest·protocol·content 검증 도구
tests/                        # 실제 결함을 잡는 선택된 계약·복구 검증
docs_working/verification/            # Pxx별 검증 명령·결과·미검증 범위
```

Mmo.Core의 스케줄러를 처음부터 다시 쓰지 않는다. 기존 범용 게임 시스템의 숫자와 공간 규칙을 메이플 규칙으로 간주하지 않는다. 소셜·경제·공간 상태의 소유권은 명시하고 외부 I/O는 계산에서 분리한다. 기존 저장소는 읽기 자료로 사용하며 프로젝트 범위 밖의 코드를 수정하지 않는다.

## 5. 단계 공통 완료 조건

각 단계는 서버·계약·실제 브라우저·복구·근거가 모두 준비되어야 완료다. 해당 단계를 부분 구현했다면 태스크별로만 체크하고 Pxx는 미완료로 유지한다. 원본 기능 전체 이전 여부는 manifest와 연결한다.

1. 요청을 실제 Gateway/API로 보내고 게임 서버가 계산/확정한 결과를 브라우저에서 관찰한다. mock 화면·테스트용 응답만으로 통과하지 않는다.
2. DB가 필요한 변경은 SQLite 재시작 후 복구를 확인한다. MySQL 기능이 있는 단계는 같은 시나리오의 MySQL 경로도 확인하고 미검증이면 명시한다.
3. 서버 DTO와 생성된 TypeScript를 함께 갱신하고 schema/content hash를 확인한다.
4. 임시 이미지의 형태·크기·anchor·구분·레이어가 기능 테스트를 방해하지 않는지 확인한다. 정식 이미지 품질 검증은 P17에 수행한다.
5. 의미 있는 중복·재접속·지연 완료·과거 generation/epoch·실패 시나리오를 선택하여 실행한다. 단위 테스트 수와 커버리지를 완료 목표로 두지 않는다.
6. `docs_working/verification/Pxx.md`에 실행 명령, 환경, pass/fail, 알려진 제한, 콘텐츠 확실성을 기록하고 완료한 체크박스를 즉시 갱신한다. working_log.md와 요청하지 않은 CI는 사용하지 않는다.

초기 기능 단계는 대표 콘텐츠로 시작하지만 대표 하나를 구현했다고 나머지 목록을 완료로 세지 않는다. 직업·스킬·퀘스트·스크립트별 확대는 원본 manifest의 개별 카드로 이어간다. 서버 프로세스 수·소유권·DB provider·실제 UI 증거가 없는 분산 완료 주장을 하지 않는다.

## 6. 순서와 통합 지점

| 구간 | 의존 관계 | 사용자가 확인할 결과 |
|---|---|---|
| P00~P02 | 순차 진행이다 | 콘텐츠 검사기와 로그인→월드/캐릭터→필수 채널 선택→Gateway 입장이 동작한다 |
| P03~P05 | P02 기반 순차 진행이다 | 임시 캐릭터로 이동·점프·공격·보상 획득이 동작한다 |
| P06~P08 | 전투/영속 기반을 확장한다 | 저장되는 인벤토리·대화·퀘스트·직업 성장 루프다 |
| P09~P10 | P06/P07/P08의 식별자·자산 규칙을 사용한다 | 다른 플레이어와 채팅·파티·교환·길드가 동작한다 |
| P11 | P02부터 준비한 epoch와 P10 자산 복구가 선행한다 | 실제 두 GameNode 사이 이동·채널 변경·장애 복구다 |
| P12~P14 | P11 분산·P07 대화·P09 파티·P10 경제를 사용한다 | PQ·보스·펫·캐시·미니게임 등 원본 기능을 확장한다 |
| P15~P16 | 앞 단계의 실행 가능한 기능이 선행한다 | DAG 성능과 전체 목록·기능·복구를 검증한다 |
| P17 | 기능과 계약을 P16에서 안정화한 뒤 진행한다 | 정식 이미지 제작·교체·시각 품질과 회귀 검증이다 |

단계 순서는 의존성을 보여준다. 사용자 확정 범위를 바꿔야 할 때는 목록과 설계를 함께 갱신한다. P11 전의 단일 owner/local route는 준비 상태이며 분산 인계 완료가 아니다. P16 기능 통과는 P17 이미지 완성을 뜻하지 않는다.

## 7. 상세 태스크

### P00 — 원본 목록·콘텐츠 검사기

- [x] P00-S 로컬 source manifest를 hash로 고정하고 handler→규칙→데이터→script 호출을 추적한다. 코드 ID·동적 참조·286개 NPC 파일·3개 event 파일의 개별 이전 카드를 만든다. 서버용 normalized content schema와 preview API에서 대표 맵·actor bounds를 반환한다.
- [x] P00-C 브라우저 콘텐츠 검사기를 만들어 같은 manifest를 읽고 단순 평면으로 지형·포탈·actor 크기·anchor·충돌 overlay를 표시한다. 대표 플레이 흐름과 최소 UI 영역을 정의한다.
- [x] P00-R 웹 자료를 버전별로 분류하고 대표 맵·캐릭터·몬스터의 형태·크기·배치 근거를 수집한다. 없는 수치는 provisional/missing으로 기록한다. 정식 이미지는 만들지 않는다.
- [x] P00-V preview API→브라우저 inspector의 ID·단위·좌표·bounds 일치를 확인하고 source/content manifest와 누락 목록을 기록한다.

완료 결과는 조사 목록과 실행 가능한 서버·브라우저 검사기다. 전체 콘텐츠 복원 완료가 아니다.

### P01 — 기반 엔진·네트워크·직렬화

- [x] P01-S 고정 버전 Mmo.Core/Data·필요한 분석기·frame/AsyncBridge 패턴을 도입하고 MIT 고지를 보존한다. 별도 Gateway와 단일 GameNode를 기동하고 0/A/B/C/D·입력/완료 큐·송신 enqueue를 연결한다. 최소 내부 transport도 구현한다.
- [x] P01-K MemoryPack C#/TS class DTO, 24byte header, packet/schema manifest 도구와 Hello/Ping 계약을 만든다. hostile body의 길이·할당 상한과 상태별 PacketId를 검증한다.
- [x] P01-C Vite/TypeScript/three.js HTML 클라이언트에서 임시 도형을 띄우고 실제 Gateway를 통해 Hello/Ping/서버 tick을 표시한다. 생성 protocol만 사용한다.
- [x] P01-V 실제 WS fragment·한글·bigint·Guid·null/empty·초과/손상 packet·slow client·protocol mismatch를 검증한다. 운영 frame loop의 Single/Graph 비교 진입점을 준비하고 외부 I/O가 B에서 실행되지 않음을 확인한다.

### P02 — 계정·캐릭터·월드 입장

- [x] P02-S SQLite/MySQL provider, 명시적 migration, 계정 hash·session·character·ticket·minimal CharacterLease·Channels/ChannelAdmissions를 구현한다. 등록·로그인·EULA/PIN·월드/채널 상태·캐릭터 생성/삭제·허용 appearance ID를 검증하고 채널 정원을 예약 포함 원자 계산한다.
- [x] P02-K WorldId/CharacterId/ChannelId·AdmissionId에 묶인 ticket의 단일 소비와 Gateway 바인딩·GameNode load/입장·중복 session 차단·퇴장 저장을 연결한다. 미선택/만석/점검 채널 거절·예약 만료/해제·늦은 완료의 epoch/generation 검사를 넣는다.
- [x] P02-C 로그인→월드→캐릭터→필수 채널 선택→입장 화면을 만들고 채널 번호·인원/정원·혼잡도·상태·실패 후 재선택을 표시한다. 임시 외형으로 character option을 구분하고 미선택 상태에서 입장 버튼을 활성화하지 않는다.
- [x] P02-V 등록→생성→채널 선택→입장→퇴장→재시작→재로그인/재선택, 채널 1/2의 같은 맵 격리, 선택 누락/만석 동시 요청/중단 채널/ticket ChannelId 변조/중복 소비·예약 누수·캐릭터 권한/삭제 차단을 실제 SQLite/MySQL로 확인한다.

### P03 — 테스트 맵·복제·카메라

- [x] P03-S MapInstanceKey·actor handle/generation·spawn·section 색인·AOI full/delta를 구현한다. 대표 맵의 발판/포탈/NPC/monster 정의를 근거와 함께 작성하고 snapshot chunk를 전송한다.
- [x] P03-K content/schema hash, MapEnter, SnapshotId/chunk, baseline, Spawn/Delta/Despawn 순서와 누락 full 재요청을 구현한다.
- [x] P03-C 직교 카메라·맵 bounds·단순 배경/지형·크기가 맞는 actor·이름·HUD·미니맵을 표시한다. visual origin/attachment/layer 계약을 정식 이미지와 독립적으로 만든다.
- [x] P03-V 실제 브라우저 두 개의 상호 표시·AOI 이탈/복귀·actor slot 재사용·음수 좌표·map baseline 교체·chunk 누락을 검증한다. 시각 검증은 크기/배치/구분만 확인한다.

### P04 — 횡스크롤 물리·포탈

- [x] P04-S 고정 단위 좌표·발판 경사·단방향 바닥·jump/fall·사다리/로프·jumpdown·물속 이동·속도 상한을 구현한다. portal 목적지·거리·map limit를 검증하고 우선 로컬 owner 이동을 완성한다.
- [x] P04-K 입력 sequence/시간 범위·server tick·last accepted input·물리 algorithm/content version을 정의하고 지연/중복 입력 처리와 tick/substep/overrun 정책을 고정한다.
- [x] P04-C 키보드 입력·로컬 이동 예측·서버 보정·다른 actor 보간·카메라 추적·포탈 loading을 만든다. walk/jump/climb 상태는 임시 프레임 또는 색/방향 변화로 표시한다.
- [x] P04-V C#/TS 동일 collision replay corpus, 경사/층/발판 끝/점프다운·지연/손실·탭 복귀·포탈 왕복을 검증한다. 그래프 공간 footprint를 벗어나는 접근이 없음을 확인한다.

### P05 — 기본 전투·몹·드롭·성장

- [x] P05-S server authoritative 몬스터 AI·접촉/공격·근접/기본 원거리·피해/사망/respawn을 만든다. Valhalla 공식·상수·JSON 드롭과 없는 NX 수치를 구분하고 검증된 대표 몹부터 확대한다.
- [x] P05-K AttackId·대상 handle·피해 event·KillRewardId·드롭 owner/만료·Exp/메소 보상의 durable receipt를 정의한다. 레벨 증가와 보상은 성공 전 DB에 확정한다.
- [x] P05-C 단순 공격 범위·방향·피격/사망 상태·피해 숫자·몹 HP·drop·exp/level HUD를 표시한다. 원본 미술 품질은 요구하지 않는다.
- [x] P05-V 브라우저 사냥→보상→사망/복귀→재시작 복구, 두 플레이어 동시 처치·drop pickup·kill reward 재실행을 확인한다. 피해·아이템·보상 중복과 footprint 위반을 핵심 회귀로 둔다.

### P06 — 인벤토리·장비·소비·강화

- [x] P06-S 장비/소비/설치/기타/캐시 분류·item instance ID·stack/slot·장비 stat·포션·scroll·메소·drop/pickup을 구현한다. slot·음수 수량·overflow·장비 조건을 transaction/CAS로 보증한다.
- [x] P06-K InventoryFull/Delta와 FromRevision/ToRevision, OperationId/payload hash·unknown commit 조회를 구현하고 진행 중 operation 동안 충돌 자산 명령을 제한한다.
- [x] P06-C 읽을 수 있는 임시 icon·inventory grid·drag/drop·장비 창·tooltip·확정/대기/실패 표시를 만든다. 장비는 단순 도형의 부착 위치와 크기로 구분한다.
- [x] P06-V 동시 줍기·동일 포션 재전송·가득 찬 가방·강화 결과 응답 유실·과거 revision·재접속을 실제 DB 두 provider에서 확인한다. 서버와 브라우저 inventory가 수렴해야 한다.
- [x] P06-R 현재 요청의 부활 거절에서 자산·이동 대기를 해제하고 과거 요청·맵·session·퇴장 응답은 대기를 해제하지 못하게 한다. 최종 인벤토리와 실제 활 전투를 양 DB에서 회귀 검증한다.

### P07 — NPC·상점·창고·퀘스트

- [x] P07-S 원본 npc/plr/map API를 사용한 script별 입력·분기·효과를 조사하고 ConversationId/StepId 상태 머신으로 옮긴다. NPC shop/stylist/storage와 퀘스트 조건·kill count·보상 operation을 구현한다.
- [x] P07-K 대화 markup AST, 선택/입력 검증·취소·거리·map change 종료·보상 idempotency를 정의한다. 상점/창고/외형 비용은 단일 자산 transaction으로 처리한다.
- [x] P07-C 대화/선택/예·아니오/숫자·문자 입력, shop/storage, quest log·조건·완료 UI를 만든다. markup 아이콘·외형은 임시 형태로 표시한다.
- [x] P07-V 대표 퀘스트 시작→진행→보상→재로그인과 NPC 택시의 비용+warp를 검증한다. 이전 Step 재실행·대화 종료 뒤 클릭·중복 quest claim·부분 자산 변경을 막는다. script별 완료 카드를 갱신한다.

### P08 — 직업 성장·스킬·버프

- [x] P08-S1 원본 146개 효과 분류·자체 레벨표·선행 조건을 생성하고 원본 누락과 운영 효과 지원 여부를 분리한다.
- [x] P08-S2 기존 NPC의 자체 제작 70레벨 세 번째 전직을 10개 분기로 확장하고 순수 전이·자산 보존을 검증한다.
- [x] P08-K1 마스터리·부스터의 무기와 계보, 신규 재사용 대기 가속·기존 대기 보존과 메소 가드 비용을 순수 계산에서 검증한다.
- [x] P08-K2 몬스터 상태 효과의 만료·재시전·재생성 초기화, 실제 기본 공격의 마스터리·부스터·방어 감소를 계산 검사에서 검증한다.
- [x] P08-K3 SQLite Single/Graph의 실제 순간이동·쉐도우 파트너·탄환 비용·Query 재이동/재타격 차단과 최종 저장을 검증한다.
- [x] P08-R4 대표 20개 스킬·첫/두 번째 전직·AP/SP 재전송·재접속·서비스 재시작을 실제 SQLite/MySQL 브라우저에서 검증한다.
- [x] P08-K4 91개 지원 pack에서 실제 Single/Graph의 PowerCrash·빙결·공격 소환수 기절을 연결하고 MagicDefense·Threaten·MagicCrash의 계산을 검증한다.
- [x] P08-S3 파티 버프의 SQL 원자 지급과 멤버십 fence를 연결하고 실제 SQLite Single/Graph 두 세션의 Haste·시전자 비용·대상 비용/sequence 보존·Query 중복 차단·최종 저장을 검증한다.
- [x] P08-S4 메소 가드의 접촉 피해/메소 원자 확정·잔액 부족·원래 contact ID 재생, 차크라 HP 조건, 쉐도우 메소 비용/표창 보존을 실제 Single/Graph에서 검증한다. Dispel의 미지원 표시를 교정한다.
- [x] P08-R5 93개 지원 pack의 실제 양 DB 브라우저에서 19개 시전과 Dispel 미지원 거절·비용 불변·전직·원래 ID 복구·서비스 재시작을 회귀 검증한다.
- [x] P08-S5 별도 자연 회복 clock·receipt로 6개 passive의 실제 HP/MP 회복·중복 tick·오프라인 누적 차단·이동/사망 차단을 SQLite Single/Graph에서 검증한다.
- [x] P08-S6 5종 player ailment 생산·내구 상태·비치명 Poison·Seal/Weakness/Darkness/Curse와 자기/파티 Dispel의 원자 제거·긍정 buff 보존·Query 비용/효과 중복 차단을 구현하고 fixture 몬스터의 실제 Single/Graph 경로에서 검증한다. 운영 몬스터 배치와 브라우저 수용은 별도 범위다.
- [x] P08-R6 100개 지원 pack의 대표 20개 스킬·Dispel 정상 비용과 자원/버프·전직·원래 ID 재접속·전체 서비스 재시작을 실제 양 DB 브라우저에서 회귀 검증한다.
- [x] P08-R7 자연 회복과 질병 5종의 실제 UI·자기/파티 Dispel·자원 보존을 양 DB 브라우저에서 검증한다.
- [x] P08-R9-SQLite 실제 두 브라우저에서 Doom 형상/만료·파티 부활·유실 원래 Query·원격 문 왕복·instance 거절과 전체 서비스 crash 뒤 새 owner/과거 문 거절·원래 이동 Query 부작용0을 검증한다.
- [x] P08-R9-MySQL 동일 실제 브라우저 기능·전체 서비스 crash·원래 이동 Query 복구를 검증한다.
- [x] P08-S 직업/전직 단계·AP/SP·HP/MP·레벨 규칙의 코드 근거를 보존하고 누락된 레벨 수치를 자체 제작한다. 각 직업의 스킬·cooldown·자원/탄환·buff·summon·mist·dispel과 지속 시간을 개별 카드로 구현한다.
- [x] P08-K 근거리 B와 광역 A 경로를 분류하고 동일 actor/map 자원을 선언한다. 스킬 level/range·최대 대상·dead/generation·server RNG를 검증하며 UI 타이밍과 일치시킨다.
- [x] P08-C stat/skill 창·AP/SP 분배·hotkey·cooldown·buff/해제·소환 상태를 구현한다. 스킬은 범위/방향/시점이 드러나는 최소 도형으로 표시한다.
- [x] P08-V 직업별 대표 스킬·분배 재전송·자원 부족·buff 만료·재접속·맵 전체 스킬의 안전성을 확인한다. 모든 카드가 완료되기 전 직업 전체 완료로 보고하지 않는다.

149개(원본146개+Q03 순간이동3개)의 카드별 실제 효과·권위 영속 경로와 효과별 Single/Graph 검증을 완료했다. 대표20·자연 회복·질병/Dispel·Doom·부활·원격 문의 양 DB 실제 UI/서비스 재시작·crash 수용 근거는 [P08 검증 문서](../docs_working/verification/P08.md)에 보존한다. 원본 NX 레벨 수치와 몬스터별 질병/MP 배치는 원본 missing 및 Q03 fixture/자체 정책으로 구분한다. 모든 카드를 각각 별도 실제 UI에서 시전한 결과나 P17 정식 이미지 품질로 확대하지 않는다.

### P09 — 채팅·친구·파티

- [x] P09-S1 월드 단위 SQL 소셜 상태·친구·파티·초대·메시지 영수증·수신자 outbox를 구현하고 SQLite/MySQL에서 권한·중복·재시작 복구를 검증한다.
- [x] P09-K1 다섯 채팅 범위·파티 최대 6명·멤버십 revision과 HP 투영 분리·과거 owner의 ACK/상태 변경 거절을 양 DB에서 검증한다.
- [x] P09-S2 파티 경험치 분배와 영수증의 원자 지급·총량 보존·멤버십 변경 거절·캐릭터 삭제 소셜 정리를 양 DB에서 검증한다.
- [x] P09-K2 실제 Graph 두 세션에서 초대·권한·SQL 대기 중 동일 ID/충돌·outbox 재전송·과거 ACK·퇴장 중 저장을 검증한다.
- [x] P09-S3 실제 Graph 사냥에 파티 경험치를 연결하고 비기여 멤버 지급·총량 보존·동일 공격의 추가 지급 차단·최종 저장을 검증한다.
- [x] P09-S 지역/월드/귓속말/친구/파티 채팅, buddy relation·online/map 상태, 파티 생성/초대/수락/거절/추방/탈퇴·HP·경험치 분배를 구현한다. SQL revision·outbox와 World 소셜 owner를 연결한다.
- [x] P09-K MessageId·membership revision·권한·이벤트 중복·채널 변경/삭제/재접속의 full projection을 정의한다. 클라이언트 온라인 cache를 권위로 사용하지 않는다.
- [x] P09-C 채팅 창·대상·친구 목록·초대 알림·파티 창/HP·leader 표시를 만든다. 서로 다른 실제 브라우저에서 조작한다.
- [x] P09-V 두 플레이어 초대/추방/재접속·중복 초대·유실 이벤트 full 복구·World 재시작·파티 exp 분배를 검증한다. P11 전 cross-node는 준비 계약임을 기록한다.

### P10 — 교환·개인상점·길드

- [x] P10-S1 거래 escrow·개인상점 단일 재고·길드 권한·반환함·작업 영수증을 SQLite/MySQL에 구현하고 양자 자산·수수료 포함 총량·동시 구매·rollback을 검증한다.
- [x] P10-K1 원래 ID Query의 효과 0회·재시작 저장소·퇴장 반환 기록의 중복 차단·오래된 owner 거절·길드 점수 중복 차단·길드장 삭제 거절을 양 DB에서 검증한다.

- [x] P10-R 실제 Graph 두 세션의 교환·양자 InventoryFull·SQL 대기·잠금·확정 재전송·퇴장 반환·최종 저장을 검증한다.
- [x] P10-S 교환 offer/lock/confirm/cancel·escrow·personal shop listing/buy·guild 생성/해산/멤버/문장/직급/공지/점수를 구현한다. 캐릭터 삭제 시 연관 상태를 정리한다.
- [x] P10-K TradeId/revision·양자 자산 operation과 영수증을 같은 DB transaction으로 확정한다. 요청 중복·disconnect·commit 응답 유실은 기록된 상태로 복구한다.
- [x] P10-C 교환·상점·guild 멤버/역할/공지/문장 편집 UI를 만든다. 문장은 임시 색/모양 조합으로 크기와 구분을 맞춘다.
- [x] P10-V1 실제 SQLite/MySQL 두 브라우저의 교환·상점 부분 구매·길드 권한·장비 반환·원래 ID 재접속·전체 서비스 재시작을 검증한다.
- [x] P10-V2 실제 브라우저의 동시 두 구매자와 최종 양자 확정 응답 유실 중 종료를 보강한다.
- [x] P10-V 실제 두 브라우저 교환·상점 구매·동시 구매·확정 중 disconnect·guild role 권한·leader 삭제·재시작을 확인한다. 총 메소/아이템 보존을 실제 SQLite/MySQL로 검증한다.

### P11 — 분산 node·인계·복구

- [x] P11-S1 node incarnation·heartbeat·MapLease·Coordinator lease와 SQL route를 구현하고 양 DB의 CAS·과거 owner 거절을 검증한다.
- [x] P11-K1 TransferId 영수증·채널 예약·Prepared→TargetReady→OwnerTransferred→Activated·전환 후 취소 금지와 복구 owner fencing을 구현한다.
- [x] P11-K2 양 DB와 실제 World HTTP의 인증·nonce·초기 route·인계·target crash 뒤 새 owner/route·정원 재확보·내구 자산 보존을 검증한다.
- [x] P11-R Gateway의 노드별 transport와 admission route, GameNode의 맵 소유권·인계·새 baseline을 실제 두 프로세스로 연결한다.

- [x] P11-C1 명시적인 목적 채널·새 소유권 바인딩·확정 snapshot 뒤 조작 재개·인계 응답 유실 후 명시 재입장과 전체 서비스 재시작을 실제 양 DB 브라우저에서 검증한다.
- [x] P11-C2 같은 채널의 원격 포탈·구형 우회 거절·택시·다른 맵 부활·새 owner의 교환과 전체 재시작을 실제 양 DB 브라우저에서 검증한다.
- [x] P11-C3 인스턴스의 선택 채널 유지·새 baseline/맵 actor 격리와 만석 채널 거절 UI를 실제 양 DB 브라우저에서 검증한다.
- [x] P11-R2 인계 중 연결 종료의 취소/저장과 drain의 빈 맵 반환·활성 세션 보존을 실제 양 DB 프로세스에서 검증한다.
- [x] P11-R3 정상 NPC 택시·다른 맵 부활의 확정 자산/목적지를 안전한 노드 인계로 연결하고 원격 포탈·구형 포탈 우회 거절을 실제 양 DB에서 검증한다.
- [x] P11-R4 실제 target·Gateway 재시작 후 일회용 복구 권한·단일 세션 claim과 명시적인 원래 채널 선택 재입장을 양 DB WebSocket에서 검증한다.
- [x] P11-R5 한 노드의 전용 MySQL 프록시 단절·자연 lease 만료·다른 노드 인수·같은 선택 채널 재입장과 DB 연결 복구 후 과거 owner 저장 거절을 실제 프로세스에서 검증한다.
- [x] P11-R6 인계 SQL commit 응답을 보류하고 과거 heartbeat 실패 callback의 보류 카운터 증가를 실제 관찰한 뒤 응답을 해제하여 같은 WS의 확정 인계가 유지되는지 양 DB 프로세스에서 검사한다.
- [x] P11-R7 커밋 후 target attach가 끝나지 않은 인계의 lease 만료·새 정상 admission·과거 인계 종료 영수증과 다음 인계 성공을 실제 양 DB 프로세스에서 검증한다.
- [x] P11-R8 일반 맵→같은 맵의 원격 instance→일반 맵 이동에서 같은 채널·admission·카운터 보존·새 baseline·actor 격리와 과거 owner 거절 및 만석 입력의 자산 불변을 실제 양 DB WebSocket에서 검사한다.

- [x] P11-S GameNode 2개 이상과 Coordinator의 node heartbeat·SQL MapLease/CharacterLease·incarnation·epoch CAS·채널별 일반 맵/인스턴스 배치·drain 재배치를 구현한다. 선택 ChannelId의 admission과 기존 API/Gateway를 실제 내부 transport로 연결한다.
- [x] P11-K Prepared→TargetReady→OwnerTransferred→Activated와 TransferId receipt를 구현한다. 커밋 후 source rollback을 막고 recovery coordinator owner도 fencing한다. Redis는 선택 cache이며 SQL fallback을 유지한다.
- [x] P11-C 같은 WS에서 사용자가 대상 채널을 선택하는 채널 변경 UI·원격 포탈·로딩·새 baseline·실패/복구·재접속을 구현한다. 현재 채널 번호를 표시하고 old map/actor/예측을 비우며 자동 다른 채널 입장을 하지 않는다.
- [x] P11-V 실제 MySQL과 두 node에서 선택 채널 route·채널별 맵 격리/인원·일반→인스턴스 ChannelId 유지·만석 채널 변경·인계 경계 crash·응답 유실·Gateway 종료·DB 단절·old owner 저장·cross-node 소셜/교환을 검증한다. 이 단계에서야 분산 흐름을 수용한다.

### P12 — 이벤트·PQ·보스·리액터·배

- [x] P12-A 원본 세 event·입장 NPC·배 schedule의 계약과 자체 제작 데이터 경계를 확인한다. 세부 작업은 [P12 검증 문서](../docs_working/verification/P12.md)에서 추적한다.
- [x] P12-K1 PQ의 generation·stage revision·교체 가능한 timer·포탈/퇴장과 배 일정의 순수 계약을 구현하고 과거 입력·bonus 시간 연장·선택 채널 보존을 검사한다. SQL·운영 연결은 별도 항목이다.
- [x] P12-K2 reactor의 필요한 drop·접근 범위·instance/actor generation·state revision·terminal과 respawn 계약을 구현하고 과거 입력/추가 효과 거절을 순수 계산에서 검사한다. SQL·actor·브라우저 연결은 별도 항목이다.
- [x] P12-K3 원본 PQ 단계의 pass/멤버별 EXP·개인 질문·서버 RNG 조합을 계약으로 옮기고 정확한 발판 인원·중복 점유 차단을 순수 계산에서 검사한다. 실제 위치 집계와 NPC/자산 연결은 별도 항목이다.
- [x] P12-G1 참조 맵 84개의 임시 지형과 네 퍼즐의 물리 도달·권위 위치 집계를 독립 콘텐츠에서 검사한다. 운영 편입과 실제 입장·클라이언트 수용은 별도 항목이다.
- [x] P12-S2a 원본 PQ 진행 몹12종의 드롭과 임시 맵/actor를 독립 콘텐츠에 연결하고 hash·원본 근거·.NET 로드를 검사한다. 실제 전투·줍기·단계 수용은 별도 항목이다.
- [x] P12-Prize-Impl 루디브리엄 완료 NPC9103003의 원본251개 추첨·52분기와 완료 generation·개인보상1회·정리/지급/퇴장 TX·UI를 구현·검토하고 로컬 빌드한다. 콘텐츠 편입과 실제 수용은 [보상 기록](../docs_working/verification/P12-ludi-prize.md)에 남긴다.
- [ ] P12-S Kerning/Ludibrium/zakum event 파일의 실제 지원 범위를 분석하고 event instance·stage properties·timer·보상·퇴장 정책을 구현한다. 보스 HP·소환/사망 spawn·reactor state/drop·배 schedule/Balrog invasion을 구현한다.
- [ ] P12-K InstanceGeneration·timer token·checkpoint·stage revision·event reward operation을 정의한다. PQ crash의 퇴장/재입장과 boss reward 중복 방지를 명시한다.
- [ ] P12-C PQ 조건/입장·countdown·stage/portal 변화·보스 HP·리액터 상태·승선/대기/도착을 임시 형태와 최소 애니메이션으로 표시한다.
- [ ] P12-V 여러 브라우저 PQ 정상/timeout/leader leave·리액터 동시 상호작용·보스 보상·배 시간표·instance ID 재사용·node crash를 확인한다. 없는 맵/수치는 완료로 표시하지 않는다.

### P13 — 펫·캐시 콘텐츠

- [x] P13-S 펫 장착/이름/상태/이동/줍기·캐시 상품/패키지/계정 보관함·cash item 효과를 원본 근거로 구현한다. 잔액·구매·상품 지급을 하나의 operation으로 확정한다.
- [x] P13-K 펫 handle/generation·follow/pickup 권한·상품/가격 version·cash balance/inventory revision과 구매 receipt를 정의한다.
- [x] P13-C 펫을 크기와 형태가 맞는 임시 actor로 표시하고 캐시 목록/구매/잔액/보관함/장착 UI와 cash effect의 최소 표시를 만든다.
- [x] P13-V 구매 재전송·동시 구매·잔액 부족·패키지 부분 지급·펫 자동 줍기/중복 줍기·계정 다른 캐릭터 보관함 접근을 검증한다. 실제 결제 연동은 별도 범위다.
- [x] P13-K1 상품 SN/가격 version·두 잔액·계정/펫/가방 revision·원래 operation 영수증·펫 instance/generation·024 영속 계약과 공개69~71을 구현하고 프로토콜 생성/check/selftest를 검증한다.
- [x] P13-S1 구매/패키지/보관함/펫 장착·이름·먹이·상호작용·온라인 포만감/만료·물약형 생명수·AP/SP 초기화·안전부적·텔레포트돌·확성기·날씨·가방 확장의 생산 SQL 계약을 구현하고 SQLite/MySQL에서 실제 TX 경계를 검증한다.
- [x] P13-S2 Single/Graph 실제69~71 프레임에서 패키지 구매/원래ID Query/펫 가방 지급·장착/다른 사용자 AOI/서버 메소 자동 줍기/이름표1소비/날씨·확성기/펫 이동·해제/퇴장 자산 보존을 검증한다.
- [x] P13-V1 SQLite/MySQL에서 동일 구매 재전송·동시 잔액 CAS·잔액 부족·묶음 전체 rollback·계정 다른 캐릭터 보관함·펫 진행 보존·지난 owner·만료·잘못된 pet generation/장비 없는 pickup·원래 pickup 영수증·안전부적 중복 사망을 검증한다.
- [x] P13-C1 실제 브라우저 구매/잔액/보관함/펫 actor·이름·이동·자동 줍기/캐시 효과와 원래ID 복구를 검증한다.
- [x] P13-V2 SQLite/MySQL 실제 API/Gateway/Node/브라우저와 서비스 재시작 후 동일 계정·펫·상품·잔액·가방·원래 영수증 보존을 검증한다.

### P14 — 미니게임·커뮤니케이션·운영

- [ ] P14-S room_game의 게임 종류·승패/차례/초대·communication window, fame, GM 명령·월드 exp/drop 설정·제재 흐름을 분석하여 구현한다. 운영 명령도 권한과 변경 경계를 지킨다.
- [ ] P14-K room ID/generation·turn revision·중복 move·관전자/플레이어 권한·disconnect 종료·서버 설정 version을 정의한다.
- [ ] P14-C 미니게임 판/차례/상대·communication window·명성·공지와 허용된 운영 UI를 만든다. 말/카드/버튼은 단순 형태와 텍스트로 식별한다.
- [ ] P14-V 두 브라우저 정상 승패·과거 turn 요청·관전자 조작·중복 종료·disconnect·일반 계정 GM 접근 차단·월드 설정 전파를 확인한다.

### P15 — 태스크 그래프·네트워크·렌더 성능

- [ ] P15-S 운영 frame loop의 Single/Graph를 같은 입력/RNG/actor 분포로 비교하고 DAG overlap·ready wait·critical path·광역 A 병목·B worker 이용률·할당·GC·p99를 측정한다. 프로파일에서 확인한 병목만 개선한다.
- [ ] P15-K 실제 WS bot·Gateway queue·internal lane·snapshot chunk·느린 수신자·burst 입력의 상한과 회복을 검증한다. 성능 개선이 epoch/자산/복제 invariant를 바꾸지 않게 한다.
- [ ] P15-C 실제 브라우저에서 임시 자산으로 여러 actor·projectile·UI를 표시하고 입력 지연·보간·frame time·draw call·texture 메모리·탭 복귀를 측정한다. 단순 bot 측정과 구분한다.
- [ ] P15-V 잠정 500 WS session/2 node·분산 맵·단일 맵 100명 집중, 20Hz 기준 node p99/overrun과 Graph/Single 비율을 기록한다. 환경/동일 workload/반복 조건을 명시하고 목표 미달은 미완료로 남긴다.

목표 수치는 [server-architecture.md](server-architecture.md)의 잠정 실험 조건이며 사용자 CCU 요구가 추가되면 갱신한다. 임시 이미지로 측정한 결과를 정식 이미지 성능이라고 주장하지 않는다.

### P16 — 전체 기능·콘텐츠·분산 통합 수용

- [ ] P16-S P00 manifest의 handler/script/ID 카드와 실제 구현을 대조해 누락·임시 수치·명시적 제외를 정리한다. 서비스 drain/final save·Coordinator replica lease 복구·MySQL/Redis 장애와 SQLite 동작을 검증한다.
- [x] P16-S1 원본429개 파일·운영 pack SHA와100개 handler의 실제 코드 접점을 대조하고, 기존 월드/채널 메시지를 SQL 권위로 대체한 근거와 미연결6개를 기록한다. 정적 접점과 실행 수용은 구분한다.
- [x] P16-S7 실제 SQLite/MySQL의 두 Coordinator 복제본·자연 lease 인계·과거 fence 거절·같은 WebSocket의 채널 이동과 signed drain·최종 저장·host 정상 종료·입장 자원 반환을 검증한다.
- [x] P16-S2 원본 scripted portal의 거리·레벨·활성 보스·인원·원래 맵 복귀 조건을 현재 일반/event portal 흐름과 대조하고 부족한 분기를 구현·검증한다.
- [x] P16-S3 일반/VIP 순간이동 돌의 저장 맵 추가·삭제·정원과 사용·소비·분산 이동·재시작 복구를 구현·검증한다.
- [x] P16-S4 의자 착석·서기·서버 주기 HP 회복과 장비 보유·현재 위치·이동 해제·죽음/재접속 경계를 구현·검증한다.
- [ ] P16-S5 소환 가방의 원자 아이템 소비·서버 RNG 소환·현재 영수증 조회와 commit 이후 장애의 중복 소환 방지를 구현·검증한다.
- [ ] P16-S6 미이전 script 분기·구조화 drop/item·mob 카드와 운영 콘텐츠의 차이를 개별 구현·실제 수용 증거에 연결한다.
- [ ] P16-S6-A 원본 외형 NPC22개의 스타일 선택·무작위 선택·쿠폰 소비·원래 ID 영수증·현재 Full·재시작을 구현·검증한다.
- [ ] P16-S6-E 원본 교환 NPC20개의 item 배열·슬롯 소모·실패 분기·추첨·자산 TX를 구현하고 실제 수용 경계를 기록한다.
- [x] P16-S6-G-Impl 길드 NPC4개의 원본 생성 계약·전원 서명·같은 TX 비용·정리와 초대 UI를 구현·검토하고 로컬 빌드한다. 최종 콘텐츠와 실제 수용은 [길드 NPC 기록](../docs_working/verification/P16-npc-guild.md)의 별도 미완료 항목이다.
- [x] P16-S6-R-Impl 수리 계열13개 원본을 대조하고 무료 모자 상점1개·원본 short-circuit 무효과1개·API 누락11개의 대화/명시적 거절을 구현·검토하고 빌드한다. 실제 수리 API와 수용은 [수리 NPC 기록](../docs_working/verification/P16-npc-repair.md)의 미완료 항목이다.
- [x] P16-S6-Content-Impl typed NPC·훈련·시간제 이동·Q03 발록·원본 드롭·누락 아이템·루디45상자와 추첨 보상을 운영 콘텐츠에 통합하고 SHA·참조·순수 콘텐츠 로드를 검사한다. 실제 실행 수용과 원본 누락은 [최종 구현 기록](../docs_working/verification/P16-implementation-closeout.md)에 별도로 남긴다.
- [ ] P16-C 신규 계정부터 전직·퀘스트·경제·소셜·채널 이동·PQ·펫·미니게임까지 실제 브라우저 통합 시나리오를 실행한다. 모든 장면의 임시 bounds·anchor·레이어와 최소 상태 표시를 확인한다.
- [ ] P16-R 핵심 crash matrix·old epoch/revision·중복 자산·client baseline 복구·DB migration 체크섬을 확인하고 실행/복구/개발 DB 선택 문서를 완성한다.
- [x] P16-R1 SQLite/MySQL에서 최신028 migration 최초 적용·반복0건·실제 v1 업그레이드·계정/캐릭터 보존·원본 checksum 변조 거절을 검증한다.
- [x] P16-R2 후속029~031 migration의 최초·반복 적용·v1 업그레이드·자산 보존·checksum 거절을 양 DB에서 재검증한다.
- [ ] P16-R3 원본 NPC 친구 정원 확장을 연결하는 후속032 migration의 적용·기존 관계 보존·반복0건·업그레이드·checksum 거절을 양 DB에서 검증한다.
- [ ] P16-R3-Timed 후속033 시간제 NPC 이동 migration의 적용·재적용·기한·채널 바인딩·재시작 복구를 양 DB에서 검증한다. 사용자 지시에 따라 실행하지 않는다.
- [x] P16-R4-Impl 병렬 C# 빌드와 공식 TypeScript 생성의 쓰기 경로를 분리하고151개 파일 재생성 비교·로컬 빌드·임시 경로 정리를 확인한다. 실제 수용은 [프로토콜 기록](../docs_working/verification/P16-protocol-generation.md)에 미완료로 남긴다.
- [x] P16-V 구현된 기능, inferred 수치, provisional 이미지, missing 콘텐츠를 분리한 [수용 보고서](../docs_working/verification/P16-implementation-closeout.md)를 작성한다. 운영 manifest와 actor별 ID/크기/anchor 계약을 고정했다. 보고서 작성 완료이며 전체 실행 수용과 P17 완료를 뜻하지 않는다.

전체 기능 후보가 만들어진 상태다. 원본 데이터 누락이 남으면 동일 콘텐츠 완전 복원으로 보고하지 않는다. 정식 이미지 제작은 아직 미완료다.

### P17 — 마지막 이미지 제작·품질 개선

- [ ] P17-R 웹 스크린샷·영상의 버전/장면/시점별 근거를 집중 수집하고 정식 이미지 제작 목록을 캐릭터·장비·맵·몹/NPC·아이템·스킬/버프·펫·리액터·UI별로 확정한다. 임시→정식 교체 카드를 만든다.
- [ ] P17-C 원작 2D 횡스크롤 표현을 참고해 정식 sprite/atlas·animation frame·anchor·레이어·배경/parallax·효과·아이콘/UI 이미지를 제작하고 임시 리소스를 순차 교체한다. 기존 크기·부착점·충돌/피격 계약을 지킨다.
- [ ] P17-S 서버가 보내는 appearance/action/skill/effect ID와 정식 visual pack 매핑·hash/manifest 호환을 검증한다. visual만 바꾸었을 때 서버 상태·물리·hitbox·자산 처리 결과가 달라지지 않게 한다.
- [ ] P17-V 대표 장면 screenshot/영상 비교와 장비 조합·걷기/점프/공격·몬스터·보스·PQ·UI 가독성을 확인한다. 정식 자산의 실제 브라우저 성능과 전체 핵심 플레이 회귀를 재실행하고 자산별 temporary/final 상태를 갱신한다.

P17도 클라이언트 이미지 교체만으로 완료하지 않는다. 서버 appearance/event 계약과 실제 게임 플레이·자산 호환·시각/성능 회귀까지 함께 확인한다. 원본과 정확히 동일하다고 증명하지 못한 이미지/프레임은 inferred로 유지한다.

## 8. 중요한 설계 이유와 남은 범위

- GameNode당 FrameDriver 하나와 결합 맵 DAG를 선택한 이유는 기반 엔진의 전역 phase/option 제약을 지키면서 여러 맵의 독립 작업을 병렬화하기 위해서다.
- map instance 단위 owner를 선택한 이유는 기존 섹션 DAG의 3×3 접근을 프로세스 밖으로 확장하지 않고 명확한 분산 경계를 두기 위해서다.
- 광역 스킬을 A의 선언된 자원 작업으로 처리하는 이유는 원본 사거리를 유지하면서 공간 DAG 안전 조건을 지키기 위해서다. 실제 병목이면 증거와 함께 변경한다.
- SQLite/MySQL의 repository 계약을 공유하되 provider별 SQL과 실행 검증을 두는 이유는 DI 교체와 실제 잠금 의미가 별개이기 때문이다.
- image 품질을 마지막으로 미루는 이유는 기능·분산·물리·계약을 먼저 검증하고 안정된 ID/bounds 계약 위에서 리소스를 완성하기 위해서다.

한 맵의 프로세스 간 공간 분할, 실행 중인 맵 전체의 무중단 live migration, 멀티 리전, 외부 유료 결제, 모바일 전용 조작은 현재 별도 범위다. 기능 catalog에 존재하는 메이플 콘텐츠를 임의로 이 제외 목록에 넣지 않는다. CCU와 기준 클라이언트 사양은 미확정이며 현재 성능 수치는 잠정 실험 목표다.

## 9. 이번 문서 작업의 검증

초기 문서 검증 기록은 [design-verification.md](../docs_working/design-verification.md)에 작성한다. 구현 이후 빌드·서비스·브라우저·DB 결과는 단계별 `docs_working/verification/Pxx.md`에 기록한다. D01~D05 체크는 설계 산출물 작성·검증의 완료만 의미하며 P00~P17 구현 완료를 뜻하지 않는다.
