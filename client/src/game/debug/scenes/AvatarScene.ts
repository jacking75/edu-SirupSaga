// `/play/?scene=avatar`: CL09 아바타 확인 장면(개발 전용).
//
// query
//   mode=compare  기술 검증: Poe 부위(정식) 두 벌과 procart(임시) 한 벌을 같은 리그에 붙여 stand1·walk1·swingO1 비교(기본)
//   mode=options  캐릭터 생성 옵션 전체(피부 4 × 성별 2, 얼굴 11, 헤어 24)를 초기 장비로 표시
//   mode=weapons  무기 14종을 첫 공격 자세의 hit 시각으로 표시
//   mode=stances  자세 20종(Poe 세트)
//   mode=hair     모자 헤어 가림(procart 모자·후드)
//   mode=equips   장비 묶음(상의·한벌옷·하의·신발·장갑·모자·망토·무기)과 방패·귀고리·눈/얼굴 장신구(A13) 착용 모습
//   t=<ms>        모든 캐릭터를 이 시각으로 고정한다(헤드리스 스크린샷용). 없으면 실시간으로 움직인다
//   zoom=<배율>   리그 root 크기에 곱한다(확대 비교용, 판정과 무관)
//   overlay=0     개발 overlay를 숨긴다
// 같은 리그·클립·부위 조회(AvatarView)를 쓰므로 게임과 같은 결과다.
import { AssetLoader } from "../../assets/AssetLoader";
import { loadAssetMeta, resolveAssetUrl } from "../../assets/AssetManifest";
import { VisualIndex } from "../../assets/VisualIndex";
import { FrameCache } from "../../render/Atlas";
import { LayerGroup, mapZ, sortKey, ZKind } from "../../render/Layers";
import { AvatarPartResolver, type AvatarLook } from "../../render/avatar/AvatarParts";
import { AVATAR_RIG_NAME, AvatarView, avatarRigFromJson, type AvatarRigAssets } from "../../render/avatar/AvatarRig";
import { ALL_STANCES, ATTACK_STANCES, WEAPON_TYPES } from "../../render/avatar/Stances";
import type { TextStyle } from "../../render/text/BitmapText";
import type { DevSceneModule } from "../devScenes";

/** Poe 기술 검증 세트(정식 그림, 아이템 ID에 묶지 않음) */
const POE_EQUIPS = ["equip/coat/poe1", "equip/pants/poe1", "equip/shoes/poe1", "weapon/oneHandedSword/poe1"];
/** 초기 장비(procart): 상의·하의·신발·한손검 */
const STARTER = [1040002, 1060002, 1072001, 1302000];
const WEAPON_ITEMS: Record<string, number> = {
  oneHandedSword: 1302000, oneHandedAxe: 1312000, oneHandedBlunt: 1322000, dagger: 1332000, wand: 1372000, staff: 1382000,
  twoHandedSword: 1402000, twoHandedAxe: 1412000, twoHandedBlunt: 1422000, spear: 1432000, polearm: 1442000, bow: 1452000,
  crossbow: 1462000, claw: 1472000
};
const LABEL: TextStyle = { size: 12, weight: "bold", color: "#1d2b3a" };

interface Cell {
  view: AvatarView;
  x: number;
  y: number;
  label: string;
  /** 고정 시각 모드에서 그릴 시각 */
  timeMs: number;
}

async function loadRaw(baseUrl: string, path: string): Promise<unknown> {
  const response = await fetch(resolveAssetUrl(baseUrl, path));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

const scene: DevSceneModule = {
  title: "avatar",
  async setup({ renderer, overlay, params, viewport }) {
    if (params.get("overlay") === "0") overlay.element.style.display = "none";
    const mode = params.get("mode") ?? "compare";
    const fixed = params.has("t") ? Number(params.get("t")) : null;
    const meta = await loadAssetMeta();
    const index = new VisualIndex(meta.index);
    const entry = meta.index.rigs?.[AVATAR_RIG_NAME];
    if (!entry) throw new Error("visual index에 humanoid-v1 리그가 없다");
    const rigJson = await loadRaw(meta.baseUrl, entry.rig) as { bones: { name: string; scaleX?: number; scaleY?: number }[] };
    const clipJsons: Record<string, unknown> = {};
    await Promise.all(Object.entries(entry.clips).map(async ([name, path]) => { clipJsons[name] = await loadRaw(meta.baseUrl, path); }));
    const zoomDefault = { compare: 2.6, options: 1.25, weapons: 1.9, stances: 1.5, hair: 2.4, equips: 1.9 }[mode] ?? 1;
    const zoom = params.has("zoom") ? Number(params.get("zoom")) : zoomDefault;
    // 확대: root 크기에 곱한다(같은 클립·부위)
    const zoomed = { ...rigJson, bones: rigJson.bones.map(b => b.name === "root" ? { ...b, scaleX: (b.scaleX ?? 1) * zoom, scaleY: (b.scaleY ?? 1) * zoom } : b) };
    const assets: AvatarRigAssets = avatarRigFromJson(zoomed, clipJsons);

    const loader = new AssetLoader({ meta, scale: viewport.fit.atlasScale });
    const parts = new AvatarPartResolver(index, new FrameCache(loader));
    const items = meta.index.items;
    const cells: Cell[] = [];
    const W = viewport.fit.width, H = viewport.fit.height;
    const make = (look: AvatarLook, x: number, y: number, label: string, setup: (view: AvatarView) => number, seed = cells.length + 1) => {
      const view = new AvatarView(assets, parts, items, { seed, nowMs: 0 });
      view.setLook(look);
      view.setAction("idle", 0);
      const timeMs = setup(view);
      cells.push({ view, x, y, label, timeMs });
    };
    const poeA: AvatarLook = { gender: "male", skin: "poe1", face: "poe1", hair: "poe1", equips: POE_EQUIPS };
    const poeB: AvatarLook = { gender: "male", skin: "poe1", face: "poe2", hair: "poe2", equips: POE_EQUIPS };
    const procart: AvatarLook = { gender: "male", skin: "1", face: "1", hair: "1", equips: STARTER };
    const hitTime = (stance: string) => assets.clips.get(stance)?.events.find(e => e.name === "hit")?.t ?? 0;

    if (mode === "compare") {
      const rows: [string, AvatarLook][] = [["Poe 정식 A", poeA], ["Poe 정식 B(얼굴2·헤어2)", poeB], ["procart 임시", procart]];
      const columns: [string, (v: AvatarView) => number][] = [
        ["stand1 900ms", () => 900],
        ["walk1 180ms", v => { v.setAction("walk", 0); return 180; }],
        ["walk1 540ms", v => { v.setAction("walk", 0); return 540; }],
        ["swingO1 hit", v => { v.attack({ stance: "swingO1" }, 0); return hitTime("swingO1"); }],
        ["swingO1 200ms", v => { v.attack({ stance: "swingO1" }, 0); return 200; }]
      ];
      rows.forEach(([rowLabel, look], r) => columns.forEach(([colLabel, setup], c) => {
        make(look, 150 + c * 265, 245 + r * 250, `${rowLabel} · ${colLabel}`, setup, 7);
      }));
    } else if (mode === "options") {
      const base = (o: Partial<AvatarLook>): AvatarLook => ({ gender: "male", skin: "1", face: "1", hair: "1", equips: [1040002, 1060002, 1072001], ...o });
      let i = 0;
      for (const gender of ["male", "female"] as const) for (const skin of ["1", "2", "3", "4"]) {
        make(base({ gender, skin, hair: gender === "female" ? "2" : "1" }), 60 + i * 80, 150, `피부${skin} ${gender === "male" ? "남" : "여"}`, () => 0); i++;
      }
      for (let f = 1; f <= 11; f++) make(base({ face: String(f) }), 60 + (f - 1) * 80, 320, `얼굴${f}`, () => 0);
      for (let h = 1; h <= 24; h++) {
        const row = h <= 12 ? 0 : 1;
        make(base({ hair: String(h), gender: h % 2 === 0 ? "female" : "male" }), 60 + ((h - 1) % 12) * 80, 500 + row * 175, `헤어${h}`, () => 0);
      }
    } else if (mode === "weapons") {
      WEAPON_TYPES.forEach((type, i) => {
        const stance = ATTACK_STANCES[type][0];
        make({ gender: "male", skin: "1", face: "1", hair: "1", equips: [1040002, 1060002, 1072001, WEAPON_ITEMS[type]] },
          100 + (i % 7) * 190, 300 + Math.floor(i / 7) * 330, `${type} · ${stance}`,
          v => { v.attack({ stance }, 0); return hitTime(stance); });
      });
    } else if (mode === "stances") {
      ALL_STANCES.forEach((stance, i) => {
        const look = ["stand2", "walk2", "swingT1", "swingT2", "swingT3", "stabT1"].includes(stance)
          ? { ...procart, equips: [1040002, 1060002, 1072001, 1402000] }
          : stance === "shoot1" ? { ...procart, equips: [1040002, 1060002, 1072001, 1452000] } : poeA;
        make(look, 80 + (i % 10) * 130, 290 + Math.floor(i / 10) * 330, stance, v => {
          if (stance.startsWith("swing") || stance.startsWith("stab") || stance === "shoot1") { v.attack({ stance }, 0); return hitTime(stance); }
          const action = { stand1: "idle", stand2: "idle", walk1: "walk", walk2: "walk", jump: "jump", alert: "idle", prone: "prone", ladder: "ladder", rope: "rope", sit: "chair:3010000", dead: "dead" }[stance] ?? "idle";
          if (stance === "alert") v.hit(-1000);
          v.setAction(action, 0);
          return ["walk1", "walk2"].includes(stance) ? 180 : stance === "alert" ? 300 : 900;
        });
      });
    } else if (mode === "hair") {
      const capped = (hair: string, cap: string | null): AvatarLook => ({ gender: "male", skin: "1", face: "1", hair, equips: cap ? [1040002, 1060002, cap] : [1040002, 1060002] });
      [["헤어1", capped("1", null)], ["헤어1+모자", capped("1", "equip/cap/1002067")], ["헤어1+후드", capped("1", "equip/cap/sample-hood")],
        ["헤어4", capped("4", null)], ["헤어4+모자", capped("4", "equip/cap/1002067")], ["헤어4+후드", capped("4", "equip/cap/sample-hood")]]
        .forEach(([label, look], i) => make(look as AvatarLook, 140 + i * 210, 420, label as string, () => 900));
    } else if (mode === "equips") {
      const weapons = ["oneHandedSword", "staff", "bow", "dagger", "spear", "twoHandedAxe"];
      for (let i = 0; i < 12; i++) {
        const g = (n: number) => `g${n}`;
        const long = i % 3 === 2;
        const equips = [
          long ? `equip/longcoat/${g(i + 1)}` : `equip/coat/${g(i + 1)}`, ...(long ? [] : [`equip/pants/${g(i + 1)}`]),
          `equip/shoes/${g(i + 1)}`, `equip/gloves/${g(i + 1)}`, ...(i % 2 === 0 ? [`equip/cap/${g(i + 1)}`] : []), ...(i % 4 === 1 ? [`equip/cape/${g((i % 6) + 1)}`] : []),
          `equip/earrings/${g((i % 6) + 1)}`, ...(i % 3 === 0 ? ["equip/eyeAcc/g1"] : []), ...(i % 4 === 3 ? ["equip/faceAcc/g1"] : []),
          ...(i % 2 === 0 ? [`equip/shield/${g((i % 5) + 1)}`] : []), `weapon/${weapons[i % weapons.length]}/g1`
        ];
        make({ gender: i % 2 === 0 ? "male" : "female", skin: String((i % 4) + 1), face: String((i % 11) + 1), hair: String((i % 24) + 1), equips },
          110 + (i % 6) * 200, 290 + Math.floor(i / 6) * 330, `장비 ${i + 1}`, () => 900);
      }
    } else {
      overlay.message(`모르는 mode: ${mode} (compare·options·weapons·stances·hair·equips)`);
    }

    const atlases = parts.atlasesFor(cells.flatMap(c => c.view.frameNames()));
    await loader.acquire("avatar-scene", atlases);
    overlay.attach({ loader, index, extra: () => ({ mode, avatars: cells.length, atlases: atlases.join(","), missing: parts.missing.size }) });
    renderer.camera.lookAt(W / 2, H / 2);
    const started = performance.now();
    Object.assign(window, { __sirupAvatar: { mode, atlases, missing: () => [...parts.missing], stances: () => cells.map(c => c.view.stance) } });

    return {
      frame() {
        const now = fixed ?? performance.now() - started;
        cells.forEach((cell, i) => {
          const t = fixed === null ? now : cell.timeMs + fixed;
          cell.view.draw(renderer, cell.x, cell.y, mapZ(3, ZKind.OTHER_PLAYER, i * assets.rig.zSpan), t);
          const label = renderer.text.get(cell.label, LABEL);
          if (label) renderer.sprites.push({ frame: label, x: cell.x, y: cell.y + 6, z: sortKey(LayerGroup.WORLD_UI, 1) });
        });
      }
    };
  }
};

export default scene;
