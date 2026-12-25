# procart — three.js 절차적 임시 그림

Poe 예산(누적 $15) 밖의 그림을 three.js로 그리는 빌드 시간 도구다([클라이언트 계획 6.7](../../docs/client-implementation-plan.md), CL31). 결과는 **임시 그림**(`status: temporary`, `provenance: procart:<recipe>@<version>`)이며 정식 그림이 아니다. 같은 set 이름의 정식 그림이 들어오면 자산 도구가 우선순위(final > draft > procart > fallback)에 따라 교체한다.

## 실행

```powershell
npm --prefix tools/procart ci
node tools/procart/render.mjs            # 작업 목록 렌더(입력 hash가 같으면 생략) → .runtime/procart/**
node tools/procart/render.mjs --force    # 전부 다시 렌더하고 이전 기록과 출력 SHA 비교(다르면 종료 코드 2)
npm --prefix tools/assets run build      # gen-fallback → build-atlas → build-visual-index → verify-assets
node tools/procart/screenshot.mjs docs_working/verification/images CL31-gallery   # 갤러리 스크린샷(분류별)
npm --prefix tools/procart run dev       # http://127.0.0.1:25049/procart/?gallery[&category=mob][&marks]
```

- 렌더러: Vite(포트 25049, strictPort, 프로젝트 포트 범위 25041~25049) + puppeteer-core 25.12.0 + 로컬 Chrome(`C:\Program Files\Google\Chrome\Application\chrome.exe`, `PROCART_CHROME`로 바꿈) headless `--use-angle=swiftshader --enable-unsafe-swiftshader`. swiftshader가 아니면 멈춘다.
- three.js는 클라이언트와 같은 0.186.1이다. 난수는 `core/rng.ts`의 seed 난수만 쓴다(`Math.random` 금지).
- 커밋 대상: 레시피·팔레트·작업 목록, `assets-src/art/procart-manifest.json`(작업별 입력 hash → 출력 PNG SHA-256), `assets-src/art/procart/catalog.json`(set별 origin·부위·뼈·반복·손잡이), 그리고 자산 도구가 만든 `client/public/assets/**`. `.runtime/procart`는 커밋하지 않는다.
- 입력 hash = 작업(이름·레시피·seed·변수)·atlas·레시피 ID@버전·팔레트·three 버전·Chrome 버전·`core/**`·템플릿 JSON·레시피 파일(과 그 파일이 import하는 레시피 파일) 내용이다. Chrome이 갱신되면 전부 다시 렌더한다.

## 구조

| 파일 | 역할 |
|---|---|
| `index.html`, `main.ts` | 렌더 페이지. `window.procart.render(job)`이 shot마다 2x premultiplied RGBA를 돌려준다. `?gallery`는 갤러리 |
| `core/toon.ts` | 공통 화풍: MeshToonMaterial + 3단계 gradient map(팔레트 3색으로 칠함), 왼쪽 위 방향광, inverted hull 외곽선(승인 외곽선 색 `#563421`, 굵기 1x 0.8px) |
| `core/render.ts` | 직교 측면 카메라(1 단위 = 1x px, origin = 세계 원점), layer별 depth 초기화, 초표본(2~4배) 상자 평균 |
| `core/templates.ts`, `core/frame.ts` | 템플릿 칸 → frame 크기·origin·joint, 그림 경계로 여백 늘리기 |
| `core/face.ts`, `core/shapes.ts`, `core/rng.ts` | 눈·입, 기본 도형, seed 난수 |
| `recipes/{mob,humanoid,equip,terrain,background,object,icon,effect}.ts` | 분류별 레시피(`avatar-body.ts`는 사람 몸 공통 치수) |
| `jobs/vertical-slice.mjs` | 수직 단면 작업 목록과 콘텐츠 ID binding, set 이름 규칙 |
| `render.mjs` | 실행기(PNG 2x 저장, sharp Lanczos 1x, sprite 원본 묶음·manifest·catalog·gallery.json) |
| `screenshot.mjs`, `gallery.ts` | 갤러리(게임풍·흰·검은 배경)와 스크린샷 |
| `palette.json` | 3색 묶음. 숲 지역 값은 스타일 기준서 5절, 외곽선 색은 `assets-src/art/style/palette.json`을 읽는다 |

## set 이름 규칙

atlas frame 이름이 곧 set 이름이다. visual index `sets`에 모두 등록된다(ID binding이 없는 것도 포함).

| set | 내용 | origin |
|---|---|---|
| `mob/<mobId>/{body,head,eyes,eyesBlink,mouth,decorTop,decorBack}` | mob-parts-v1 부위(몹마다 `unitScale`) | 템플릿 pivot × unitScale |
| `mob/<mobId>/{legFrontNear,…,wingFront}` | 템플릿에 없는 확장 부위 | 뼈 부착점 |
| `mob/<mobId>/full`, `npc/<npcId>/full`, `avatar/preview/<이름>/full` | 전신(actor 기본 그림) | 발 기준점 |
| `npc/<npcId>/blink`, `avatar/preview/<이름>/blink` | 눈만 감은 같은 전신(CL10 NPC 깜박임). 크기·origin이 full과 같다 | 발 기준점 |
| `avatar/skin/<1~4>/head`, `avatar/skin/<n>/<male\|female>/<부위>` | 머리·몸 부위 8종 | humanoid-parts-v1 pivot |
| `avatar/face/<1~11>/{eyes,eyesBlink,mouth}`, `avatar/expression/*` | 얼굴(머리 칸) | 머리 pivot |
| `avatar/hair/<1~24>/{front,back}` | 헤어 앞/뒤 | 머리 pivot |
| `equip/<coat\|pants\|shoes\|gloves\|cap\|cape>/<itemId>/<부위>` | 의상 부위 | 해당 템플릿 칸 pivot |
| `weapon/<weaponType>/<itemId>` | 무기 14종 | 손잡이(meta.tip = 끝점) |
| `terrain/forest/<재료>`, `bg/forest/<층>`, `obj/forest/<종류>` | 지형 재료·배경 층·오브젝트 | 재료 기준선·층 아래 왼쪽·아래 가운데 |
| `icon/item/<itemId>`, `icon/meso/<1~4>` | 32×32 아이콘 | 가운데 |
| `fx/<이름>/<n>`, `fx/particle/<종류>`, `fx/arrow` | 이펙트 frame·입자·화살 | 가운데 또는 발 |

## 레시피 추가

1. `recipes/<분류>.ts`에 `{ id, version, category, plan(job, { rng }) }`를 더하고 `recipes/index.ts`에 등록한다. 그림을 바꾸면 `version`을 올린다(provenance가 바뀐다).
2. `jobs/vertical-slice.mjs`(또는 새 작업 목록)에 작업과 binding을 추가한다. 원작 몹·캐릭터의 이름·색·무늬·표정 조합을 쓰지 않는다.
3. `render.mjs` → 자산 도구 → 갤러리로 확인한다.
