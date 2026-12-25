// 자산 계약(6.1~6.2절)의 타입과 asset-manifest.json·visual-index.json 로더다.
// 생성 도구는 tools/assets/{build-atlas,build-visual-index}.mjs이며 이 형식을 바꾸면 두 쪽을 함께 고친다.
// DOM UI·features/** controller를 import하지 않는다.

/** final: 승인된 생성 그림, draft: 검토 전 생성 그림, temporary: 코드로 만든 임시 그림(procart·fallback) */
export type AssetStatus = "final" | "draft" | "temporary";
/** status·provenance를 합친 분류. 같은 ID에 여럿이 있으면 final > draft > procart > fallback 순으로 쓴다. */
export type AssetClass = "final" | "draft" | "procart" | "fallback";

export interface AssetFileEntry {
  sha256: string;
  bytes: number;
  status: AssetStatus;
  /** "fallback", "procart:<recipe>@<version>", 승인 그림 출처 JSON 경로. 한 page에 출처가 섞이면 배열이다. */
  provenance: string | string[];
}

export interface AssetManifest {
  schemaVersion: 1;
  assetVersion: string;
  /** 자산을 검사한 content pack의 contentHash. 서버 contentHash와 다르면 자산을 다시 빌드해야 한다. */
  contentHash: string;
  visualIndex: { path: string; sha256: string; bytes: number };
  /** public/assets 기준 상대 경로 → 파일 정보. 파일명에 내용 hash가 있어 HTTP 캐시를 immutable로 둔다. */
  files: Record<string, AssetFileEntry>;
  /** 그림이 아닌 자산 데이터(맵 visual·지역 기본 세트 JSON, CL08). 경로 → SHA·크기·원본 경로. 파일명에 내용 hash가 있다. */
  data?: Record<string, AssetDataEntry>;
}

export interface AssetDataEntry {
  sha256: string;
  bytes: number;
  /** 저장소 원본 경로(assets-src/maps/...) */
  source: string;
}

export interface AtlasPageFile {
  file: string;
  width: number;
  height: number;
}

export interface AtlasPage {
  "1x": AtlasPageFile;
  "2x": AtlasPageFile;
}

/** frame 좌표는 1x px이다. 2x page에서는 모든 값을 두 배로 쓴다. */
export interface AtlasFrameDef {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 발 기준점(1x px, frame 왼쪽 위 기준). actor는 서버 anchor와 같다. */
  origin: [number, number];
  status: AssetStatus;
  provenance: string;
}

export interface AtlasDefinition {
  schemaVersion: 1;
  atlas: string;
  /** frame 둘레의 투명 여백(1x px) */
  padding: number;
  pages: AtlasPage[];
  frames: Record<string, AtlasFrameDef>;
}

/** 자산 묶음. 여러 ID가 같은 set을 공유한다. */
export interface VisualSet {
  atlas: string;
  /** 기본(정지) frame 이름. 애니메이션 정의는 CL06·CL10에서 붙인다. */
  frame: string;
  status: AssetStatus;
  provenance: string;
}

export interface ActorVisualEntry { set: string; portrait?: string }
export interface ItemVisualEntry { icon: string; equip?: string; weaponType?: string }
export interface SkillVisualEntry { icon: string; effect?: string; hit?: string }
/** 맵 visual 파일(CL08). visual은 public/assets 기준 경로(maps/<mapId>.<hash6>.json)다. visual 파일이 없는 맵은 지역 배정(region)만 있다(CL26). */
export interface MapVisualEntry { visual?: string; bgm?: string; region?: string; minimapName?: string }
/** 지역 기본 세트(CL08). visual이 없는 맵은 이 세트로 자동 구성한다. */
export interface RegionVisualEntry { visual: string }

export interface VisualIndexData {
  schemaVersion: 1;
  contentHash: string;
  /** atlas 이름 → frame JSON 경로 */
  atlases: Record<string, string>;
  sets: Record<string, VisualSet>;
  /** content ID("mob:100100", "reactor:2112004" 등, NPC 제외) */
  actors: Record<string, ActorVisualEntry>;
  /** "npc:<id>" */
  npcs: Record<string, ActorVisualEntry>;
  items: Record<string, ItemVisualEntry>;
  skills: Record<string, SkillVisualEntry>;
  maps: Record<string, MapVisualEntry>;
  /** 지역 이름 → 기본 세트(CL08). 없는 지역은 forest를 쓴다. */
  regions?: Record<string, RegionVisualEntry>;
  /** index에 없는 ID에 쓰는 분류별 대체 set */
  fallback: { mob: string; npc: string; actor: string; item: string; skill: string; equip: string | null; map: string | null };
  /** 리그 이름 → rig JSON·클립 JSON 경로(tools/assets/build-rigs.mjs, CL10). 리그가 없는 빌드에는 없다. */
  rigs?: Record<string, RigIndexEntry>;
  /** 몹 부위 set 접두어(actors 항목의 set, 예: "mob/100100") → 리그 계열과 부위 배치 */
  mobRigs?: Record<string, MobRigLayout>;
  /** 소리 ID("bgm/town-forest-1", "sfx/hit") → WAV 경로(manifest data, tools/assets/build-audio.mjs, CL16) */
  audio?: Record<string, string>;
}

export interface RigIndexEntry {
  /** public/assets 기준 rig JSON 경로 */
  rig: string;
  /** 클립 이름 → clip JSON 경로 */
  clips: Record<string, string>;
}

export interface MobRigLayout {
  /** rigs의 리그 이름(mob-blob·mob-legged·mob-flyer·mob-boss) */
  rig: string;
  /** 부위 그림 배율(리그 단위 1 = unitScale px). 정보용이며 bones는 이미 px이다. */
  unitScale: number;
  /** 뼈 이름 → 리그 루트(발) 기준 절대 위치(px, y 아래). 없는 뼈는 리그 기본값을 쓴다. */
  bones: Record<string, [number, number]>;
  /** `<접두어>/<부위>` frame이 있는 부위. eyesBlink는 eyes slot에 바꿔 끼우는 그림이다. */
  parts: string[];
}

export interface AssetMeta {
  baseUrl: string;
  manifest: AssetManifest;
  index: VisualIndexData;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const DEFAULT_ASSET_BASE_URL = "/assets/";

/** public/assets 기준 상대 경로를 요청 URL로 바꾼다. */
export function resolveAssetUrl(baseUrl: string, path: string): string {
  return `${baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`}${path}`;
}

export function assetClassOf(status: AssetStatus, provenance: string | readonly string[]): AssetClass {
  if (status === "final" || status === "draft") return status;
  const values = typeof provenance === "string" ? [provenance] : provenance;
  return values.every(value => value === "fallback") ? "fallback" : "procart";
}

/** manifest data에 등록된 자산 데이터 JSON(맵 visual 등)을 읽는다. 등록되지 않은 경로는 오류다. */
export async function loadAssetData<T>(meta: AssetMeta, path: string, fetchImpl: FetchLike = fetch): Promise<T> {
  if (!meta.manifest.data?.[path]) throw new Error(`asset manifest data에 없는 파일이다: ${path}`);
  return fetchJson<T>(fetchImpl, resolveAssetUrl(meta.baseUrl, path));
}

async function fetchJson<T>(fetchImpl: FetchLike, url: string, init?: RequestInit): Promise<T> {
  const response = await fetchImpl(url, init);
  if (!response.ok) throw new Error(`자산 메타데이터를 받지 못했다: ${url} (${response.status})`);
  return await response.json() as T;
}

/**
 * asset-manifest.json(매번 재검증)과 visual-index.json(manifest SHA로 캐시 무효화)을 읽는다.
 * 두 파일의 contentHash가 다르면 서로 다른 빌드가 섞인 것이므로 오류로 본다.
 */
export async function loadAssetMeta(baseUrl: string = DEFAULT_ASSET_BASE_URL, fetchImpl: FetchLike = fetch): Promise<AssetMeta> {
  const manifest = await fetchJson<AssetManifest>(fetchImpl, resolveAssetUrl(baseUrl, "asset-manifest.json"), { cache: "no-cache" });
  if (manifest.schemaVersion !== 1) throw new Error(`지원하지 않는 asset manifest schemaVersion이다: ${String(manifest.schemaVersion)}`);
  const indexUrl = `${resolveAssetUrl(baseUrl, manifest.visualIndex.path)}?v=${manifest.visualIndex.sha256.slice(0, 12)}`;
  const index = await fetchJson<VisualIndexData>(fetchImpl, indexUrl);
  if (index.schemaVersion !== 1) throw new Error(`지원하지 않는 visual index schemaVersion이다: ${String(index.schemaVersion)}`);
  if (index.contentHash !== manifest.contentHash) throw new Error("visual index와 asset manifest의 contentHash가 다르다");
  return { baseUrl, manifest, index };
}
