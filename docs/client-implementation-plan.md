# 정식 게임 클라이언트 구현 계획

- [x] [CL00](#cl00) 남은 결정을 확정하고 정식 게임 진입점과 기존 개발 도구 진입점을 분리한다. (2026-10-05 02:07 KST, [기록](../docs_working/verification/CL00.md))
- [x] [CL01](#cl01) 네트워크·세션 코어를 `entry.ts`에서 UI 독립 모듈로 추출한다. (2026-10-05 02:36 KST, [기록](../docs_working/verification/CL01.md))
- [x] [CL02](#cl02) 기능별 상태 저장소와 공통 대기 작업 처리를 추출하고 기존 도구를 그 위의 얇은 화면으로 바꾼다. (2026-10-05 02:36 KST, [기록](../docs_working/verification/CL02.md), 대표 브라우저 시나리오는 CL30)
- [x] [CL03](#cl03) 표현용 서버·프로토콜 보강(방향·AOI 공격/피해 이벤트·치명타·드롭 이벤트·actor 효과·채팅 바인딩·엎드리기)을 서버·생성 TS·클라이언트와 함께 구현한다. (2026-10-05 02:53 KST, [기록](../docs_working/verification/CL03.md), 브라우저 확인은 CL30)
- [x] [CL04](#cl04) 자산 manifest·visual index·atlas(1x/2x) 빌드 도구와 자산 검사기를 만든다. (2026-10-05 02:30 KST, [기록](../docs_working/verification/CL04.md))
- [x] [CL05](#cl05) Poe API 경유 Gemini 이미지 생성 파이프라인(`tools/artgen`)과 후처리를 만들고 스타일 기준 이미지를 사용자 승인으로 확정한다. (2026-10-05 08:34 KST, [기록](../docs_working/verification/CL05.md), 사용 $3.148/$3.50)
- [x] [CL06](#cl06) three.js 렌더 엔진(해상도·배율·카메라·sprite batch·cutout 변형·애니메이션·렌더 루프)을 만든다. (2026-10-05 11:58 KST, [기록](../docs_working/verification/CL06.md))
- [x] [CL07](#cl07) 발판·사다리·포탈·spawn을 편집하는 맵 디자인 도구를 만들고 수직 단면 맵의 서버 지형을 개정한다. (2026-10-05 13:03 KST, [기록](../docs_working/verification/CL07.md))
- [x] [CL08](#cl08) 떠 있는 섬 지형 렌더러·배경 parallax·오브젝트·포탈·사다리·미니맵을 만든다. (2026-10-05 13:03 KST, [기록](../docs_working/verification/CL08.md), 임시 그림)
- [x] [CL09](#cl09) cutout 리그 기반 아바타(부위 그림 생성·뼈대 애니메이션·장비·표정·무기 자세)를 만든다. (2026-10-05 13:54 KST, [기록](../docs_working/verification/CL09.md), Poe 기술 검증 세트 외 임시 그림, 사용 $1.378·누적 $5.016/$15)
- [x] [CL10](#cl10) 몬스터·NPC·소환수·mist·펫·리액터·드롭 actor 표현과 보간을 만든다. (2026-10-05 13:20 KST, [기록](../docs_working/verification/CL10.md), 임시 그림)
- [x] [CL11](#cl11) 키 조작·키 설정·공격 대상 선택·줍기·포탈·사다리·NPC 클릭 조작을 만든다. (2026-10-05 17:03 KST, [기록](../docs_working/verification/CL11.md))
- [x] [CL12](#cl12) 전투 연출(공격 모션 동기화·피해 숫자·피격·몹 HP 바·사망/부활·레벨업·획득 메시지)을 만든다. (2026-10-05 17:32 KST, [기록](../docs_working/verification/CL12.md))
- [x] [CL13](#cl13) 현대풍 UI 프레임워크(게임 루트 배율·창 관리자·스킨·폰트·툴팁·드래그·메뉴·모달·메시지 사전)를 만든다. (2026-10-05 17:48 KST, [기록](../docs_working/verification/CL13.md))
- [x] [CL14](#cl14) 타이틀·로그인·월드·채널·캐릭터 선택/생성·로딩 장면을 만든다. (2026-10-05 18:29 KST, [기록](../docs_working/verification/CL14.md))
- [x] [CL15](#cl15) 현대풍 HUD(상태 패널·EXP 바·퀵슬롯·메뉴 버튼·채팅·미니맵·버프·퀘스트 도우미·알림)를 만든다. (2026-10-05 18:55 KST, [기록](../docs_working/verification/CL15.md))
- [x] [CL16](#cl16) 정식 품질 수직 단면(사냥터 맵1·캐릭터·몹3·NPC2·HUD)을 완성하고 화풍을 사용자 승인으로 확정한다. (2026-10-06 00:39 KST, [기록](../docs_working/verification/CL16.md))
- [x] [CL17](#cl17) 인벤토리·장비·능력치·스킬·퀘스트·키 설정·캐릭터 정보 창을 만든다. (2026-10-05 22:19 KST, [기록](../docs_working/verification/CL17.md))
- [x] [CL18](#cl18) NPC 대화·상점·창고·외형·택시·퀘스트 대화 창을 만든다. (2026-10-05 22:50 KST, [기록](../docs_working/verification/CL18.md))
- [x] [CL19](#cl19) 친구·파티·길드·귓속말·말풍선·플레이어 메뉴를 만든다. (2026-10-05 23:05 KST, [기록](../docs_working/verification/CL19.md))
- [x] [CL20](#cl20) 교환·개인상점·미니게임·메신저·명성 창을 만든다. (2026-10-05 23:56 KST, [기록](../docs_working/verification/CL20.md))
- [x] [CL21](#cl21) PQ·보스·리액터·배·미스틱 도어·의자·순간이동 돌 표현을 만든다. (2026-10-06 01:53 KST, [기록](../docs_working/verification/CL21.md), PQ·리액터·승선 실서버 확인은 CL23 뒤 추가, 배 출항·도착 미확인)
- [x] [CL22](#cl22) 캐시샵 장면과 펫 관리 UI를 만든다. (2026-10-06 02:15 KST, [기록](../docs_working/verification/CL22.md))
- [x] [CL23](#cl23) 채널 변경·서버 인계·재접속·오류 복구 UX를 만든다. (2026-10-06 03:25 KST, [기록](../docs_working/verification/CL23.md))
- [x] [CL24](#cl24) BGM·효과음 재생과 음량 설정을 만든다. (2026-10-06 03:34 KST, [기록](../docs_working/verification/CL24.md), BGM 2곡 유지)
- [x] [CL25](#cl25) 시스템 메뉴·옵션·GM 도구 UI를 만든다. (2026-10-06 03:46 KST, [기록](../docs_working/verification/CL25.md))
- [x] [CL26](#cl26) 전 지역 맵 지형을 다시 설계하고 모든 맵·몹·NPC·장비·아이콘·스킬에 그림(예산 안의 Poe 정식 그림, 나머지는 three.js 절차적 임시 그림)을 배정한다. (2026-10-06 12:18 KST, [기록](../docs_working/verification/CL26.md), 대부분 임시 그림, Poe CL26 $7.869·누적 $15.349/$20, 지역 E2E는 CL30)
- [x] [CL27](#cl27) 정식 자산 기준 성능 예산을 측정하고 병목을 개선한다. (2026-10-06 12:54 KST, [기록](../docs_working/verification/CL27.md), 개발 장면 기준, 입력→위치 이동은 이동 tick 최대 50ms로 부분 충족, 실서버 실측은 CL30)
- [x] [CL28](#cl28) 검증 hook과 E2E 시나리오를 작성하고 기본 진입점을 전환한다(실행은 CL30). (2026-10-06 13:08 KST, [기록](../docs_working/verification/CL28.md), `/` 정식·`/dev/` 기존 도구, 시나리오 미실행)
- [x] [CL29](#cl29) 원작 조작감에 맞춘 공유 물리(상수·지상 가감속·공중 조작 제한) 개정을 서버·클라이언트와 함께 수행한다. CL03 직후, CL07 맵 설계 전에 수행한다. (2026-10-06 10:52 KST, [기록](../docs_working/verification/CL29.md), `fixed-6` 사용자 확정, P04 E2E는 CL30)
- [ ] [CL30](#cl30) 최종 E2E 통합 수용(실제 서비스·브라우저·SQLite/MySQL·재시작/장애·시각 회귀·실측 성능)을 마지막에 일괄 실행한다. (미완료, [진행 기록](../docs_working/verification/CL30.md): 정식 여정 SQLite·MySQL PASS, 기존 도구 회귀 일부·수용 표 대부분·분산 일부·시각 회귀 비교 안정화(기준은 2026-10-06 고정)·실측 성능이 남음)
- [x] [CL31](#cl31) three.js 절차적 임시 그림 도구(`tools/procart`)와 대상별 레시피를 만들고 수직 단면의 예산 밖 그림을 생성한다. CL04와 CL05 템플릿 이후, CL08 전에 수행한다. (2026-10-05 12:22 KST, [기록](../docs_working/verification/CL31.md), 임시 그림)
- [x] [CL32](#cl32) 화면에 보이는 맵·이벤트 이름에서 원작 지명을 없애고 자체 한국어 이름으로 바꾼다. (2026-10-07 01:21 KST, [기록](../docs_working/verification/CL32.md), 표시 필드 원작 이름 0건, NPC 대사 본문은 원본 영문에 자체 지명이 섞인 상태, pq·npc-dialog·shop 시각 기준은 사용자 확인 뒤 갱신)
- [x] [CL33](#cl33) 상점 되팔기 가격 정책을 정하고 서버·콘텐츠·상점 UI의 판매 가능 표시를 맞춘다. (2026-10-07 01:21 KST, [기록](../docs_working/verification/CL33.md), A안 아이템별 판매가·자체 산식, 양 DB 판매 성공)
- [x] [CL34](#cl34) 기본 자연 HP·MP 회복을 넣고 저레벨 접촉 피해 근거를 확인해 초반 사냥 균형을 맞춘다. (2026-10-07 01:22 KST, [기록](../docs_working/verification/CL34.md), 쉬는 중 10초·최대치 1/40·receipt·revision 불변, 접촉 피해는 근거 없음으로 유지, 사망 9~11회로 비슷, 기존 도구 능력 회귀는 CL30의 기존 경쟁으로 FAIL)
- [x] [CL35](#cl35) 경제 작업의 월드 단위 revision 충돌을 줄인다(교환·상점 동시 조작). (2026-10-07 01:23 KST, [기록](../docs_working/verification/CL35.md), A안 대상별 변경 시점 비교, 양 DB 경제 검사·회귀 PASS, 여정 교환 재시도 0)
- [x] [CL36](#cl36) 능력 요청의 revision 경쟁(직전 작업 갱신 전 다음 요청)을 고쳐 기존 도구 능력 회귀를 양 DB에서 끝까지 통과시킨다. (2026-10-07 12:37 KST, [기록](../docs_working/verification/CL36.md), 원인은 값 변화 없는 의자 입장 초기화의 StatsRevision 증가, 서버 revision 불변으로 수정, 입장 직후 `AssetBusy`는 회귀 기다림 조건으로 처리, 양 DB 3회 연속 PASS)
- [x] [CL37](#cl37) 기존 도구 경제 회귀의 "교환 확정 응답 유실 뒤 재접속" 간헐 시간 초과 원인을 찾아 고친다. (2026-10-07 13:14 KST, [기록](../docs_working/verification/CL37.md), 원인은 로그아웃 뒤 남은 월드 선택과 월드 목록 응답의 경쟁, 로그아웃 때 선택 초기화, 입장 직후 `economy_asset_busy`는 의자 초기화 기다림으로 처리, 양 DB 5회 연속 PASS)
- [x] [CL38](#cl38) NPC 대사 본문(원본 영문 1,883개)을 자체 한국어 대사로 바꾼다. (2026-10-07 12:37 KST, [기록](../docs_working/verification/CL38.md), B안 전체, 고유 문장 615개·표시 필드 930곳과 서버 고정 문구, 토큰·선택지 보존 검사, NPC 회귀·정식 여정 양 DB PASS, npc-dialog 시각 기준은 찍는 시점 불안정으로 미갱신)
- [x] [CL39](#cl39) 화면에 나오지 않는 내부 식별자의 원작 이름(enum·노선 id·receipt 키·DB 열·GM 별칭) 정리 여부를 정하고 수행한다. (2026-10-07 15:15 KST, [기록](../docs_working/verification/CL39.md), B안 enum·노선 id·receipt/effect 키·SyrupPoints, migration 034, GM 별칭·원본 근거·클래스 이름은 유지, 관련 회귀 양 DB PASS, event-reactor MySQL의 재시작 재입장 간헐 실패는 CL39 전부터 있음)

이 문서는 계획이다. 사용자 결정(D7, 2026-10-05)에 따라 **E2E는 마지막 [CL30](#cl30)에서 일괄 실행**한다. 그래서 CL00~CL29의 체크는 해당 태스크의 구현과 **사전 검증**([10.1절](#v-pre))을 실제로 마친 때 갱신하고 완료 일시(KST, 시스템 명령으로 확인)를 덧붙인다. 각 태스크의 E2E 항목은 실행하지 않고 [CL30 수용 목록](#cl30)으로 넘기며, `docs_working/verification/CLxx.md`에 "E2E는 CL30에서 수행"이라고 적는다. 따라서 CL00~CL29의 체크는 실제 서비스·브라우저 수용 완료를 뜻하지 않는다. 사전 검증을 마치지 못한 태스크는 체크하지 않는다.

## 1. 목적과 범위

현재 `client/`는 서버 계약을 검증하기 위한 테스트 도구다. 콘텐츠 검사기 페이지 안에 계정 패널·기능별 패널이 붙어 있고, 공격 대상은 `<select>`로 고르며, revision·slot·generation 같은 내부 식별자를 그대로 보여준다. 이 계획은 일반 사용자가 플레이하는 **정식 게임 클라이언트**를 같은 서버 위에 새로 만드는 방법을 정의한다. 만드는 것은 검증 도구가 아니라 게임이다.

목표는 **현대 메이플스토리와 비슷한 외형과 동작**이다(2026-10-05 사용자 확정).

- 와이드 해상도의 손그림풍 2D 횡스크롤 화면이다. 풀 덮인 떠 있는 섬, 여러 층의 발판과 사다리, 겹쳐진 산·숲 배경 parallax, 앞쪽 덤불·꽃 장식이 있다.
- 몸·머리·얼굴·헤어·장비가 분리된 캐릭터가 걷고 뛰고 공격하며, 무기 종류에 따라 공격 자세가 바뀐다.
- 몬스터는 귀엽고 둥근 손그림 캐릭터이며 이름표·HP 바·피격·사망 연출을 가진다.
- 피해 숫자는 외곽선 있는 그라데이션 숫자로 쌓여 떠오르고, 드롭은 튀어 올랐다가 떠다닌다.
- 하단 상태 패널·전체 폭 EXP 바·퀵슬롯·메뉴 버튼, 왼쪽 위 미니맵, 드래그 가능한 창을 갖는다.
- 로그인 → 월드 → 채널 → 캐릭터 → 로딩 → 필드의 장면 흐름을 갖는다.

다음은 범위 밖이다.

- **원작 자산(이미지·사운드·폰트·로고)의 추출·복제·사용과 원작 캐릭터 디자인의 모사.** 원본 NX/WZ 데이터도 없다. 그림은 Poe API를 경유한 Gemini 이미지 모델로 새로 만들되 원작 이름·로고를 프롬프트에 쓰지 않고, 몬스터·NPC는 콘텐츠 ID의 역할만 이어받은 독자 디자인으로 만든다.
- 원작 화면과의 픽셀 동일성. 원작 수치를 확인하지 못한 UI 크기·타이밍은 `inferred` 또는 자체 결정으로 표시한다.
- 모바일 터치 조작. [contracts.md](contracts.md)의 기존 결정대로 데스크톱 키보드·마우스만 다룬다.
- 서버 권위 계약의 완화. 클라이언트는 예측·연출만 하고 HP·자산·보상·판정은 서버 확정 결과를 따른다.

[AGENTS.md](../AGENTS.md)와 [설계 문서](design-and-implementation-plan.md)의 규칙을 유지한다. three.js/TypeScript, 생성된 MemoryPack protocol, 명시적 채널 선택, `0 → A → B → C → D` 서버 페이즈, 시각 bounds와 충돌/피격 계약의 분리를 바꾸지 않는다. 정식 이미지는 **P17까지 미루지 않고** 이 계획의 [CL05](#cl05)(스타일 기준) → [CL16](#cl16)(수직 단면) 순서로 만든다(Q04). Poe 사용액은 누적 $20(2026-10-06 증액)으로 제한하고 예산 밖 그림은 [CL31](#cl31)의 three.js 절차적 임시 그림으로 만들어 [CL26](#cl26)(전 지역 적용)에서 배정한다(Q04-5). P17은 남은 임시 자산 교체와 전체 시각·성능 회귀를 맡는다.

## 2. 현재 클라이언트 진단

조사 범위는 `client/src` 전체(생성물 제외 약 5.7천 줄), `src/Shared/SirupSaga.Protocol`, `src/Server/SirupSaga.Api/Program.cs`, `content/`다.

### 2.1 재사용할 것

| 대상 | 위치 | 판단 |
|---|---|---|
| 생성 protocol·header codec·hostile body 사전 검사 | `src/generated/protocol/*`, `src/protocolSafety.ts` | 그대로 사용한다 |
| API 타입 생성 | `src/generated/api.ts`, `scripts/generate-api.mjs` | 그대로 사용한다 |
| 맵 snapshot·actor delta projection | `features/world/projection.ts` | UI 독립이다. 그대로 사용한다 |
| 전투·성장·드롭 projection | `features/world/combatProjection.ts` | UI 독립이다 |
| 인벤토리·NPC·능력·소셜 Full projection | `features/{inventory,npc,ability}/projection.ts`, `features/social/fullProjection.ts` | UI 독립이다 |
| 공유 물리·예측 | `features/world/physics.ts`, `prediction.ts` | C# `PhysicsEngine.cs`와 같은 `sirupsaga-fixed-3` 정수 계산이다. 그대로 사용한다 |
| NPC markup 안전 렌더링 | `features/npc/markup.ts` | 규칙을 재사용하고 표현만 바꾼다 |

`client/scripts/verify-*-projection.mjs`와 `verify-prediction.mjs`는 위 파일을 **경로로 직접 transpile**한다. 이 파일들은 옮기지 않고 새 클라이언트가 import한다.

### 2.2 다시 만들 것

- `features/auth/entry.ts`(70KB)의 `installEntry` 클로저 하나에 REST·socket·`if/else` 패킷 분기·30여 개의 가변 변수·모든 controller 생성·기능 간 busy 행렬이 섞여 있다.
- 대부분의 controller가 생성자에서 `innerHTML`로 패널을 만든다. 상태 처리(대기 OperationId·재조회·재시도)와 DOM이 한 클래스에 있다.
- 렌더링은 `PlaneGeometry` 단색 사각형을 actor마다 하나씩 만들고, 이름·피해 숫자·드롭을 매 변경마다 DOM span으로 전부 다시 만든다. 렌더 루프는 이동 rAF에 묶여 있고, 20Hz 예측 상태를 보간 없이 그린다.
- 조작은 방향키·점프·숫자 핫키뿐이다. 공격·줍기·NPC 대화·포탈은 버튼과 `<select>`다.
- 기능별 `setInterval`이 정지되지 않고, 콘텐츠 rule pack을 기능마다 따로 내려받는다.

### 2.3 서버가 보내지 않아 표현할 수 없는 것

| 원작 동작 | 현재 계약 | 결과 |
|---|---|---|
| 다른 플레이어의 바라보는 방향 | `ActorView`/`ActorDelta`에 facing이 없다 | 정지한 원격 캐릭터의 방향을 알 수 없다 |
| 다른 플레이어의 공격 모션·피해 숫자 | `AttackResult`는 공격자 세션에만 전달한다(`FrameCombat.cs:543`) | 다른 사람이 사냥하는 모습이 보이지 않는다 |
| 대상 없는 헛스윙 | `AttackUse.TargetSlot`이 1 이상이어야 한다 | 몬스터가 없으면 공격 키가 아무 동작도 보내지 못한다 |
| 치명타 색 숫자·MISS | 치명타는 서버에서 1.5배만 하고 표시 플래그가 없다 | 피해 숫자 색을 나눌 수 없다 |
| 드롭이 몬스터 위치에서 튀어 오름 | 드롭은 `CombatFull.Drops` snapshot으로만 온다 | 생성 위치·줍는 사람을 알 수 없어 연출이 없다 |
| 레벨업·전직·표정 이펙트 | AOI 효과 이벤트가 없다 | 다른 사람의 레벨업이 보이지 않는다 |
| 지역 채팅 말풍선 | `SocialChat`은 `SenderCharacterId`·이름만 있고 actor slot이 없다 | 이름 일치로만 말풍선 위치를 찾을 수 있다 |
| 엎드리기 | 물리 action 집합에 prone이 없다 | 아래 방향키 자세가 없다 |

이 항목은 [CL03](#cl03)에서 서버·프로토콜·클라이언트를 함께 보강한다.

### 2.4 콘텐츠의 시각 정보와 지형

- 맵 235개는 모두 자체 제작 `provisional` 지형이다. **223개는 발판이 1개뿐인 평지**이고, 배경·타일·오브젝트·parallax·카메라 한계·BGM 정보가 없다. 그림을 입히는 것만으로는 여러 층의 섬과 사다리가 있는 현대풍 맵이 나오지 않는다. 지형 자체를 다시 설계해야 한다([CL07](#cl07)).
- actor 842개(캐릭터1·NPC285·몹546·리액터8·소환/mist2)는 `visualBounds`·`collisionBounds`·`hitbox`·`anchor`·`attachmentPoints`·`layer`·`animationActions` 계약만 있고, 이미지·프레임·타이밍은 없다.
- 아이템 2641개·몹 대부분·NPC 대부분의 이름이 임시 문자열이며 아이콘·설명이 없다.
- 이름과 규칙은 `/api/content/preview`와 `/api/content/rules/{combat,items,abilities,npcs}`로 받을 수 있다.

## 3. 결정 사항

### 3.1 확정한 결정(2026-10-05 사용자)

| ID | 결정 | 계획에 미친 영향 |
|---|---|---|
| Q04-1 | 화풍은 현대 메이플스토리풍이다 | 기준 해상도 1366×768 와이드, 손그림풍 자산, 현대 HUD 배치(4절) |
| Q04-2 | 그림은 Google Gemini 이미지 API(나노바나나)로 만든다. API 키는 환경 변수 `GEMINI_API_KEY`를 사용한다(호출 경로는 Q04-4로 변경) | `tools/artgen` 파이프라인과 후처리(6.4절, CL05) |
| Q04-3 | 정식 그림을 P17까지 미루지 않고 수직 단면부터 먼저 만든다 | CL05 스타일 기준 → CL16 수직 단면 승인 → CL26 양산(Q04-5로 CL26은 전 지역 적용으로 변경). 설계 문서 2절·P17 범위 갱신 |
| Q04-4 | Q04-2의 호출 경로를 Poe API로 바꾼다. 키는 환경 변수 `POE_API_KEY`를 사용하고, 모델은 Poe 목록에서 Gemini 이미지 계열을 고른다 | 같은 날 `GEMINI_API_KEY`의 Google 프로젝트가 생성 요청을 403 `PERMISSION_DENIED`로 거부했다. 모델 계열은 그대로이므로 6.4절의 생성 단위·후처리·승인 절차는 유지하고 API 계층과 비용 관리만 바꾼다(6.4.1·6.4.2·6.4.7) |
| Q04-5 | Poe 그림 생성 비용은 **누적 최대 $20**로 한다(2026-10-06 사용자 결정으로 $15에서 증액). 그 밖의 그림은 three.js로 만든 절차적 임시 그림을 쓴다 | 2026-10-05 시험 사용액 $0.49를 포함한 프로젝트 누적 총액이다. 예산은 스타일 기준(CL05)·아바타 기술 검증(CL09)·수직 단면 핵심(CL16)에만 배정하고(6.4.7), 나머지는 `tools/procart`(6.7, CL31)로 만든다. CL26은 Poe 양산이 아니라 전 지역 적용으로 바뀐다. 상한 변경은 사용자 결정으로만 한다. 증액분 $5는 CL26 구간에 배정하고 앞 구간 미사용액도 CL26으로 넘어간다 |

### 3.2 권장안으로 확정한 결정(2026-10-05 사용자)

사용자가 권장안 채택과 "E2E는 마지막, 꼭 사전에 해야 하는 것은 수행"을 지시했다. CL00은 이 결정을 코드와 설정에 반영한다.

| ID | 결정 | 이유 |
|---|---|---|
| D1 | 입장 화면 순서를 원작처럼 `월드 → 채널 → 캐릭터`로 바꾼다 | ticket은 마지막 단계에서 `WorldId/CharacterId/ChannelId`로 한 번에 발급하므로 서버 계약은 그대로다. 채널 선택 필수·자동 우회 금지도 유지한다. 설계 문서의 순서 기술을 갱신했다 |
| D4 | 기존 테스트 클라이언트는 개발 기간 `/`에 두고, CL28에서 `/dev/` 개발·검증 도구로 옮긴다 | 93개 검증 스크립트와 window hook을 보존한다 |
| D5 | DOM UI에 Preact + `@preact/signals`를 도입한다 | 30개 이상의 창을 손으로 diff하면 오류가 많다. 작고 게임 렌더러와 독립이다 |
| D6 | CL03의 표현용 프로토콜 추가와 CL07의 지형 개정을 허용한다 | 2.3·2.4절 항목은 클라이언트만으로 해결할 수 없다 |
| D7 | E2E는 마지막 CL30에서 일괄 실행한다. 각 태스크는 10.1절의 사전 검증을 반드시 수행한다 | 개발 중 반복 실행 비용을 줄이고, 사전에 꼭 필요한 확인(빌드·프로세스 내부 검사·그림 생성·개발 장면·승인용 로컬 실행)은 놓치지 않는다 |
| D8 | (Q04-5의 총액 상한이 먼저 적용된다) 그림 생성 상한 초기값은 실행당 요청 60회·하루 400회이며, 수직 단면은 Flash 모델 위주로 진행한다. Pro 모델은 스타일 기준·키아트에만 쓴다 | 6.4.7절의 비용 추정이 불확실하다. 상한 변경은 사용자 확인 후 `artgen.config.json`에서 한다 |
| D9 | 물리 개정(CL29)을 수행한다. 순서는 CL03 직후, CL07 맵 설계 전이다(2026-10-05 사용자가 권장안 채택) | 목표가 원작과 비슷한 동작이다. 점프 높이가 바뀌면 맵 발판 배치도 바뀌어야 하므로, 맵을 설계한 뒤에 바꾸면 다시 설계해야 한다 |
| D10 | 이 클라이언트 계획을 먼저 진행한다. 설계 문서의 미완료 서버 단계(P12·P14·P15·P16 잔여 항목)는 이 계획 이후로 미루고, 클라이언트 태스크가 필요로 하는 서버 변경(CL03·CL07·CL29)만 함께 수행한다(2026-10-05 사용자) | 잔여 서버 항목은 설계 문서에서 미완료로 유지한다 |

### 3.3 남은 확인

| ID | 확인할 것 | 시점 | 기본 동작 |
|---|---|---|---|
| R1 | 스타일 기준 이미지 승인 | CL05 | 승인 전에는 수직 단면 그림을 만들지 않는다 |
| R2 | 수직 단면 화풍 승인 | CL16 | 승인 전에는 전 지역 적용(CL26)을 시작하지 않는다 |
| R3 | 물리 개정 결과 조작감 확인 | CL29 | 개발 장면에서 이동·점프를 직접 조작해 보고 사용자가 확인한다. 수치 조정 요청은 CL29 안에서 반영한다 |

## 4. 목표 화면과 동작 사양

### 4.1 화면 구성

![정식 클라이언트 인게임 화면 배치 목업](diagrams/11-client-hud-layout.png)

위 그림은 현대풍 배치를 보여주는 자체 목업이다. 원작 화면 캡처가 아니며 그림체가 아니라 **배치**만 나타낸다. 수치는 이 계획의 결정값이다.

| 영역 | 위치·크기(1366×768 기준) | 내용 |
|---|---|---|
| 필드 | 전체 화면 | 배경 parallax·섬 지형·오브젝트·actor·이펙트 |
| EXP 바 | 맨 아래 전체 폭, 높이 8 | 노란 게이지, 마우스를 올리면 수치·퍼센트 |
| 상태 패널 | 하단 중앙, 약 300×52 | 레벨, 직업·이름, HP/MP 게이지와 수치 |
| 채팅 | 하단 왼쪽, 폭 380, 로그 높이 80~300 조절 | 탭(전체/파티/친구/길드), 입력창·대상 선택 |
| 메뉴 버튼 | 하단 오른쪽 위 줄 | 캐시샵·이벤트·캐릭터·커뮤니티·설정·메뉴 |
| 퀵슬롯 | 하단 오른쪽, 2행×8열(접어서 1행) | 키 이름·아이콘·쿨타임·수량 |
| 미니맵 | 왼쪽 위, 최대 260×190, 접기 가능 | 지역·맵 이름 2줄, 지형 축소도, 자신(노랑)·파티(주황)·타인(빨강)·NPC(초록)·포탈(파랑) |
| 알림 아이콘 열 | 미니맵 아래 왼쪽 세로 | 퀘스트 알림·이벤트·초대 알림 |
| 버프 아이콘 | 오른쪽 위, 32×32 가로 나열 | 남은 시간 원형 표시, 우클릭 해제 |
| 퀘스트 도우미 | 오른쪽 가운데, 접기 가능 | 진행 퀘스트의 처치 수·아이템 수 |
| 공지·보스 HP·PQ 시계 | 위쪽 중앙 | 확성기 띠, 보스 아이콘+HP 바, 남은 시간 |
| 획득 메시지 | 상태 패널 위 오른쪽, 아래에서 위로 쌓임 | `경험치를 얻었습니다 (+12)`, `아이템을 얻었습니다 (빨간 포션 1개)`, `메소를 얻었습니다 (+50)` |
| 창 | 화면 어디든 드래그 | 장비·아이템·능력치·스킬·퀘스트·친구·파티·길드·NPC 대화·상점 등 |

해상도 옵션은 1280×720·1366×768(기본)·1600×900·1920×1080이다. 해상도가 크면 맵을 더 넓게 보여주고 UI 크기는 바꾸지 않는다. 창 크기와 비율이 맞지 않으면 화면을 비율 유지로 키우고 남는 부분을 검은 띠로 채운다.

### 4.2 장면 흐름

![정식 클라이언트 장면 흐름](diagrams/10-client-screen-flow.png)

그림은 D1 권장 순서(월드 → 채널 → 캐릭터)를 기준으로 한다. D1을 채택하지 않으면 채널 선택을 캐릭터 선택 뒤로 옮기며 나머지 흐름은 같다.

- 타이틀은 자산 버전과 protocol/content hash를 확인한다. 불일치하면 새로고침을 안내한다.
- 채널 목록은 번호·인원 막대·혼잡도·상태를 보여주고, 선택 전에는 다음 단계로 진행하지 않는다. 만석·점검·예약 만료는 채널 선택으로 되돌린다.
- 캐릭터 선택은 슬롯마다 합성 아바타를 그리며 서 있는 애니메이션을 재생한다.
- 로딩은 WS 인증·`MapEnter`·snapshot chunk 설치와 해당 맵의 atlas 선로딩을 함께 기다린다. 모두 끝나기 전에는 조작할 수 있는 반쪽 맵을 보여주지 않는다.

### 4.3 기본 조작

`KeyboardEvent.code`를 사용하여 한글 IME 상태와 무관하게 동작시킨다. 모든 키는 키 설정 창에서 바꿀 수 있다.

| 키 | 동작 | 비고 |
|---|---|---|
| ←/→ | 이동 | 사다리에서 좌우+점프로 뛰어내린다 |
| ↑ | 포탈 진입, 사다리·로프 잡기 | 포탈 범위 안이면 포탈이 우선이다 |
| ↓ | 엎드리기, 사다리 내려가기 | ↓+점프는 아래 발판으로 내려간다 |
| Alt | 점프 | 브라우저 메뉴 포커스를 `preventDefault`로 막는다 |
| Ctrl | 기본 공격 | Ctrl+W 등 브라우저 단축키와 겹칠 수 있어 첫 실행 시 안내하고, 전체화면에서 `navigator.keyboard.lock()`을 시도한다 |
| Z | 줍기 | 가장 가까운 줍기 가능 드롭 |
| Enter | 채팅 입력 열기/보내기 | 채팅 입력 중에는 게임 키를 막는다 |
| Esc | 맨 위 창 닫기, 없으면 시스템 메뉴 | |
| I / E / S / K / Q | 아이템·장비·능력치·스킬·퀘스트 창 | |
| M | 미니맵 접기 | |
| P / G / B | 파티·길드·친구 창 | 원작 기본키와 다를 수 있다(자체 결정) |
| F1~F7 | 표정 | CL03 actor 효과 필요 |
| Shift·Ins·Home·PgUp·Del·End·PgDn·1~8 등 | 퀵슬롯·스킬·소비 아이템 | 키 설정으로 배치한다 |
| 마우스 더블클릭 NPC | 대화 시작 | 거리 검사는 서버가 한다 |
| 마우스 우클릭 플레이어 | 플레이어 메뉴 | 정보·교환·파티 초대·친구 추가·귓속말 |

인게임 중에는 `beforeunload` 확인을 건다. 새로고침 후에는 채널 선택부터 다시 입장하는 기존 계약을 따른다.

### 4.4 표현 규칙

| 대상 | 규칙 |
|---|---|
| 좌표 | 콘텐츠 x-right/y-down 정수 px를 유지하고 렌더링에서만 y를 뒤집는다. 세계 1px = 1x 자산 1px다 |
| 필터 | 손그림 자산은 `LinearFilter`·premultiplied alpha로 그린다. 확대 배율이 1.25를 넘으면 2x atlas를 쓴다. 카메라는 화면 물리 px 단위로 반올림해 떨림을 막는다 |
| 방향 | sprite는 왼쪽을 보도록 그리고 오른쪽을 볼 때 x 반전한다 |
| 이름표 | 캐릭터 발 아래 검은 반투명 둥근 사각형 + 흰 글자, 길드명은 그 아래 줄이다. NPC 이름표는 노란 글자다. 몬스터 이름표는 옵션(기본 켬)이며 레벨을 함께 표시한다 |
| 피해 숫자 | 내가 준 피해는 주황 그라데이션, 치명타는 빨강+치명 표시, 내가 받은 피해는 보라, MISS는 글자 sprite다. 모두 짙은 외곽선을 둔다. 여러 타격은 아래에서 위로 한 줄씩 쌓고 약 0.1초 간격으로 나타나 약 0.6초 동안 떠오르며 사라진다 |
| 몬스터 HP | 맞은 몬스터 머리 위에 작은 HP 바를 약 3초 표시한다. 보스는 상단 보스 바를 쓴다 |
| 드롭 | 생성 위치에서 위로 튄 뒤 발판에 떨어지고, 이후 상하로 천천히 떠다닌다. 메소는 액수에 따라 4종 아이콘을 쓴다. 주워지면 줍는 캐릭터 쪽으로 빨려 들어간다 |
| 피격 | 캐릭터가 맞으면 짧게 넉백 자세를 보이고 무적 시간(`protected`) 동안 깜박인다 |
| 사망 | 묘비가 위에서 떨어지고 부활 확인 창을 띄운다 |
| 레벨업 | 캐릭터 주위 이펙트와 효과음을 재생한다. 다른 플레이어에게도 보인다(CL03) |
| 말풍선 | 지역 채팅은 말한 캐릭터 머리 위에 흰 말풍선으로 약 5초, 최대 폭 180px로 줄바꿈한다 |
| 포탈 | 일반 포탈은 빛 기둥 애니메이션, 숨은 포탈은 표시하지 않는다 |

시간 값은 원작 영상 관찰 전의 자체 결정값이며 CL16 수직 단면 검토에서 조정한다.

## 5. 아키텍처

![정식 클라이언트 모듈 구조](diagrams/09-client-architecture.png)

### 5.1 원칙

1. **계층 방향은 `net → state → (sim, render, ui)` 한 방향이다.** UI와 렌더러는 저장소를 구독하고 명령 함수만 호출한다. 저장소는 DOM·three.js를 import하지 않는다.
2. **서버 권위 상태와 일회성 연출을 분리한다.** Full/Delta/revision으로 수렴하는 상태는 store에, 피해 숫자·레벨업·말풍선처럼 한 번 재생하고 버리는 것은 `GameEventBus`에 둔다. 연출 이벤트를 놓쳐도 상태가 틀어지지 않는다.
3. **렌더 루프와 시뮬레이션 tick을 분리한다.** rAF는 화면만 그리고, 50ms 입력/예측 tick은 서버 시계에 맞춘 누적기로 돌린다. 자기 캐릭터는 직전·현재 예측 상태를 보간해 그린다.
4. **자산이 없어도 실행한다.** visual index에 없는 ID는 분류별 대체 sprite로 그리고 개발 overlay에 누락 수를 표시한다. 전 지역 적용(CL26)이 끝나기 전에도 모든 맵·몹을 표시할 수 있어야 한다.
5. **판정 계약을 그림에서 읽지 않는다.** 공격 대상 선택·줍기 범위·클릭 판정은 `hitbox`·`collisionBounds`·rule pack을 쓰고 sprite 크기를 쓰지 않는다.
6. **그림 생성은 빌드 시간 도구다.** 게임 클라이언트와 서버는 이미지 생성 API(Poe)를 호출하지 않는다. API 키는 개발자 PC의 도구 실행 환경에만 있다.

### 5.2 디렉토리

```text
client/
  index.html                 # CL28 전: 기존 도구 / CL28 후: 정식 게임
  play/index.html            # CL28 전 정식 게임 진입(/play/)
  dev/index.html             # CL28 후 기존 검사기·테스트 도구(/dev/, /src/main.ts 그대로 사용)
  public/assets/             # 빌드된 atlas·rig·map visual·font·audio (해시 파일명)
  src/
    generated/               # 기존 생성물, 손으로 수정하지 않는다
    protocolSafety.ts        # 기존
    features/                # 기존 도구와 projection. projection 파일 경로를 유지한다
    game/
      main.ts                # 부트스트랩
      app/                   # App, SceneRouter, scenes/*, settings
      net/                   # ApiClient, GameSocket, PacketRouter, SessionMachine, commands
      state/                 # stores/*, PendingOperation, GameEventBus, Scheduler, ContentStore
      sim/                   # InputMapper, ControlSystem, PredictionDriver, Interpolator, Targeting
      assets/                # AssetManifest, AssetLoader, VisualIndex, fallback
      render/                # Renderer, Camera, SpriteBatch, Atlas, Animator, Rig, layers
        field/ avatar/ actors/ effects/ text/
      ui/                    # GameRoot, WindowManager, skin, hud/, windows/, scenes/, messages.ko.ts
      audio/                 # AudioManager
      debug/                 # DebugOverlay, MapEditor, verification bridge
tools/assets/                # atlas·visual index·지형 재료·자산 검사 도구
tools/artgen/                # Poe 경유 그림 생성·후처리·검토·승인 도구(누적 $20 상한)
tools/procart/               # three.js 절차적 임시 그림 생성 도구(6.7)
assets-src/
  art/style/                 # 스타일 기준서와 승인된 기준 이미지
  art/jobs/                  # 생성 작업 정의(JSON)
  art/approved/              # 승인된 생성 결과와 출처 기록(커밋 대상)
  rigs/ anims/ maps/ audio/  # 리그·애니메이션 정의·맵 visual·사운드 원본
```

`client/src/features/**`의 projection·physics·prediction은 위치를 바꾸지 않는다. 새 코드는 이를 import한다. controller·view는 CL02 이후 store 위의 얇은 개발 도구 화면으로 남는다. 생성 후보 원본은 `.runtime/artgen/`(Git 제외)에 둔다.

### 5.3 핵심 인터페이스

아래는 구현의 뼈대다. 이름은 바뀔 수 있으나 책임 경계는 유지한다.

```ts
// net/PacketRouter.ts — entry.ts의 if/else 분기를 대체한다.
type Decoder<T> = (body: Uint8Array) => T;           // decodeSafe(preflight + deserialize)
interface Route<T> { id: PacketId; decode: Decoder<T>; phase: "handshake" | "world" | "any"; handle(packet: T, header: PacketHeader): void; }
export class PacketRouter {
  register<T>(route: Route<T>): void;                // 같은 PacketId 중복 등록은 오류다
  dispatch(header: PacketHeader, body: Uint8Array): void; // 미등록·단계 불일치는 ProtocolViolation으로 세션 종료
}

// net/SessionMachine.ts — Gateway 상태와 같은 이름을 쓴다.
type SessionState = "Idle" | "Connecting" | "Hello" | "Authenticating" | "Entering" | "Active"
                  | "Transferring" | "Recovering" | "Leaving" | "Closed";
interface SessionIdentity { worldId: number; channelId: number; characterId: string; admissionId: string;
  sessionGeneration: bigint; ownerEpoch: bigint; }
// 모든 game C2S는 commands.ts의 함수로만 만든다. MapId/BaselineId/SessionGeneration/OwnerEpoch를 현재 바인딩에서 채운다.

// state/PendingOperation.ts — 기능마다 복제된 대기·재조회·재시도 로직을 하나로 모은다.
interface PendingOperation<I> {
  operationId: string; intent: I; sentAt: number; queries: number;
  state: "sending" | "waiting" | "querying" | "notFound" | "settled";
}
// 규칙: 같은 operationId로만 재전송한다. 결과 revision이 Full에 반영될 때까지 settled로 보지 않는다.
// 5초 무응답 → Query 최대 3회 → NotFound는 사용자 확인 후 같은 ID 재전송. 세션이 바뀌어도 미해결 작업은 유지한다.

// state/GameEventBus.ts — 일회성 연출
type GameEvent =
  | { kind: "damage"; target: ActorRef; lines: { value: number; critical: boolean; miss: boolean }[]; byLocal: boolean; toLocal: boolean }
  | { kind: "attack"; source: ActorRef; stance: string; direction: -1 | 1; skillId?: number }
  | { kind: "effect"; source: ActorRef; effect: "levelUp" | "jobChange" | "questDone" | "emotion"; value?: number }
  | { kind: "drop"; dropId: string; phase: "spawn" | "pickedUp" | "expired"; from?: Point; by?: ActorRef }
  | { kind: "chat"; source?: ActorRef; channel: SocialChannel; name: string; text: string }
  | { kind: "gain"; what: "exp" | "mesos" | "item"; amount: bigint; itemId?: number }
  | { kind: "notice"; text: string };

// render/SpriteBatch.ts — atlas 하나·blend 하나당 draw call 하나
interface SpriteInstance { frame: AtlasFrame; x: number; y: number; z: number; flipX: boolean; alpha: number;
  rotation?: number; scaleX?: number; scaleY?: number; pivot?: Point; tint?: number; }
```

### 5.4 상태 저장소와 기존 controller의 관계

| store | 기반 | 출처 controller | 비고 |
|---|---|---|---|
| `SessionStore` | 신규 | `entry.ts` | 계정·월드·채널·캐릭터·ticket·연결 상태 |
| `WorldStore` | `WorldProjection` | `world/view.ts` 일부 | baseline·actor·내 slot·로딩 |
| `MovementStore` | `prediction.ts` | `world/movement.ts` | DOM focus 처리를 InputMapper로 옮긴다 |
| `CombatStore` | `CombatProjection` | `world/combat.ts` | 공격·줍기·부활 대기, 성장·드롭 |
| `InventoryStore` | `InventoryProjection` | `inventory/controller.ts` | NPC/능력 표시 보류 규칙 유지 |
| `AbilityStore` | `AbilityProjection` | `ability/controller.ts` | castSequence·이벤트 보류 |
| `NpcStore` | `NpcProjection` | `npc/controller.ts` | 대화·상점·창고·퀘스트 |
| `SocialStore` | `fullProjection.ts` | `social/controller.ts` | 2초 조회와 채팅 ACK |
| `EconomyStore`, `RoomStore`, `CommunityStore`, `AdminStore` | 컨트롤러 내부 조립 | 각 controller | `community/pending.ts`를 PendingOperation으로 흡수 |
| `EventStore`, `DoorStore`, `ChairStore`, `CashPetStore`, `TransferStore` | 컨트롤러 내부 | 각 controller | 하드코딩한 NPC·맵 ID를 rule pack 조회로 바꾼다 |
| `ContentStore` | 신규 | 기능별 fetch | preview·rule pack을 한 번 받아 공유한다 |

기능 간 충돌 판단(`entry.ts`의 `updateConflicts`)은 `state/conflicts.ts` 하나로 옮긴다. 각 store가 `busyKinds(): Set<AssetLock>`을 내보내고, 명령 함수는 보내기 전에 충돌을 검사한다. 판정 규칙 자체는 기존 코드와 같게 유지한다.

## 6. 자산 계약과 그림 제작

### 6.1 판정 계약과 visual 계층의 분리

```text
서버 권위(변경 시 contentHash 변경)              클라이언트 visual(변경 시 assetVersion만 변경)
content/visuals/actors.json  bounds·anchor·layer  public/assets/visual-index.json  ID → atlas·rig·animation
content/collision/world.json 발판·사다리           public/assets/maps/<mapId>.json  배경·지형 재료·오브젝트·BGM
content/rules/*.json         이름·규칙·수치         public/assets/atlas/*@1x|@2x.png  sprite frame
```

visual 자산은 `contentHash` 계산에서 제외하고 별도 `asset-manifest.json`의 `assetVersion`과 파일별 SHA-256으로 관리한다. 그림만 바꾸는 배포가 서버 재시작이나 `VersionMismatch`를 일으키지 않게 하기 위해서다. visual index가 참조하는 ID가 현재 content pack에 있는지는 빌드 도구가 검사한다.

정식 그림 크기에 맞춰 `visualBounds`를 고쳐야 할 때는 content 도구로 `content/visuals/actors.json`을 갱신한다. 이 값은 contentHash에 포함되므로 서버 배포가 함께 필요하다. `collisionBounds`·`hitbox`·물리 상수는 그림 때문에 바꾸지 않는다.

### 6.2 파일 형식

`asset-manifest.json`

```json
{ "assetVersion": "2026.10.05-1", "contentHash": "9e6aaa1f…", "files": {
  "atlas/mob-forest-0@1x.3fa9c1.png": { "sha256": "…", "bytes": 81234, "status": "final",
    "provenance": "art/approved/mob/100100.json" } } }
```

`status`는 `final`(승인된 Poe 생성 그림), `draft`(검토 전 생성 그림), `temporary`(코드로 만든 임시 그림)다. `temporary`는 출처로 다시 나눈다: `provenance`가 `procart:<recipe>@<version>`이면 three.js 절차적 그림(6.7), `fallback`이면 CL04 대체 sprite다. 같은 ID에 여러 개가 있으면 `final` > procart > fallback 순으로 쓴다.

`visual-index.json`은 ID를 시각 자산 묶음으로 연결한다. 같은 그림을 여러 ID가 공유할 수 있다.

```json
{ "actors":  { "mob:100100": { "set": "mob/forest-snail", "status": "final" } },
  "npcs":    { "npc:9010000": { "set": "npc/shopkeeper-a", "portrait": "npc/shopkeeper-a/portrait" } },
  "items":   { "2000000": { "icon": "icon/potion-red" },
               "1302000": { "icon": "icon/sword-1", "equip": "equip/weapon/1h-sword-1", "weaponType": "oneHandedSword" } },
  "skills":  { "1001004": { "icon": "skill/power-strike", "effect": "fx/slash-blue", "hit": "fx/hit-blue" } },
  "maps":    { "100000000": { "visual": "maps/100000000.json", "bgm": "bgm/town-1", "region": "forest-town", "minimapName": "헤네시스" } },
  "fallback": { "mob": "mob/placeholder", "npc": "npc/placeholder", "item": "icon/unknown", "equip": null } }
```

애니메이션 정의는 두 종류다.

- **frame 애니메이션**(`*.anim.json`): 이펙트·포탈·일부 몹처럼 프레임을 갈아 끼우는 것.
  ```json
  { "set": "fx/slash-blue", "atlas": "atlas/fx-0", "actions": {
      "play": { "loop": false, "hitFrame": 2, "frames": [ { "frame": "slash-blue/0", "delay": 60, "origin": [40, 30] } ] } } }
  ```
- **cutout 리그 애니메이션**(`*.rig.json` + `*.clip.json`): 캐릭터·대부분의 몹·NPC처럼 부위 그림을 뼈대에 붙여 움직이는 것. 6.5절과 CL09가 형식을 정한다.

`origin`과 리그 루트는 발 기준점이다. 서버 actor `anchor`와 같은 의미이며 그림 크기가 바뀌어도 서버 bounds를 바꾸지 않는다. 몹·NPC는 서버 `animationActions`(`idle/walk/jump/attack/hit/dead`)를 `actionAlias`로 자산 action에 연결한다.

### 6.3 빌드 도구(`tools/assets/`)

| 도구 | 입력 | 출력 | 검사 |
|---|---|---|---|
| `build-atlas.mjs` | `assets-src/art/approved/**`, 리그·애니메이션 정의 | 2048×2048 이하 atlas PNG(1x·2x)·frame JSON | frame 누락·origin 범위·중복 이름 |
| `build-visual-index.mjs` | visual 매핑 표 + content pack | `visual-index.json`, `asset-manifest.json` | 참조 ID 존재, 없는 ID·fallback 수 보고 |
| `gen-fallback.mjs` | content pack·bounds 계약 | 분류별 대체 sprite | 크기·origin이 bounds/anchor와 일치 |
| `verify-assets.mjs` | manifest·atlas·index | 보고서 | SHA 일치, final/draft/procart/fallback 개수, 손상 PNG, 가장자리 키 색 잔여 |

이미지 처리는 `sharp`(Lanczos 축소·알파 처리·합성)와 `maxrects-packer`를 `tools/assets/package.json`에 버전 고정으로 둔다. 도구는 `client` 빌드와 독립이다.

### 6.4 이미지 생성 파이프라인(`tools/artgen/`)

#### 6.4.1 사용 모델과 API

Q04-4에 따라 Poe API(`https://api.poe.com`)로 Gemini 이미지 모델을 호출한다. 2026-10-05에 `GET /v1/models`(342개, 이미지 출력 모델 약 50개)와 실제 생성 4회로 확인한 내용이다. 구현 시작 시 다시 확인하고 `artgen.config.json`에 고정한다.

| 용도 | Poe 모델 ID | 실제 모델(응답 `model`) | 확인 결과 |
|---|---|---|---|
| 기본 생성(지형 재료·오브젝트·부위) | `nano-banana-2` | `gemini-3.1-flash-image` | 참조 이미지 1장 + 프롬프트, 1K 1장 약 11초·2,260 point($0.068) |
| 스타일 기준·키아트·복잡한 캐릭터 | `nano-banana-pro` | `gemini-3-pro-image` | 1K 1장 약 17~25초·약 4,620 point($0.14) |
| 대량 시안 | `nano-banana-2-lite` | 미확인 | 목록상 입력이 텍스트뿐이다. 참조 이미지가 필요 없는 시안에만 쓰며 CL05에서 확인한다 |

이 모델을 고른 이유는 다음과 같다.

- 처음 계획한 Gemini 이미지 계열이라 생성 단위·후처리·프롬프트 설계를 바꾸지 않아도 된다.
- 참조 이미지를 받아 같은 캐릭터·화풍을 유지한다. 시험에서 정면 캐릭터를 참조로 넣은 걷기 그림이 두 모델 모두 같은 얼굴·의상·색으로 나왔다. 스타일 기준 → 수직 단면 순서의 전제다.
- 다른 후보는 제외했다. `gpt-image-2`는 크기 선택이 3개(1:1·3:2·2:3)뿐이고, FLUX·Seedream·Ideogram 계열은 Poe 목록에 단가가 없거나 참조 이미지 입력이 없다. `retro-diffusion-core`는 픽셀아트 전용이라 현대 손그림풍에 맞지 않는다.

호출 방식은 다음과 같다.

- 경로는 OpenAI 호환 `POST /v1/responses` 하나로 통일한다. `nano-banana-2`는 이 경로만 지원하고, `nano-banana-pro`는 `/v1/chat/completions`도 지원하지만 응답이 CDN 링크가 든 마크다운이어서 쓰지 않는다. 별도 SDK 없이 Node 내장 `fetch`를 쓰고, 도구 안에서는 `PoeImageClient.mjs` 한 파일만 API에 의존하게 한다.
- 요청: `{ model, input: [{ role: "user", content: [{ type: "input_text", text }, { type: "input_image", image_url: "data:image/png;base64,…" }, …] }], aspect_ratio, image_size, image_only: true }`. 확장 인자는 최상위 필드로 넣는다. `aspect_ratio`는 `1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9`, `image_size`는 `1K/2K/4K`다. **`4:1`은 지원하지 않는다.** 6.4.6의 와이드 배경은 `21:9`로 만들고 이어 붙인다.
- 응답: `output[]` 중 `type == "image_generation_call"` 항목의 `result`가 PNG base64다. 응답 `model`에 실제 Google 모델 ID가 오므로 `meta.json`에 기록한다.
- 사용량: `GET /usage/current_balance`(잔여 point)와 `GET /usage/points_history`(요청별 `cost_points`·`cost_usd`)로 실제 비용을 확인한다.
- `nano-banana-2`는 모델 목록에 입력이 텍스트뿐이라고 되어 있지만 `/v1/responses`의 `input_image`가 실제로 반영되었다. 목록 정보만 믿지 않고 CL05 첫 실행에서 참조 이미지 반영을 다시 확인한다.
- 모델당 참조 이미지 최대 장수는 Poe 목록에 없다. Google 원 모델 문서의 한도(Flash object 10·character 4·style 3, Pro object 6·character 5)를 넘지 않게 작업 정의에서 6장 이하로 제한하고 CL05에서 실측한다.
- Poe가 Google 모델로 중계하므로 출력에 SynthID 워터마크가 포함되는 것으로 본다. 게임 자산 사용에는 영향이 없으나 출처 기록에 남긴다.
- **투명 배경 출력은 없다.** 모든 sprite는 단색 키 배경으로 생성하고 후처리로 제거한다(6.4.4). 시험에서 `#FF00FF` 단색 배경 지시를 따랐다.
- 프롬프트에 "글자 없음"을 넣지 않으면 그림 안에 영문 제목을 넣는 경우가 있었다. 6.4.3의 기술 제약에 반드시 넣는다.

#### 6.4.2 API 키 취급

- 도구는 `process.env.POE_API_KEY`만 읽는다. 값이 없으면 "POE_API_KEY 환경 변수가 없다"고 알리고 종료한다. 현재 이 PC에서는 Windows 사용자 환경 변수에 설정되어 있다.
- 키는 `Authorization: Bearer` 헤더로만 보낸다. 키를 파일·설정·로그·출처 기록·오류 메시지·Git에 쓰지 않는다. HTTP 오류를 출력할 때 요청 헤더를 제거한다. 진단 출력은 "있음/없음"만 표시한다.
- 키는 개발 PC의 도구 실행에만 쓴다. 클라이언트 번들·서버 설정·CI에 넣지 않는다.
- `GEMINI_API_KEY`는 더 이상 쓰지 않는다.

#### 6.4.3 작업 정의와 프롬프트

작업 정의 `assets-src/art/jobs/<category>/<id>.json`:

```json
{ "id": "mob/forest-snail", "kind": "part-sheet", "model": "flash",
  "template": "mob-parts-v1", "subject": "작고 둥근 초록 껍데기 달팽이 몬스터. 졸린 눈, 짧은 더듬이",
  "refs": ["style/anchor-mobs", "style/palette-forest"], "keyColor": "#FF00FF",
  "aspectRatio": "1:1", "imageSize": "2K", "variants": 4,
  "post": { "chromaKey": true, "slice": "mob-parts-v1", "targetHeight": 32, "scale2x": true } }
```

프롬프트 = 스타일 기준서의 공통 문장 + 템플릿 문장 + 대상 설명 + 기술 제약이다. 기술 제약 예: "2D 횡스크롤 게임 sprite, 측면에서 왼쪽을 봄, 전신이 모두 보임, 단색 #FF00FF 배경, 바닥 그림자·글자·테두리 없음, 대상과 같은 색을 배경에 쓰지 않음". 원작 게임·회사·캐릭터 이름을 프롬프트에 넣지 않는다. 같은 대상의 후속 작업(다른 표정·장비)은 승인된 결과를 참조 이미지로 넣어 일관성을 유지한다.

#### 6.4.4 후처리

| 단계 | 방법 |
|---|---|
| 키 색 제거 | 키 색과의 색 거리(Lab ΔE)로 알파를 계산하고, 경계 1~2px은 부드럽게 한다. 키 색이 섞인 가장자리는 주변 불투명 색으로 despill한다. 초록이 많은 대상은 `#FF00FF`, 분홍이 많은 대상은 `#00FF00`을 쓴다 |
| 잡티 제거 | 작은 고립 불투명 영역을 지우고 알파 1px 침식으로 잔테두리를 없앤다 |
| 자르기 | 템플릿 시트는 템플릿의 고정 칸으로 자르고, 단일 대상은 불투명 경계로 trim한다 |
| 크기 | 2x 원본을 Lanczos로 목표 크기(게임 1x의 2배)로 줄이고 1x는 다시 절반으로 만든다. 축소 후 약한 unsharp를 건다 |
| 이음매 | 반복 배경·지형 재료는 가로 절반 이동 후 이음매를 교차 혼합하여 무한 반복되게 하고 이음매 차이 값을 기록한다 |
| 기준점 | 템플릿이 정한 pivot·발 기준점을 기록한다. 단일 대상은 불투명 영역 아래 가운데를 발 기준점으로 한다 |

#### 6.4.5 검토와 승인

1. `node tools/artgen/run.mjs <job...>`: 후보 N장을 `.runtime/artgen/<jobId>/`에 생성하고 원본·후처리 결과·`meta.json`(모델, 프롬프트 hash, 참조 이미지 hash, 크기, 시각, 응답 텍스트)을 저장한다. 같은 프롬프트·참조 hash는 캐시로 재사용한다.
2. `node tools/artgen/review.mjs`: 후보를 게임 배경 위·흰 배경·검은 배경에 겹친 비교 페이지(`.runtime/artgen/review.html`)를 만든다. 키 색 잔여 픽셀과 이음매 차이를 함께 표시한다.
3. `node tools/artgen/approve.mjs <jobId> <n>`: 선택한 후보를 `assets-src/art/approved/`로 복사하고 출처 JSON을 남긴다. 출처 JSON은 커밋하고 키는 포함하지 않는다.
4. 원작 캐릭터·로고와 지나치게 닮은 결과는 승인하지 않는다. 검토 기준을 스타일 기준서에 적는다.

#### 6.4.6 대상별 제작 방법

아래 표는 Poe로 만들 때의 방법이다. Q04-5에 따라 실제로 Poe로 만드는 대상은 6.4.7의 예산 배정 범위뿐이며, 나머지는 같은 분류의 6.7 레시피로 만든다. 생성 단위(부위 시트·지형 재료·낱개 오브젝트)와 template·pivot은 두 방식이 같아서 나중에 같은 set 이름으로 교체할 수 있다.

| 대상 | 생성 단위 | 엔진 표현 |
|---|---|---|
| 배경 | 층별 와이드 그림(`21:9`, 더 넓은 층은 여러 장을 이어 붙임), 하늘은 불투명, 나머지는 키 배경 | 반복·parallax 층 |
| 지형 | **재료**만 생성한다: 풀 윗면 띠(반복), 흙 몸통 질감(반복), 좌우 끝 장식, 섬 아래 뿌리·돌 장식, 사다리·로프 조각 | 섬 지형 렌더러가 발판 모양대로 조립한다(CL08). 발판 배치가 바뀌어도 다시 생성하지 않는다 |
| 오브젝트 | 나무·덤불·꽃·표지판·바위·집을 낱개로 | 맵 visual에 배치, 일부는 흔들림 변형 |
| 몹·NPC | 기준 전신 1장 + 같은 대상의 부위 시트(몸통·머리·눈·입·팔·다리·꼬리 등 템플릿 칸) | cutout 리그 애니메이션(서기 호흡·이동 튕김·피격 찌그러짐·사망 소멸). 리그로 어려운 동작만 프레임 생성 |
| 캐릭터 | 마네킹 템플릿(직접 그린 부위 배치 가이드)을 참조로 피부·얼굴 표정·헤어 앞/뒤·의상 부위 시트를 생성 | cutout 리그(CL09) |
| 장비 | 장비 시각 그룹별 부위 시트(상의=몸통+윗팔, 하의=골반+다리, 신발, 장갑, 모자, 망토), 무기는 낱개+손잡이 표시 | 뼈대에 부착, 슬롯별 z 순서 |
| 아이콘 | 4×4 격자 시트를 같은 스타일 참조로 생성 후 분할 | 32×32(1x)·64×64(2x) |
| 스킬 이펙트 | 베기 궤적·빛 번짐·마법진·입자 질감 | 엔진의 크기·회전·투명도 변화와 입자, additive 합성 |
| UI | 창 장식 문양·버튼 질감 일부 | 대부분 CSS(그라데이션·둥근 테두리)로 그려 글자를 선명하게 유지 |
| 숫자 글꼴 | 생성하지 않는다 | 빌드 도구가 글꼴로 그라데이션·외곽선 숫자 sprite를 그린다 |

캐릭터·몹을 프레임마다 생성하지 않는 이유는 같은 대상의 여러 프레임을 생성하면 모양과 색이 프레임마다 달라지기 때문이다. 부위를 한 번 만들고 뼈대로 움직이면 모든 자세가 일관되고, 장비 교체도 부위 교체로 처리된다.

#### 6.4.7 비용 상한과 예산 배정

**Poe 사용액은 프로젝트 누적 $20을 넘지 않는다**(Q04-5, 2026-10-06 $15에서 증액). 2026-10-05 시험 4장(Pro 3·Flash 1, 16,111 point, 약 $0.49)을 포함한 금액이며 남은 금액은 약 $14.51이다.

- 실측 단가(1K): `nano-banana-2` 2,260 point($0.068), `nano-banana-pro` 약 4,620 point($0.14). point 환산은 약 33,000 point/$이며 $15는 약 50만 point다. 대부분이 출력 token 비용이다.
- **모든 생성은 1K로 한다.** 게임 안 크기(몹 1x 높이 수십 px, 캐릭터 부위는 더 작다)에는 1K로 충분하고, 2K·4K는 단가를 확인하지 않았다.
- 후보 수는 작업당 1~2장으로 한다(스타일 기준만 2~3장).

예산 배정은 다음과 같다. 남은 금액은 다음 구간으로 넘어가지만 총액은 넘지 않는다.

| 구간 | 배정 | 대략 장수(1K) | 대상 |
|---|---|---|---|
| 시험(사용 완료) | $0.49 | Pro 3·Flash 1 | 모델 선정 시험 |
| CL05 API 확인·스타일 기준 | $3.50 | Pro 약 25 | 기준 대상 7종 × 후보 3장 + 확인 요청 |
| CL09 아바타 기술 검증 | $2.50 | Flash 약 36 | 피부1·얼굴2·헤어2·상의/하의/신발 1벌·한손검 부위 시트와 재생성 |
| CL16 수직 단면 핵심 | $7.50 | Flash 약 110 | 몹 3종 전신·부위 시트, NPC 2명 전신·초상화, 숲 지형 재료 시트, 배경 4층, 주요 오브젝트 시트 |
| 예비 | $1.01 | — | 안전 필터 거절·실패 재생성 |
| CL26 전 지역 적용(2026-10-06 증액) | $5.00 + 앞 구간 미사용액 | Flash 약 165(미사용액 포함, 여유율 10% 반영) | 플레이 흐름 순서의 Poe 우선 대상. 대상과 예상 비용을 사용자에게 제시하고 승인한 것만 만든다 |

예산을 강제하는 방법은 다음과 같다.

- `artgen.config.json`에 `budgetUsdTotal: 20`와 구간별 배정을 둔다. 이 값은 사용자 결정으로만 바꾼다.
- 사용 기록 `assets-src/art/budget-ledger.json`(커밋 대상)에 요청마다 시각·jobId·모델·`cost_points`·`cost_usd`를 남긴다. 각 요청 직후 `GET /usage/points_history`에서 같은 모델의 가장 최근 항목을 읽어 기록하고, 시험 사용액 $0.49를 첫 항목으로 둔다. artgen 실행 중에는 같은 계정으로 다른 Poe 요청을 하지 않는다(다른 요청과 짝이 바뀌지 않게 하기 위해서다).
- 실행 전에 `원장 합계 + 예상 비용`이 총액 상한($20)이나 구간 배정을 넘으면 요청을 하나도 보내지 않고 멈춘다. 실행 중에도 요청마다 다시 확인한다. 예상 비용은 실측 단가에 10% 여유를 더해 계산한다.
- `--dry-run`은 요청 없이 프롬프트·개수·예상 비용·원장 잔액을 출력한다. 실행이 끝나면 실제 합계와 남은 금액을 출력한다.
- D8의 요청 수 상한(실행당 60회·하루 400회)은 보조 장치로 유지한다. 총액 상한이 먼저 적용된다.
- 동시 요청은 3개까지만 보낸다. 429·5xx는 지수 백오프로 재시도하되 재시도도 원장에 포함한다. 안전 필터 거절은 프롬프트 수정 대상으로 기록하고, point 부족 응답은 즉시 중단한다.
- 예산이 끝나 더 만들 수 없게 되면 **그 시점에** Poe로 만들지 못한 대상을 별도 파일(`docs/poe-art-backlog.md`)로 정리한다. 미리 만들지 않는 이유는 남은 예산으로 무엇을 만들었는지에 따라 목록이 달라지기 때문이다. 그 대상은 6.7의 절차적 임시 그림으로 두고 뒤에 Poe로 만든다. 예산을 늘릴지는 사용자에게 묻는다.

### 6.5 cutout 리그 형식

```json
// rigs/humanoid-v1.rig.json — 캐릭터 공통 뼈대
{ "bones": [ { "name": "root" }, { "name": "pelvis", "parent": "root", "x": 0, "y": -20 },
             { "name": "torso", "parent": "pelvis", "y": -12 }, { "name": "head", "parent": "torso", "y": -14 },
             { "name": "armFront", "parent": "torso", "x": 4, "y": -10 }, { "name": "handFront", "parent": "armFront", "y": 12 },
             { "name": "armBack", "parent": "torso", "x": -4, "y": -10 }, { "name": "legFront", "parent": "pelvis", "x": 3 },
             { "name": "legBack", "parent": "pelvis", "x": -3 } ],
  "slots": [ { "name": "hairBack", "bone": "head", "z": 0 }, { "name": "armBack", "bone": "armBack", "z": 1 },
             { "name": "legBack", "bone": "legBack", "z": 2 }, { "name": "body", "bone": "torso", "z": 3 },
             { "name": "pants", "bone": "pelvis", "z": 4 }, { "name": "coat", "bone": "torso", "z": 5 },
             { "name": "head", "bone": "head", "z": 6 }, { "name": "face", "bone": "head", "z": 7 },
             { "name": "hairFront", "bone": "head", "z": 8 }, { "name": "cap", "bone": "head", "z": 9 },
             { "name": "weapon", "bone": "handFront", "z": 10 }, { "name": "armFront", "bone": "armFront", "z": 11 } ] }
```

- 클립(`*.clip.json`)은 뼈마다 시간별 회전·이동·크기 키프레임과 보간 방식을 가진다. 자세 목록은 `stand1/stand2/walk1/walk2/jump/alert/prone/ladder/rope/sit/swingO1~3/swingT1~3/stabO1/stabT1/shoot1/dead`다.
- 클립은 사람이 개발용 리그 편집기(CL09)에서 만든다. 생성 모델에 맡기지 않는다.
- 부위 그림은 템플릿의 pivot을 그대로 쓰므로 어떤 헤어·의상도 같은 클립으로 움직인다.
- 모자 착용 시 헤어 일부를 숨기는 규칙(`hairFront` 대체 그림 또는 숨김)은 장비 visual 정의에 둔다.

### 6.6 폰트와 사운드

- UI·채팅·이름표 글꼴은 OFL 등 라이선스를 확인한 한글 글꼴을 쓰고 라이선스 파일을 `public/assets/fonts/`에 둔다. 현대풍이므로 픽셀 글꼴보다 가독성 좋은 고딕 계열을 기본으로 한다.
- 사운드는 이미지 생성 파이프라인 범위 밖이다. 자체 제작 또는 CC0 자료만 쓰고 출처를 `assets-src/audio/SOURCES.md`에 기록한다.

### 6.7 three.js 절차적 임시 그림(`tools/procart/`)

Q04-5에 따라 Poe 예산으로 만들지 않는 그림은 three.js로 만든 절차적 임시 그림을 쓴다. 정식 그림이 아니며 `status: temporary`, `provenance: procart:<recipe>@<version>`으로 표시한다. 예산이 늘면 같은 set 이름의 Poe 그림으로 교체한다. 이 그림으로 채운 콘텐츠를 정식 그림 양산 완료로 보고하지 않는다.

**실행 방식**

- 빌드 시간 도구다. `tools/procart/`의 Vite 페이지가 three.js(클라이언트와 같은 버전)로 대상을 그리고, Puppeteer와 로컬 Chrome headless가 투명 배경 PNG를 받아 `.runtime/procart/`에 저장한다. 결과는 CL04의 atlas·manifest 도구가 Poe 그림과 같은 경로로 읽는다.
- 게임 실행 중에 생성하지 않는 이유는 두 가지다. 6.1~6.3의 atlas·SHA·manifest 계약을 그대로 쓰기 위해서다. 그리고 사용자 PC의 GPU 차이로 그림이 달라지거나 로딩이 길어지는 것을 막기 위해서다.
- 입력은 레시피 ID·버전, 콘텐츠 ID에서 만든 seed, 팔레트다. 같은 입력이면 같은 PNG가 나와야 하므로 Chrome을 `--use-angle=swiftshader`(소프트웨어 렌더)로 실행하고 `Math.random` 대신 seed 난수만 쓴다. 커밋하는 것은 레시피·팔레트와 `procart-manifest.json`(입력 hash → 출력 SHA)이다.

**화풍 맞춤**

- 재질은 `MeshToonMaterial`과 3단계 gradient map(명암 3단계), 광원은 왼쪽 위다.
- 외곽선은 뒷면을 법선 방향으로 키운 inverted hull로 그린다. 선 굵기·외곽선 색은 스타일 기준서(CL05)를 따르고, 승인 전에는 임시 값을 쓴다.
- 색은 스타일 기준서의 지역 팔레트를 쓴다. 승인 전에는 임시 파스텔 팔레트를 쓴다.
- 카메라는 직교·측면(왼쪽을 봄)이다. 2x 크기로 렌더하고 `sharp`로 1x를 만든다. 투명 배경으로 바로 렌더하므로 키 색 제거가 필요 없다. premultiplied alpha 처리는 CL06 렌더러와 맞춘다.

**대상별 레시피**

| 대상 | 방법 | 출력 |
|---|---|---|
| 몹 | 체형 계열 레시피(둥근 젤리·껍데기 달린 연체·갓 달린 균류·네발 동물·날개 비행체·인형) × 크기·색·눈·장식 변수. 부위(몸통·머리·눈·입·다리·꼬리)를 별도 mesh로 만들고 부위마다 렌더한다 | `mob-parts-v1` 칸과 pivot을 따르는 부위 PNG → cutout 리그(CL10) |
| 캐릭터·NPC | 마네킹 부위(머리·몸통·골반·팔·다리·손)를 둥근 기본 도형으로 만든다. 피부색·헤어 형태(도형 조합)·의상 색이 변수다 | `humanoid-parts-v1` 부위 PNG → 리그(CL09) |
| 장비 | 슬롯별 형태 레시피(상의·하의·신발·장갑·모자·망토)와 무기 14종 형태 | 부위 PNG, 무기 손잡이 기준점 |
| 지형 재료 | 풀 윗면 띠(작은 풀잎 instanced mesh), 흙 몸통(이음매 없이 반복되는 노이즈 셰이더), 끝 장식·뿌리·돌, 사다리·로프 | 반복 가능한 재료 PNG(CL08) |
| 배경 | 언덕·산 실루엣(노이즈 곡선 extrude), 나무 줄, 구름 | parallax 층 PNG |
| 오브젝트 | 나무·덤불·꽃·바위·표지판·집을 기본 도형으로 조합 | 낱개 PNG |
| 아이콘 | 아이템 분류별 형태(물약 병·동전·광석·두루마리·무기·방어구)와 분류·등급 색 | 32×32·64×64 |
| 스킬 이펙트 | 호 모양 리본 mesh(베기 궤적)·빛 번짐·마법진 선·입자 질감 | frame 애니메이션 PNG 또는 입자 텍스처 |

- 원작 모사 금지 규칙은 레시피에도 적용한다. 체형 계열과 역할만 이어받고, 원작 특정 몹·캐릭터의 색·무늬·표정 조합을 재현하지 않는다.
- 한 레시피가 여러 콘텐츠 ID를 덮는다. 같은 계열 몹은 seed와 팔레트만 바꿔 색·크기·장식 변형을 만든다.
- 한계: 손그림 질감과 세밀한 표정은 없다. 정식 그림과 섞여 보일 때 색·선 굵기가 튀지 않는지는 CL16 승인 화면에서 함께 확인한다.
- CL04 `gen-fallback.mjs`는 그대로 둔다. procart 레시피가 아직 없거나 실패한 ID의 마지막 대체(실루엣·첫 글자)로 쓴다.

## 7. 서버·프로토콜 보강 목록

[CL03](#cl03)의 상세다. 모든 추가는 `[MemoryPackable, GenerateTypeScript]` partial class와 `ProtocolTool generate/check`로 생성하며 생성물을 손으로 고치지 않는다. protocol hash가 바뀌므로 기존 `/dev` 도구도 같은 빌드로 갱신한다.

| ID | 변경 | 서버 위치(예상) | 클라이언트 사용 |
|---|---|---|---|
| S1 | `ActorView`·`ActorDelta`에 `Facing int(-1/1)` 추가 | `WorldProjection.cs`, 이동 B 단계 | 정지한 원격 캐릭터·몹 방향 |
| S2 | 신규 S2C `ActorEffectBatch`: AOI 대상에게 공격·스킬·레벨업·전직·표정·아이템 사용 효과를 프레임 단위로 묶어 보낸다. 항목은 `AttackId, SourceSlot/Generation, Kind, Stance, Direction, SkillId, Targets[]{Slot, Generation, Damages int[], CriticalMask int, Miss bool}, ServerTick` | D 단계 송신 projection, `FrameCombat.cs`, `FrameAbility.cs` | 다른 플레이어 공격 모션·피해 숫자·레벨업 |
| S3 | `AttackResult`에 `Critical bool`, `Miss bool` 추가 | `CombatSystem.cs`의 치명타 계산 지점 | 자기 피해 숫자 색 |
| S4 | `AttackUse.TargetSlot = 0` 허용: 대상 없는 헛스윙. 서버는 무기 공격 간격을 검사하고 피해 없이 S2 효과만 방송한다 | `FrameCombat.cs` 검증 | 공격 키 즉시 반응 |
| S5 | 신규 S2C `DropEventBatch{DropId, Phase(Spawn/PickedUp/Expired), FromX/FromY, X, Y, PickerSlot/Generation}`. 권위는 기존 `CombatFull.Drops`가 유지한다 | 드롭 생성·줍기 처리 | 튀어 오름·빨려 들어감 연출 |
| S6 | `SocialChat`의 Local 채널에 `SenderSlot/SenderGeneration` 추가 | 소셜 채팅 전달 | 말풍선 위치 |
| S7 | 물리 action에 `prone` 추가(↓ 입력+지면, 이동 0) | `PhysicsEngine.cs`·`physics.ts`·replay corpus | 엎드리기 자세. 피격 판정은 바꾸지 않는다(시각 전용) |
| S8 | 신규 C2S `EmotionUse{Emotion 1~7}` → S2 효과 방송, 서버에서 초당 횟수 제한 | 0 단계 입력 분류 | F1~F7 표정 |
| S9 | 신규 C2S/S2C `CharacterInfoQuery/CharacterInfoView{Name, Level, Job, Fame, GuildName, Equipment}` | 소셜 또는 월드 조회 | 캐릭터 정보 창 |

설계 경계는 다음과 같다.

- S2·S5는 **연출 전용**이다. 놓쳐도 HP는 `ActorDelta.Hp`, 드롭은 `CombatFull.Drops`, 성장은 `CombatFull.Stats`로 수렴한다. 따라서 S2·S5는 재전송·순서 보장을 요구하지 않으며 같은 baseline·map instance·actor generation이 아니면 버린다.
- S2는 D 단계 송신 buffer에서 AOI 수신자별로 enqueue만 한다. B 단계에서 socket이나 외부 I/O를 호출하지 않는다.
- 대역폭 상한: S2/S5 batch 하나는 기존 64KiB·배열 128 상한 안에서 프레임당 수신자별 최대 개수를 두고, 초과분은 피해 숫자만 합산해 보낸다. P15 부하 시나리오에 포함한다.
- S4는 서버에서 공격 간격 검사를 새로 둔다. 클라이언트 연출 속도를 신뢰하지 않는다.
- 모든 항목은 서버 RuntimeChecks와 생성 TS 왕복을 함께 확인한다.

## 8. 진행 순서와 의존 관계

| 구간 | 태스크 | 선행 | 결과 |
|---|---|---|---|
| A 기반 | CL00 → CL01 → CL02 | 없음 | 정식/개발 진입 분리, UI 독립 net·state |
| B 서버 보강 | CL03 | CL01 | 표현용 계약 |
| C 그림 기반 | CL04 → CL05, CL31 | CL00 | 자산 계약, 생성 파이프라인($20 상한), 승인된 스타일 기준, 절차적 임시 그림 도구 |
| D 렌더·지형 | CL06 → CL07 → CL08, CL09, CL10 | CL02, CL05, CL29, CL31 | 섬 지형 맵·리그 캐릭터·몹이 그려진다 |
| E 조작·UI | CL11 → CL12, CL13 → CL14, CL15 | CL03, CL06, CL09, CL10 | 키보드로 사냥하고 HUD가 있다 |
| F 수직 단면 | CL16 | D, E | 정식 품질 장면 1개, 화풍 승인 |
| G 기능 창 | CL17~CL25 | CL13, CL15 | 모든 서버 기능을 정식 UI로 사용한다 |
| H 전 지역 적용 | CL26 | CL16 승인 | 전 지역 지형과 맵·몹·NPC·장비·아이콘·이펙트 그림 배정(대부분 절차적 임시 그림) |
| I 품질·전환 | CL27 → CL28 | G, H | 정식 자산 성능, 진입점 전환 |
| J 물리 | CL29 | CL03, CL07 이전 | 원작형 조작감 물리(`sirupsaga-fixed-5`) |
| K 최종 E2E | CL30 | CL00~CL29, CL31 | 실제 서비스·브라우저·양 DB·장애·시각·실측 성능 수용 |
| L CL30 후속 | CL32 · CL33 · CL34 · CL35 | CL30 진행 기록 | CL30에서 발견한 범위 밖 콘텐츠·규칙 문제 정리. 서로 독립이라 순서는 자유다 |
| M CL32~35 후속 | CL36 · CL37 · CL38 · CL39 | CL32~35 기록 | 회귀 경쟁·간헐 실패·대사·내부 이름 정리. 권장 순서는 CL36 → CL30 남은 단계(시각 회귀 안정화 → 분산·장애 → 실측 성능) → CL37 → CL38 → CL39 |

C(그림)와 A·B·J(코드)는 병렬로 진행한다. 실제 실행 순서는 `CL00 → CL01 → CL02 → CL03 → CL29 → CL06 → CL07 …`이며 CL04·CL05·CL31은 그 사이에 병렬로 진행한다. G(기능 창)와 H(전 지역 적용)도 병렬로 진행한다.

**마일스톤**

- **M1 수직 단면(CL16)**: 로그인 → 월드 → 채널 → 캐릭터 → 다층 사냥터에서 이동·점프·사다리·공격·피해 숫자·드롭 줍기·레벨업·HUD·채팅이 **예산 안의 Poe 정식 그림과 절차적 임시 그림**으로 동작한다. 사용자가 화풍을 승인하면 전 지역 적용을 시작한다.
- **M2 성장 루프**: CL17·CL18.
- **M3 다른 플레이어**: CL19·CL20·CL23.
- **M4 전체 기능**: CL21·CL22·CL24·CL25.
- **M5 전 지역 적용과 전환**: CL26·CL27·CL28. 대부분의 그림은 임시 그림이다.
- **M6 최종 수용**: CL30. 이 단계에서 처음으로 자동 E2E를 실행하고, 발견한 결함을 고친 뒤 재실행한다.

## 9. 상세 태스크

공통 검증 명령은 다음과 같다. 각 태스크는 해당되는 것을 실행하고 결과를 `docs_working/verification/CLxx.md`에 남긴다.

```powershell
npm --prefix client run build                       # tsc --noEmit + vite build
dotnet build SirupSaga.slnx                          # 서버를 바꾼 태스크
dotnet run --project tools/SirupSaga.ProtocolTool -- check   # DTO를 바꾼 태스크
node tools/verify-protocol.mjs
node tools/verify-physics.mjs                        # 물리를 바꾼 태스크
node tools/content/verify-content.mjs                # 콘텐츠를 바꾼 태스크
node tools/assets/verify-assets.mjs                  # 자산을 바꾼 태스크
```

각 태스크의 **검증**에는 사전 검증과 E2E가 함께 적혀 있다. "CL30(최종 E2E)에서"로 시작하는 항목은 그 태스크에서 실행하지 않고 [CL30 수용 목록](#cl30)으로 넘긴다. 나머지는 10.1절 사전 검증이며 그 태스크에서 반드시 실행한다.

<a id="cl00"></a>
### CL00 — 결정 확정과 진입점 분리

**목적**: 3.2절에서 확정한 결정을 코드와 설정에 반영하고, 기존 검증 도구를 깨지 않은 채 정식 클라이언트 진입점을 만든다.

**변경 파일**

- `client/vite.config.ts`: `build.rollupOptions.input`에 `index.html`(기존 도구), `play/index.html`(정식)을 둔다. CL28에서 서로 바꾼다.
- `client/play/index.html`, `client/src/game/main.ts`: 빈 게임 루트와 버전 표시만 있는 부트스트랩.
- `client/package.json`: D5 승인 시 `preact`, `@preact/signals` 버전 고정. `tsconfig.json`에 `jsx: "react-jsx"`, `jsxImportSource: "preact"`.
- D1 순서는 설계 문서·`server-architecture.md`·`contracts.md`·`08-channel-entry` 구조도에 이미 반영했다(2026-10-05).

**구현 방법**

1. 개발 기간에는 기존 도구를 `/`에 유지하고 정식 클라이언트를 `/play/`에서 연다. 93개 검증 스크립트의 `page.goto('http://127.0.0.1:25041/')`를 바꾸지 않기 위해서다.
2. CL28 전환 때 기존 도구를 `/dev/`로, 정식 클라이언트를 `/`로 옮기고 스크립트의 goto URL을 한 번에 치환한다.
3. 정식 클라이언트 번들은 `features/inspector`·각 controller를 import하지 않는다. 공유는 `generated`, `protocolSafety.ts`, projection·physics·prediction뿐이다.

**검증**: 두 진입점 빌드 성공, 정식 entry의 chunk 목록에 inspector·controller 코드가 없음을 확인한다.

**완료 기준**: `/play/`가 빈 게임 루트를 띄우는 빌드가 성공하고(개발 장면 확인), 기존 `/` 도구가 그대로 빌드된다.

<a id="cl01"></a>
### CL01 — 네트워크·세션 코어

**목적**: `entry.ts`의 REST·WS·패킷 분기·시퀀스 처리를 UI 독립 모듈로 옮겨 정식 클라이언트와 개발 도구가 같은 코드를 쓰게 한다.

**변경 파일**: `client/src/game/net/{ApiClient,GameSocket,PacketRouter,SessionMachine,commands,errors}.ts`, `client/src/game/state/Scheduler.ts`.

**구현 방법**

1. `ApiClient`
   - `entry.ts:378-408`의 `request()`를 옮긴다. 비-GET 요청 전에 `/api/auth/csrf`로 토큰을 받아 `X-CSRF-Token`에 넣고, 64bit ID는 문자열로 유지한다.
   - 오류는 `ApiProblem.code`를 그대로 담은 `ApiError`로 던진다. 사용자 문구 변환은 UI의 `messages.ko.ts`가 한다.
   - 메서드: `register`, `login`, `logout`, `worlds`, `channels(worldId)`, `characters(worldId)`, `appearanceOptions`, `createCharacter`, `deleteCharacter`, `inventory(characterId)`, `issueTicket`, `resumeTransfer`, `contentPreview`, `rules(name)`.
2. `GameSocket`
   - `binaryType = "arraybuffer"`, 외부 header 24byte는 생성된 `encodePacket/decodePacket`을 사용한다.
   - 송신 `sequence`·`requestId`는 소켓 인스턴스가 소유한다. Gateway 상한(초당 100 packet)을 넘지 않게 송신 큐에서 50ms마다 최대 4개(초당 80개)를 내보내는 토큰 버킷을 둔다. 이동 입력은 tick당 1개라 영향이 없고 초과분은 대기열에서 기다린다.
   - 수신 sequence가 과거면 버리고, 입장 전 공백은 오류, 입장 후 공백은 `WorldStore.sequenceGap()`으로 baseline 재요청한다(기존 `entry.ts:520-525` 규칙).
3. `PacketRouter`: 5.3절 인터페이스. `entry.ts:526-712`의 패킷별 null 제거·검증 코드를 route의 `decode` 함수로 옮긴다. 미등록 packet과 `ProtocolError`는 세션을 닫는다.
4. `SessionMachine`
   - Hello(requestId 1) → HelloResult 검증(protocol·content hash·operationId) → Authenticate(requestId 2) → AuthResult의 world/channel/character/admission이 ticket과 같은지 검증 → `Entering` → 첫 snapshot 설치 시 `Active`.
   - `Transferring`은 TransferResult에 따라, `Recovering`은 재접속 경로에 따라 들어간다.
   - 상태 전이마다 store에 `session(generation, identity)`·`clear()`·`pause()`·`resume()`을 한 곳에서 알린다. 기존 코드의 5곳 반복 fan-out을 대체한다.
5. `commands.ts`: 모든 게임 C2S 생성 함수. 현재 바인딩의 MapId·BaselineId·SessionGeneration·OwnerEpoch를 채운다. UI는 PacketId를 직접 다루지 않는다.
6. `Scheduler`: 기능별 주기 작업(소셜 2초 조회 등)을 세션 수명에 묶는다. `Closed`·`Leaving`에서 모두 정지한다.

**검증**

- 빌드.
- `client/scripts/verify-session-machine.mjs`(신규): 기록된 패킷 열을 재생하여 (a) 과거 SessionGeneration/OwnerEpoch의 world packet이 store에 도달하지 않는지, (b) 입장 후 sequence 공백이 baseline 재요청 하나로 이어지는지, (c) HelloResult hash 불일치가 Authenticate를 보내지 않는지 확인한다. 이 세 경우는 과거 세션 상태 오염·무한 재요청·버전 불일치 입장이라는 실제 결함을 잡는다.

**완료 기준**: 패킷 재생 검사로 로그인·ticket·WS 인증·MapEnter 수신 흐름의 상태 전이를 확인했다(화면은 CL14). 실제 서버 접속 확인은 CL30에서 한다.

<a id="cl02"></a>
### CL02 — 상태 저장소와 공통 대기 작업

**목적**: controller 안의 상태 처리 로직을 UI 독립 store로 추출하여 정식 UI와 개발 도구가 같은 로직을 쓰게 한다. 로직이 두 곳으로 갈라지면 한쪽만 고쳐지는 결함이 생기므로 복제하지 않는다.

**변경 파일**: `client/src/game/state/{PendingOperation,GameEventBus,conflicts,ContentStore}.ts`, `client/src/game/state/stores/{Session,World,Movement,Combat,Inventory,Ability,Npc}Store.ts`, 기존 `features/{world,inventory,ability,npc}/controller.ts`·`combat.ts`·`movement.ts`·`auth/entry.ts`.

**구현 방법**

1. `PendingOperation<I>`: 5.3절 규칙을 구현한다. 기존 inventory/npc/ability/combat의 대기 처리(5초 timer → Query 최대 3회 → NotFound 재전송 버튼)와 `community/pending.ts`의 localStorage 보존을 하나로 합친다. 저장 키는 `sirupsaga.pending.{kind}.{characterId}`로 통일하고 기존 키를 읽어 이전한다.
2. store 공통 형태:
   ```ts
   interface Store<S> { get(): S; subscribe(fn: (s: S) => void): () => void; }
   ```
   상태 객체는 불변으로 교체한다. Preact signals를 쓰면 store 내부를 `signal`로 두고 `get/subscribe`는 얇은 어댑터로 노출한다.
3. 이 태스크의 대상은 사냥 루프에 필요한 Session·World·Movement·Combat·Inventory·Ability·Npc다. 나머지 기능 store는 해당 UI 태스크(CL19~CL25)에서 같은 방식으로 추출한다.
4. `ContentStore`: preview와 rule pack 4종을 한 번 받아 `itemName(id)`, `mob(id)`, `skill(id)`, `map(id)`, `npc(id)` 조회를 제공한다. 지금처럼 controller마다 fetch하지 않는다.
5. 기존 controller를 store 위의 얇은 화면으로 바꾼다. **DOM id, `data-*` 속성, `window.sirupSaga*` hook의 모양은 유지한다.** hook 값은 store 상태에서 만든다.
6. `entry.ts`는 CL01 모듈과 이 store를 조립하는 코드로 줄어든다. busy 행렬은 `conflicts.ts`로 옮긴다.

**검증**

- 빌드.
- 기존 `verify-*-projection.mjs`, `verify-prediction.mjs` 실행(경로 불변 확인).
- 기존 도구의 브라우저 스크립트 중 인벤토리·전투·NPC·능력 대표 시나리오(`verify-inventory.js`, `verify-combat.js`, `verify-npc.js`, `verify-ability.js`)는 CL30(최종 E2E)에서 실행한다. 추출로 인한 회귀를 잡는 핵심 근거이므로 CL30 첫 단계에서 실행한다.

**완료 기준**: 대상 기능의 대기·재조회·revision 설치 로직이 store에만 있고, 기존 도구가 그 store를 통해 같은 DOM과 hook을 제공한다.

<a id="cl03"></a>
### CL03 — 표현용 서버·프로토콜 보강

**목적**: 7절 S1~S9를 구현해 현대풍 연출에 필요한 정보를 받는다.

**변경 파일**: `src/Shared/SirupSaga.Protocol/{WorldMessages,CombatMessages,SocialMessages}.cs`와 신규 메시지 파일, `src/Server/SirupSaga.GameNode/{WorldProjection,FrameCombat,FrameAbility}.cs` 및 소셜 전달 코드, `src/Shared/SirupSaga.Physics/PhysicsEngine.cs`(S7), `src/Server/SirupSaga.Gateway`의 허용 PacketId 목록(S8·S9), `client/src/generated/protocol/*`(생성), `client/src/features/world/physics.ts`(S7), `tools/SirupSaga.PhysicsTool/replay-corpus.json`(S7), `client/src/game/net/PacketRouter` route.

**구현 방법**

1. 하위 단위로 나눠 각각 끝낼 때 기록한다: **S1+S6**(필드 추가), **S3+S4**(공격 결과·헛스윙), **S2+S8**(AOI 효과), **S5**(드롭 이벤트), **S7**(prone, 물리 버전 `sirupsaga-fixed-4`), **S9**(정보 조회).
2. S2 서버 흐름: B·A 단계 전투/능력 처리에서 효과 intent를 맵별 불변 목록에 추가 → D 단계에서 수신자 AOI로 걸러 세션 송신 buffer에 `ActorEffectBatch`를 enqueue한다. 기존 `AttackResult`는 공격자 권위 응답으로 그대로 둔다. 공격자 자신에게도 S2를 보내되 클라이언트는 `AttackId`가 같은 자기 효과를 중복 연출하지 않는다.
3. S4: `AttackUse.TargetSlot/TargetGeneration`의 `WireRange`를 0 허용으로 바꾸고, 0이면 대상 검증과 피해 계산을 건너뛴다. 무기 종류별 공격 간격(자체 결정값, rule pack에 기록)을 캐릭터별 마지막 공격 tick과 비교한다. 간격 위반은 `Accepted=false, Code="TooFast"`.
4. S7: 지면·이동 입력 0·수직 입력 −1·점프 없음일 때 action `prone`. 충돌·피격 bounds는 바꾸지 않는다고 replay corpus 케이스에 명시한다. C#/TS 같은 버전 문자열로 올린다.
5. 프로토콜 생성 후 `PacketRouter`에 route를 추가하고, 기존 `/dev` 도구도 새 S2C를 무시하도록 등록한다(미등록 packet은 세션 종료이므로 반드시 등록).

**검증**

- `dotnet build`, `ProtocolTool check`, `verify-protocol.mjs`, `verify-physics.mjs`(prone 케이스 포함 C#/TS 일치).
- `SirupSaga.RuntimeChecks`에 다음 실제 결함 시나리오를 추가한다: 과거 actor generation 대상의 효과가 새 actor에 적용되지 않음, 헛스윙 연타가 간격 검사로 거절됨, AOI 밖 수신자에게 효과가 가지 않음, batch가 64KiB·배열 상한을 넘지 않음.
- 실제 두 브라우저에서 서로의 공격·피해 숫자·레벨업이 보이는지는 CL30(최종 E2E)에서 확인한다.

**완료 기준**: S1~S9가 서버·생성 TS·클라이언트 route에 연결되고 위 사전 검사가 통과한다. 브라우저 확인은 CL30 수용 목록에 남긴다.

<a id="cl04"></a>
### CL04 — 자산 계약과 빌드 도구

**목적**: 6.1~6.3절의 manifest·visual index·atlas 계약과 빌드·검사 도구, 그림이 없는 ID를 위한 대체 sprite를 만든다.

**변경 파일**: `tools/assets/*`, `tools/assets/package.json`, `client/public/assets/**`(생성물), `client/src/game/assets/{AssetManifest,AssetLoader,VisualIndex}.ts`.

**구현 방법**

1. `build-atlas.mjs`: maxrects로 2048×2048 이하 page에 넣고 frame마다 2px 투명 여백(extrude)을 둔다. 1x·2x를 함께 만든다. 파일명에 내용 해시를 붙인다(`mob-forest-0@2x.3fa9c1.png`).
2. `gen-fallback.mjs`: 그림이 아직 없는 몹·NPC·아이템을 위해 `visualBounds` 크기의 둥근 실루엣·분류별 색·이름 첫 글자를 그린 대체 sprite를 만든다(`status: temporary`).
3. `AssetLoader`
   - `fetch` → `createImageBitmap(blob, { premultiplyAlpha: "premultiply" })` → `THREE.Texture`(`premultipliedAlpha = true`).
   - 참조 횟수와 맵 단위 묶음(`acquire(bundleId)`/`release`)을 두고, 해제 후 LRU 상한(texture 메모리 추정 384MB)을 넘으면 `texture.dispose()`한다.
   - 해시 파일명이므로 HTTP 캐시를 `immutable`로 둔다.
   - 배율에 따라 1x/2x atlas를 고른다(4.4절).
4. `VisualIndex`: ID → 자산 묶음 조회, 없으면 fallback 반환과 누락 카운트 기록.

**검증**

- `verify-assets.mjs`: SHA·참조 ID·origin이 서버 anchor와 같은지, final/draft/temporary 개수, 가장자리 키 색 잔여 픽셀 수. 서버 anchor와 그림 origin이 어긋나면 발이 발판에서 뜨거나 묻히고, 키 색이 남으면 분홍 테두리가 보이는 실제 결함이 생기므로 이 검사를 유지한다.
- 빌드.

**완료 기준**: 몹546·NPC285·아이템 아이콘의 대체 sprite와 manifest가 생성되고 검사가 통과하며, 정식 그림이 들어오면 같은 경로로 교체된다.

<a id="cl05"></a>
### CL05 — 그림 생성 파이프라인과 스타일 기준

**목적**: 6.4절의 Poe 경유 생성·후처리·검토·승인 도구를 만들고, 모든 그림의 기준이 될 스타일 기준 이미지를 사용자 승인으로 확정한다.

**변경 파일**: `tools/artgen/{run,review,approve,postprocess,PoeImageClient,prompts}.mjs`, `tools/artgen/package.json`, `tools/artgen/artgen.config.json`, `assets-src/art/style/{style-guide.md,*.png}`, `assets-src/art/templates/*.png|json`, `assets-src/art/jobs/style/*.json`.

**구현 방법**

1. **도구**: 6.4.1~6.4.5절과 6.4.7절의 point 상한을 구현한다. API는 Node 내장 `fetch`로 호출하고 `sharp`를 버전 고정한다. 모델 ID·point 단가·요청 상한·point 상한은 `artgen.config.json`에 둔다. 키는 6.4.2절대로 환경 변수에서만 읽는다.
2. **API 확인**: 첫 실행에서 Poe 모델 목록, 모델별 이미지 생성 1회(참조 이미지 포함), 2K 단가, 참조 이미지 최대 장수를 확인하고 `CL05.md`에 기록한다(키 값은 기록하지 않는다).
3. **템플릿 제작**: 생성 모델에 줄 부위 배치 가이드를 직접 만든다.
   - `humanoid-parts-v1.png`: 마네킹을 머리·몸통·골반·팔 앞/뒤·다리 앞/뒤·손으로 나눈 칸 배치와 각 칸의 pivot 표시.
   - `mob-parts-v1.png`: 둥근 몹용 몸통·머리·눈·입·장식 칸.
   - 칸 좌표와 pivot은 `*.json`으로 저장한다. 후처리가 이 좌표로 자른다.
4. **스타일 기준서**(`style-guide.md`): 선 굵기·외곽선 색·명암 단계·채도·광원 방향(왼쪽 위)·캐릭터 머리:몸 비율(약 1:1.2 치비)·지역별 색 팔레트·금지 사항(원작 이름·로고·캐릭터 모사, 사실적 질감, 글자)을 적는다.
5. **스타일 기준 이미지**(Pro 모델, 1K, 6.4.7의 CL05 배정 $3.50 안): 숲 마을 지역 키아트 1장, 몹 3종 전신, 캐릭터 전신 남/여 각 1장, 지형 재료 시트 1장. 각 2~3개 후보를 만든다. 아이콘은 6.7 레시피로 만들므로 기준 이미지에서 뺀다. 승인한 기준 이미지에서 외곽선 색·굵기·명암 단계·팔레트를 뽑아 procart 팔레트(6.7)에도 쓴다.
6. **사용자 승인**: 후보를 review 페이지와 함께 사용자에게 보여주고 고른 것만 `assets-src/art/style/`에 승인한다. 이후 모든 생성 작업은 이 기준 이미지를 참조로 넣는다.

**검증**

- `--dry-run`으로 요청 없이 프롬프트·개수·예상 비용·원장 잔액 출력. 원장 합계와 예상 비용이 총액 상한이나 구간 배정을 넘는 작업이 요청 없이 거절되는지 확인한다. 이 검사가 빠지면 실제 돈이 상한을 넘어 나가므로 유지한다.
- 후처리 검사 `node tools/artgen/verify-postprocess.mjs`: 키 색 배경의 고정 입력 이미지로 (a) 가장자리 키 색 잔여 픽셀 0, (b) 대상 내부 픽셀 손실 없음, (c) 템플릿 자르기 좌표 일치를 확인한다. 키 제거 실패는 모든 sprite에 퍼지는 결함이므로 유지한다.
- 키가 출력·파일에 남지 않았는지 `.runtime/artgen`과 `assets-src`를 키 값으로 검색해 확인한다(검색 결과 개수만 기록).

**완료 기준**: 도구가 예산 상한 안에서 생성→후처리→검토→승인을 수행하고, 사용자가 승인한 스타일 기준 이미지와 기준서, 사용 기록 원장이 커밋되어 있다.

<a id="cl06"></a>
### CL06 — 렌더 엔진

**목적**: 손그림 sprite와 cutout 리그를 많은 수로 적은 draw call에 그리는 렌더러를 만든다.

**변경 파일**: `client/src/game/render/{Renderer,Camera,SpriteBatch,Atlas,Animator,Rig,Layers,RenderLoop}.ts`, `render/text/BitmapText.ts`.

**구현 방법**

1. **게임 루트와 배율**
   - 논리 해상도 W×H(4.1절). 배율 `k = min(innerWidth/W, innerHeight/H)`(소수 허용)이며 남는 영역은 검은 띠다.
   - canvas 물리 크기는 `W·k·devicePixelRatio`. `renderer.setPixelRatio(k * devicePixelRatio)`로 논리 좌표를 그대로 쓴다.
   - `k·devicePixelRatio > 1.25`이면 2x atlas를 쓴다.
   - DOM UI 루트는 W×H 고정 크기 요소에 `transform: scale(k)`를 걸어 canvas와 같은 좌표계를 쓴다.
2. **카메라**: `OrthographicCamera(left=0, right=W, top=0, bottom=-H)`.
   - 추적 목표 = 내 캐릭터 x, y−(H×0.12). 매 프레임 `cam += (target − cam) × (1 − exp(−dt/0.12))`로 부드럽게 따라간다.
   - 맵 visual의 카메라 한계(없으면 맵 bounds)로 clamp하고, 맵이 화면보다 작으면 가운데에 둔다.
   - 카메라 위치는 `1/(k·DPR)` 단위로 반올림해 sprite 떨림을 막는다.
   - 포탈 이동·새 baseline에서는 보간 없이 즉시 이동한다.
3. **SpriteBatch**
   - `InstancedBufferGeometry` 단위 사각형 + instance attribute(`offset`, `size`, `uvRect`, `pivot`, `rotScale`, `flipAlpha`, `tint`)와 `ShaderMaterial`. 회전·크기·pivot을 지원해 cutout 부위를 그대로 그린다. atlas × blend(normal/additive) 조합마다 batch 하나다.
   - 매 프레임 `begin()` → `push(SpriteInstance)` → `end()`에서 z 정렬 후 attribute를 갱신한다. 용량이 차면 두 배로 늘린다.
   - 정렬 키: `layerGroup(원경/맵 layer 0~7/전경) × 1e6 + 세부 z`. 같은 맵 layer 안에서는 지형 < 오브젝트 < NPC < 몹 < 타 플레이어 < 나 < 드롭 < 이펙트 순이다.
   - 반투명 sprite가 많으므로 depthTest/depthWrite를 끄고 순서대로 그린다.
4. **지형 mesh**: 섬 몸통처럼 큰 면은 sprite가 아니라 반복 UV를 가진 일반 mesh로 그린다(CL08). 같은 재료는 맵 진입 시 하나의 geometry로 합친다.
5. **Animator·Rig**
   - frame 애니메이션: `frameAt(anim, elapsedMs)` 순수 함수. loop/once/pingpong.
   - 리그: 클립의 키프레임을 보간해 뼈의 world transform을 계산하고 slot마다 SpriteInstance를 낸다. 같은 (리그, 클립, 시각, 장비 조합)은 프레임 내 캐시한다.
6. **BitmapText**: 이름표·피해 숫자·말풍선 글자를 WebGL에서 그린다. 숫자는 빌드된 숫자 sprite, 한글은 웹폰트로 `OffscreenCanvas`에 렌더한 결과를 문자열 단위로 캐시하는 동적 atlas(2048², shelf packing, LRU)를 쓴다.
7. **RenderLoop**
   - rAF마다 `dt`를 구하고, 50ms 시뮬레이션 tick은 서버 tick 기준 누적기로 실행한다(입력·예측은 CL11).
   - 자기 캐릭터는 직전 tick 상태와 현재 tick 상태를 `alpha = acc/50`으로 보간한다.
   - 원격 actor는 Interpolator(CL10) 위치를 쓴다.
   - 탭이 숨겨지면 렌더를 멈추고, 돌아오면 기존 계약대로 baseline을 새로 받는다.

**검증**

- 빌드.
- 개발 장면 `/play/?scene=render-test`: sprite 10,000개, 리그 캐릭터 100명, 이름표 200개를 그려 draw call 수·frame time을 개발 overlay에 표시하고 `CL06.md`에 기록한다.
- 배율 1·1.5·2와 DPR 1·1.25·2에서 sprite 가장자리 검은 테두리(premultiplied alpha 오류)와 떨림이 없는지 스크린샷으로 확인한다.

**완료 기준**: 같은 atlas의 sprite와 리그 부위가 batch 하나로 그려지고, 렌더와 tick이 분리되어 있다.

<a id="cl07"></a>
### CL07 — 맵 디자인 도구와 지형 개정

**목적**: 현대풍 다층 맵을 만들 수 있도록 서버 판정 지형(발판·사다리·포탈·spawn)을 편집하고 content에 반영하는 경로를 만든다. 수직 단면 맵을 이 도구로 다시 설계한다.

**변경 파일**: `client/src/game/debug/MapEditor.ts`(개발 전용), `tools/content/apply-map-design.mjs`(신규), `assets-src/maps/designs/<mapId>.json`, `content/rules/maps.json`·`content/collision/world.json`·`content/preview.json`·`content/manifest.json`(content 도구 생성), `docs_working/verification/CL07.md`.

**구현 방법**

1. **편집기**(`/play/?editor=<mapId>`, 개발 모드 전용)
   - 현재 content 지형을 불러와 발판 선분(이전/다음 연결·단방향)·사다리/로프·포탈(종류·목적지)·spawn(몹 ID·발판)을 추가·이동·삭제한다.
   - 격자 맞춤(8px), 발판 끝점 자동 연결, 경사 각도 상한(자체 결정 45°) 표시.
   - 같은 화면에서 섬 지형 렌더러(CL08) 미리보기를 켜서 그림과 판정을 함께 본다.
   - 저장은 `assets-src/maps/designs/<mapId>.json` 내려받기다. 편집기가 content를 직접 쓰지 않는다.
2. **반영 도구** `apply-map-design.mjs`
   - 설계 파일을 읽어 `.runtime/map-design-candidate/`에 content 후보를 만들고 기존 `build-preview.mjs`로 preview·collision·manifest hash를 갱신한다.
   - 검사 후 운영 `content/`에 반영한다(기존 후보→운영 편입 절차와 같다).
3. **검사**
   - `verify-content.mjs`: 포탈 목적지·spawn 발판·ID 참조.
   - 물리 도달 검사: CL29에서 개정한 물리 기준으로 `tools/SirupSaga.EventTool/GeometryChecks.cs`의 도달 검사를 일반 맵에도 적용해 모든 발판·포탈·사다리가 spawn 지점에서 도달 가능한지 확인한다. 도달할 수 없는 발판은 플레이어가 갇히거나 몹이 혼자 남는 실제 결함이다.
   - 몹 spawn 위치가 발판 위에 있는지, 같은 발판에 과도하게 몰리지 않는지 보고한다.
4. **대상**: 이 태스크에서는 수직 단면 맵 1개(예: `100000000` 또는 헤네시스 근교 사냥터 ID 중 사용자와 정한 것)를 5층 이상 섬·사다리 2개·로프 1개·포탈 2개 이상으로 다시 설계한다. 나머지 맵은 CL26에서 지역 단위로 진행한다. PQ 퍼즐 맵은 기존 도달 규칙이 있으므로 이 계획에서 바꾸지 않는다.

**검증**: content 검사·도달 검사·서버 빌드, 서비스 없이 운영 content를 로드하는 검사(`ContentCatalog.Load`를 호출하는 기존 `--inspect-content` 경로와 같은 방식)로 새 지형이 서버에서 읽히는지 확인한다. 실제 MapEnter 지형 확인은 CL16 승인용 로컬 실행과 CL30(최종 E2E)에서 한다.

**완료 기준**: 편집 → 반영 → 검사 경로가 동작하고, 수직 단면 맵의 새 지형이 운영 content와 서버에 반영되어 있다.

<a id="cl08"></a>
### CL08 — 맵 표현

**목적**: 발판에서 떠 있는 섬 지형을 자동 조립하고, 배경 parallax·오브젝트·포탈·사다리·미니맵을 표현한다.

**변경 파일**: `client/src/game/render/field/{MapVisual,IslandTerrain,Background,ObjectLayer,PortalView,LadderView,Minimap}.ts`, `assets-src/maps/visual/<mapId>.json`, `tools/assets/check-terrain.mjs`.

**구현 방법**

1. **map visual 형식** `maps/<mapId>.json`:
   ```json
   { "mapId": 100000000, "region": "forest-town", "bgm": "bgm/town-1",
     "camera": { "left": -500, "right": 2300, "top": -900, "bottom": 400 },
     "terrain": { "material": "terrain/forest-grass", "thickness": 90, "underside": "terrain/forest-roots" },
     "backgrounds": [ { "sprite": "bg/forest-sky", "type": "fill" },
                      { "sprite": "bg/forest-mountains", "type": "htile", "rx": 0.15, "ry": 0.05, "y": -40 },
                      { "sprite": "bg/forest-hills", "type": "htile", "rx": 0.35, "ry": 0.15, "y": 80 },
                      { "sprite": "bg/forest-trees", "type": "htile", "rx": 0.6, "ry": 0.3, "y": 160 } ],
     "objects": [ { "sprite": "obj/bush-2", "x": 40, "y": 120, "layer": 2, "front": false, "sway": 0.3 } ],
     "front": [ { "sprite": "obj/flower-front-1", "x": 300, "y": 130 } ] }
   ```
   배경 `type`은 `fill`(화면 고정), `htile`/`vtile`/`tile`(반복), `scroll`(일정 속도 이동)이다. `rx/ry`는 카메라 이동 대비 parallax 비율이다.
2. **섬 지형 렌더러**
   - 연결된 발판 체인마다 윗면 선을 따라 아래로 `thickness`만큼 내려간 다각형을 만들고, 흙 몸통 질감을 반복 UV로 채운다. 아래 가장자리는 물결 모양으로 다듬고 뿌리·돌 장식을 일정 간격으로 붙인다.
   - 윗면에는 풀 띠 재료를 발판 선을 따라 늘어놓는다. 경사 구간은 띠를 기울이고 꺾이는 점에서 겹쳐 이음매를 숨긴다.
   - 체인 양 끝에는 끝 장식 재료를 붙인다.
   - 단방향 발판은 얇은 나무판 재료로 그린다. 맵 바닥 발판은 화면 아래까지 몸통을 채운다.
   - 결과 geometry는 맵 진입 시 한 번 만들고 재료별로 합친다.
3. **오브젝트**: 나무·덤불·꽃·표지판·바위·집 등 장식이다. 판정이 없으므로 서버와 무관하다. `sway`가 있으면 리그 없이 정점 셰이더로 흔든다. `front`는 캐릭터 앞에 그린다.
4. **포탈**: `kind`별로 일반은 빛 기둥 애니메이션, `spawn`과 숨은 포탈은 그리지 않는다. 스크립트·이벤트 포탈은 서버 상태(`WorldAdminFull.Map.Portals`, 이벤트 상태)가 활성일 때만 그린다.
5. **사다리·로프**: `ladders[]`의 x, y1~y2에 세로 반복 재료를 그린다.
6. **미니맵**: 섬 윤곽·사다리를 축소한 정적 이미지를 맵 진입 시 `OffscreenCanvas`로 한 번 그려 캐시하고, 점 표시만 매 프레임 갱신한다.
7. **visual이 없는 맵**: 지역(`region`)의 기본 재료·배경 세트로 자동 구성한다. 지역 정보도 없으면 기본 숲 세트를 쓴다. 따라서 235개 맵 모두 즉시 그려진다.

**검증**

- `check-terrain.mjs`: 235개 맵 모두 발판 체인마다 윗면 띠·몸통이 생성되는지, 사다리 범위에 재료가 있는지 보고한다. 빠지면 공중을 걷는 것처럼 보이는 결함이 생긴다.
- 수직 단면 맵과 PQ 맵 1개 스크린샷을 `docs_working/verification/images/CL08-*.png`로 남긴다.

**완료 기준**: 모든 맵이 섬 지형과 배경으로 렌더되고 미니맵·포탈·사다리가 표시된다.

<a id="cl09"></a>
### CL09 — cutout 리그 아바타

**목적**: 부위 그림과 뼈대 애니메이션으로 캐릭터를 합성하고 장비·자세·표정·무기 종류를 반영한다.

**변경 파일**: `client/src/game/render/avatar/{AvatarRig,AvatarParts,Stances,FaceController}.ts`, `assets-src/rigs/humanoid-v1.rig.json`, `assets-src/anims/humanoid/*.clip.json`, `client/src/game/debug/RigEditor.ts`(개발 전용), `assets-src/art/jobs/avatar/*.json`.

**구현 방법**

1. **기술 검증(먼저 수행)**: 마네킹 템플릿으로 피부 1종·얼굴 2종·헤어 2종·상의/하의/신발 1벌·한손검 1개를 Poe로 생성·후처리한다(6.4.7의 CL09 배정 $2.50 안). 같은 부위를 procart(6.7)로도 만들어 같은 리그에 붙여 본다. 리그에 붙여 `stand1`·`walk1`·`swingO1`을 재생해 다음 기준을 확인한다.
   - 부위 경계가 관절에서 벌어지거나 겹쳐 보이지 않는다.
   - 같은 템플릿으로 생성한 다른 헤어·의상이 같은 pivot에 맞는다.
   - 실패하면 대안으로 넘어간다: (a) 관절 부위를 겹치게 템플릿 칸을 키운다, (b) 팔·다리만 사람이 보정한 고정 부위를 쓰고 의상은 몸통·골반 위 덧그림으로 제한한다. 결과와 선택을 `CL09.md`에 기록한다.
2. **리그 편집기**(`/play/?rig`): 뼈 계층을 표시하고 클립 키프레임(회전·이동·크기)을 타임라인에서 편집해 `*.clip.json`으로 내려받는다. 6.5절 자세 목록의 클립을 만든다.
3. **자세 결정**
   - action(`idle/walk/jump/fall/climb/ladder/rope/swim/prone/dead/chair:<id>`)을 자세로 바꾼다. 두손 무기는 `stand2/walk2`를 쓴다.
   - 공격은 무기 종류별 후보에서 고른다: 한손검 `swingO1~3`, 창 `stabT1`, 활 `shoot1`, 아대 `swingO1`, 완드·스태프 `swingO1/swingT1` 등. 무기 종류는 아이템 ID 대역(130 한손검, 131 한손도끼, 132 한손둔기, 133 단검, 137 완드, 138 스태프, 140 두손검, 141 두손도끼, 142 두손둔기, 143 창, 144 폴암, 145 활, 146 석궁, 147 아대)으로 정한다.
   - 자세 선택은 S2 효과의 `Stance`를 우선하고, 없으면 `AttackId` 해시로 결정한다(같은 공격을 모두가 같은 자세로 본다).
   - 피격 후 일정 시간은 `alert` 자세다.
4. **장비**: 장비 시각 그룹(아이템 → 그룹 매핑은 visual index)이 slot별 부위 그림을 제공한다. 모자는 헤어 가림 규칙을 가진다. 망토는 `armBack` 뒤 slot을 추가한다.
5. **표정**: 얼굴은 눈·입을 별도 부위로 두고, 3~6초 무작위 간격으로 눈 깜박임, 피격 시 `hit` 표정, S8 효과로 F1~F7 표정을 약 5초 재생한다.
6. **생성 범위**: 기술 검증 세트는 Poe 정식 그림이다. 나머지 캐릭터 생성 옵션(피부4·얼굴11·헤어24·성별2)과 초기 장비는 procart 레시피로 만든다. 나머지 장비는 CL26에서 그룹 단위 procart 레시피로 만든다.
7. **이름표 위치**: 그림과 무관하게 서버 anchor 기준 발 아래 고정 오프셋에 둔다.

**검증**

- 기술 검증 결과와 스크린샷.
- `client/scripts/verify-rig-pose.mjs`(신규): 고정 리그·클립으로 뼈 world transform을 계산하여, 좌우 반전 시 `handFront`(무기) 위치가 몸 기준으로 대칭되는지와 모자 착용 시 숨겨야 할 헤어 slot이 빠지는지 확인한다. 반전·가림 오류는 눈으로 놓치기 쉬운 실제 결함이다.
- 생성 옵션 전체와 무기 종류 14개 격자 스크린샷.

**완료 기준**: 다른 장비·자세·방향의 캐릭터가 같은 클립으로 자연스럽게 움직이고, 생성 옵션 전체가 표시된다(기술 검증 세트는 Poe 정식 그림, 나머지는 procart 임시 그림).

<a id="cl10"></a>
### CL10 — 몬스터·NPC·기타 actor와 보간

**목적**: 모든 actor 종류와 드롭을 정식 그림(없으면 대체 sprite)으로 표현하고 원격 이동을 부드럽게 보간한다.

**변경 파일**: `client/src/game/render/actors/{ActorRenderer,MobView,NpcView,SummonView,MistView,PetView,ReactorView,DropView}.ts`, `client/src/game/sim/Interpolator.ts`, `assets-src/rigs/mob-*.rig.json`, `assets-src/anims/mob/*.clip.json`.

**구현 방법**

1. **ActorRenderer**: `WorldStore`의 actor 목록을 `slot:generation` 키로 view 객체에 대응시킨다. generation이 바뀌면 이전 view를 즉시 버리고 새 view를 만든다(slot 재사용 시 이전 애니메이션이 이어지는 결함 방지).
2. **Interpolator**: 원격 actor 위치 snapshot을 서버 tick과 함께 buffer에 쌓고, `renderTick = 최신 서버 tick − 2 tick(100ms)` 시점을 선형 보간한다. buffer가 비면 마지막 위치를 유지하고 최대 1 tick만 외삽한다. 순간 이동(포탈, 거리 > 200px)은 보간하지 않는다.
3. **action·방향**: 서버 `Action`을 우선한다. 이동 방향 추정은 S1 이전 호환 경로로만 남긴다. 방향은 S1 `Facing`을 쓴다.
4. **몹 리그 계열**: 몹을 체형으로 묶어 리그를 공유한다(둥근 몸 `mob-blob`, 다리 있는 `mob-legged`, 날개 `mob-flyer`, 큰 보스 `mob-boss`). 클립은 stand(호흡)·move(튕김/걷기)·hit1(찌그러짐+뒤로 밀림)·die1(납작해지며 투명화)·attack1이다. 서버 action → `actionAlias`. 죽으면 die1 후 사라진다(서버 despawn Reason 2와 맞춘다). Reason 1(시야 이탈)은 즉시 제거한다.
5. **NPC**: stand 호흡·눈 깜박임. 이름표는 노란 글자다. 클릭 판정은 `hitbox`를 쓴다. 대화 초상화는 같은 그림을 확대한 것 또는 별도 생성 초상화다.
6. **소환수·mist**: skill visual로 그리고 mist는 반투명 additive 영역 애니메이션이다.
7. **펫**: `CashPetFull.Pets`의 위치를 같은 Interpolator로 보간하고 주인 뒤를 따라가는 stand/move를 재생한다.
8. **리액터**: `EventFull.Reactors`의 `State`별 그림을 표시하고 상태가 바뀌면 hit 애니메이션을 1회 재생한다.
9. **드롭**
   - 권위 목록은 `CombatStore.drops`다. S5 `Spawn`을 받으면 `From`에서 위로 튀어 오르는 포물선(초기 vy −360px/s, 중력 1200px/s², 약 0.45초)으로 `X,Y`에 떨어진다.
   - 착지 후에는 ±3px, 주기 1.6초로 위아래로 떠다닌다.
   - 권위 목록에 있으나 S5를 받지 못한 드롭은 바로 착지 상태로 그린다.
   - `PickedUp`이면 줍는 actor 쪽으로 0.2초 이동하며 사라진다.
   - 메소 아이콘은 액수 구간 4종(자체 결정: 1~49, 50~99, 100~999, 1000 이상)이다.

**검증**

- 빌드.
- 개발 장면에서 actor 200개·드롭 300개를 움직여 frame time을 측정한다.
- CL30(최종 E2E)에서 두 브라우저 상호 표시·AOI 이탈/복귀·slot 재사용(기존 P03 시나리오)을 정식 클라이언트로 재실행한다.

**완료 기준**: 모든 actor 종류가 표현되고, 원격 이동이 끊기지 않으며, generation 교체가 올바르다.

<a id="cl11"></a>
### CL11 — 조작과 키 설정

**목적**: 4.3절 키 조작을 구현한다.

**변경 파일**: `client/src/game/sim/{InputMapper,ControlSystem,PredictionDriver,Targeting,KeyBindings}.ts`.

**구현 방법**

1. **InputMapper**
   - `window` keydown/keyup에서 `event.code`를 읽는다.
   - 포커스 규칙: 채팅·텍스트 입력 중이면 Esc/Enter 외 게임 키를 무시한다. 창 위 마우스 동작은 필드 클릭으로 전달하지 않는다.
   - 브라우저 기본 동작은 게임 키에 한해 `preventDefault`한다.
   - blur·visibilitychange·사망·로딩에서 눌림 상태를 모두 해제한다(기존 규칙 유지).
2. **KeyBindings**: `{code → {kind: "move"|"jump"|"attack"|"pickup"|"skill"|"item"|"window"|"emotion", id?}}`. 저장 위치는 캐릭터별 `localStorage`(`sirupsaga.keys.{characterId}`)다. 서버 저장은 현재 계약에 없으므로 범위 밖으로 기록한다.
3. **PredictionDriver**: 기존 `world/movement.ts`의 tick·sequence·서버 시계 오프셋·건너뜀 처리·보류 규칙을 DOM 없이 옮긴다. 입력 원천만 InputMapper로 바꾼다.
4. **공격(Ctrl)**
   - 무기 공격 간격(rule pack 값)을 클라이언트에서도 지켜 연타를 막는다.
   - `Targeting.melee()`: 내 위치·방향 앞쪽에 무기별 공격 범위 사각형(rule pack, 없으면 자체 결정값)을 두고, 그 범위와 `hitbox`가 겹치는 살아 있는 몹 중 가장 가까운 하나를 고른다. 원거리는 같은 높이대의 정면 사거리 안 가장 가까운 몹이다.
   - 대상이 없으면 S4 헛스윙을 보낸다.
   - 공격 자세 애니메이션은 키 입력 즉시 재생한다(예측 연출). 피해 숫자는 결과를 받은 뒤 표시한다(CL12).
5. **줍기(Z)**: 내 발 위치에서 가로 ±40px, 세로 ±30px(자체 결정) 안의 줍기 가능한 드롭(소유 시간·만료 확인) 중 가장 가까운 것에 `DropPickup`을 보낸다.
6. **포탈(↑)**: 기존 `nearbyPortals` 범위 규칙을 사용한다. 포탈이 없고 사다리 범위면 사다리를 잡는다(물리 엔진의 ladder grab 규칙과 같다).
7. **NPC 더블클릭**: 화면 좌표 → 월드 좌표 변환 후 NPC `hitbox`와 겹치면 `NpcOpen`을 보낸다.
8. **스킬·아이템 키**: 스킬은 `AbilityUse`(대상은 스킬 범위로 Targeting), 소비 아이템은 `InventoryUse`. 대기 중인 같은 종류 작업이 있으면 `conflicts.ts`가 막고 "처리 중" 표시만 한다.

**검증**

- 빌드, `verify-prediction.mjs`(PredictionDriver 이관 후 동일 결과).
- `client/scripts/verify-targeting.mjs`(신규): 방향 반대편 몹·사거리 밖 몹·죽은 몹·과거 generation 몹을 고르지 않는지 확인한다. 잘못된 대상 선택은 서버 거절이 반복되는 실제 결함이다.
- CL30(최종 E2E)에서 정식 클라이언트로 P04 이동 시나리오(경사·점프다운·사다리·포탈 왕복)를 재실행한다.

**완료 기준**: 버튼 없이 키보드만으로 이동·공격·줍기·포탈·사다리·스킬·포션 사용이 된다.

<a id="cl12"></a>
### CL12 — 전투 연출

**목적**: 4.4절 전투 표현 규칙을 구현한다.

**변경 파일**: `client/src/game/render/effects/{DamageNumbers,HitEffects,SkillEffects,Particles,MobHpBars,LevelUp,Tombstone,GainMessages}.ts`, `client/src/game/state/eventsFromPackets.ts`, `tools/assets/build-digit-font.mjs`.

**구현 방법**

1. **이벤트 변환**(`eventsFromPackets.ts`): `AttackResult`·S2·S5·`CombatFull` 성장 차이·`PickupResult`·`AbilityEvent`를 `GameEvent`로 바꾼다.
   - 경험치·메소 획득은 직전과 새 `GrowthState`의 차이로 계산한다. 레벨 상승은 차이에서 감지한다.
   - 같은 `AttackId`·`EffectInstanceId`는 한 번만 연출한다.
2. **피해 숫자**
   - `build-digit-font.mjs`가 굵은 글꼴로 0~9·MISS·치명 표시를 4색 그라데이션+짙은 외곽선 sprite로 그린다(1x·2x).
   - 글자 간격은 −3px로 겹친다. 한 공격의 여러 줄은 대상 머리 위에서 줄마다 28px씩 위로 쌓는다. 줄 간격 100ms로 등장하고, 600ms 동안 40px 올라가며 마지막 200ms에 투명해진다. 치명타는 등장 시 1.3배에서 1.0배로 줄어든다.
   - 공격 클립의 타격 시점(`hitFrame`/`hitTime`)보다 결과가 먼저 오면 그때까지 기다린다. 결과가 늦으면 받자마자 표시한다.
3. **피격·스킬 이펙트**: 생성한 질감(베기 궤적·빛 번짐·마법진)을 크기·회전·투명도 곡선과 입자로 움직인다. 무기 종류·스킬 visual의 hit 이펙트를 대상 hitbox 중심에 재생한다.
4. **몹 HP 바**: 피해를 받은 몹의 머리 위에 폭 = 몹 visual 폭, 높이 6px 바를 3초 표시한다. 값은 `ActorDelta.Hp/MaxHp`다. 보스(rule pack의 boss 표시)는 상단 바(CL21)를 쓴다.
5. **내 피격**: 접촉 피해 `AttackResult Kind=2`는 보라 숫자, 캐릭터 `alert` 자세, `protected` 동안 120ms 주기 깜박임.
6. **사망·부활**: 내 HP가 0이 되면 묘비가 위에서 떨어져 착지하고, 1초 후 "죽었습니다. 가까운 마을에서 다시 시작합니다." 확인 창을 띄운다. 확인은 기존 `ReviveUse`. 부활 결과의 새 맵 진입은 로딩 장면을 거친다.
7. **레벨업·전직**: 내 것은 성장 차이, 다른 사람 것은 S2 효과로 재생한다. 빛 기둥 이펙트·효과음·"LEVEL UP" 글자를 표시한다.
8. **획득 메시지**: 상태 패널 위 오른쪽에 최대 6줄, 줄마다 4초 표시 후 사라진다. 채팅 로그에도 시스템 메시지로 남긴다.

**검증**

- 빌드.
- `verify-combat-events.mjs`(신규): 같은 AttackId가 `AttackResult`와 S2로 두 번 와도 숫자가 한 번만 나오는지, 성장 Full이 재설치되어도 같은 경험치 메시지가 다시 나오지 않는지 확인한다. 중복 연출은 사용자가 보상 중복으로 오해하는 실제 결함이다.
- CL30(최종 E2E)에서 P05 사냥→보상→사망/부활 시나리오를 정식 클라이언트로 재실행한다.

**완료 기준**: 사냥 한 사이클의 모든 연출이 규칙대로 나온다.

<a id="cl13"></a>
### CL13 — UI 프레임워크

**목적**: 현대풍 창 UI의 공통 기반을 만든다.

**변경 파일**: `client/src/game/ui/core/{GameRoot,WindowManager,Window,Tooltip,DragDrop,ContextMenu,Modal,NumberPrompt,Tabs,Gauge,IconSlot}.tsx`, `client/src/game/ui/messages.ko.ts`, `client/src/game/ui/skin.css`.

**구현 방법**

1. **GameRoot**: CL06의 논리 해상도 요소. 모든 UI는 이 안에서 절대 위치를 쓴다. 기본 글꼴 크기 12px.
2. **스킨**: 현대풍 창은 어두운 반투명 남색 본문, 밝은 테두리, 둥근 모서리, 금색 제목 장식이다. 대부분 CSS 변수와 그라데이션으로 그리고, 제목 장식·버튼 질감 일부만 생성 그림을 쓴다. 버튼 4상태(normal/hover/pressed/disabled), 탭, 스크롤바, 체크박스, 입력창을 모두 스킨으로 그린다. 시스템 기본 컨트롤 모양을 보이지 않는다.
3. **WindowManager**
   - 창 등록 `{id, title, defaultPos, size, hotkey}`. 열기/닫기/토글, 클릭 시 맨 앞으로(z-index 재배치).
   - 제목줄 드래그로 이동하되 GameRoot 밖으로 나가지 않게 clamp한다.
   - 위치·열림 상태를 `localStorage`(`sirupsaga.ui.{characterId}`)에 저장한다.
   - Esc는 맨 앞 창부터 닫는다. 창 열림/닫힘은 120ms 확대·투명도 전환이다.
4. **IconSlot + DragDrop**
   - 아이템·스킬 아이콘 슬롯 공통 컴포넌트. 수량은 오른쪽 아래 숫자, 대기 중이면 반투명 + 회전 표시.
   - 드래그는 pointer 이벤트로 직접 구현한다(HTML5 drag 이미지 지연을 피한다). 드롭 대상은 `data-drop`으로 받아 명령으로 바꾼다: 인벤토리 → 장비 = Equip, 인벤토리 → 퀵슬롯 = 키 배치, 인벤토리 → 필드 = Drop(수량 입력), 인벤토리 → 상점 = Sell 등.
5. **Tooltip**: 마우스 위치 기준, 화면 밖이면 반대쪽에 띄운다. 아이템 tooltip은 아이콘(2x)·이름(강화 수에 따라 색)·분류·요구 레벨/능력치(부족하면 빨강)·능력치 줄·업그레이드 가능 횟수·설명을 표시한다.
6. **ContextMenu·Modal·NumberPrompt**: 우클릭 메뉴, 확인/취소 창, 수량 입력(최대값·+/− 버튼·Enter 확정).
7. **messages.ko.ts**: 서버 `Code`/`Status`/`ApiProblem.code` → 사용자 문구 사전. 미등록 코드는 "요청을 처리하지 못했습니다(코드)"로 표시하고 개발 overlay에 누적한다. 내부 revision·slot·generation·OperationId는 일반 화면에 표시하지 않는다.
8. **개발 overlay**(`Ctrl+Shift+D`, 개발·verification 모드에서만): FPS·draw call·현재 revision·대기 작업·자산 fallback 수를 표시한다.

**검증**: 빌드, 개발 장면에서 창 30개 열기·드래그·겹침·Esc·저장 복원 확인과 스크린샷.

**완료 기준**: 이후 창 태스크가 공통 컴포넌트만으로 구성할 수 있다.

<a id="cl14"></a>
### CL14 — 로그인 전 장면

**목적**: 타이틀부터 필드 진입까지의 장면을 만든다.

**변경 파일**: `client/src/game/app/{App,SceneRouter}.ts`, `client/src/game/ui/scenes/{Title,Login,WorldSelect,ChannelSelect,CharacterSelect,CharacterCreate,Loading}.tsx`, `client/src/game/render/scenes/LobbyBackdrop.ts`, `assets-src/art/jobs/lobby/*.json`.

**구현 방법**

1. **SceneRouter**: 장면 전환 시 이전 장면의 구독·타이머·자산 묶음을 해제한다. 브라우저 뒤로가기는 장면 이동으로 해석하지 않는다.
2. **로비 배경**: 생성한 로비 배경(하늘 섬·숲·성 원경)을 parallax로 천천히 움직이는 three.js 장면 하나를 공유하고 장면별로 카메라 위치만 바꾼다. 게임 로고는 자체 제작 텍스트 로고다.
3. **로그인**: 아이디·비밀번호 입력, 계정 만들기(EULA 동의·PIN 선택) 창, 실패 문구(`invalid_credentials`, `login_locked`, `rate_limited`). 로그인 버튼이 첫 사용자 동작이므로 여기서 `AudioContext`를 resume한다.
4. **월드 선택**: `GET /api/worlds`를 월드 카드 목록으로 보여준다. 상태가 점검이면 비활성이다.
5. **채널 선택**(D1 순서 기준)
   - `GET /api/worlds/{id}/channels`를 격자로 보여준다. 각 칸은 채널 번호·인원 막대(`population/capacity`)·혼잡도 색·상태 문구다.
   - 선택 전 "다음"은 비활성이다. 목록은 열려 있는 동안 5초마다 갱신하고 마지막 갱신 시각을 표시한다.
   - 권장 채널은 표시만 하고 자동 선택하지 않는다.
6. **캐릭터 선택**
   - `GET /api/worlds/{id}/characters`의 캐릭터를 받침대 위 리그 아바타(CL09, 장비 포함)로 그린다. 장비는 `GET /api/characters/{id}/inventory`의 장착 슬롯으로 구성한다.
   - 선택 캐릭터는 이름·레벨·직업·능력치 요약을 표시한다.
   - 삭제는 PIN 확인 창을 거친다. 활성 캐릭터 삭제 거절(`character_active`)을 문구로 보여준다.
7. **캐릭터 생성**
   - 이름 입력(중복은 생성 요청 결과로 판단), 성별·피부·얼굴·헤어·헤어 색을 좌우 화살표로 고르며 미리보기 아바타가 즉시 바뀐다.
   - 선택지는 `appearance-options`만 쓴다.
   - 원작의 능력치 주사위는 현재 생성 API에 없으므로 표시하지 않고 범위 밖으로 기록한다.
8. **입장**: "게임 시작" → `POST /api/game-tickets {worldId, characterId, channelId}`.
   - `channel_full`·`channel_unavailable`·`admission_expired`는 채널 선택으로 돌아가 문구를 표시한다.
   - 성공하면 Loading으로 간다.
9. **Loading**: `SessionMachine` 진행 단계와 자산 선로딩 진행률을 하나의 막대로 보여준다. 배경은 지역별 로딩 그림이다. MapEnter의 mapId로 map visual과 spawn 목록의 몹·NPC 자산 묶음을 선로딩한다. snapshot 설치와 자산 준비가 모두 끝나야 Field 장면으로 간다. 30초 초과 시 채널 선택으로 돌아간다.
10. 기존 `sessionStorage["sirupSagaTransferRecovery"]` 복구 정보가 있으면 캐릭터 선택에서 "이동 복구" 안내를 띄운다(CL23과 연결).

**검증**

- 빌드.
- CL30(최종 E2E)에서 P02 시나리오(등록 → 생성 → 채널 선택 → 입장 → 퇴장 → 재로그인/재선택, 만석·점검 거절, 선택 누락 차단)를 정식 클라이언트로 재실행한다.

**완료 기준**: 일반 사용자가 버튼과 목록만으로 계정 생성부터 필드 입장까지 진행하고, 필수 채널 선택 계약이 유지된다.

<a id="cl15"></a>
### CL15 — HUD

**목적**: 4.1절 현대풍 HUD를 만든다.

**변경 파일**: `client/src/game/ui/hud/{StatusPanel,ExpBar,QuickSlots,MenuButtons,ChatLog,ChatInput,MinimapPanel,NotifierColumn,BuffBar,QuestHelper,NoticeTicker,GainLog}.tsx`.

**구현 방법**

1. **상태 패널**: 레벨(숫자 sprite), 직업명(abilities rule pack의 job에 대한 자체 한글명 표), 이름, HP/MP 게이지와 `현재/최대`. HP가 20% 이하이면 게이지가 깜박인다.
2. **EXP 바**: 맨 아래 전체 폭. 수치·퍼센트(소수 둘째 자리)는 마우스를 올리면 표시한다.
3. **퀵슬롯**: 2행×8열, 각 칸에 키 이름과 배치된 스킬/아이템 아이콘, 쿨타임 원형 덮개(AbilityFull cooldown), 아이템 수량(InventoryStore 합계). 접기 버튼으로 1행.
4. **메뉴 버튼**: 캐시샵·이벤트·캐릭터(장비/아이템/능력치/스킬/퀘스트 하위 메뉴)·커뮤니티(친구/파티/길드)·설정·메뉴(채널 변경·로그아웃).
5. **채팅**
   - 입력창 왼쪽 대상 선택(전체/귓속말/친구/파티/길드). `/w 이름 내용` 같은 명령도 지원한다.
   - 로그는 `GameEventBus`의 chat·system 이벤트를 색으로 구분한다(전체 흰색, 귓속말 초록, 파티 주황, 친구 하늘, 길드 보라, 시스템 노랑).
   - 로그 창 높이를 드래그로 조절하고 탭으로 필터한다.
   - 보내기는 기존 `SocialUse` Chat 경로. 보내는 중에는 입력 내용을 비우지 않고, 서버 거절 시 문구를 보여준다.
   - 채팅 수신 ACK·중복 제거(eventId 4096개)는 SocialStore 규칙을 그대로 쓴다.
6. **미니맵**: CL08의 정적 이미지와 점 갱신. 지역명은 visual index의 `region` 표시 이름, 맵 이름은 `minimapName`이 없으면 preview `name`이다.
7. **알림 열**: 새 퀘스트 가능·파티/친구/길드 초대·이벤트를 아이콘으로 쌓고 클릭하면 해당 창을 연다.
8. **버프 바**: AbilityFull `Buffs`의 아이콘·남은 시간. 우클릭은 `CancelBuff`. 상태 이상(Ailments)은 별도 줄에 표시한다.
9. **퀘스트 도우미**: 진행 퀘스트의 처치 수·아이템 수를 QuestFull로 표시한다.
10. **공지**: `WorldAdminFull` 공지·확성기 메시지를 위쪽 띠에서 흘린다.

**검증**: 빌드, 개발 장면 스크린샷(1280×720·1366×768·1920×1080), 채팅 1,000줄 누적 시 입력 지연 측정.

**완료 기준**: 사냥 중 필요한 정보가 모두 HUD에 있고 테스트 도구 패널이 필요 없다.

<a id="cl16"></a>
### CL16 — 정식 품질 수직 단면과 화풍 승인

**목적**: 한 장면을 끝까지 만들어 화풍·제작 과정·성능을 검증하고, 사용자 승인 후 전 지역 적용(CL26)으로 넘어간다. Q04-5에 따라 핵심 대상만 Poe 정식 그림이고 나머지는 procart 임시 그림이다.

**범위**

| 항목 | 내용 |
|---|---|
| 맵 | CL07에서 다시 설계한 사냥터 맵 1개(섬 5층 이상·사다리·로프·포탈) + 이어지는 마을 맵 1개 |
| 지형·배경 | 숲 지역 재료 세트, 배경 4층, 오브젝트 20종 이상 |
| 캐릭터 | 생성 옵션 전체, 초기 장비, 한손검·활·아대·완드 각 1개 |
| 몹 | 사냥터 spawn의 몹 3종(독자 디자인), 리그 클립 전체 |
| NPC | 마을 NPC 2명(초상화 포함) |
| 아이템 | 메소 4종, 포션 4종, 초기 장비·드롭 아이템 아이콘 |
| 이펙트 | 기본 공격 베기·화살, 피격, 레벨업, 포탈, 대표 스킬 2개 |
| UI | HUD 전체, 아이템·장비·능력치·스킬 창 스킨, 로그인 전 장면 |
| 사운드 | 맵 BGM 2곡, 주요 효과음(CL24 범위 일부) |

그림 출처는 다음과 같이 나눈다(6.4.7의 CL16 배정 $7.50 안).

| 출처 | 대상 |
|---|---|
| Poe 정식 그림 | 몹 3종 전신·부위 시트, NPC 2명 전신·초상화, 숲 지형 재료 시트, 배경 4층, 주요 오브젝트 시트, CL09 기술 검증 캐릭터 세트 |
| procart 임시 그림 | 나머지 캐릭터 옵션·초기 장비, 한손검 외 무기 3종, 아이템 아이콘, 이펙트, 나머지 오브젝트 |
| CSS·글꼴 | HUD·창 스킨, 피해 숫자(6.4.6) |

**구현 방법**

1. 위 목록의 생성 작업 정의를 만들고 CL05 파이프라인으로 생성·검토·승인한다. 예산이 모자라면 우선순위(몹 > NPC > 지형 재료 > 배경 > 오브젝트) 뒤쪽부터 procart로 바꾸고 기록한다.
2. 리그 클립·이펙트 곡선·타이밍(4.4절 값)을 실제 화면을 보며 조정하고 조정값을 기록한다.
3. 1분 플레이 영상과 장면별 스크린샷(로그인·채널·캐릭터 선택·마을·사냥·레벨업·창)을 `docs_working/verification/images/CL16-*`에 남긴다. 이를 위해 로컬 서비스(SQLite)와 브라우저를 수동으로 실행한다. 사용자 승인에 꼭 필요한 사전 실행이며([10.1절](#v-pre)) 자동 시나리오·양 DB·장애 검증은 하지 않는다. 이 실행에서 발견한 결함은 고치고 기록하되 E2E 수용 근거로 쓰지 않는다.
4. 사용 생성 횟수·모델별 비용·작업 시간과 원장 잔액을 기록한다. 전체를 Poe로 만들 경우의 추정 비용도 함께 남겨 예산 증액 판단 자료로 쓴다.
5. 사용자에게 영상과 스크린샷으로 화풍 승인을 받는다. 수정 요청은 스타일 기준서에 반영하고 해당 그림을 다시 만든다.

**검증**: 승인용 로컬 실행에서 이 장면의 frame time·draw call·texture 메모리 측정, `verify-assets.mjs`(Poe 대상은 `final`, 나머지는 procart이고 fallback 0), 원장 합계가 $15 이하, 사용자 승인 기록. 이 장면의 자동 사냥 시나리오는 CL30(최종 E2E)에서 실행한다.

**완료 기준**: 사용자가 화풍(Poe 그림과 procart 그림이 섞인 화면)을 승인했고, 승인한 스타일 기준서·실측 비용·원장 잔액이 기록되어 있다.

<a id="cl17"></a>
### CL17 — 캐릭터 창

**목적**: 인벤토리·장비·능력치·스킬·퀘스트·키 설정·캐릭터 정보 창을 만든다.

**변경 파일**: `client/src/game/ui/windows/{Inventory,Equipment,Stats,Skills,QuestLog,KeyConfig,CharacterInfo}.tsx`.

**구현 방법**

1. **아이템 창(I)**
   - 탭: 장비/소비/설치/기타/캐시. 격자(가방 용량만큼 칸), 하단 메소.
   - 드래그 이동 = `InventoryAction.Move`, 더블클릭 소비 = `Use`, 장비 더블클릭 = `Equip`, 필드로 드래그 = `DropItem`(수량 입력), 메소 버튼 = `DropMesos`.
   - 주문서를 장비 위로 드래그하면 `Scroll` 확인 창을 띄운다. 결과는 성공/실패/파괴 연출 후 InventoryFull로 수렴한다.
   - 대기 중인 칸은 반투명이다. 결과가 오기 전에는 위치를 예측 이동하지 않는다(서버 확정 결과만 표시한다는 기존 계약).
2. **장비 창(E)**: 슬롯 배치(모자·얼굴장식·눈장식·귀고리·상의·하의·신발·장갑·망토·방패·무기·반지 등, 서버 slot −1~−20 대응표는 `items.json` 기준). 가운데에 현재 아바타 미리보기. 드래그로 벗기 = `Unequip`.
3. **능력치 창(S)**: 이름·직업·레벨·EXP·HP/MP·STR/DEX/INT/LUK·AP. AP 버튼(+)은 `AllocateAp`. 연타는 대기 작업이 끝날 때까지 막는다. 공격력·방어력 등 파생 수치는 EffectiveStats를 표시한다.
4. **스킬 창(K)**
   - 직업 단계 탭(초보자/1차/2차/3차). 아이콘·이름·레벨·SP 투자 버튼(`AllocateSp`)·설명(rule pack의 레벨별 수치를 문장 템플릿으로).
   - 아이콘을 퀵슬롯·키 설정으로 드래그해 배치한다.
5. **퀘스트 창(Q)**: 진행 중/완료 탭, 퀘스트별 조건(처치 수·아이템)·보상, 포기 = `QuestForfeit`.
6. **키 설정 창**: 키보드 배열 그림 위에 아이콘을 드래그하여 KeyBindings를 바꾼다. 기본값 복원 버튼.
7. **캐릭터 정보 창**: 다른 플레이어 우클릭 → 정보. S9 조회 결과를 표시한다.

**검증**

- 빌드.
- CL30(최종 E2E)에서 P06(동시 줍기·가득 찬 가방·강화 결과 응답 유실·재접속)과 P08(AP/SP 재전송·재접속) 시나리오를 정식 UI 조작으로 재실행한다.

**완료 기준**: 성장·장비 관리가 정식 창으로만 가능하다.

<a id="cl18"></a>
### CL18 — NPC 창

**목적**: NPC 대화·상점·창고·외형·택시·퀘스트 대화를 만든다.

**변경 파일**: `client/src/game/ui/windows/npc/{NpcDialog,NpcShop,Storage,StyleSelect}.tsx`, `client/src/game/ui/npc/markupRenderer.tsx`.

**구현 방법**

1. **대화 창**
   - 고정 크기 창. 왼쪽에 NPC 초상화(visual index의 portrait, 없으면 서기 그림), 오른쪽 본문, 아래 버튼.
   - 버튼은 `NpcDialogView.AllowedActions`로만 결정한다: Next=다음, Back=이전, Yes/No=예/아니오, Choose=목록 항목 클릭, Number=숫자 입력, Text=문자 입력, Cancel=대화 그만하기.
   - 선택지 목록은 파란 글자 줄로 표시하고 클릭하면 `Choose`를 보낸다.
2. **markup**: 기존 `npc/markup.ts`의 안전 규칙(innerHTML 금지)을 유지하고 표현만 바꾼다. 색·굵게·아이템/맵/몹/NPC 이름 참조는 ContentStore로 이름을 찾아 표시하고 아이템 참조는 아이콘을 함께 그린다.
3. **상점**: 왼쪽 NPC 판매 목록(아이콘·이름·가격), 오른쪽 내 가방(탭). 구매·판매·재충전은 수량 입력 후 `Buy/Sell/Recharge`. 메소 부족은 버튼 비활성과 문구로 처리한다.
4. **창고**: 왼쪽 창고, 오른쪽 가방, 메소 맡기기/찾기. `StorageFull` 설치 전에는 조작을 막는다.
5. **외형(미용실·성형)**: `Style` 선택지를 아바타 미리보기와 함께 보여준다.
6. **택시**: 목적지 선택 → 비용 확인 → 확정 후 로딩 장면.
7. **퀘스트 대화**: 시작·완료 대화의 수락/거절 버튼을 `QuestStart/QuestComplete`에 연결하고, 완료 시 보상 아이콘 목록과 퀘스트 완료 이펙트를 보여준다.
8. 거리 이탈·맵 이동·서버 종료 Step이면 창을 닫고 "대화가 종료되었습니다"를 표시한다.

**검증**

- 빌드.
- CL30(최종 E2E)에서 P07 시나리오(대표 퀘스트 시작 → 진행 → 보상 → 재로그인, NPC 택시)를 정식 UI로 재실행한다.

**완료 기준**: 모든 `NpcAction`이 정식 창에서 사용 가능하다.

<a id="cl19"></a>
### CL19 — 소셜

**목적**: 친구·파티·길드·귓속말·말풍선·플레이어 메뉴를 만든다.

**변경 파일**: `client/src/game/state/stores/SocialStore.ts`(추출), `client/src/game/ui/windows/{BuddyList,Party,Guild,GuildCreate,InvitePopup}.tsx`, `client/src/game/render/effects/ChatBalloon.ts`, `client/src/game/ui/core/PlayerMenu.tsx`.

**구현 방법**

1. `social/controller.ts`의 상태 처리(2초 조회·채팅 ACK·중복 제거·대기 intent)를 SocialStore로 추출한다(CL02 방식, 기존 도구 hook 유지).
2. **친구 목록**: 온라인/오프라인·현재 위치(채널·맵). 추가는 이름 입력, 초대는 알림 열과 팝업(수락/거절).
3. **파티**: 멤버 목록·리더 표시·초대/추방/탈퇴. 같은 맵 파티원 HP 바를 화면 왼쪽에 작게 표시하고, 미니맵에 주황 점으로 표시한다.
4. **길드**: 경제 store(CL20에서 추출하되 길드 부분 UI는 여기서 만든다)의 멤버·직급·공지·문장. 문장은 배경 모양·색 + 무늬 조합 편집기. 길드 생성은 기존 NPC 흐름을 따른다.
5. **말풍선**: Local 채팅 이벤트의 S6 slot으로 actor를 찾아 머리 위에 표시한다. 같은 actor의 새 말풍선은 이전 것을 대체한다.
6. **플레이어 메뉴**: 다른 플레이어 우클릭 → 정보(S9)·교환 신청·파티 초대·친구 추가·귓속말·명성.

**검증**: 빌드, CL30(최종 E2E)에서 P09 두 플레이어 초대/추방/재접속·채팅 시나리오 재실행.

**완료 기준**: 다른 플레이어와의 소셜 기능이 정식 UI로 동작한다.

<a id="cl20"></a>
### CL20 — 경제·방

**목적**: 교환·개인상점·미니게임·메신저·명성 창을 만든다.

**변경 파일**: `client/src/game/state/stores/{Economy,Room,Community}Store.ts`(추출), `client/src/game/ui/windows/{Trade,PersonalShop,ShopBrowse,Omok,MatchCards,Messenger,Returns}.tsx`.

**구현 방법**

1. 각 controller의 상태 처리를 store로 추출한다. `community/pending.ts`는 PendingOperation으로 흡수한다.
2. **교환**: 좌(나)·우(상대) 칸 + 메소. 아이템을 드래그해 올리면 `TradeOfferItem`, 메소 입력 `TradeOfferMesos`, "교환" 1단계 = `TradeLock`, 상대도 잠근 뒤 확정 = `TradeConfirm`. 상대가 잠그면 상대 칸 테두리가 바뀐다.
3. **개인상점**: 판매자는 아이템·가격을 등록하고 상점을 연다. 필드에 상점 간판을 표시하고, 구매자는 간판 더블클릭으로 목록 창을 열어 부분 구매한다.
4. **반환함**: 퇴장 반환 자산 수령(`ClaimReturn`)을 알림 열로 알린다.
5. **오목·같은 그림 찾기**: 방 목록·생성·관전, 15×15 판 클릭 착수, 카드 뒤집기, 준비/시작/기권/무르기/무승부 요청 버튼, 방 채팅. 차례·승패는 `RoomFull`만 따른다.
6. **메신저**: 최대 3명 창, 각 멤버 아바타(CommunityFull의 외형·장비 ID로 CL09 리그 합성), 채팅.
7. **명성**: 플레이어 메뉴에서 올리기/내리기, 결과 문구.

**검증**: 빌드, CL30(최종 E2E)에서 P10 교환·상점 동시 구매·확정 중 끊김, P14 오목 정상 승패·과거 turn 요청 시나리오 재실행.

**완료 기준**: 자산이 오가는 모든 기능이 정식 UI에서 확정 결과만 표시하며 동작한다.

<a id="cl21"></a>
### CL21 — 이벤트·PQ·보스·리액터·배·문·의자·순간이동 돌

**목적**: 이벤트성 콘텐츠의 표현을 만든다.

**변경 파일**: `client/src/game/state/stores/{Event,Door,Chair}Store.ts`(추출), `client/src/game/ui/hud/{EventClock,BossHpBar,PartyQuestPanel}.tsx`, `client/src/game/render/field/{BoatView,DoorView}.ts`, `client/src/game/ui/windows/TeleportRock.tsx`.

**구현 방법**

1. `event/controller.ts`의 하드코딩 NPC·맵·보스 ID를 rule pack 조회로 바꾸며 store로 추출한다. 하드코딩 값과 rule pack 값이 다르면 빌드 도구가 실패하게 한다.
2. **PQ 시계**: 상단 중앙 `분:초` 숫자, `Deadline` 기준. 단계 클리어 시 "Clear" 이펙트와 포탈 활성 표시.
3. **보스 HP 바**: 보스 몹이 같은 맵에 있으면 상단에 아이콘+긴 HP 바를 표시한다.
4. **리액터**: CL10 표현 + 상호작용 키(↑ 또는 공격)로 기존 `EventUse` 리액터 경로를 호출한다. 필요 아이템이 없으면 문구.
5. **배**: 대기 맵 출발 시간 표시, 승선 NPC, 항해 맵 배경 이동(scroll 배경), 발록 침공 시 경고 공지.
6. **미스틱 도어**: `DoorFull`의 문을 포탈처럼 그리고 ↑로 `DoorUse`.
7. **의자**: 설치 아이템 더블클릭 = `ChairUse`, 다른 사람은 `chair:<itemId>` action으로 앉은 자세 + 의자 그림. 이동 키로 일어난다.
8. **순간이동 돌**: 등록 맵 목록 창, 추가/삭제/이동.

**검증**: 빌드, CL30(최종 E2E)에서 P12 대표 PQ·리액터·배 시나리오 재실행.

**완료 기준**: 이벤트 상태가 HUD와 필드 연출로 표시된다.

<a id="cl22"></a>
### CL22 — 캐시샵과 펫

**목적**: 별도 화면의 캐시샵과 펫 관리 UI를 만든다.

**변경 파일**: `client/src/game/state/stores/CashPetStore.ts`(추출), `client/src/game/ui/scenes/CashShop.tsx`, `client/src/game/ui/windows/{PetStatus,PetName}.tsx`.

**구현 방법**

1. 메뉴 버튼의 "캐시샵" → 전체 화면 캐시샵 장면.
   - 원작은 별도 서버로 이동하지만 현재 서버는 필드 연결을 유지한 채 `CashPetUse`로 처리한다. 화면만 전환하고 캐릭터는 필드에 남는다. 이 차이를 장면 안내 문구에 표시한다.
   - 필드 렌더는 멈추되 세션과 store 갱신은 계속한다.
2. 상품 분류 탭·상품 카드(아이콘·이름·가격·기간)·두 잔액 표시·구매 확인 창·보관함(계정)·가방으로 옮기기(`Withdraw`/`Deposit`)·슬롯 확장.
3. 아바타 미리보기에 캐시 장비를 입혀 보는 기능은 로컬 미리보기로만 한다.
4. **펫**: 장착/해제, 이름 변경(이름표 아이템 소비 확인), 먹이 주기, 상호작용, 포만감·친밀도 표시. 펫의 자동 줍기 결과는 획득 메시지로 표시한다.
5. 실제 결제는 범위 밖이다(P13 기존 결정).

**검증**: 빌드, CL30(최종 E2E)에서 P13 구매 재전송·잔액 부족·보관함·펫 줍기 시나리오 재실행.

**완료 기준**: 캐시·펫 기능이 정식 화면에서 동작한다.

<a id="cl23"></a>
### CL23 — 채널 변경·인계·재접속·오류 UX

**목적**: 분산 인계와 장애 복구를 일반 사용자가 이해하는 흐름으로 만든다.

**변경 파일**: `client/src/game/state/stores/TransferStore.ts`(추출), `client/src/game/ui/windows/ChannelChange.tsx`, `client/src/game/ui/scenes/Loading.tsx`, `client/src/game/app/Recovery.ts`.

**구현 방법**

1. **채널 변경 창**(메뉴 → 채널 변경): 현재 채널 강조, 다른 채널 선택 → `TransferUse`. 상태 `Pending → OwnerTransferred → Activated` 동안 로딩 장면을 띄우고, old map·actor·예측 입력을 비운 뒤 새 baseline 이후 조작을 재개한다.
2. **서버 이동(`ServerWarp`)**: 포탈·택시·부활이 다른 노드로 이어지면 같은 로딩 장면을 쓴다. 사용자에게는 일반 맵 이동과 같게 보인다.
3. **연결 끊김**
   - WS close를 감지하면 "서버와 연결이 끊어졌습니다" 창을 띄운다.
   - 인계 중이었으면 저장된 TransferId로 "같은 채널로 다시 접속"을 제공한다(`POST /api/transfers/{id}/resume`).
   - 그 외에는 채널 선택 장면으로 돌아간다. 다른 채널로 자동 입장하지 않는다.
4. **거절·만석**: `Rejected`·`channel_full`은 원인 문구와 함께 현재 맵에 남는다(전환 전 실패).
5. **세션 종료 사유**: `ProtocolError` 코드와 WS close code별 문구. 버전 불일치(`VersionMismatch`)는 새로고침 안내다.
6. **미해결 자산 작업**: 재접속 후 PendingOperation이 남아 있으면 자동 Query하고, 결과가 확정될 때까지 해당 창에 "처리 결과 확인 중"을 표시한다.

**검증**: 빌드, CL30(최종 E2E)에서 P11 채널 이동·응답 유실·재입장·Gateway 종료 시나리오를 정식 UI로 재실행한다.

**완료 기준**: 인계·복구의 모든 경로가 사용자 문구와 로딩 화면으로 표현되고 자동 채널 우회가 없다.

<a id="cl24"></a>
### CL24 — 사운드

**목적**: BGM과 효과음을 재생한다.

**변경 파일**: `client/src/game/audio/{AudioManager,SfxTable}.ts`, `assets-src/audio/**`.

**구현 방법**

1. WebAudio `AudioContext` 하나와 `GainNode` 세 개(마스터·BGM·SFX)를 둔다. 로그인 버튼 클릭 시 resume한다(자동 재생 정책).
2. BGM: map visual의 `bgm`, `WorldAdminFull.Map.Bgm`이 있으면 그것을 우선한다. 맵 이동 시 같은 곡이면 이어서 재생하고, 다르면 0.8초 crossfade한다. `HTMLAudioElement` → `MediaElementAudioSourceNode`로 연결해 큰 파일을 전부 decode하지 않는다.
3. SFX: `GameEventBus` 이벤트 → `SfxTable`(점프·공격 스윙 무기별·타격·몹 피격·몹 사망·줍기·레벨업·포탈·UI 클릭·창 열기/닫기·퀘스트 완료·메신저 알림). `decodeAudioData`한 버퍼를 캐시한다. 같은 효과음은 프레임당 1회, 동시 최대 16개로 제한한다.
4. 탭이 숨겨지면 BGM 음량을 0으로 줄이고 돌아오면 복원한다(옵션).
5. 사운드 출처는 6.6절을 따른다.

**검증**: 빌드, 개발 장면에서 BGM 전환·SFX 동시 재생 확인.

**완료 기준**: 맵 BGM과 주요 효과음이 재생되고 음량을 조절할 수 있다.

<a id="cl25"></a>
### CL25 — 시스템 메뉴·옵션·GM 도구

**목적**: 시스템 메뉴와 옵션, 권한이 있는 계정의 GM UI를 만든다.

**변경 파일**: `client/src/game/ui/windows/{SystemMenu,Options,GmPanel}.tsx`, `client/src/game/state/stores/AdminStore.ts`(추출), `client/src/game/app/settings.ts`.

**구현 방법**

1. 시스템 메뉴(Esc): 채널 변경·옵션·키 설정·로그아웃(캐릭터 선택으로)·게임 종료(월드 선택으로). 로그아웃은 기존 `LeaveWorld` 저장 완료 후 이동한다.
2. 옵션: 해상도·전체화면·음량 3종·이름표 표시(나/타인/몹)·피해 숫자 표시·화면 흔들림·이펙트 줄이기·최대 FPS. `localStorage`(`sirupsaga.settings`)에 저장한다.
3. GM 패널: `WorldAdminFull.Commands`가 비어 있지 않은 계정에만 시스템 메뉴에 노출한다. 명령 목록·인자 입력·결과 줄 표시. 권한 판단은 서버가 한다. 일반 계정 번들에는 포함하지 않도록 지연 로딩한다.

**검증**: 빌드, CL30(최종 E2E)에서 P14 일반 계정 GM 접근 차단·공지 전파 확인.

**완료 기준**: 설정이 저장·복원되고 GM 기능은 권한 계정에서만 보인다.

<a id="cl26"></a>
### CL26 — 전 지역 적용

**목적**: CL16에서 승인한 화풍으로 나머지 맵의 지형을 다시 설계하고 모든 콘텐츠에 그림을 배정한다. Q04-5에 따라 그림은 대부분 procart 임시 그림이다. 이 태스크를 마쳐도 정식 그림 양산이 끝난 것이 아니다.

**구현 방법**

1. **우선순위**: 플레이 흐름 순서로 진행한다. (1) 초보자 마을·주변 사냥터, (2) 1차 전직 마을 4곳과 사냥터, (3) PQ 맵(커닝·루디·자쿰 광산·발록), (4) 배·오르비스·엘나스 등 나머지 지역, (5) GM·테스트 맵은 지역 기본 세트로 둔다.
2. **지역 단위 작업**: 지역마다 procart 팔레트로 지형 재료·배경 4층·오브젝트 세트를 만들고, CL07 편집기로 해당 지역의 일반 맵 지형을 다시 설계한다. PQ 맵은 기존 퍼즐 지형을 유지하고 그림만 입힌다.
3. **몹**: 546종을 체형 레시피 계열과 등장 지역으로 묶는다. 같은 계열은 seed·팔레트로 변형하고, 색 변형은 셰이더 tint·팔레트 치환으로 만든다.
4. **NPC**: 배치된 285명을 역할별로 묶어 의상·헤어 변형 레시피로 만든다.
5. **장비**: 1520개 장비를 슬롯·레벨대·직업으로 시각 그룹(목표 200~300개)으로 묶어 그룹당 레시피 변형을 만든다.
6. **아이콘**: 2641개 아이템을 분류·등급별 아이콘 레시피로 만든다. 장비 아이콘은 장비 부위 그림을 자동 렌더할 수 있으면 그렇게 한다.
7. **스킬**: 149개 스킬의 아이콘과 이펙트를 직업 계열별 레시피로 만든다.
8. **Poe 잔액**: 원장에 남은 금액이 있으면 대상 후보(예: 초보자 지역 몹)와 예상 비용을 사용자에게 제시하고, 승인한 것만 Poe로 바꾼다. $20을 넘기지 않는다. 예산이 끝나면 그때 만들지 못한 대상을 `docs/poe-art-backlog.md`에 정리한다(6.4.7).
9. **진행 기록**: visual index의 출처별 집계(final/procart/fallback)를 매 작업 후 `CL26.md`에 갱신한다. 원작 캐릭터와 닮은 결과는 쓰지 않는다.

**검증**: `verify-assets.mjs`, `check-terrain.mjs`, 지형을 바꾼 맵의 content·도달 검사, 지역별 대표 스크린샷.

**완료 기준**: 플레이 가능한 모든 맵·몹·NPC·장비·아이콘·스킬이 `final` 또는 procart 그림이고 fallback이 0이다(남으면 목록과 사유를 기록한다). procart로 남은 항목 목록을 정식 그림 미완료 항목으로 `CL26.md`에 기록한다. 이 태스크가 끝나도 설계 문서의 P17에서는 임시 그림 교체가 남는다.

<a id="cl27"></a>
### CL27 — 성능 예산과 개선

**목적**: 정식 자산 기준 렌더·입력 성능을 측정하고 기준을 넘는 병목만 개선한다.

**잠정 예산**(기준 PC·브라우저를 `CL27.md`에 고정한다. 사용자 요구가 정해지면 갱신한다)

| 항목 | 목표 |
|---|---|
| 프레임 | 1366×768, 같은 화면 플레이어 100명·몹 50·드롭 200에서 60fps 유지, p99 frame time 25ms 이하 |
| draw call | 필드 장면 200 이하 |
| texture 메모리 | 384MB 이하 |
| 최초 다운로드 | 로그인 화면까지 gzip 6MB 이하 |
| 맵 이동 | 로컬 환경 자산 캐시 후 2초 이하 |
| 입력 반응 | 키 입력 → 화면 이동 시작 1 render frame 이내(예측) |

**구현 방법**

1. 개발 overlay에 frame time 분포·draw call·texture 수·JS heap·GC 횟수를 기록하고 CSV로 내려받는다.
2. Chrome Performance 프로파일과 `renderer.info`로 병목을 확인한 뒤에만 고친다. 예상 후보: 이름표 텍스트 재생성, 리그 계산, store 구독자의 불필요한 재렌더, 큰 JSON rule pack 파싱(→ Web Worker 파싱 또는 필요한 부분만 분리한 client pack), 큰 배경 텍스처.
3. 텍스처 압축(KTX2/Basis)은 측정에서 메모리 예산을 넘을 때만 도입한다.
4. Vite 청크: 로비/필드/캐시샵/GM/미니게임을 동적 import로 나눈다. 기존 500kB 경고를 없앤다.
5. 탭 복귀·저사양 옵션(이펙트 줄이기·배경 parallax 끄기·1x atlas 강제)을 둔다.

**검증**: 사전 측정은 개발 장면(`/play/?scene=perf`, 서버 없이 기록된 actor 분포 재생)과 정식 자산으로 수행해 결과와 환경을 기록한다. 실제 서버·여러 접속을 붙인 실측은 CL30(최종 E2E)에서 수행한다. 목표 미달은 미완료로 남긴다.

**완료 기준**: 개발 장면 기준 예산 측정값이 기록되고 목표를 충족하거나 미달 원인과 남은 작업이 기록된다.

<a id="cl28"></a>
### CL28 — 검증 hook·E2E 시나리오 작성과 진입점 전환

**목적**: 정식 클라이언트를 기본 진입점으로 전환하고, CL30에서 실행할 검증 hook·시나리오·시각 회귀 도구를 준비한다. 이 태스크는 시나리오를 실행하지 않는다.

**변경 파일**: `client/vite.config.ts`, `client/index.html`, `client/dev/index.html`, `client/scripts/verify-*.js`(goto URL), `client/scripts/game/*.js`(신규 시나리오), `client/src/game/debug/bridge.ts`, `README.md`, `docs/design-and-implementation-plan.md`, `docs/contracts.md` 5절.

**구현 방법**

1. 검증 hook: 정식 클라이언트는 `import.meta.env.MODE === "verification"`에서만 `window.sirupSagaGame = { session, world, inventory, … }` 읽기 전용 snapshot과 `data-testid` 속성을 제공한다. 운영 빌드에는 포함하지 않는다.
2. 신규 시나리오 `client/scripts/game/`:
   - 신규 계정 → 캐릭터 생성 → 채널 선택 → 사냥 → 레벨업 → 장비 착용 → NPC 퀘스트 → 상점 → 파티 → 교환 → 채널 변경 → 재접속.
   - 각 단계의 서버 확정 결과(store snapshot)와 화면 요소를 함께 확인한다.
3. 시각 회귀 도구: 대표 장면 12개(로그인·채널·캐릭터 선택·생성·마을·사냥터·PQ·NPC 대화·상점·인벤토리·교환·캐시샵)의 스크린샷을 찍어 기준 이미지와 픽셀 차이 비율을 보고하는 스크립트를 만든다. 기준 이미지는 CL30에서 처음 만든다.
4. 전환: `/` = 정식, `/dev/` = 기존 도구. 기존 스크립트의 `page.goto('http://127.0.0.1:25041/')`를 `/dev/`로 일괄 치환한다. 실행 확인은 CL30에서 한다.
5. 문서: README 실행 안내, contracts.md 5절의 브라우저 구조, 이 문서 체크.

**검증**: 빌드, 운영 빌드 결과물에 `window.sirupSagaGame`·`data-testid`가 없는지 검색, 기존 스크립트의 goto URL 치환 누락 검색, 시나리오 스크립트 구문 검사(`node --check`). 시나리오 실행은 CL30(최종 E2E)에서 한다.

**완료 기준**: `/`가 정식 클라이언트, `/dev/`가 기존 도구로 빌드되고, CL30에서 실행할 시나리오·hook·시각 회귀 도구가 준비되어 있다.

<a id="cl29"></a>
### CL29 — 조작감 물리 개정

**목적**: 원작과 비슷한 이동·점프 감각을 위해 서버와 브라우저가 공유하는 물리를 개정한다. D9에 따라 CL03 직후, CL07 맵 설계 전에 수행한다.

**배경**

- 현재 `sirupsaga-fixed-3`은 걷기 150px/s·점프 520px/s·중력 1500px/s²·낙하 상한 900px/s다(`PhysicsEngine.cs`, `client/src/features/world/physics.ts`).
- 키를 누르면 수평 속도가 즉시 최고값이 되고(`vx = input × WALK_SPEED`), 공중에서도 방향을 자유롭게 바꾼다. 원작의 묵직한 조작감은 지상 가감속과 제한된 공중 조작에서 나온다.
- 공개 클라이언트 재구현 소스에 원작 `Physics.img` 값으로 기록된 수치는 걷기 125px/s, 중력 2000px/s², 낙하 상한 670px/s, 점프 555px/s다([HeavenClient-Android `Physics.cpp` 주석](https://github.com/Joseph1010805/HeavenClient-Android/blob/master/Gameplay/Physics/Physics.cpp)). 원본 데이터로 직접 확인한 값이 아니므로 `inferred`로 기록한다.

**목표 수치**

| 항목 | 현재 | 개정 목표 | 근거 상태 |
|---|---|---|---|
| 걷기 최고 속도 | 150px/s | 125px/s | inferred(공개 소스) |
| 점프 초기 속도 | 520px/s | 555px/s | inferred(공개 소스) |
| 중력 | 1500px/s² | 2000px/s² | inferred(공개 소스) |
| 낙하 상한 | 900px/s | 670px/s | inferred(공개 소스) |
| 최고 점프 높이(계산값) | 약 90px | 약 77px | 위 값에서 계산 |
| 지상 가속·감속 | 즉시 | 정지→최고 속도 약 0.1초, 키를 떼면 약 0.08초에 정지 | 자체 결정, 영상 관찰로 조정 |
| 공중 수평 조작 | 자유 | 점프 순간 수평 속도를 유지하고 공중 입력은 약한 가속만(방향 반전 불가 수준) | 자체 결정, 영상 관찰로 조정 |
| 사다리·로프·수영 속도 | 100·100·90px/s | 영상 측정 전까지 유지 | provisional |

**변경 파일**: `src/Shared/SirupSaga.Physics/PhysicsEngine.cs`, `client/src/features/world/physics.ts`(경로 유지), `tools/SirupSaga.PhysicsTool/replay-corpus.json`, 영향받는 맵의 `content/` 지형(필요할 때만), `docs_working/verification/CL29.md`.

**구현 방법**

1. **상수와 알고리즘**: C#과 TS를 같은 정수 계산으로 함께 바꾼다. 수평 속도를 상태로 유지하고 substep마다 지상에서는 목표 속도 쪽으로 가속(정해진 고정소수 가속도), 입력이 없으면 감속한다. 공중에서는 현재 수평 속도를 유지하고 입력 방향으로만 작은 가속을 허용한다. 버전을 `sirupsaga-fixed-5`로 올린다(CL03 S7이 `fixed-4`).
2. **서버 기능 영향 확인**: 하스트 등 `SpeedPercent`/`JumpPercent`는 새 최고 속도·점프 속도에 그대로 곱한다. 포탈 거리·공격 범위·줍기 범위는 물리와 무관하므로 바꾸지 않는다. 몹 이동은 rule pack의 별도 속도를 쓰므로 범위 밖이다.
3. **replay corpus**: 기존 23개 케이스의 기대값을 새 버전으로 재생성하고, 가속 중 방향 전환·공중 방향 입력·착지 직후 이동·경사 가속 케이스를 추가한다. C#과 TS가 같은 결과를 내는지가 핵심이다.
4. **맵 도달성**: 최고 점프 높이가 약 13px 낮아진다. P12-G1 퍼즐 도달 검사와 일반 맵 도달 검사를 다시 실행한다. 도달할 수 없게 된 발판은 해당 맵의 지형을 고친다(콘텐츠 도구 경로, 맵별 기록). PQ 퍼즐의 정답 위치 규칙은 바꾸지 않는다.
5. **조작감 확인**: 개발 장면 `/play/?scene=physics`(서버 없이 공유 물리와 테스트 지형만 실행)에서 걷기·점프·낙하·경사·사다리를 조작하고, 원작 영상의 이동 거리·체공 시간과 비교한 측정값을 기록한다. 사용자에게 조작감을 확인받는다(R3).

**검증**(사전 검증)

- `verify-physics.mjs`, `dotnet run --project tools/SirupSaga.PhysicsTool`(C#/TS 동일 결과), `verify-prediction.mjs`.
- `SirupSaga.EventTool` 도달 검사(P12-G1 퍼즐 포함)와 일반 맵 도달 검사.
- 서버 빌드, `SirupSaga.RuntimeChecks`(SQLite) 이동 관련 검사.
- 실제 서버와 브라우저에서의 예측·보정 일치(P04 이동 시나리오)는 CL30(최종 E2E)에서 확인한다. 기존 P04 실행 근거는 `fixed-3` 기준이므로 새 버전에서 다시 수용해야 한다.

**완료 기준**: `sirupsaga-fixed-5`(R3 조정 후 `fixed-6`, [CL29 기록](../docs_working/verification/CL29.md))가 C#/TS 동일하고, 모든 운영 맵·PQ 퍼즐의 도달 검사가 통과하며, 조작감 측정값과 사용자 확인 결과가 `CL29.md`에 기록되어 있다.

<a id="cl30"></a>
### CL30 — 최종 E2E 통합 수용

**목적**: 사용자 결정(D7)에 따라 미뤄 둔 모든 E2E를 마지막에 한 번에 실행하여 정식 클라이언트와 서버의 실제 동작을 수용한다.

**선행**: CL00~CL28·CL31(CL29를 진행했다면 포함)의 구현과 사전 검증.

**환경**: README의 로컬 실행 절차를 따른다. SQLite는 `.runtime/` 격리 파일, MySQL은 환경 변수 `Database__Provider`·`Database__ConnectionString`과 검증 전용 DB를 쓴다. 비밀값을 출력·기록하지 않는다. Vite는 `--mode verification`으로 실행한다.

**실행 순서**

1. **기존 도구 회귀(`/dev/`)**: CL02의 대표 스크립트(`verify-inventory.js`, `verify-combat.js`, `verify-npc.js`, `verify-ability.js`)를 먼저 실행해 상태 추출 회귀를 확인한 뒤 나머지 기존 `verify-*.js`를 실행한다.
2. **정식 클라이언트 시나리오(SQLite)**: CL28의 신규 계정 → 캐릭터 생성 → 채널 선택 → 사냥 → 레벨업 → 장비 → NPC 퀘스트 → 상점 → 파티 → 교환 → 채널 변경 → 재접속 시나리오.
3. **태스크별 수용 목록**: 아래 표의 항목을 정식 UI 조작으로 실행한다.
4. **MySQL 반복**: 2·3을 MySQL provider로 반복한다.
5. **분산·장애**: `start-distributed.ps1` 두 노드에서 채널 변경·서버 이동·응답 유실·Gateway 종료·서비스 재시작을 실행한다.
6. **시각 회귀**: 대표 장면 12개의 기준 이미지를 만들고 사용자 확인을 받은 뒤 고정한다.
7. **실측 성능**: 실제 서버와 다중 접속(기존 bot과 브라우저)을 붙여 CL27 예산을 측정한다.

| 태스크 | E2E 수용 항목 |
|---|---|
| CL02 | 기존 도구 인벤토리·전투·NPC·능력 스크립트 통과(상태 추출 회귀 없음) |
| CL03 | 두 브라우저에서 서로의 방향·공격 모션·피해 숫자·치명타·레벨업·표정·말풍선 표시, 헛스윙 간격 거절 |
| CL07·CL08 | 다시 설계한 맵의 MapEnter 지형·이동·사다리·포탈이 설계와 같음 |
| CL10 | 두 브라우저 상호 표시·AOI 이탈/복귀·slot 재사용(P03) |
| CL11 | 경사·점프다운·사다리·포탈 왕복(P04) |
| CL12 | 사냥→보상→사망/부활(P05) |
| CL14 | 등록→생성→채널 선택→입장→퇴장→재로그인/재선택, 만석·점검 거절, 선택 누락 차단(P02) |
| CL16 | 수직 단면 사냥 시나리오 |
| CL17 | 동시 줍기·가득 찬 가방·강화 결과 응답 유실·재접속(P06), AP/SP 재전송·재접속(P08) |
| CL18 | 대표 퀘스트 시작→진행→보상→재로그인, NPC 택시(P07) |
| CL19 | 두 플레이어 초대/추방/재접속·채팅(P09) |
| CL20 | 교환·상점 동시 구매·확정 중 끊김(P10), 오목 정상 승패·과거 turn 요청(P14) |
| CL21 | 대표 PQ·리액터·배(P12) |
| CL22 | 구매 재전송·잔액 부족·보관함·펫 줍기(P13) |
| CL23 | 채널 이동·응답 유실·재입장·Gateway 종료(P11) |
| CL25 | 일반 계정 GM 접근 차단·공지 전파(P14) |
| CL27 | 실제 서버·다중 접속 실측 성능 |
| CL28 | 신규 시나리오 전체, 기존 스크립트 `/dev/` 전체, 시각 회귀 기준 확정 |

**결함 처리**: 실패하면 원인 태스크의 코드를 고치고, 그 태스크의 사전 검증과 실패한 시나리오를 다시 실행한다. 모든 수정이 끝나면 2~4단계를 한 번 더 전체 실행한다. 결과는 항목별 PASS/FAIL·환경·명령·알려진 제한으로 `docs_working/verification/CL30.md`에 남긴다.

**완료 기준**: 위 표의 모든 항목이 양 DB에서 PASS이고, 실패·미실행 항목이 남으면 CL30을 체크하지 않고 남은 항목을 기록한다.

<a id="cl31"></a>
### CL31 — three.js 절차적 임시 그림

**목적**: Q04-5에 따라 Poe 예산 밖의 그림을 만드는 6.7절 도구와 대상별 레시피를 만들고, 수직 단면(CL16)에 필요한 예산 밖 그림을 생성한다.

**선행**: CL04(atlas·manifest), CL05의 템플릿 JSON(`humanoid-parts-v1`·`mob-parts-v1` 칸 좌표·pivot). CL08·CL09·CL10이 이 결과를 쓰므로 그 전에 수행한다.

**변경 파일**: `tools/procart/{index.html,main.ts,render.mjs,palette.json,package.json}`, `tools/procart/recipes/{mob,humanoid,equip,terrain,background,object,icon,effect}.ts`, `tools/assets/build-visual-index.mjs`(출처 우선순위), `assets-src/art/procart-manifest.json`.

**구현 방법**

1. **렌더 페이지**: 레시피 ID·버전·seed·팔레트·출력 크기를 query나 JSON으로 받아 직교 카메라 장면을 만들고, 투명 배경으로 렌더한 뒤 PNG blob을 돌려준다. three.js는 클라이언트와 같은 버전을 쓴다.
2. **실행기**(`render.mjs`): Vite 개발 서버와 Chrome headless(`--use-angle=swiftshader`)를 띄워 작업 목록을 차례로 렌더한다. 2x PNG를 저장하고 `sharp`로 1x를 만들며 `procart-manifest.json`에 입력 hash와 출력 SHA를 기록한다. 입력 hash가 같으면 다시 렌더하지 않는다.
3. **공통 화풍**: 6.7의 toon 재질·inverted hull 외곽선·왼쪽 위 광원·팔레트를 공통 모듈로 둔다. CL05 승인 전에는 임시 팔레트를 쓰고, 승인 후 기준 이미지에서 뽑은 값으로 바꾼다.
4. **레시피**: 6.7 표의 8개 분류마다 레시피를 1개 이상 만든다. 부위 레시피는 템플릿 JSON의 칸 크기·pivot으로 출력해 Poe 부위 그림과 바꿔 끼울 수 있게 한다.
5. **수직 단면 대상 생성**: CL16 표의 procart 대상을 생성하고 visual index에 `procart:<recipe>@<version>` 출처로 등록한다.
6. **개발 장면**: `/procart/?gallery`에서 분류별 결과를 게임 배경 위·흰 배경·검은 배경에 나란히 보여준다.

**검증**

- 빌드(`tools/procart`).
- 같은 작업 목록을 두 번 렌더해 출력 SHA가 모두 같은지 확인한다. 다르면 atlas가 빌드마다 바뀌어 캐시가 무효화되므로 이 확인을 유지한다.
- `verify-assets.mjs`: procart 부위·sprite의 origin이 서버 anchor·템플릿 pivot과 같고 손상 PNG가 없다.
- 갤러리 스크린샷을 `docs_working/verification/images/CL31-*.png`로 남긴다. 외곽선이 끊기거나 가장자리에 검은 테두리(premultiplied alpha 오류)가 없는지 눈으로 확인한다.

**완료 기준**: 8개 분류의 레시피가 있고, 수직 단면의 예산 밖 대상이 procart 그림으로 생성되어 visual index에 등록되어 있으며, 재렌더 SHA가 같다. 이 그림은 임시 그림이며 정식 그림 완료로 보고하지 않는다.

<a id="cl32"></a>
### CL32 — 화면 이름에서 원작 지명 제거

**목적**: CL30에서 정식 UI 미니맵 제목에 원작 지명이 보이는 것을 확인했다(`Kerning 103000800 임시 맵`). AGENTS.md의 원작 이름 사용 금지와 충돌하므로, 사용자에게 보이는 모든 이름에서 원작 지명·고유명을 없앤다.

**선행**: 없음(CL30과 독립).

**결정(2026-10-06 사용자)**: 이벤트 맵 이름은 `<자체 이벤트 이름> <단계>`이며 mapId·"임시 맵" 문구를 뺀다. 이름 표는 `tools/content/display-names.mjs`다.

**현재 상태(2026-10-06 확인)**: `content/rules/maps.json`의 영문 섞인 맵 이름 203개 중 원작 지명이 든 것은 59개(`Kerning` 6·`Ludibrium` 23·`ZakumDeadMine` 30)다. 이름은 `tools/content/build-event-maps.mjs` 99행이 `${event.kind} ${mapId} 임시 맵`으로 만든다. 나머지 영문 이름(`GM` 35·`Q03` 49·`원본` 60)은 원작 고유명이 아닌 임시 이름이다. 이벤트 종류 식별자(`Kerning`·`Ludibrium`·`ZakumDeadMine`, `PersonalRewardKind.KerningPrize` 등)는 서버(`EventRules.cs`·`FrameEvent*.cs`·`*EventRepository.cs`)와 클라이언트(`game/state/event/eventRules.ts`)의 내부 enum·계약 이름으로도 쓰인다. 콘텐츠 JSON에는 `Henesys`·`Ellinia`·`Orbis`·`Perion`·`Lith Harbor` 같은 문자열도 남아 있다.

**변경 파일**: `tools/content/build-event-maps.mjs`(표시 이름 표), 필요하면 `tools/content/build-event-rules.mjs`·`build-npc-rules.mjs`, 재생성되는 `content/rules/{maps,event-maps,events,npcs}.json`, 클라이언트 표시 문구(`client/src/game/ui/**`).

**구현 방법**

1. 사용자에게 보이는 문자열을 전수 조사한다: 맵 `name`, 이벤트·NPC·퀘스트 대화문, 클라이언트 UI 문구. `grep -i "kerning\|ludibrium\|zakum\|henesys\|ellinia\|orbis\|perion\|lith harbor\|sleepywood\|el nath"`로 `content/rules/*.json`·`client/src/game/ui`를 본다.
2. 이벤트 표시 이름 표를 자체 한국어 이름으로 만든다(예: 지역 세트 이름 `항구 뒷골목 도시` 기반 "뒷골목 파티 퀘스트 1단계"). 맵 이름은 `<자체 이벤트 이름> <단계>` 형식으로 생성하고 `mapId`·"임시 맵" 문구를 빼거나 유지할지 사용자에게 확인한다.
3. 내부 식별자(enum·DB 값·protocol 이름)는 화면에 나오지 않으면 이번 태스크에서 바꾸지 않는다. 바꾸려면 protocol hash·DB 저장값·검증 스크립트가 함께 바뀌므로 별도 결정으로 남긴다.
4. 콘텐츠를 다시 만들고 content hash가 바뀌므로 맵 디자인 승격(`apply-map-design`)과 visual index가 새 hash를 따르는지 확인한다.

**검증**

- `node tools/content/verify-content.mjs`, `node tools/assets/verify-assets.mjs`, `npm --prefix client run build`, `dotnet build SirupSaga.slnx`.
- 위 1번 grep을 `content/rules/*.json`의 표시 필드와 `client/src/game/ui`에 다시 실행해 0건(내부 식별자는 제외 목록으로 명시).
- 정식 여정 `verify-sqlite-game-runtime` PASS. 시각 회귀 `node client/scripts/game/compare-visual.mjs`: pq 장면은 미니맵 제목이 바뀌므로 차이가 나면 화면을 확인한 뒤 사용자 확인으로 기준을 갱신한다.

**완료 기준**: 사용자에게 보이는 모든 이름·문구에 원작 지명·고유명이 없고, 내부 식별자를 남겼다면 그 목록과 이유가 기록(`docs_working/verification/CL32.md`)에 있다.

<a id="cl33"></a>
### CL33 — 상점 되팔기 가격

**목적**: CL30에서 모든 상점 판매가 서버 거절(`npc_sell_price_missing`)됨을 확인했다. 되팔기 가격 정책을 정하고 서버·콘텐츠·UI를 맞춘다.

**선행**: 없음. 정책은 원본 근거가 없으므로(아래) **사용자 결정이 필요하다**. 구현 전에 선택지를 제시하고 확정을 받는다.

**결정(2026-10-06 사용자)**: A안. 아이템별 판매가로 어느 상점에서나 판다. 산식은 [CL33 기록](../docs_working/verification/CL33.md)에 있다.

**현재 상태(2026-10-06 확인)**: `tools/content/build-npc-rules.mjs` 34행이 상점 항목을 `sellPrice: null`로 만든다("NX.Price 누락 가격은 판매를 거절한다"). 서버 `src/Shared/SirupSaga.Content/NpcRules.cs` 268~273행은 **그 상점 목록에 있는** 물건만, `SellPrice`가 있을 때만 사 준다. `content/rules/items.json`에는 아이템 가격 필드가 없다. 프로토콜 `NpcShopEntryView`에는 `CanSell`·`SellPrice`가 있지만 정식 UI `client/src/game/ui/windows/npc/NpcShop.tsx`는 가방의 모든 물건에 "판매" 버튼을 보인다(누르면 "판매할 수 없는 아이템입니다." 안내).

**변경 파일**: `tools/content/build-npc-rules.mjs`(또는 `build-item-rules.mjs`에 아이템 판매가), `src/Shared/SirupSaga.Content/{NpcModels.cs,NpcRules.cs}`, 재생성 `content/rules/{npcs,items}.json`, `client/src/game/ui/windows/npc/NpcShop.tsx`.

**구현 방법**

1. 정책 선택지를 사용자에게 제시한다. (A) 아이템별 판매가(원작처럼 상점과 무관하게 어느 상점에서나 판매, 판매가는 자체 산식 예: 장비 = 요구 레벨 기반, 기타 = 고정값) (B) 상점 목록 물건만 구매가의 일정 비율로 되사기(현재 서버 구조 유지). 산식과 비율은 "자체 결정"으로 콘텐츠에 근거 상태를 남긴다.
2. 확정한 정책으로 콘텐츠 빌드와 서버 규칙을 바꾼다. 퀘스트 물건·캐시 물건 등 판매 불가 분류를 명시한다.
3. 상점 UI는 판매할 수 없는 물건의 "판매" 버튼을 끄고 툴팁으로 이유를 보이며, 판매가를 행에 보인다.

**검증**

- `dotnet build SirupSaga.slnx`, `node tools/content/verify-content.mjs`, `npm --prefix client run build`.
- 판매 규칙 단위 검증(가능 물건 판매 시 메소 증가·가방 감소, 불가 물건 거절·자산 불변)을 기존 NPC 규칙 검증 위치(`tools/SirupSaga.NpcTool` 등)에 둔다.
- 정식 여정의 상점 단계를 "판매 성공 → 구매"로 되돌리고(현재는 거절 확인), `verify-<sqlite|mysql>-game-runtime` PASS. 기존 `verify-<db>-npc-runtime` PASS.

**완료 기준**: 확정 정책대로 판매가 되고, UI가 판매 가능 여부·가격을 서버와 같게 보이며, 정책의 근거 상태(자체 결정)가 기록(`docs_working/verification/CL33.md`)에 있다.

<a id="cl34"></a>
### CL34 — 기본 자연 회복과 초반 사냥 균형

**목적**: CL30 여정의 사냥 단계에서 Lv.1~3 캐릭터가 9~11번 쓰러졌다. 서버에 기본 자연 회복이 없고 달팽이 공격력이 추정값 12라 초반 사냥이 지나치게 어렵다. 기본 회복을 넣고 접촉 피해 근거를 확인한다.

**선행**: 없음. 회복량·주기는 원본 handler 수치가 없으므로 **사용자 결정이 필요하다**.

**결정(2026-10-06 사용자)**: 10초마다 idle/climb이면 HP·MP 최대치의 1/40(최소 1), 원본 서버 상한 HP 400·MP 1000. 이동·공격·사망 중에는 회복하지 않는다.

**현재 상태(2026-10-06 확인)**: 자연 회복은 패시브 6종(`AbilityPassiveRecoveryRules.cs`: `IsRecoveryPassive` 1000002·1110000·1210000·2000000·4100002·4200001, 10초 주기 Q03 자체 정책)만 있다. `FrameAbility.cs` 244~258행이 회복 timer를 예약하고 `AbilityExecutionRepository.CommitPassiveRecoveryAsync`가 receipt로 확정한다. 패시브가 없는 초보자는 회복이 0이다. `content/rules/combat.json`의 달팽이(100100)는 `physicalAttack: 12`, `status: inferred`다.

**변경 파일**: `src/Shared/SirupSaga.Content/AbilityPassiveRecoveryRules.cs`(기본 회복 규칙), `src/Server/SirupSaga.GameNode/FrameAbility.cs`(timer 예약), `src/Server/SirupSaga.Persistence/AbilityExecutionRepository.cs`, 필요하면 `content/rules/combat.json` 근거 갱신, `docs/source-analysis.md`.

**구현 방법**

1. 원본 근거를 다시 찾는다(`docs/source-analysis.md`, 원본 서버 소스의 HP/MP 회복 처리, 접촉 피해 산식과 방어력 감소). 근거와 추정을 구분해 기록한다.
2. 사용자에게 기본 회복 정책을 제시하고 확정받는다(예: 10초마다 서 있거나 사다리에 매달려 있을 때 HP `max(1, maxHp/40)`·MP `max(1, maxMp/40)`, 이동·공격·사망 중 정지). 기존 패시브 회복과 같은 timer·receipt 구조를 써서 중복 tick·오프라인 누적을 막는다(P08-S5 검증 방식 유지).
3. 접촉 피해는 근거가 확인되면 값을 고치고, 확인되지 않으면 값을 두고 "추정"으로 남긴다. 임의로 낮추지 않는다.

**검증**

- `dotnet build SirupSaga.slnx`, 회복 규칙 단위 검증(주기·상한·상태별 정지·중복 tick 차단), 기존 패시브 회복 검증이 그대로 PASS.
- 정식 여정 `verify-<sqlite|mysql>-game-runtime` PASS, 사냥 단계 사망 횟수를 전후 비교해 기록한다(검증 기준값으로 쓰지 않는다).
- 기존 `verify-<db>-ability-runtime`의 자연 회복 단계가 깨지지 않는지 확인한다.

**완료 기준**: 패시브 없는 캐릭터도 확정된 정책대로 쉬면 회복하고, 회복이 서버 확정(receipt)으로만 반영되며, 접촉 피해의 근거 상태가 기록(`docs_working/verification/CL34.md`)에 있다.

<a id="cl35"></a>
### CL35 — 경제 작업 revision 충돌 줄이기

**목적**: 경제 작업(교환·개인상점·위탁 등)은 월드 전체에 revision 하나를 쓰는 낙관적 동시성이다. CL30 여정에서 두 사람이 거의 동시에 교환 버튼을 누르면 늦은 쪽이 `economy_revision_conflict`("상태가 바뀌었습니다. 다시 시도하세요.")를 받았다. 서로 관계없는 작업끼리도 충돌하므로 사용자가 다시 누르는 일이 잦다.

**선행**: 없음. 서버 설계 변경이므로 방식을 사용자에게 확인한다.

**결정(2026-10-06 사용자)**: A안(서버가 작업 대상의 변경만 비교).

**현재 상태(2026-10-06 확인)**: `src/Server/SirupSaga.Persistence/EconomyRepository.cs` 126행 `Require(state.Revision==intent.ExpectedRevision,"economy_revision_conflict")`, 저장은 22행에서 월드 revision 비교 갱신. 클라이언트 `client/src/game/state/stores/EconomyStore.ts`는 Full의 `revision`을 `expectedRevision`으로 보낸다. 여정 스크립트는 충돌 안내를 받으면 다시 누르도록 되어 있다(`verify-game-journey.js`의 `tradeStep`).

**변경 파일**: `src/Server/SirupSaga.Persistence/{EconomyRepository.cs,EconomyTradeRepository.cs}`, 필요하면 경제 계약(`GameEconomyContracts.cs`)과 생성 protocol, `client/src/game/state/stores/EconomyStore.ts`.

**구현 방법**

1. 선택지를 제시한다. (A) 서버: 월드 revision 대신 작업이 건드리는 대상(교환 1건·판매 목록 1건·자산 소유자)의 revision만 비교한다. (B) 클라이언트: 충돌을 받으면 새 Full을 받은 뒤 사용자가 본 대상의 상태가 그대로일 때만 같은 의도를 새 operationId로 한 번 자동 재전송한다. A가 근본 해결, B가 작은 변경이다.
2. 확정 방식을 구현하고 멱등 receipt·중복 확정 방지(P10 검증)가 유지되는지 본다.

**검증**

- `dotnet build SirupSaga.slnx`, 기존 경제 DB 검증(`tools/SirupSaga.EconomyDbChecks`) PASS.
- `verify-<sqlite|mysql>-economy-runtime` PASS, 정식 여정 교환 단계에서 재시도 기록(`tradeLog`)이 모두 한 번에 `ok`인지 확인한다.
- 두 교환을 동시에 진행하는 검증을 추가해 서로 충돌하지 않는지 확인한다(이 검증이 없으면 A 방식 회귀를 놓친다).

**완료 기준**: 관계없는 경제 작업끼리 revision 충돌이 나지 않고, 같은 대상의 동시 작업만 충돌하며, 결과가 기록(`docs_working/verification/CL35.md`)에 있다.

<a id="cl36"></a>
### CL36 — 능력 요청 revision 경쟁 수정

**목적**: 기존 도구 능력 회귀(`verify-<db>-ability-runtime`)가 양 DB에서 실행마다 다른 직업 단계(130·310·410)에서 `ability_revision_conflict`로 멈춘다. 같은 캐릭터의 직전 작업(의자 `ChairOperations` 등)이 StatsRevision을 올리고, 그 갱신이 클라이언트에 닿기 전에 다음 능력 요청이 기대 revision을 옛 값으로 보낸다. 실제 플레이에서도 "상태가 바뀌었습니다" 안내로 보일 수 있는 경쟁이다.

**선행**: 없음. 수정 방식은 **사용자 결정이 필요하다**(아래 1번).

**결정(2026-10-07 사용자)**: 원인(값 변화 없는 의자 입장 초기화가 StatsRevision을 올림)을 확인한 뒤 서버 revision 불변 안으로 정했다. HP·MP를 바꾸지 않는 의자 작업은 StatsRevision을 올리지 않는다. 결과는 [CL36 기록](../docs_working/verification/CL36.md)에 있다.

**현재 상태(2026-10-07 확인)**: 근거는 [CL34 기록](../docs_working/verification/CL34.md) E2E 절. 클라이언트 `AbilityStore.ts` 126행이 `inventory.stats.statsRevision`·`snapshot.effectRevision`을 기대값으로 보내고, 서버는 `FrameAbility.AcceptAbility`(fresh 판정)와 `AbilityOperationRepository`(`ability_revision_conflict`)에서 비교한다. 변경 전 HEAD도 실행에 따라 PASS·FAIL이 갈린다.

**변경 파일**: `client/src/game/state/stores/AbilityStore.ts`(필요하면 `InventoryStore.ts`), `src/Server/SirupSaga.GameNode/FrameAbility.cs`, 필요하면 `src/Server/SirupSaga.Persistence/AbilityOperationRepository.cs`, `client/scripts/verify-ability.js`(기다림 조건만, 기대값 완화 금지).

**구현 방법**

1. 선택지를 제시하고 확정받는다. (A) 클라이언트: 자기 작업이나 서버 push로 대기 중인 자산 갱신이 있으면(같은 캐릭터의 마지막 영수증 revision이 아직 반영되지 않았으면) 다음 능력 요청을 그 반영 뒤에 보낸다. (B) 클라이언트: `*_revision_conflict`를 받으면 최신 Full을 받은 뒤 사용자가 본 대상이 그대로일 때만 새 operationId로 한 번 자동 재전송한다. (C) 서버: 기대 revision 대신 요청이 실제로 의존하는 값(배운 스킬·버프 instance·비용)만 비교한다. A가 원인 해결, B가 작은 변경, C가 근본이지만 범위가 크다.
2. 남긴 검증 DB(`SIRUP_KEEP_SQLITE` 같은 임시 계측은 커밋하지 않는다)로 실패 직전 작업 순서를 다시 확인하고 확정 방식을 구현한다.
3. 멱등 receipt·중복 시전 금지(P08 검증)가 유지되는지 본다.

**검증**

- `dotnet build SirupSaga.slnx`, `npm --prefix client run build`, `dotnet run --project tools/SirupSaga.AbilityTool`, `RuntimeChecks --ability-passive`.
- `verify-sqlite-ability-runtime`·`verify-mysql-ability-runtime`를 각각 3회 연속 PASS(간헐 실패를 놓치지 않도록 반복 횟수를 기록한다).
- 정식 여정 `verify-<sqlite|mysql>-game-runtime` PASS(AP 분배 단계 회귀 확인).

**완료 기준**: 기존 도구 능력 회귀가 양 DB에서 3회 연속 끝까지 PASS하고, 원인·방식·반복 결과가 `docs_working/verification/CL36.md`에 있다. CL30 1단계의 능력 항목을 함께 갱신한다.

<a id="cl37"></a>
### CL37 — 경제 회귀 "확정 응답 유실 뒤 재접속" 간헐 실패

**목적**: 기존 도구 경제 회귀가 `economy-trade-commit-lost-ack` 단계에서 가끔 30초 시간 초과로 멈춘다. 두 번째 플레이어가 확정 응답을 잃고 재접속한 뒤 채널 선택 화면에서 "서버 확정을 기다리는 중"으로 남는다.

**선행**: 없음.

**현재 상태(2026-10-07 확인)**: CL35 작업 중 SQLite에서 두 번 실패했고, 변경 전 HEAD에서도 같은 단계로 실패했다(`.runtime/cl3x/baseline-sqlite-economy.log`, Git 제외). 최종 배치는 양 DB PASS. 스크립트는 `client/scripts/verify-economy.js` 64~69행이다.

**변경 파일**: 원인에 따라 `client/src/game/state/stores/EconomyStore.ts` 또는 기존 도구 `client/src/features/economy/*`, 재접속 입장 흐름(`SessionStore.ts`), `src/Server/SirupSaga.Persistence/EconomyRepository.cs`(조회 경로), `client/scripts/verify-economy.js`(기다림 조건).

**구현 방법**

1. 실패를 재현한다(SQLite 반복 실행). 실패 시 두 번째 브라우저의 화면·상태 hook·서버 로그를 남겨 어느 기다림(재로그인·채널 선택·입장·영수증 조회)에서 멈추는지 확정한다.
2. 원인이 제품 결함(재접속 뒤 대기 작업 조회가 끝나지 않음 등)이면 제품을 고치고, 스크립트 기다림 조건 문제면 스크립트를 고친다. 기대값을 느슨하게 바꾸지 않는다.

**검증**

- `dotnet run --project tools/SirupSaga.EconomyDbChecks -- sqlite`·`mysql` PASS.
- `verify-sqlite-economy-runtime`·`verify-mysql-economy-runtime` 각각 5회 연속 PASS.

**완료 기준**: 원인이 기록되고(`docs_working/verification/CL37.md`) 양 DB 5회 연속 PASS다.

<a id="cl38"></a>
### CL38 — NPC 대사 자체 한국어화

**목적**: NPC 대사 본문은 원본 script의 영문 문장이며, CL32는 그 안의 지명·고유명만 바꿨다("head over to 초록 대륙"). 정식 클라이언트(한국어 UI)에서 영문·한글이 섞이고 원본 문장이 그대로 보인다.

**선행**: CL32. 범위와 방식은 **사용자 결정이 필요하다**.

**결정(2026-10-07 사용자)**: B안 전체. 원문 번역이 아닌 자체 문장으로 쓰고 분기·선택지·표기 토큰을 보존한다. 결과는 [CL38 기록](../docs_working/verification/CL38.md)에 있다.

**현재 상태(2026-10-07 확인)**: `content/rules/npcs.json` `scripts[].dialogue.nodes[].text`·`choices[].label` 1,883개(원작 이름은 0건). 대사는 `tools/content/compile-npc-dialogues.mjs`가 원본 script에서 만들고 `display-names.mjs`의 `localizeText`를 거친다. 서버 고정 문구 일부(`NpcTrainingRules.cs` 등)도 영문이다.

**변경 파일**: 새 대사 표(예: `assets-src/content/npc-dialogue-ko.json`, 노드 key → 자체 문장), 적용 도구(`apply-display-names.mjs`와 같은 후보→검사→승격 방식), `NpcTrainingRules.cs` 등 서버 고정 문구, `verify-content.mjs`.

**구현 방법**

1. 선택지를 제시한다. (A) 정식 클라이언트 맵에 실제 배치된 NPC의 대사만 먼저(대표 NPC·전직·택시·상점 안내 등) (B) 전체 1,883개 (C) 유지. 문장은 원문을 옮긴 번역이 아니라 같은 분기·선택지·`#` 표기(색·아이콘·`#L` 선택지)를 지키는 자체 문장으로 쓴다는 원칙도 함께 확인받는다.
2. 노드 key 단위 표를 만들고, 표기 토큰(`#b`·`#k`·`#L0#`·`#m…#`·`#t…#`·`#p…#`) 보존을 검사하는 적용 도구를 만든다. 선택지 개수·순서·분기 key는 바꾸지 않는다.
3. `verify-content.mjs`에 "번역 대상 범위의 대사에 영문 문장이 남지 않음"과 표기 토큰 보존 검사를 더한다.

**검증**

- `verify-content.mjs`(토큰 보존·범위 내 영문 0건), `dotnet run --project tools/SirupSaga.NpcTool`, NPC 대화 runtime(`verify-<db>-npc-runtime`) PASS.
- 정식 여정 PASS, 시각 회귀 npc-dialog 화면 확인(기준 갱신은 사용자 확인).

**완료 기준**: 확정 범위의 대사가 자체 한국어 문장이고 분기·선택지·표기 토큰이 보존되며, 범위 밖 대사 목록이 `docs_working/verification/CL38.md`에 있다.

<a id="cl39"></a>
### CL39 — 내부 식별자의 원작 이름 정리

**목적**: CL32는 화면에 나오지 않는 내부 식별자를 남겼다. 소스·DB·protocol에 원작 이름이 남아 있으므로 정리 여부를 결정한다.

**선행**: 없음. 정리 여부와 범위는 **사용자 결정이 필요하다**.

**결정(2026-10-07 사용자)**: B안. 이벤트·개인 보상 enum, 배 노선 id, receipt·effect 키, MaplePoints 열과 protocol 필드를 자체 이름으로 바꾸고 DB 저장값은 migration으로 변환한다. GM 명령 별칭과 원본 근거 필드는 남긴다.

**현재 상태(2026-10-07 확인)**: 목록은 [CL32 기록](../docs_working/verification/CL32.md) "남긴 내부 식별자" 표다 — `PartyEventKind.Kerning/Ludibrium/ZakumDeadMine/BalrogEasy`, `PersonalRewardKind.KerningPrize/ZakumKeys/ZakumDocuments`, 배 노선 id(`ElliniaOrbis` 등), receipt·effect 키(`balrog-boss`, `kerning-prize`, `ludi-box`, `kerning-square`), `CashAccounts.MaplePoints`·protocol `maplePoints`, GM 명령 별칭(`henesys`·`balrog` 등), 원본 근거 필드(`sourcePath`·`script`·`evidenceIds`).

**변경 파일**: 결정 범위에 따라 서버 enum·규칙(`EventRules.cs`·`FrameEvent*.cs`·`*EventRepository.cs`·`WorldAdminMapRepository.cs`), protocol과 생성 TS(`ProtocolTool generate`), DB migration(열 이름·저장된 키 값), 클라이언트(`eventRules.ts`·`EventStore.ts`), 검증 스크립트(`verify-event-ids.mjs`, P12·P14 스크립트), 콘텐츠 `events.json`.

**구현 방법**

1. 선택지를 제시한다. (A) 유지(원본 근거 필드는 원본 추적용이라 항상 유지) (B) 코드 식별자·protocol만 자체 이름으로(DB 저장값은 migration으로 변환) (C) GM 별칭까지 포함. 저장된 receipt 키·DB 값 변경은 기존 데이터 변환과 재시작 복구 검증이 필요하다는 점을 함께 알린다.
2. 확정 범위를 바꾸고 protocol hash·content hash·DB migration을 갱신한다.

**검증**

- `dotnet build`, `ProtocolTool check`, `verify-protocol`, `npm --prefix client run build`(이벤트 id 검사 포함), 이벤트·P14 DB 검사, 결정 범위에 해당하는 이벤트·커뮤니티 runtime 회귀 양 DB.
- 소스 grep으로 결정 범위 안 원작 이름 0건(원본 근거 필드는 제외 목록으로 명시).

**완료 기준**: 결정과 바꾼 범위·남긴 범위·migration 결과가 `docs_working/verification/CL39.md`에 있고 해당 회귀가 양 DB PASS다.

## 10. 검증 전략

<a id="v-pre"></a>
### 10.1 사전 검증(각 태스크에서 반드시 수행)

E2E를 마지막으로 미루더라도 다음은 해당 태스크에서 실행한다. 뒤로 미루면 결함 원인을 찾기 어렵거나 다음 작업이 진행되지 않기 때문이다.

| 종류 | 내용 | 해당 태스크 |
|---|---|---|
| 빌드 | `npm --prefix client run build`, 서버를 바꾸면 `dotnet build SirupSaga.slnx` | 모든 태스크 |
| 생성·정적 검사 | `ProtocolTool check`, `verify-protocol.mjs`, `verify-content.mjs`, `verify-assets.mjs`, `check-terrain.mjs` | DTO·콘텐츠·자산을 바꾼 태스크 |
| 순수 계산 검사 | 기존 `verify-*-projection.mjs`·`verify-prediction.mjs`·`verify-physics.mjs`와 10.3절 신규 검사 | 관련 코드를 바꾼 태스크 |
| 서버 프로세스 내부 검사 | 서비스·브라우저 없이 실행하는 `SirupSaga.RuntimeChecks`(SQLite)·`PhysicsTool`·`EventTool` 도달 검사·운영 content 로드 검사 | CL03, CL07, CL29 |
| 그림 생성 API 실제 호출 | 모델·요청·응답 확인과 생성·후처리·승인. 원장 합계 $20 이하 확인 | CL05, CL09, CL16(잔액이 있으면 CL26) |
| 절차적 그림 생성 | procart 렌더·재렌더 SHA 비교·갤러리 확인 | CL31, CL09, CL26 |
| 개발 장면 확인 | 서버 없이 Vite만 띄워 `/play/?scene=…`·`?editor`·`?rig` 화면을 브라우저로 열고 스크린샷을 남긴다. 그림·렌더 결과와 조작감은 화면을 봐야 판단할 수 있다 | CL06~CL15, CL26, CL27, CL29, CL31 |
| 승인용 로컬 실행 | 사용자 승인에 실제 플레이 화면이 필요할 때 로컬 서비스(SQLite)와 브라우저를 수동으로 띄워 캡처한다. 자동 시나리오·양 DB·장애 검증은 하지 않는다 | CL16 |

### 10.2 E2E(CL30에서 일괄 수행)

실제 API·Gateway·GameNode와 브라우저를 통과하는 자동 시나리오, SQLite/MySQL 양 provider, 서비스 재시작·crash·분산 인계, 시각 회귀 기준 확정, 실제 서버를 붙인 성능 측정이다. 각 태스크의 E2E 항목은 [CL30 수용 목록](#cl30)에 모여 있다.

### 10.3 새로 만드는 자동 검사

[단위 테스트 지침](../AGENTS.md)에 따라 "지우면 어떤 실제 버그를 놓칠까"에 답할 수 있는 검사만 만든다. 이 계획에서 새로 만드는 자동 검사는 다음뿐이다.

| 검사 | 잡는 결함 |
|---|---|
| `verify-session-machine.mjs` | 과거 세션 packet의 상태 오염, 무한 baseline 재요청, 버전 불일치 입장 |
| `verify-postprocess.mjs` | 키 색 테두리 잔여, 대상 내부 손실, 템플릿 자르기 어긋남 |
| `verify-rig-pose.mjs` | 좌우 반전 시 무기·장비 위치 어긋남, 모자 헤어 가림 오류 |
| `verify-targeting.mjs` | 잘못된 공격 대상 선택으로 인한 반복 서버 거절 |
| `verify-combat-events.mjs` | 피해 숫자·획득 메시지 중복 연출 |
| `verify-assets.mjs` | 자산 origin과 서버 anchor 불일치, 누락 참조, 손상 파일, 키 색 잔여 |
| `check-terrain.mjs` | 발판이 지형 그림으로 덮이지 않아 공중을 걷는 화면 |
| CL07 도달 검사 | 다시 설계한 맵에서 도달할 수 없는 발판·포탈 |
| CL03 RuntimeChecks 추가분 | 과거 generation 효과 적용, 헛스윙 연타, AOI 누출, 패킷 상한 초과 |

UI 컴포넌트 단위 테스트, 렌더러 mock 테스트, 생성 코드 재검사는 만들지 않는다. 화면 동작은 개발 장면 스크린샷(사전)과 실제 서버를 통과하는 브라우저 시나리오(CL30)로 확인한다. 그림 품질은 자동 검사로 판정하지 않고 사용자 승인(CL05·CL16)으로 판정한다.

## 11. 위험과 대응

| 위험 | 대응 |
|---|---|
| 생성 그림의 일관성 부족(같은 몹·캐릭터가 그림마다 다름) | 프레임 생성 대신 부위 생성 + cutout 리그, 승인된 기준 이미지를 모든 작업의 참조로 넣는다 |
| 부위 생성 템플릿 방식 실패 | CL09 첫 단계의 기술 검증과 대안(겹침 칸 확대·고정 팔다리)을 먼저 수행한다 |
| 투명 배경 미지원으로 인한 테두리 잡티 | 키 색 선택 규칙·despill·침식·자동 검사 |
| 원작 디자인과 닮은 결과(저작권) | 프롬프트에 원작 이름 금지, 독자 디자인 설명, 승인 시 유사성 검토 |
| 생성 비용이 $20을 넘음 | 커밋되는 사용 원장, 실행 전·요청마다 상한 확인, dry-run 예상 비용, 1K·Flash 우선, 후보 수 축소, 예산이 끝나면 procart로 전환 |
| 절차적 임시 그림이 정식 그림과 섞여 어색함 | 승인된 기준 이미지에서 뽑은 팔레트·외곽선·명암 단계 공유, CL16 승인 화면에서 함께 확인, 출처별 집계로 임시 그림 범위를 드러냄 |
| API 사양 변경(경로·모델 교체) | API 의존 코드 한 파일(`PoeImageClient.mjs`), 모델 ID를 설정 파일에 고정, 응답의 실제 모델 ID 기록 |
| API 키 유출 | 환경 변수만 사용, 로그·파일·출처 기록에 쓰지 않음, 검색으로 확인 |
| 물리 개정으로 점프 높이가 낮아져 기존 맵·PQ 퍼즐 발판에 도달할 수 없음 | CL29에서 도달 검사를 다시 실행하고 실패한 맵만 지형을 고친다. CL07 맵 설계는 개정된 물리로 한다 |
| 지형 개정이 서버 판정·퀘스트·PQ에 영향 | 맵 단위 개정, content·도달 검사, PQ 퍼즐 맵 제외 |
| 상태 로직 추출 중 기존 도구 회귀 | 기능 단위로 추출하고 같은 hook·DOM을 유지한다. projection 파일 경로를 바꾸지 않는다 |
| 브라우저 단축키 충돌(Ctrl+W, Alt) | 키 설정 변경, 전체화면 keyboard lock, 첫 실행 안내 |
| 표현용 AOI 이벤트의 대역폭 증가 | 프레임 batch·수신자별 상한·피해 합산, P15 부하 시나리오에 포함 |
| E2E를 마지막에 몰아서 실행하므로 통합 결함이 늦게 드러남 | 10.1절 사전 검증을 빠짐없이 수행하고, 서버를 바꾸는 CL03·CL07은 프로세스 내부 검사를 추가하며, CL16 승인용 로컬 실행에서 보인 결함은 즉시 고친다. CL30은 결함 수정·재실행 시간을 포함해 계획한다 |
| 서버 권위 계약 위반(UI 예측 확정) | 자산·HP·보상은 Full/revision 확정 후에만 표시한다는 규칙을 store 계층에서만 구현한다 |

## 12. 남은 불확실성

- Gemini 이미지 모델이 부위 템플릿을 얼마나 정확히 따르는지는 CL09 기술 검증 전까지 알 수 없다.
- Poe 예산 $20(2026-10-06 증액)으로는 약 270장(1K)만 만들 수 있어 전체 콘텐츠 대부분이 procart 임시 그림으로 남는다. 전체를 Poe로 만들려면 약 $270~$540(4,000~8,000장 추정)가 필요하며, 증액 여부는 사용자 결정이다.
- procart 그림이 Poe 그림과 한 화면에서 얼마나 어울리는지는 CL16 승인 전까지 알 수 없다.
- Poe의 요청 속도 한도와 참조 이미지 최대 장수는 확인하지 못했다. 요청별 비용을 `points_history`에서 가장 최근 항목으로 짝짓는 방식은 같은 계정의 동시 사용에 약하다.
- Poe는 Google 모델을 중계하는 서비스이므로, Poe가 모델을 교체·폐지하거나 단가를 바꾸면 결과와 비용이 달라진다. 응답의 실제 모델 ID를 `meta.json`에 기록해 변화를 감지한다.
- 원작 UI 크기·연출 타이밍은 원본 데이터가 없어 확인하지 못했다. 물리 수치는 공개 재구현 소스의 기록을 따르되 원본으로 확인하지 못했으므로 `inferred`다. 가감속·공중 조작 값은 자체 결정이며 CL29에서 영상 관찰로 조정한다.
- 아이템·몹·NPC 이름 대부분이 임시 문자열이다. 그림은 이름과 무관하게 계열로 만들 수 있지만, 이름 정리는 콘텐츠 작업으로 별도 진행해야 한다.
- 키 설정·창 위치의 서버 저장, 캐릭터 생성 능력치 주사위, 수리 API는 현재 서버 계약에 없다. 필요하면 별도 서버 태스크로 추가한다.
- 대상 사용자 수와 기준 PC 사양이 정해지지 않았다. CL27 예산은 잠정이다.
- 실제 서비스·브라우저 E2E는 마지막 CL30에서 처음 실행한다. 그 전까지 통합 결함이 드러나지 않을 수 있으며, CL30의 결함 수정 범위는 실행 전에는 알 수 없다.

## 13. 참고 자료

- [Poe 모델 목록](https://poe.com/api/models) — 모델 ID·입출력 형식·지원 인자. API로는 `GET https://api.poe.com/v1/models`
- [Gemini API 이미지 생성 문서](https://ai.google.dev/gemini-api/docs/image-generation) — 원 모델의 해상도·참조 이미지 수·SynthID 참고
- [HeavenClient-Android `Physics.cpp`](https://github.com/Joseph1010805/HeavenClient-Android/blob/master/Gameplay/Physics/Physics.cpp) — 원작 물리 값(walkSpeed 125, gravityAcc 2000, fallSpeed 670, jumpSpeed 555)을 기록한 공개 재구현 소스 주석
