# 교육용 안전 기본값 (E05)

2026-12-25에 코드를 읽어 확인한 값이다. 실습은 한 PC 안에서만 하는 것을 전제로 한다. 인터넷에 열어 운영하기 위한 설정이 아니다.

## 확인한 기본값

| 항목 | 현재 동작 | 근거 |
|---|---|---|
| 접속 범위 | 시작 스크립트는 API·Gateway·GameNode를 `127.0.0.1`에만 연다. 내부 TCP 수신기는 코드에서 루프백으로 고정한다. Vite도 `--host 127.0.0.1`이다 | `tools/start-local.ps1`, `NodeListener.cs`의 `IPAddress.Loopback`, `client/package.json` |
| 계정 | 비밀번호·PIN은 PBKDF2-SHA256 210,000회와 계정별 salt로 저장한다. 인증 요청은 IP당 분당 30회, 입장권은 60회로 제한한다. 쓰기 요청은 Origin과 CSRF 토큰을 검사한다 | `PasswordHasher.cs`, `ApiRateLimits.cs`, `RequestSecurity.cs` |
| 세션 쿠키 | `HttpOnly`, `SameSite=Strict`. 개발 환경의 루프백 연결에서만 `Secure`를 끈다 | `RequestSecurity.Cookie` |
| 운영자 권한 | 새 계정은 GM 권한이 없다. 권한 표 `AccountSkillAuthorities`에 행을 넣는 API가 없고 검사 도구만 넣는다. 노드의 `/internal/admin/execute`는 서비스 키 서명을 요구한다 | `WorldAdminRepository.cs`, `NodeWorldAdmin.cs` |
| 서비스 키 | 시작 스크립트가 실행마다 32바이트 난수를 만들어 환경 변수로만 넘긴다 | `tools/start-local.ps1` |
| 채팅 | 256자 이하이고 제어 문자를 거절한다. 사교 명령은 세션마다 100ms에 한 번이다. 받는 사람마다 `SocialOutbox`에 **DB로 남으며**, 캐릭터를 지울 때 그 캐릭터의 행을 지운다 | `GameSocialContracts.cs`, `FrameSocial.cs`, `SocialRepository.cs` |
| 결제 | 실제 결제 연동이 없다. 상점 잔액(`Nx`, `SyrupPoints`)은 가상 재화이고 관리자 작업이나 검사 fixture로만 늘어난다 | `CashPetRepository.cs`, `WorldAdminAssetRepository.cs` |
| 확률형 보상 | 뽑기 티켓은 가상 재화로만 산다. 보상은 `content/rules/npcs.json`의 `rewards` 목록에서 균등하게 하나를 고른다. 같은 아이템이 여러 번 나오면 그만큼 확률이 높다. 난수는 요청의 `OperationId`로 seed를 정해 재전송해도 결과가 같다 | `NpcExchangeRules.cs`, `InventoryRepository.cs`의 `StableInventoryRandom` |
| 외부 분석 전송 | 없다. 초대 플레이 기록은 `SIRUP_PLAYTEST_EVENTS`를 지정했을 때만 로컬 파일에 쌓이고 브라우저에서 동의해야 한다 | `client/vite.config.ts`, `tools/playtest` |
| 로그 | 거절 사유 코드, 예외 형식 이름, 큐 바이트 수를 남긴다. 패킷 본문·입장권·비밀번호·연결 문자열은 기록하지 않는다 | `FrameRuntime.cs`, `GatewaySession.cs`, `NodeLane.cs` |

2026-12-26에 실습을 실행한 PC의 `.runtime` 로그 56개를 비밀번호·DB 연결 문자열·서비스 키·입장권 본문·쿠키·CSRF 패턴으로 검색했고 일치하는 줄이 없었다. 검색한 실행은 SQLite 구성이며 MySQL 접속 실패 로그는 만들지 않았다.

## 확률을 직접 확인하는 방법

```powershell
python -I -c "import json,collections,sys; d=json.load(open('content/rules/npcs.json',encoding='utf-8')); s=next(x for x in d['scripts'] if x['npcId']==int(sys.argv[1])); r=next(n['exchange']['rewards'] for n in s['dialogue']['nodes'] if n.get('exchange') and len(n['exchange']['rewards'])>1); c=collections.Counter(v['itemId'] for v in r); [print(i, f'{n}/{len(r)}', f'{n/len(r):.2%}') for i,n in c.most_common()]" 9100100
```

마지막 인자는 NPC ID다.

## 실습에서 지킬 것

- 채팅에 개인 정보를 적지 않는다. 내용이 DB에 남는다.
- 실제로 쓰는 비밀번호를 실습 계정에 넣지 않는다. 계정 이름에도 개인 정보를 쓰지 않는다.
- 로그·화면 캡처를 공유하기 전에 `.runtime` 로그에 자신의 경로가 있는지 확인한다.
- 다른 PC에서 접속하게 바꾸려면 TLS, `Secure` 쿠키, 서비스 사이 인증과 방화벽을 먼저 설계해야 한다. 이 저장소의 실습 범위가 아니다.
- DB를 비우려면 `tools/reset-practice-db.ps1`을 쓴다. 실습용 SQLite 파일만 지우며 다른 DB 설정이 있으면 거절한다.

## 남은 제약

- 계정 삭제 API가 없다. 지우려면 DB 전체를 초기화한다.
- 인증 요청 제한은 IP 기준이라 한 PC에서 여러 계정을 빠르게 만들면 429가 난다.
