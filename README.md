# SirupSaga — C#으로 배우는 온라인 게임 서버

몬스터를 쓰러뜨린 직후 연결이 끊겼다. 서버는 이미 경험치를 저장했지만 플레이어는 응답을 받지 못했다. **다시 접속했을 때 경험치가 사라지거나 두 번 지급되지 않게 하려면 어떻게 해야 할까?**

SirupSaga는 2D 횡스크롤 온라인 RPG의 서버와 브라우저 클라이언트를 함께 읽으며 이런 문제를 공부하는 저장소다. 게임 서버 개발을 준비한다면 하나의 요청이 지나가는 경로부터 따라가 보자. 현업 개발자라면 같은 요청이 겹치거나 맵을 담당하는 서버가 바뀌는 순간에 어떤 보장이 필요한지 살펴보자.

[첫 코드 실습](#첫-코드-실습) · [게임 통신 흐름](#게임-통신-흐름) · [서버 구조](#서버-구조) · [학습 순서](#학습-순서) · [로컬 실행](#로컬-실행) · [검증](#검증)

## 어디서 시작할까

| 경로 | 처음 열 것 | 얻는 것 |
|---|---|---|
| **책 읽기** | 저장소를 받은 뒤 [docs/book/index.html](docs/book/index.html)을 브라우저로 연다 | 공격 한 번이 저장되기까지를 9장의 그림·단계별 순서도·해설 코드로 따라간다. 자기 게임을 만들 때는 [설계 참고서](docs/book/design-guide.html)를 편다. 서버 없이 파일로 읽는다(스크립트가 꺼져 있어도 내용이 모두 보인다) |
| **실습 시작** | [실습 환경](docs/education/environment.md) → 아래 [로컬 실행](#로컬-실행) → [실습 도구](tools/SirupSaga.PracticeClient/Program.cs) | 두 창 접속, 공격 추적, 장애 재현, 부하 측정 |
| **서버 코드 탐색** | [코드 지도](docs/education/code-map.md) → [구조](docs/education/architecture.md) → [콘텐츠 흐름](docs/education/content-flows.md) | 요청 경로의 실제 타입·메서드·실행 주체·실패 책임 |

> **교육판**은 [9장짜리 HTML 기술서](docs/book/index.html)로 정리했다. 무엇을 실행해 확인했고 무엇을 확인하지 못했는지는 [검증 기록](docs/education/verification.md), 사용 조건과 판정 근거는 [배포 판정표](docs/education/distribution.md)에 있다. 소스 코드와 게임 데이터는 [MIT](LICENSE)이고, 원고와 그림·음원·영상의 권리는 [저작권자에게 있다](LICENSE-CONTENT.md). 원고의 초안은 AI 코딩 도구가 작성했고 사람의 감수를 거치지 않았다.

## 판본

| 항목 | 내용 |
|---|---|
| 판 | 교육판 초판(2026-12-26) |
| 기준 커밋 | `866ec080`. 책의 코드 발췌와 실습 명령이 이 코드와 맞는다 |
| 검증 환경 | Windows 11, .NET SDK 10.0.4xx(런타임 10.0.14), Node.js 26, Edge, SQLite, MySQL 8.4 |
| 지원 범위 | PC 한 대의 단일·분산 구성. Windows 외 OS, Node.js 22, 여러 호스트, MySQL 부하는 확인하지 않았다 |
| 확인된 한계 | [정오표의 알려진 한계](docs/book/errata.html), [검증 기록](docs/education/verification.md)의 실행하지 못한 것 |

## 첫 코드 실습

### 같은 처치 보상을 네 번 요청하면 어떻게 될까?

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

## 게임 통신 흐름

공격 키를 누르면 누가 피해량을 정할까? 브라우저가 보낸 공격 요청은 **Gateway**를 거쳐 현재 맵을 담당하는 게임 서버 **GameNode**에 도착한다. GameNode가 공격이 닿았는지 판정하고 피해량을 계산한다. 브라우저는 돌아온 결과로 몬스터의 체력 표시를 갱신한다.

![플레이어가 채널을 직접 선택하면 브라우저가 API에서 입장권을 받는다. 입장 후 공격 요청은 WebSocket으로 Gateway에, 내부 TCP로 GameNode에 전달된다. 피해량과 남은 체력은 반대 방향으로 돌아온다.](docs/diagrams/12-game-communication.svg)

그림의 3단계를 코드로 따라가려면 [브라우저의 AttackUse 전송](client/src/game/net/commands.ts) → [Gateway의 메시지 중계](src/Server/SirupSaga.Gateway/GatewaySession.cs) → [GameNode의 AttackResult 생성](src/Server/SirupSaga.GameNode/FrameCombat.cs) → [브라우저의 결과 수신](client/src/game/app/GameClient.ts) 순으로 읽는다.

## 서버 구조

브라우저는 API에서 월드·채널·캐릭터를 선택한다. **채널을 직접 선택해야 입장할 수 있다.** Gateway는 입장권과 경로를 확인하고, 선택한 채널에서 해당 맵을 소유한 GameNode로 게임 메시지를 전달한다.

![브라우저에서 API와 Gateway를 거쳐 맵을 담당하는 GameNode로 연결되는 서버 배치](docs/diagrams/07-deployment.png)

| 읽을 곳 | 맡은 일 | 핵심 기술 |
|---|---|---|
| [브라우저](client/src/game/) · [GameSocket](client/src/game/net/GameSocket.ts) | 입력을 보내고 서버가 확정한 상태를 화면에 반영한다 | TypeScript, three.js |
| [API](src/Server/SirupSaga.Api/) · [Gateway](src/Server/SirupSaga.Gateway/) | 로그인, 입장권 확인, 연결과 메시지 중계를 담당한다 | ASP.NET Core, WebSocket |
| [Protocol](src/Shared/SirupSaga.Protocol/) · [Transport](src/Server/SirupSaga.Transport/) | 클라이언트와 서버의 메시지 형식, 서버 사이 전송 규칙을 정의한다 | MemoryPack, TCP |
| [GameNode](src/Server/SirupSaga.GameNode/) · [Framework](src/Framework/) | 한 틱의 이동·전투를 계산하고 플레이어별로 보낼 결과를 만든다 | C# · .NET 10, 태스크 그래프 |
| [World](src/Server/SirupSaga.World/) · [Persistence](src/Server/SirupSaga.Persistence/) | 맵의 소유권을 조정하고 인계와 캐릭터 상태를 기록한다 | SqlKata, SQLite, MySQL |

### 한 틱에서 누가 상태를 바꾸는가?

[FrameRuntime.cs](src/Server/SirupSaga.GameNode/FrameRuntime.cs)를 읽을 때는 각 단계에서 **누가 어떤 상태를 쓸 수 있는지** 표시해 보자. 여기서 틱은 서버가 입력을 모아 게임 세계를 한 번 갱신하는 단위다.

| 단계 | 한 틱에서 하는 일 |
|---|---|
| 0 · 준비 | 이번 틱의 입력을 확정하고 입장·퇴장과 이전 I/O의 완료 결과를 반영한다. |
| A · 비공간 처리 | 인벤토리, 대화, 파티처럼 위치와 무관한 작업이 변경할 대상을 정한다. |
| B · 공간 계산 | 섹션과 인접 영역의 작업이 충돌하지 않도록 이동, AI, 전투를 계산한다. |
| C · 이동 반영 | 경계를 넘은 객체를 새 섹션의 목록에 반영한다. |
| D · 결과 전달 | 각 플레이어에게 보이는 상태의 변화와 저장할 데이터를 준비해 큐에 넣는다. |

DB와 네트워크 I/O는 게임 계산 밖에서 수행한다. 저장이 끝나기 전에 플레이어가 다른 맵으로 이동할 수도 있다. [IoCompletionBridge.cs](src/Server/SirupSaga.GameNode/IoCompletionBridge.cs)와 [분산 인계 코드](src/Server/SirupSaga.GameNode/FrameTransfer.cs)를 함께 읽으며 늦게 도착한 결과를 어느 시점에 받아들일지 확인한다.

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

## 로컬 실행

처음 실행은 [실습 환경 문서](docs/education/environment.md)에 준비 신호, 오류 복구, DB 초기화까지 정리했다.

Windows PowerShell에서 저장소 루트를 기준으로 실행한다. 프로젝트의 대상은 .NET 10이며 확인한 개발 환경은 SDK 10.0.400과 Node.js 26이다([환경 기록](docs/education/environment.md)). 먼저 SQLite와 GameNode 하나로 시작한다.

```powershell
dotnet build SirupSaga.slnx
npm.cmd --prefix client ci
```

두 명령이 성공한 뒤 실습 DB를 초기화한다. 서버 시작 시에는 마이그레이션이 자동으로 적용되지 않는다. 초기화 스크립트는 `.runtime/sirupsaga-p02.sqlite`만 지우고 다시 만들며, 다른 DB를 가리키는 환경 변수가 있으면 아무것도 지우지 않는다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/reset-practice-db.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-local.ps1 -NoBuild
npm.cmd --prefix client run dev
```

1. [로컬 클라이언트](http://127.0.0.1:25041/)를 일반 창과 시크릿 창에서 열고 서로 다른 실습 계정으로 로그인한다.
2. 같은 월드와 채널을 선택하고 두 캐릭터를 같은 맵의 가까운 위치에 둔다. 한쪽을 움직여 다른 화면에서 위치가 바뀌는지 관찰한다.
3. 캐릭터를 UI에서 퇴장시켜 저장한 뒤 Vite를 `Ctrl+C`로 종료한다. 아래 명령으로 서버를 종료한다.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/stop-local.ps1
```

시작에 실패하면 `.runtime`의 서비스별 로그와 포트 점유를 확인한다. [시작 스크립트](tools/start-local.ps1)는 프로세스별 상태를 확인하고, [종료 스크립트](tools/stop-local.ps1)는 실행 기록과 대조해 해당 프로세스를 종료한다. 그래프 실행과 비교하려면 서버를 종료한 뒤 시작 명령에 `-FrameMode Single`을 추가한다.

<details>
<summary>포트, 개발 화면과 로컬 데모</summary>

[개발 도구](http://127.0.0.1:25041/dev/)에서 콘텐츠를 확인한다. 개발 서버의 `/?scene=physics` 등으로 개별 장면을 열 수 있다. 별도 SQLite를 사용하는 초대판은 다른 로컬 서비스를 종료한 뒤 `node tools/start-local-demo.mjs`로 실행한다.

</details>

<details>
<summary>두 노드 분산 실행과 MySQL 설정</summary>

![로그인 후 채널을 선택하고 입장권으로 게임에 접속하는 과정](docs/diagrams/08-channel-entry.png)

단일 노드와 Vite를 종료하고 새 PowerShell 창에서 진행한다. 다음 예시는 별도 SQLite 파일을 사용한다. 두 GameNode는 각각 채널 1과 2를 맡아 시작한다. 채널을 바꿀 때 WebSocket 연결은 유지되지만 캐릭터의 상태를 변경할 권한은 다른 노드로 넘어간다.

```powershell
$env:Database__Provider = 'Sqlite'
$env:Database__ConnectionString = "Data Source=$(Join-Path $PWD.Path '.runtime\sirupsaga-distributed.sqlite')"
dotnet src/Server/SirupSaga.Api/bin/Debug/net10.0/SirupSaga.Api.dll --migrate
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-distributed.ps1 -NoBuild
npm.cmd --prefix client run dev
```

모든 프로세스는 같은 DB 설정을 사용한다. 각 노드는 시작할 때마다 실행 인스턴스를 구분하는 식별자를 등록한다. 분산 환경에서 만든 캐릭터는 DB에 경로 정보가 남으므로 다음 접속 때도 분산 환경을 사용한다. 종료할 때는 UI에서 퇴장한 뒤 `tools/stop-local.ps1`을 실행한다.

이동 중 연결이 끊기면 월드·캐릭터와 이미 확정된 목적 채널을 다시 선택한다. 목적지 노드가 종료됐다면 `선택 채널의 이동 복구`를 사용한다. 서버는 원래 이동 요청(`TransferId`)이 해당 계정의 것인지, 새 Gateway 세션에 일회용 복구 권한이 있는지 확인한다. 정상 퇴장 뒤에는 `선택 채널 입장`을 사용한다.

MySQL로 분산 검증할 때는 먼저 `Get-Service MySQL84`로 상태를 확인하고 중지 상태라면 `Start-Service MySQL84`로 시작한다. 위 SQLite 설정 두 줄을 MySQL 설정으로 대체한다. `Database__Provider`는 `MySql`로 지정하고 `Database__ConnectionString`은 `UseAffectedRows=false`를 포함해 환경에서 제공한다. 비밀값을 파일·명령 출력·Git에 기록하지 않는다.

</details>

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
