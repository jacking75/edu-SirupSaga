// 수직 단면(CL16)의 procart 작업 목록(임시 그림). 항목: { category, atlas, job, bindings, catalog }.
//
// set 이름 규칙(atlas frame 이름 = set 이름). 나중에 Poe 정식 그림이 같은 이름으로 들어오면 우선순위
// (final > draft > procart > fallback)에 따라 그 그림이 쓰인다.
//   mob/<mobId>/<part>          몹 부위(mob-parts-v1)와 full(전신, actor 기본 그림)
//   npc/<npcId>/full            NPC 전신(humanoid 부위 합성)
//   avatar/skin/<n>/head, avatar/skin/<n>/<male|female>/<part>   피부·몸 부위(humanoid-parts-v1)
//   avatar/face/<n>/{eyes,eyesBlink,mouth}, avatar/expression/*  얼굴(머리 칸)
//   avatar/hair/<n>/{front,back}                                 헤어(머리 칸)
//   avatar/preview/<name>/full                                   기본 차림 전신 미리보기
//   equip/<slot>/<itemId|이름>/<part>                            의상 부위(템플릿 칸)
//   weapon/<weaponType>/<itemId>                                 무기(origin = 손잡이)
//   terrain/forest/<material>, bg/forest/<layer>, obj/forest/<kind>
//   icon/item/<itemId>, icon/meso/<1~4>                          아이콘 32×32
//   fx/<name>/<frame>, fx/particle/<kind>, fx/arrow              이펙트
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const SKINS = ["skin1", "skin2", "skin3", "skin4"];
const HAIR_COLORS = ["hairBrown", "hairDark", "hairBlonde", "hairAuburn", "hairChestnut", "hairAsh"];
const FACE_COUNT = 11;
const HAIR_STYLE_COUNT = 12;

/** 무기 종류 → 묶을 아이템 ID(종류별 첫 ID와 드롭 무기) */
const WEAPONS = [
  ["oneHandedSword", 1302000, { metal: "metal", accent: "gold" }],
  ["oneHandedAxe", 1312000, { metal: "metal", accent: "copper" }],
  ["oneHandedBlunt", 1322000, { metal: "metalDark", accent: "copper" }],
  ["dagger", 1332000, { metal: "silver", accent: "gold" }],
  ["dagger", 1332006, { metal: "metal", accent: "gem" }],
  ["wand", 1372000, { metal: "gold", accent: "gem" }],
  ["staff", 1382000, { metal: "gold", accent: "accentPink" }],
  ["twoHandedSword", 1402000, { metal: "metal", accent: "copper" }],
  ["twoHandedAxe", 1412000, { metal: "metalDark", accent: "gold" }],
  ["twoHandedBlunt", 1422000, { metal: "metalDark", accent: "copper" }],
  ["spear", 1432000, { metal: "metal", accent: "clothRed" }],
  ["polearm", 1442000, { metal: "silver", accent: "gold" }],
  ["bow", 1452000, { metal: "metal", accent: "gold", grip: "clothGreen" }],
  ["bow", 1452003, { metal: "metal", accent: "gold", grip: "clothRed" }],
  ["crossbow", 1462000, { metal: "metalDark", accent: "copper" }],
  ["claw", 1472000, { metal: "silver", accent: "gold", grip: "leather" }]
];

/** 의상 아이템: 슬롯·레시피·모양 */
const OUTFITS = [
  [1040002, "coat", { main: "clothGreen", trim: "clothCream", sleeves: "short", hem: 3, belt: true, collar: true }],
  [1060002, "pants", { main: "clothTan", length: "shorts" }],
  [1072001, "shoes", { main: "leather", height: 5, sole: "wood" }],
  [1002067, "cap", { main: "clothRed", trim: "clothCream", style: "beret" }],
  [1061009, "pants", { main: "clothNavy", length: "long", trim: "leather" }],
  [1062000, "pants", { main: "clothBlue", length: "long" }],
  [1060007, "pants", { main: "leather", length: "shorts", trim: "clothTan" }],
  [1082003, "gloves", { main: "leather", cuff: "clothTan" }],
  [1072007, "shoes", { main: "clothBlue", height: 4, sole: "wood" }]
];
const EQUIP_PARTS = { coat: "torso", pants: "pelvis", shoes: "legFront", gloves: "handFront", cap: "front", cape: "back" };

/** 소비·기타 아이템 아이콘 */
const ITEM_ICONS = [
  [2000000, { kind: "potion", color: "potionRed" }],
  [2000001, { kind: "potion", color: "potionOrange" }],
  [2000002, { kind: "potion", color: "potionWhite", big: true }],
  [2000003, { kind: "potion", color: "potionBlue" }],
  [2060000, { kind: "arrow", item: "arrow" }],
  [2061000, { kind: "arrow", item: "bolt" }],
  [2040002, { kind: "scroll", color: "clothBlue", grade: 1 }],
  [2041001, { kind: "scroll", color: "clothRed", grade: 1 }],
  [2041007, { kind: "scroll", color: "clothPurple", grade: 2 }],
  [2040402, { kind: "scroll", color: "clothGreen", grade: 2 }],
  [2041008, { kind: "scroll", color: "clothNavy", grade: 2 }],
  [4010000, { kind: "ore", color: "oreA", grade: 0 }],
  [4010002, { kind: "ore", color: "oreC", grade: 1 }],
  [4010003, { kind: "ore", color: "oreD", grade: 1 }],
  [4020000, { kind: "ore", color: "oreB", grade: 0 }],
  [4020002, { kind: "ore", color: "gem", grade: 1 }],
  [4020003, { kind: "ore", color: "accentPink", grade: 2 }],
  [4000019, { kind: "etc", item: "moss-pebble" }],
  [4000011, { kind: "etc", item: "acorn" }],
  [4000003, { kind: "etc", item: "petal" }]
];

const OBJECTS = [
  "tree-large", "tree-medium", "tree-dark", "tree-pine", "bush-small", "bush-large", "bush-flower-pink", "bush-flower-yellow",
  "flower-yellow", "flower-pink", "flower-blue", "flower-white", "rock-large", "rock-small", "rock-mossy", "sign-board",
  "sign-arrow", "house-small", "fence", "lantern-post", "log", "stump", "crate", "barrel", "mushroom-cluster", "well", "grass-tuft"
];

const STARTER = {
  coat: OUTFITS[0][2], pants: OUTFITS[1][2], shoes: OUTFITS[2][2]
};

function contentIds() {
  const items = JSON.parse(readFileSync(join(REPO_ROOT, "content", "rules", "items.json"), "utf8")).items;
  return new Set(items.map(item => item.itemId));
}

export function buildJobs() {
  const out = [];
  const add = (category, atlas, name, recipe, params = {}, extra = {}) => {
    out.push({ category, atlas, job: { name, recipe, seed: extra.seed ?? name, params }, bindings: extra.bindings ?? [], catalog: extra.catalog });
  };
  const known = contentIds();
  const itemBinding = (id, fields) => {
    if (!known.has(id)) throw new Error(`content에 없는 아이템이다: ${id}`);
    return { section: "items", id: String(id), icon: `icon/item/${id}`, ...fields };
  };

  // ---- 몹(사냥터 3종) ----
  const mob = (id, recipe, params, note) => add("mob", "pc-mob-forest", `mob/${id}`, recipe, params, {
    bindings: [{ section: "actors", id: `mob:${id}`, set: `mob/${id}`, frame: `mob/${id}/full` }],
    catalog: { contentId: `mob:${id}`, note }
  });
  mob(100100, "mob.blob", { main: "pebble", accent: "moss", eyeStyle: "round", mouthStyle: "open" }, "이끼 조약돌 정령(둥근 젤리 계열)");
  mob(120100, "mob.beast", { main: "furAcorn", accent: "acornCap", eyeStyle: "round", mouthStyle: "smile" }, "도토리 투구 숲 짐승(네발 계열)");
  mob(130100, "mob.winged", { main: "petalBody", accent: "petal", eyeStyle: "sparkle", mouthStyle: "smile" }, "꽃잎 날개 비행체(날개 계열)");
  // 계열 견본(바인딩 없음): 레시피 범위 확인과 CL26 배정용
  const samples = [
    ["blob", { main: "slug", accent: "accentPink", eyeStyle: "sleepy", size: 0.9 }],
    ["shell", {}],
    ["fungus", {}],
    ["beast", { main: "hairAsh", accent: "fungusCap", eyeStyle: "tall", size: 1.1 }],
    ["winged", { main: "accentBlue", accent: "leaf", ornament: false }],
    ["doll", {}]
  ];
  for (const [family, params] of samples) add("mob", "pc-mob-sample", `mob/sample/${family}`, `mob.${family}`, params, { catalog: { sample: true } });

  // ---- 캐릭터 옵션 ----
  SKINS.forEach((skin, i) => add("humanoid", "pc-avatar", `avatar/skin/${i + 1}`, "humanoid.body", { skin }, { catalog: { option: "skin", index: i + 1 } }));
  for (let i = 0; i < FACE_COUNT; i += 1) add("humanoid", "pc-avatar", `avatar/face/${i + 1}`, "humanoid.face", { face: i }, { catalog: { option: "face", index: i + 1 } });
  add("humanoid", "pc-avatar", "avatar/expression", "humanoid.expression", {}, { catalog: { option: "expression" } });
  for (let i = 0; i < HAIR_STYLE_COUNT * 2; i += 1) {
    const style = i % HAIR_STYLE_COUNT;
    const color = HAIR_COLORS[(style + Math.floor(i / HAIR_STYLE_COUNT) * 3) % HAIR_COLORS.length];
    add("humanoid", "pc-avatar", `avatar/hair/${i + 1}`, "humanoid.hair", { style, color }, { catalog: { option: "hair", index: i + 1, style: style + 1, color } });
  }
  const starterWeapon = { type: "oneHandedSword", ...WEAPONS[0][2] };
  add("humanoid", "pc-npc", "avatar/preview/male", "humanoid.composite",
    { skin: "skin1", gender: "male", face: 0, hairStyle: 0, hairColor: "hairBrown", outfit: { ...STARTER, weapon: starterWeapon } },
    { bindings: [{ section: "actors", id: "character:test", set: "avatar/preview/male", frame: "avatar/preview/male/full" }] });
  add("humanoid", "pc-npc", "avatar/preview/female", "humanoid.composite",
    { skin: "skin2", gender: "female", face: 2, hairStyle: 7, hairColor: "hairAuburn", outfit: { ...STARTER, coat: { ...STARTER.coat, main: "clothBlue" } } });

  // ---- NPC(마을 맵 100000000 spawn) ----
  add("humanoid", "pc-npc", "npc/1001000", "humanoid.composite", {
    skin: "skin3", gender: "male", face: 0, hairStyle: 3, hairColor: "hairDark",
    outfit: {
      coat: { main: "clothCream", trim: "clothGreen", sleeves: "long", hem: 4, belt: false, apron: "clothGreen", collar: true },
      pants: { main: "clothNavy", length: "long" }, shoes: { main: "leather", height: 3, sole: "wood" }
    }
  }, { bindings: [{ section: "npcs", id: "npc:1001000", set: "npc/1001000", frame: "npc/1001000/full" }], catalog: { contentId: "npc:1001000", note: "상점 주인: 앞치마 차림" } });
  add("humanoid", "pc-npc", "npc/1002005", "humanoid.composite", {
    skin: "skin1", gender: "female", face: 6, hairStyle: 10, hairColor: "hairAsh",
    outfit: {
      coat: { main: "clothPurple", trim: "gold", sleeves: "long", hem: 8, belt: true, collar: true },
      pants: { main: "clothCream", length: "long" }, shoes: { main: "leather", height: 6, sole: "wood" },
      cap: { main: "clothNavy", trim: "gold", style: "hat" }
    }
  }, { bindings: [{ section: "npcs", id: "npc:1002005", set: "npc/1002005", frame: "npc/1002005/full" }], catalog: { contentId: "npc:1002005", note: "창고지기: 긴 옷과 모자" } });

  // ---- 장비 ----
  for (const [id, slot, params] of OUTFITS) {
    add("equip", "pc-avatar", `equip/${slot}/${id}`, `equip.${slot}`, params, { catalog: { itemId: id, slot } });
  }
  add("equip", "pc-avatar", "equip/cape/sample", "equip.cape", { main: "clothRed", inner: "clothNavy", length: 28 }, { catalog: { sample: true } });
  add("equip", "pc-avatar", "equip/gloves/sample", "equip.gloves", { main: "clothCream", cuff: "clothRed" }, { catalog: { sample: true } });
  add("equip", "pc-avatar", "equip/cap/sample-hood", "equip.cap", { main: "clothGreen", trim: "clothTan", style: "hood" }, { catalog: { sample: true } });
  for (const [type, id, look] of WEAPONS) {
    add("equip", "pc-avatar", `weapon/${type}/${id}`, "equip.weapon", { type, ...look }, { catalog: { itemId: id, weaponType: type } });
  }

  // ---- 지형·배경·오브젝트 ----
  add("terrain", "pc-terrain-forest", "terrain/forest", "terrain.forest", {}, { catalog: { region: "forest" } });
  add("background", "pc-bg-forest", "bg/forest", "background.forest", {}, { catalog: { region: "forest" } });
  OBJECTS.forEach(kind => add("object", "pc-obj-forest", `obj/forest/${kind}`, "object.forest", { kind }, { catalog: { region: "forest" } }));

  // ---- 아이콘(아이템 binding 포함) ----
  for (let tier = 1; tier <= 4; tier += 1) add("icon", "pc-icon", `icon/meso/${tier}`, "icon.item", { kind: "coin", tier }, { catalog: { meso: tier } });
  for (const [id, params] of ITEM_ICONS) {
    add("icon", "pc-icon", `icon/item/${id}`, "icon.item", params, { bindings: [itemBinding(id, {})] });
  }
  for (const [id, slot, params] of OUTFITS) {
    add("icon", "pc-icon", `icon/item/${id}`, "icon.item", { kind: "armor", slot, color: params.main, trim: params.trim ?? params.cuff ?? "clothCream" }, {
      bindings: [itemBinding(id, { equip: `equip/${slot}/${id}`, equipFrame: `equip/${slot}/${id}/${EQUIP_PARTS[slot]}` })]
    });
  }
  for (const [type, id, look] of WEAPONS) {
    add("icon", "pc-icon", `icon/item/${id}`, "icon.item", { kind: "weapon", type, metal: look.metal, accent: look.accent }, {
      bindings: [itemBinding(id, { equip: `weapon/${type}/${id}`, weaponType: type })]
    });
  }

  // ---- 이펙트 ----
  add("effect", "pc-fx", "fx/slash", "effect.slash");
  add("effect", "pc-fx", "fx/hit", "effect.hit");
  add("effect", "pc-fx", "fx/levelup", "effect.levelup");
  add("effect", "pc-fx", "fx/portal", "effect.portal");
  add("effect", "pc-fx", "fx/particle", "effect.particle");
  add("effect", "pc-fx", "fx/arrow", "effect.arrow");
  return out;
}
