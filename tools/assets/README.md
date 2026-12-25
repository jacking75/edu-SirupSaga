# 자산 빌드 도구

`client` 빌드와 독립된 Node 도구다. 계약은 [클라이언트 계획 6.1~6.3절](../../docs/client-implementation-plan.md)을 따른다.

## 실행 순서

```powershell
npm --prefix tools/assets ci
node tools/assets/gen-fallback.mjs        # 1. 대체 sprite → .runtime/assets/fallback/
node tools/assets/build-atlas.mjs         # 2. atlas page(1x·2x)·frame JSON → client/public/assets/atlas/
node tools/assets/build-rigs.mjs          # 3. 리그·클립 JSON(hash 파일명)·몹 부위 배치 → client/public/assets/{rigs,anims}/
node tools/assets/build-visual-index.mjs  # 4. visual-index.json·asset-manifest.json → client/public/assets/
node tools/assets/verify-assets.mjs       # 5. 검사(실패 시 종료 코드 1)
node tools/assets/check-terrain.mjs       # 6. 모든 맵 발판이 섬 지형 그림으로 덮이는지 검사(CL08, 실패 시 종료 코드 1)
```

`npm --prefix tools/assets run build`는 다섯 단계를 차례로 실행한다. 같은 입력이면 같은 파일(같은 hash)이 나온다.

## 입력

월드 승인본의 `original.jpg`는 검토용 손실 압축본이다. NPC 전신과 편집 기준 시트는 키 색과 정렬을 보존하는 무손실 WebP로 저장한다. `originalSha256`과 `refs`는 생성 당시 입력과 출력의 기록이고, 승인본을 압축할 때는 `files`의 해당 파일명과 해시만 갱신한다. 아틀라스는 계속 `post`의 PNG를 사용한다. 로딩 화면과 UI 버튼·제목 장식은 내보내기에 쓰는 2배율만 보관한다.

`build-atlas.mjs`는 다음 위치의 `*.sprites.json` 원본 묶음을 읽는다. 형식은 `lib/sources.mjs` 머리 주석에 있다.

| 위치 | 출처 | 커밋 |
|---|---|---|
| `assets-src/art/approved/**` | 승인된 생성 그림(`final`, CL05) | 예 |
| `.runtime/procart/**` | three.js 절차적 임시 그림(`procart:<recipe>@<version>`, CL31) | 아니오 |
| `.runtime/assets/fallback/` | `gen-fallback.mjs` 대체 sprite(`fallback`) | 아니오 |

같은 ID에 그림이 여럿이면 final > draft > procart > fallback 순으로 하나만 쓴다. `gen-fallback.mjs`는 승인 그림·procart가 이미 bind한 ID를 건너뛴다.

- frame 이름이 곧 set 이름이다. 같은 frame 이름이 여러 출처에 있으면 `build-atlas.mjs`가 순위가 높은 그림만 atlas에 넣는다(같은 순위끼리는 오류). 그래서 정식 그림을 procart와 같은 set 이름(예: `mob/100100/full`)으로 승인하면 그대로 교체된다.
- `build-visual-index.mjs`는 ID에 묶이지 않은 final·draft·procart frame도 frame 이름 그대로 `sets`에 넣는다(지형 재료·캐릭터 부위·메소 아이콘·이펙트 frame). 대체 sprite는 넣지 않는다.
- 여러 부위로 된 장비 binding은 `equip`(set 이름)과 `equipFrame`(기본 부위 frame)을 따로 적는다.
- 템플릿 부위 sprite의 `attach`(`{ template, cell, scale, pad }`)는 frame JSON에 옮겨지고, `verify-assets.mjs`가 origin을 템플릿 칸 pivot과 대조한다.
- procart 원본 묶음은 [tools/procart](../procart/README.md)가 만든다. content의 `contentHash`는 `content/manifest.json`에서 읽어 visual index·manifest에 기록한다.

## 맵 visual(CL08)

- 원본: `assets-src/maps/regions/<region>.json`(지역 기본 세트, `forest` 필수), `assets-src/maps/visual/<mapId>.json`(맵별 visual). 형식은 `client/src/game/render/field/mapVisualData.ts` 머리 주석에 있다.
- `build-visual-index.mjs`가 `lib/mapVisuals.mjs`로 참조 set·mapId·region을 검사하고 `client/public/assets/maps/<mapId>.<hash6>.json`, `maps/region-<region>.<hash6>.json`으로 복사한다. index `maps[mapId]`·`regions[region]`에 경로를 넣고, manifest `data`에 SHA·크기·원본 경로를 기록한다(그림이 아니므로 `files`의 final/draft/procart/fallback 분류에 넣지 않는다). `data`도 assetVersion 계산에 들어간다.
- visual 파일이 없는 맵은 클라이언트가 지역 기본 세트로 자동 구성한다(지형 재료·배경·장식 자동 배치).
- `check-terrain.mjs`는 클라이언트 조립 코드(`render/field/terrainLayout.ts`)를 Node 타입 제거(`--experimental-strip-types`, 필요하면 스스로 다시 실행)로 그대로 불러 발판마다 풀 띠·몸통 덮임, 다른 섬에 가려짐, 사다리·로프 재료, 참조 set을 검사한다. `--maps <파일>`로 다른 지형을, `--assets <디렉터리>`로 다른 자산 출력을 검사한다.

## 리그·클립(CL10)

- `assets-src/rigs/*.rig.json`(뼈·slot, 몹은 `actionAlias`)과 `assets-src/anims/**/<rig>.<clip>.clip.json`(또는 JSON의 `"rig"` 필드)을 `build-rigs.mjs`가 검사해 내용 hash 파일명으로 `client/public/assets/rigs/`·`anims/`에 쓴다. 두 폴더는 이 도구가 소유하며 실행마다 다시 만든다.
- visual index `rigs`(리그 이름 → rig·clip 경로)와 `mobRigs`(몹 부위 set 접두어 → 리그 계열·뼈 위치 px·부위 목록)를 만든다. 뼈 위치는 `assets-src/rigs/mob-parts.json`의 접두어마다 `assets-src/art/procart/catalog.json`의 `<접두어>/full` bones × unitScale이다.
- manifest에는 `status: draft`(사람이 만든 정의, CL16 검토 전), provenance는 원본 경로로 넣는다. `verify-assets.mjs`는 클립이 리그에 없는 뼈를 움직이는지, 부위 배치가 없는 리그·set을 가리키는지, manifest에 없는 리그 파일이 있는지 본다.

## 글꼴을 쓰지 않는다

대체 sprite의 물음표와 피해 숫자(`build-digit-font.mjs`)는 자체 획 경로로 그린다. 예전에는 Windows 글꼴(Arial Black, 맑은 고딕)을 비트맵으로 구웠는데, Microsoft 글꼴 FAQ가 Windows 글꼴의 비트맵 글꼴 변환·재배포를 허용하지 않아 바꿨다(교육판 E04). 그림에 글자가 필요하면 시스템 글꼴을 굽지 말고 획 경로를 추가하거나 재배포가 허용된 글꼴을 고지와 함께 쓴다.
