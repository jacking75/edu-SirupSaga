<p align="center">
  <a href="docs/game-guide.html"><img src="docs/images/sirupsaga.webp" width="100%" alt="SirupSaga 타이틀 화면. 나무와 성이 보이는 숲속 필드"></a>
</p>

<h1 align="center">SirupSaga · C#으로 배우는 온라인 게임 서버</h1>

<p align="center">
  <strong>두 브라우저에서 함께 플레이하며 공격 판정부터 보상 저장까지 따라간다.</strong><br>
  C# · .NET 11　/　TypeScript · three.js　/　WebSocket · MemoryPack　/　SQLite · MySQL
</p>

<p align="center">
  <a href="docs/game-guide.html"><strong>게임 화면 안내서</strong></a>　·　
  <a href="#로컬-실행">로컬 실행</a>　·　
  <a href="#게임-통신-흐름">게임 통신 흐름</a>　·　
  <a href="#서버-구조">서버 구조</a>　·　
  <a href="#첫-코드-실습">첫 코드 실습</a>　·　
  <a href="#학습-순서">학습 순서</a>　·　
  <a href="#검증">검증</a>
</p>

## 어떤 게임인가

시럽 사가는 브라우저에서 즐기는 **2D 횡스크롤 온라인 RPG**다. 캐릭터를 만들어 숲 마을에 들어가고, 포탈을 지나 몬스터를 사냥한다. 전리품을 상점에 팔거나 같은 채널에서 만난 플레이어와 파티를 맺고 아이템을 교환할 수 있다.

| 캐릭터 선택 | 마을 근교 사냥터 | NPC 상점 |
|:---:|:---:|:---:|
| [![캐릭터를 고르고 능력치를 확인하는 화면](docs/images/character.webp)](docs/images/character.webp) | [![사냥터의 발판과 몬스터](docs/images/hunting.webp)](docs/images/hunting.webp) | [![상품 목록과 가방을 나란히 보는 상점](docs/images/shop.webp)](docs/images/shop.webp) |

**[스크린샷 28장으로 게임 둘러보기 →](docs/game-guide.html)**　로그인과 채널 선택부터 캐릭터 생성, 필드 입장, 사냥과 교환까지 실제 화면으로 설명한다. 저장소를 내려받은 뒤 `docs/game-guide.html`을 브라우저에서 열면 서버 없이 볼 수 있다.

## 어디서 시작할까

| 하고 싶은 일 | 첫 단계 | 이어서 볼 자료 |
|---|---|---|
| **직접 플레이하기** | [로컬 실행](#로컬-실행)으로 두 창에서 만난다 | [실습 환경과 문제 해결](docs/education/environment.md) |
| **서버 개발 배우기** | [9장짜리 기술서](docs/book/index.html)에서 한 번의 공격을 따라간다 | [학습 순서](#학습-순서) · [설계 참고서](docs/book/design-guide.html) |
| **코드 추적하기** | [첫 코드 실습](#첫-코드-실습)에서 보상 중복을 확인한다 | [코드 지도](docs/education/code-map.md) · [콘텐츠별 처리 흐름](docs/education/content-flows.md) |

기술서도 내려받은 저장소에서 `docs/book/index.html`을 열어 읽는다. 교육판은 서버의 동작을 실습할 수 있도록 구성했다. 일부 그래픽과 콘텐츠는 임시 상태다.

## 로컬 실행

Windows에서 **.NET 11 SDK**와 Node.js 26을 준비한 뒤 저장소 루트에서 PowerShell을 연다. [기본 실습 환경](docs/education/environment.md)은 SQLite와 GameNode 한 개로 구성한다.

```powershell
dotnet build SirupSaga.slnx
npm.cmd --prefix client ci
```

> [!WARNING]
> **처음 실행할 때만 실습 DB를 초기화한다.** 아래 명령은 `.runtime/sirupsaga-p02.sqlite`를 지우고 다시 만든다. 기존 캐릭터를 유지하려면 이 단계를 건너뛴다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/reset-practice-db.ps1
```

서버와 브라우저 클라이언트를 시작한다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-local.ps1 -NoBuild
npm.cmd --prefix client run dev
```

1. [로컬 클라이언트](http://127.0.0.1:25041/)를 일반 창과 시크릿 창에서 열고 **시작하기 → 계정 만들기**로 서로 다른 계정을 만들어 로그인한다.
2. 같은 월드와 채널을 직접 선택한다. 각 창에서 캐릭터를 만들고 이름을 선택한 뒤 **게임 시작**을 누른다. 가까이에서 한쪽 캐릭터를 움직여 다른 창에서도 보이는지 확인한다.
3. 캐릭터를 UI에서 퇴장시켜 저장한 뒤 Vite를 `Ctrl+C`로 종료한다. 아래 명령으로 서버를 종료한다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/stop-local.ps1
```

시작에 실패하면 `.runtime`의 서비스별 로그와 포트 점유를 확인한다. [시작 스크립트](tools/start-local.ps1)는 프로세스별 상태를 확인하고, [종료 스크립트](tools/stop-local.ps1)는 실행 기록과 대조해 해당 프로세스를 종료한다. 그래프 실행과 비교하려면 서버를 종료한 뒤 시작 명령에 `-FrameMode Single`을 추가한다.

<details>
<summary>개발 화면과 로컬 데모</summary>

[개발 도구](http://127.0.0.1:25041/dev/)에서 콘텐츠를 확인한다. 개발 서버의 `/?scene=physics` 등으로 개별 장면을 열 수 있다. 별도 SQLite를 사용하는 초대판은 다른 로컬 서비스를 종료한 뒤 `node tools/start-local-demo.mjs`로 실행한다.

</details>

<details>
<summary>두 노드 분산 실행과 MySQL 설정</summary>

![로그인 후 채널을 선택하고 입장권으로 게임에 접속하는 과정](docs/diagrams/08-channel-entry.png)

단일 노드와 Vite를 종료하고 새 PowerShell 창에서 진행한다. 다음 예시는 별도 SQLite 파일을 사용한다. 두 GameNode는 각각 채널 1과 2를 맡아 시작한다. 채널을 바꿀 때 WebSocket 연결은 유지되지만 캐릭터의 상태를 변경할 권한은 다른 노드로 넘어간다.

```powershell
$env:Database__Provider = 'Sqlite'
$env:Database__ConnectionString = "Data Source=$(Join-Path $PWD.Path '.runtime\sirupsaga-distributed.sqlite')"
dotnet src/Server/SirupSaga.Api/bin/Debug/net11.0/SirupSaga.Api.dll --migrate
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-distributed.ps1 -NoBuild
npm.cmd --prefix client run dev
```

모든 프로세스는 같은 DB 설정을 사용한다. 각 노드는 시작할 때마다 실행 인스턴스를 구분하는 식별자를 등록한다. 분산 환경에서 만든 캐릭터는 DB에 경로 정보가 남으므로 다음 접속 때도 분산 환경을 사용한다. 종료할 때는 UI에서 퇴장한 뒤 `tools/stop-local.ps1`을 실행한다.

이동 중 연결이 끊기면 월드·캐릭터와 이미 확정된 목적 채널을 다시 선택한다. 목적지 노드가 종료됐다면 `선택 채널의 이동 복구`를 사용한다. 서버는 원래 이동 요청(`TransferId`)이 해당 계정의 것인지, 새 Gateway 세션에 일회용 복구 권한이 있는지 확인한다. 정상 퇴장 뒤에는 `선택 채널 입장`을 사용한다.

MySQL로 분산 검증할 때는 먼저 `Get-Service MySQL84`로 상태를 확인하고 중지 상태라면 `Start-Service MySQL84`로 시작한다. 위 SQLite 설정 두 줄을 MySQL 설정으로 대체한다. `Database__Provider`는 `MySql`로 지정하고 `Database__ConnectionString`은 `UseAffectedRows=false`를 포함해 환경에서 제공한다. 비밀값을 파일·명령 출력·Git에 기록하지 않는다.

</details>

## 게임 통신 흐름

공격 키를 누르면 누가 피해량을 정할까? 브라우저가 보낸 공격 요청은 **Gateway**를 거쳐 현재 맵을 담당하는 게임 서버 **GameNode**에 도착한다. GameNode가 공격이 닿았는지 판정하고 피해량을 계산한다. 브라우저는 돌아온 결과로 몬스터의 체력 표시를 갱신한다.

![플레이어가 채널을 직접 선택하면 브라우저가 API에서 입장권을 받는다. 입장 후 공격 요청은 WebSocket으로 Gateway에, 내부 TCP로 GameNode에 전달된다. 피해량과 남은 체력은 반대 방향으로 돌아온다.](docs/diagrams/12-game-communication.svg)

그림의 3단계를 코드로 따라가려면 [브라우저의 AttackUse 전송](client/src/game/net/commands.ts) → [Gateway의 메시지 중계](src/Server/SirupSaga.Gateway/GatewaySession.cs) → [GameNode의 AttackResult 생성](src/Server/SirupSaga.GameNode/FrameCombat.cs) → [브라우저의 결과 수신](client/src/game/app/GameClient.ts) 순으로 읽는다.

## 서버 구조

기본 실습에서는 API, Gateway, GameNode를 한 PC에서 실행한다. 분산 실습에서는 World가 각 맵을 담당하는 GameNode를 관리한다. [두 구성의 차이](docs/education/architecture.md)를 확인할 수 있다.

<details>
<summary>전체 배포 설계도 펼치기</summary>

![브라우저에서 API와 Gateway를 거쳐 맵을 담당하는 GameNode로 연결되는 서버 배치](docs/diagrams/07-deployment.png)

</details>

| 읽을 곳 | 맡은 일 | 핵심 기술 |
|---|---|---|
| [브라우저](client/src/game/) · [GameSocket](client/src/game/net/GameSocket.ts) | 입력을 보내고 서버가 확정한 상태를 화면에 반영한다 | TypeScript, three.js |
| [API](src/Server/SirupSaga.Api/) · [Gateway](src/Server/SirupSaga.Gateway/) | 로그인, 입장권 확인, 연결과 메시지 중계를 담당한다 | ASP.NET Core, WebSocket |
| [Protocol](src/Shared/SirupSaga.Protocol/) · [Transport](src/Server/SirupSaga.Transport/) | 클라이언트와 서버의 메시지 형식, 서버 사이 전송 규칙을 정의한다 | MemoryPack, TCP |
| [GameNode](src/Server/SirupSaga.GameNode/) · [Framework](src/Framework/) | 한 틱의 이동·전투를 계산하고 플레이어별로 보낼 결과를 만든다 | C# · .NET 11, 태스크 그래프 |
| [World](src/Server/SirupSaga.World/) · [Persistence](src/Server/SirupSaga.Persistence/) | 맵의 소유권을 조정하고 인계와 캐릭터 상태를 기록한다 | SqlKata, SQLite, MySQL |

<details>
<summary>한 틱에서 누가 상태를 바꾸는가?</summary>

[FrameRuntime.cs](src/Server/SirupSaga.GameNode/FrameRuntime.cs)를 읽을 때는 각 단계에서 **누가 어떤 상태를 쓸 수 있는지** 표시해 보자. 여기서 틱은 서버가 입력을 모아 게임 세계를 한 번 갱신하는 단위다.

| 단계 | 한 틱에서 하는 일 |
|---|---|
| 0 · 준비 | 이번 틱의 입력을 확정하고 입장·퇴장과 이전 I/O의 완료 결과를 반영한다. |
| A · 비공간 처리 | 인벤토리, 대화, 파티처럼 위치와 무관한 작업이 변경할 대상을 정한다. |
| B · 공간 계산 | 섹션과 인접 영역의 작업이 충돌하지 않도록 이동, AI, 전투를 계산한다. |
| C · 이동 반영 | 경계를 넘은 객체를 새 섹션의 목록에 반영한다. |
| D · 결과 전달 | 각 플레이어에게 보이는 상태의 변화와 저장할 데이터를 준비해 큐에 넣는다. |

DB와 네트워크 I/O는 게임 계산 밖에서 수행한다. 저장이 끝나기 전에 플레이어가 다른 맵으로 이동할 수도 있다. [IoCompletionBridge.cs](src/Server/SirupSaga.GameNode/IoCompletionBridge.cs)와 [분산 인계 코드](src/Server/SirupSaga.GameNode/FrameTransfer.cs)를 함께 읽으며 늦게 도착한 결과를 어느 시점에 받아들일지 확인한다.

</details>

## 첫 코드 실습

몬스터를 쓰러뜨린 직후 연결이 끊겼다. 서버는 이미 경험치를 저장했지만 플레이어는 응답을 받지 못했다. **다시 접속했을 때 경험치가 사라지거나 두 번 지급되지 않게 하려면 어떻게 해야 할까?**

[전투 DB 검사](tools/SirupSaga.CombatDbChecks/Program.cs)에서 `kill_receipts`를 검색한다. 바로 위에서 같은 보상 요청을 네 번 동시에 보낸다.

```csharp
var concurrent = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.CommitKillRewardAsync(kill, rules)));
```

네 호출이 모두 성공했다고 가정하자. 반환값 네 개가 같다는 사실만으로 경험치가 한 번만 올라갔다고 판단할 수 있을까? 다음 순서로 코드를 읽으며 답을 확인한다.

| 순서 | 열어 볼 코드 | 확인할 질문 |
|---|---|---|
| 1 | [FrameCombat.cs](src/Server/SirupSaga.GameNode/FrameCombat.cs)에서 `new KillRewardCommand` | 어떤 공격에 대한 보상인지, 어느 지급 요청을 다시 조회해야 하는지 각각 어떤 ID로 구분하는가? |
| 2 | [CombatRepository.cs](src/Server/SirupSaga.Persistence/CombatRepository.cs)에서 `CommitKillRewardAsync` | 이미 처리한 결과를 담은 영수증을 트랜잭션 밖과 안에서 왜 두 번 조회하는가? |
| 3 | [전투 DB 검사](tools/SirupSaga.CombatDbChecks/Program.cs)에서 `growth_once` | 네 응답을 받은 뒤 DB에서 캐릭터를 다시 읽어 어떤 값을 검사하는가? |

<details>
<summary>해설과 다음 실험</summary>

`AttackId`는 공격을, `KillRewardId`는 처치 보상 처리를 식별한다. 응답을 받지 못한 쪽은 원래 보상 ID로 저장된 결과를 조회할 수 있다. 같은 작업을 여러 번 요청해도 상태가 한 번 처리한 것과 같도록 만드는 성질을 **멱등성**이라고 한다.

동시에 들어온 요청은 첫 조회에서 모두 영수증을 찾지 못할 수도 있다. 그래서 트랜잭션 안의 재확인과 이후 쓰기 충돌 처리까지 읽어야 한다. 검사는 네 응답의 보상 ID와 참여자·드롭 수를 확인한 뒤, 첫 캐릭터를 DB에서 다시 읽어 레벨 2, 남은 경험치 3, 능력치 변경 버전 1인지 확인한다. 이 값은 해당 실습 데이터의 기대값이다.

다음에는 같은 보상 ID로 지급량을 바꾼 경우와 같은 공격에 새 보상 ID를 붙인 경우를 비교한다. 검사에서 각각 `combat_payload_conflict`와 `attack_reward_conflict`를 기대하는 이유를 설명해 보자.

</details>

## 학습 순서

아래는 [기술서](docs/book/index.html)의 차례에 맞춘 소스 탐색 순서다. 링크는 지금 읽을 수 있는 설계 문서와 코드로 연결된다.

| 장 | 학습 주제 | 읽기 시작할 곳 |
|---|---|---|
| 1 | 두 브라우저가 같은 세계를 보는 과정 | [서버 구조와 배치도](docs/server-architecture.md) |
| 2 | 로그인, 채널 선택과 입장권 | [입장 요청](src/Server/SirupSaga.Gateway/AdmissionApi.cs) |
| 3 | 패킷 전송과 느린 수신자 처리 | [연결별 송신 큐](src/Server/SirupSaga.Gateway/NodeLane.cs) |
| 4 | 태스크 그래프와 상태 소유권 | [프레임 실행](src/Server/SirupSaga.GameNode/FrameRuntime.cs) |
| 5 | 이동 판정과 관심 영역(AOI) | [이동 처리](src/Server/SirupSaga.GameNode/FrameMovement.cs) · [공유 물리](src/Shared/SirupSaga.Physics/) |
| 6 | 공격 판정과 처치 보상 | [전투 계산](src/Server/SirupSaga.GameNode/CombatSystem.cs) |
| 7 | 트랜잭션, 재시도와 중복 지급 방지 | [전투 저장소](src/Server/SirupSaga.Persistence/CombatRepository.cs) |
| 8 | 맵 인계와 장애 복구 | [분산 인계 저장소](src/Server/SirupSaga.Persistence/DistributedTransferRepository.cs) |
| 9 | 프레임 지연과 작업 편중 측정 | [프레임 성능 기록](src/Server/SirupSaga.GameNode/FramePerformance.cs) |

## 검증

첫 실습의 보상 처리를 확인할 때는 저장소 루트에서 다음 명령을 실행한다. [검사 코드](tools/SirupSaga.CombatDbChecks/Program.cs)의 `growth_once`와 두 가지 충돌 케이스를 대조한다.

```powershell
dotnet run --project tools/SirupSaga.CombatDbChecks
```

<details>
<summary>프로토콜·게임 규칙·DB·브라우저 검증 명령</summary>

공개 DTO를 변경하면 `dotnet run --project tools/SirupSaga.ProtocolTool -- generate`로 TypeScript와 manifest를 생성한 뒤 `check`로 비교한다. 일반 C# 빌드는 별도 `obj/typescript`를 사용한다. 아래 명령은 검증 대상에 맞춰 선택한다. MySQL 검사는 위의 서비스와 전용 검증 DB 생성 권한을 먼저 확인한다.

```powershell
node tools/content/verify-content.mjs
node tools/verify-framework.mjs
dotnet run --project tools/SirupSaga.ProtocolTool -- check
node tools/verify-protocol.mjs
dotnet run --project tools/SirupSaga.RuntimeChecks --artifacts-path artifacts/runtime-build
dotnet run --project tools/SirupSaga.DbTool -- verify-sqlite
dotnet run --project tools/SirupSaga.DbTool -- verify-mysql
npm.cmd --prefix client run build
node tools/verify-physics.mjs
dotnet run --project tools/SirupSaga.MovementTool
dotnet run --project tools/SirupSaga.CombatTool
dotnet run --project tools/SirupSaga.CombatDbChecks -- mysql
dotnet run --project tools/SirupSaga.AbilityTool
dotnet run --project tools/SirupSaga.AbilityDbChecks -- sqlite
dotnet run --project tools/SirupSaga.AbilityDbChecks -- mysql
```

MySQL 검사는 실습 전용 환경에서 실행한다. 예를 들어 전투 DB 검사는 `sirupsaga_combat_verify_<random>` DB를 생성해 사용한 뒤 정리한다. 느린 연결의 동작은 로컬 서비스를 실행한 상태에서 `node tools/verify-transport.mjs --slow`로 확인한다.

브라우저 여정은 `dotnet run --project tools/SirupSaga.DbTool -- verify-sqlite-game-runtime`으로 검사한다. MySQL은 `verify-mysql-game-runtime --connection-env <환경 변수 이름>`을 사용한다. 이 도구는 격리 DB와 서비스, Vite를 시작하고 playwright-cli로 [게임 여정](client/scripts/game/verify-game-journey.js)을 실행한다. playwright-cli는 `npm install -g @playwright/cli`로 설치하거나, 다른 곳에 설치했으면 환경 변수 `SIRUP_PLAYWRIGHT_CLI`에 `playwright-cli.js`의 경로를 지정한다. 로컬 서비스와 포트가 겹치지 않게 한다. 시각 회귀는 `node client/scripts/game/compare-visual.mjs`로 [기준 화면](docs/verification/visual-baseline/)과 비교한다.

</details>

## 설계와 출처

- [서버 설계](docs/server-architecture.md)와 [서버·프로토콜·DB 계약](docs/contracts.md)에서 각 구성 요소의 경계를 확인할 수 있다. 교육판에서 실제로 확인한 범위는 [검증 기록](docs/education/verification.md)에 정리했다.
- [Mmo 프레임워크 고지](src/Framework/LICENSE)와 [Valhalla 고지](third-party/Valhalla/LICENSE)를 보존한다. 게임 데이터, 그림, 음원, 책에 쓰는 자료의 출처와 배포 조건은 [배포 판정표](docs/education/distribution.md)에 정리했다. 자체 코드는 [LICENSE](LICENSE), 원고와 그림·음원·영상은 [LICENSE-CONTENT.md](LICENSE-CONTENT.md)를 따른다.

<details>
<summary>교육판 판본과 검증 환경</summary>

| 항목 | 내용 |
|---|---|
| 판 | 교육판 초판(2026-12-26) |
| 초판 기준 커밋 | `866ec080`. 현재 실습 명령과 빌드 경로는 .NET 11 기준이다 |
| 현재 빌드 | .NET 11 SDK 11.0.100으로 솔루션을 빌드했다. 실행·성능·안정성 검증은 이전 버전의 [검증 기록](docs/education/verification.md)에 있다 |
| 지원 범위 | PC 한 대의 단일·분산 구성. Windows 외 OS, Node.js 22, 여러 호스트, MySQL 부하는 확인하지 않았다 |
| 확인된 한계 | [정오표의 알려진 한계](docs/book/errata.html), [검증 기록](docs/education/verification.md)의 실행하지 못한 것 |

기술서 원고의 초안은 AI 코딩 도구가 작성했고 사람의 감수를 거치지 않았다.

</details>
