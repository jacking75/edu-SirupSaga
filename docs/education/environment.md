# 실습 환경과 첫 접속 (E02)

## 현재 빌드 환경

.NET 11 SDK와 Node.js 26을 준비한다. 서버와 도구는 `net11.0`, Roslyn 분석기 `Mmo.Analyzers`는 `netstandard2.0`을 대상으로 한다. 저장소에서 SDK 버전을 고정하지 않으므로 루트에서 `dotnet --version`으로 선택된 SDK를 확인한다. 대상 프레임워크, 빌드 옵션, 직접 참조하는 NuGet 패키지 버전은 각 `.csproj`에 명시한다.

.NET 11 전환 시 SDK 11.0.100으로 솔루션 빌드만 확인했다. 실행 절차는 [처음부터 첫 접속까지](#처음부터-첫-접속까지)에 정리했다.

## 전환 전 첫 접속 기록

2026-12-25에 커밋 `9a009c5d`를 새 폴더에 얕게 복제(`git clone --depth 1`)하고, NuGet·npm 캐시를 빈 폴더로 지정해 처음부터 재현했다.

| 항목 | 확인한 값 |
|---|---|
| OS | Windows 11 Pro |
| 당시 SDK | 10.0.400 계열 |
| Node.js / npm | 26.13.1 / 11.20.0. Vite 7이 요구하는 하한(20.19 또는 22.12)은 실행해 확인하지 않았다 |
| 브라우저 | Edge(헤드리스) |
| DB | SQLite |

저자 PC의 외부 원본 폴더, 유료 API 키, 비공개 데이터는 쓰지 않았다.

| 단계 | 결과 | 걸린 시간 |
|---|---|---|
| `dotnet build SirupSaga.slnx` | 경고 0, 오류 0 | 36초 |
| `npm --prefix client ci` | 성공(26개 패키지) | 28초 |
| `reset-practice-db.ps1` | 성공 | 10~11초 |
| `start-local.ps1 -NoBuild` | Api·GameNode·Gateway 모두 ready | 6~9초 |
| 계정 생성(CSRF 포함) | 성공 | 1초 안 |
| `stop-local.ps1` | 기록한 프로세스만 종료 | 3초 |
| `dotnet run --project tools/SirupSaga.DbTool -- verify-sqlite-game-runtime` | 9단계 모두 통과(가입→채널 입장→사냥→장비→NPC 퀘스트→상점→파티→교환→캐시숍→채널 이동→재접속) | 389초 |

초기화를 세 번 반복했을 때 DB에 행이 있는 표는 같았다(`Channels` 3행, 월드 상태 4종, `SirupSchemaVersions` 36행). 두 번째 실행의 출발 상태가 첫 번째와 같다.

이 저장소는 그림 원본(`assets-src`, 804 MB)과 Git 기록(895 MB)이 커서, 빌드·`node_modules`까지 합치면 약 3 GB가 된다. 얕은 복제에도 몇 분이 걸릴 수 있다.

## 처음부터 첫 접속까지

PowerShell에서 저장소 루트를 기준으로 실행한다.

```powershell
dotnet build SirupSaga.slnx
npm.cmd --prefix client ci
powershell -NoProfile -ExecutionPolicy Bypass -File tools/reset-practice-db.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tools/start-local.ps1 -NoBuild
npm.cmd --prefix client run dev
```

`http://127.0.0.1:25041`을 일반 창과 시크릿 창에서 열고 서로 다른 계정으로 로그인한 뒤 같은 채널에 들어간다. 비밀번호는 실습 전용 값을 쓴다. 끝낼 때는 화면에서 퇴장한 뒤 Vite를 `Ctrl+C`로 멈추고 `tools/stop-local.ps1`을 실행한다.

## 프로세스별 시작·준비·중지

`start-local.ps1`은 실행할 때마다 서비스 사이 인증 키를 새로 만들고, 아래 순서로 띄운 뒤 `/health`를 확인한다. 로그는 `.runtime/<이름>.log`와 `<이름>.error.log`이다.

| 프로세스 | 주소 | 준비 신호(`GET /health`) | 중지 |
|---|---|---|---|
| Api | `http://127.0.0.1:25042` | `{"service":"SirupSaga.Api","status":"ready"}` | `stop-local.ps1` |
| GameNode | HTTP `25045`, 내부 TCP `25044` | `{"tick":…,"mode":"Graph","fatalError":null,…}` — `tick`이 늘고 `fatalError`가 `null`이다 | `stop-local.ps1` |
| Gateway | `http://127.0.0.1:25043` | `{"ready":true}` — GameNode와 연결됐다는 뜻이다. `false`면 GameNode를 확인한다 | `stop-local.ps1` |
| Vite | `http://127.0.0.1:25041` | 첫 화면이 열린다 | `Ctrl+C` |

`stop-local.ps1`은 `.runtime/processes.json`에 기록한 PID·시작 시각·DLL 경로가 모두 맞는 프로세스만 종료한다. 단일 실행과 비교하려면 `start-local.ps1 -FrameMode Single`을 쓴다. 분산 두 노드는 `tools/start-distributed.ps1`이며 이 문서의 검증 범위 밖이다.

## 문제가 생겼을 때

| 증상 | 원인 | 복구 |
|---|---|---|
| `개발 포트 NNNNN 를 다른 프로세스가 사용 중이다` | 25042~25045를 다른 프로세스가 쓴다 | `Get-NetTCPConnection -LocalPort NNNNN -State Listen`의 `OwningProcess`를 `Get-Process -Id`로 확인한다. 자신이 띄운 것일 때만 종료한다 |
| `이미 실행 기록이 있다` | 이전 실행의 `processes.json`이 남았다 | `stop-local.ps1`을 실행한다. 종료된 PID는 건너뛰고 기록을 지운다 |
| `PID …의 시작 시각 또는 실행 경로가 기록과 다르다` | PID가 다른 프로세스에 재사용됐다 | 해당 프로세스는 건드리지 말고 내용을 확인한 뒤 `.runtime/processes.json`을 지운다 |
| 서비스가 `ready`가 되지 않는다 | 마이그레이션 전이거나 DB 파일이 손상됐다 | `.runtime/<이름>.error.log`를 본다. 실습 DB라면 `stop-local.ps1` 뒤 `reset-practice-db.ps1`을 실행한다 |
| 초기화 스크립트가 환경 변수를 이유로 거부한다 | `Database__Provider`나 `Database__ConnectionString`이 설정돼 다른 DB를 가리킨다 | 새 PowerShell 창을 쓰거나 `Remove-Item Env:Database__Provider, Env:Database__ConnectionString`을 실행한다 |

`reset-practice-db.ps1`은 `.runtime/sirupsaga-p02.sqlite`(와 `-wal`, `-shm`)만 지우고 다시 마이그레이션한다. 다른 DB나 다른 파일은 지우지 않는다.

## 재현하며 고친 실패

처음 새 복제본을 만들었을 때 다음이 실패했고, 고친 뒤 위 결과를 얻었다.

| 증상 | 원인 | 고친 곳 |
|---|---|---|
| `NU1015`, `NETSDK1241` | 패키지 버전과 대상 프레임워크가 누락됐다 | 커밋 `d8468696`에서 해결했다. 현재는 각 `.csproj`에 명시한다 |
| `NU1903` 취약점 경고로 빌드 실패 | `Microsoft.Data.Sqlite` 버전 | 10.0.13 (`d8468696`) |
| 프로토콜 해시 불일치 | Windows 줄바꿈(CRLF)이 생성물 해시에 들어갔다 | ProtocolTool의 `NewLine="\n"` |
| `verify-content.mjs`가 `ENOENT` | 저자 PC에만 있는 원본 폴더를 읽으려 했다 | 원본이 없으면 비교를 건너뛴다 |
| 계정 생성이 `403` | 쓰기 요청에 CSRF 토큰과 허용 Origin이 필요하다(실습 스크립트의 실수) | `GET /api/auth/csrf` 뒤 `X-CSRF-Token`과 `Origin`을 보낸다 |

브라우저 여정의 첫 실행에서는 NPC 근처로 이동하는 단계의 시간 제한이 한 번 초과돼 다시 시도했다. 새 복제본의 실행은 재시도 없이 통과했다.

## 확인하지 않은 것

- MySQL 부하: MySQL 8.4.9를 2026-12-26에 설치해 DB 검사, 분산 검사, 브라우저 여정, 7장 대조 실습을 실행했다([검증 기록](verification.md)). 성능과 장시간 실행은 재지 않았다. 새 복제본의 첫 접속(위 결과)은 SQLite로만 확인했다.
- macOS·Linux: 시작·초기화 스크립트가 PowerShell과 Windows 프로세스 정보를 사용한다. 다른 OS는 확인하지 않았다.
- Node 22: 26.13.1에서만 확인했다.
