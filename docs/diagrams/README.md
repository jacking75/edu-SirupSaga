# 구조도 원본과 생성 방법

`.mmd`는 Mermaid 원본이며 같은 이름의 `.svg`는 편집·확대용 산출물이다. 문서 본문에는 PNG를 직접 삽입하여 일반 마크다운 뷰어에서도 바로 볼 수 있게 한다. `07-deployment.svg`는 첨부 레이아웃을 참고해 직접 작성한 SVG 원본이다. 현재 구조는 설계이며 실행된 서버의 증거가 아니다.

| 원본 | 내용 |
|---|---|
| `01-overall.mmd` | 서비스·GameNode·SQL·Gateway 전체 구조다 |
| `02-gateway.mmd` | WS 인증·헤더 검사·내부 envelope·송신 큐다 |
| `03-taskgraph.mmd` | 0/A/B/C/D와 동적/정적 DAG·I/O 경계다 |
| `04-transfer.mmd` | 원격 서버 소유권 인계와 선형화 지점이다 |
| `05-persistence.mmd` | 계산→불변 I/O→transaction→0 완료 적용이다 |
| `06-content-client.mmd` | 규칙·충돌·임시 visual과 마지막 P17 이미지 제작이다 |
| `07-deployment.svg` | 상단 진입·서버 역할별 VM/Docker·호스트 복제본·오른쪽 DB 배치다 |
| `08-channel-entry.mmd` | 로그인 후 채널 선택·정원 예약·ticket·선택 채널 입장이다 |
| `09-client-architecture.mmd` | 정식 클라이언트의 net·state·sim·render·ui 모듈 구조와 빌드 시간 그림 생성 경로(Poe·three.js 임시 그림)다 |
| `10-client-screen-flow.mmd` | 정식 클라이언트의 타이틀부터 필드까지 장면 흐름이다(D1 권장 순서) |
| `11-client-hud-layout.svg` | 정식 클라이언트 현대풍 인게임 화면 배치(1366×768) 자체 목업이다. 그림체가 아니라 배치를 나타내며 원작 화면이 아니다 |

Mermaid CLI 12.0.0과 Chrome으로 생성했다. 이 버전은 `-w` 대신 `--size`를 사용한다. 설치된 `mmdc` 또는 동일 버전 CLI에 아래 인자를 전달한다.

```powershell
mmdc -i docs/diagrams/01-overall.mmd -o docs/diagrams/01-overall.svg -p <puppeteer-config.json> -b white --size 1800 --no-font-embed
```

`11-client-hud-layout.svg`는 직접 작성한 SVG 원본이며 PNG는 로컬 Chrome headless로 1.5배 배율(2049×1218) 스크린샷을 만든다.

puppeteer 설정에는 로컬 Chrome executablePath만 넣고 임시 디렉토리에 저장한다. 실제 설치 경로를 확인하여 사용한다. `.mmd` 변경 후 해당 SVG를 재생성한다. Mermaid의 생성 SVG는 직접 수정하지 않는다. 배치도는 `07-deployment.svg` 원본을 수정한다. SVG마다 PNG를 다시 만들고 문서 본문의 이미지 경로·viewBox·한국어 label·실제 표시를 확인한다. diagram hash와 생성/검증 결과는 [design-verification.md](../../docs_working/design-verification.md)에 기록한다.

![서버 배치 구조](07-deployment.png)

![로그인 후 필수 채널 선택](08-channel-entry.png)
