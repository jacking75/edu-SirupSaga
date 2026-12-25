// 전 지역 적용(CL26)의 procart 작업 목록(임시 그림). 항목 형식은 vertical-slice.mjs와 같다: { category, atlas, job, bindings, catalog }.
//
// 대상: content의 모든 몹·NPC·장비·아이템 아이콘·스킬(아이콘·이펙트)·리액터·소환수·안개와 지역 세트(지형·배경·오브젝트).
// 수직 단면(vertical-slice.mjs)이 이미 만드는 작업·binding은 건너뛴다. 같은 ID에 Poe 정식 그림이 있으면 자산 도구가 정식 그림을 쓴다.
//
// 묶는 규칙(계획 CL26 3~7)
// - 몹: 이름 낱말과 몹 ID hash로 체형 계열(blob·shell·fungus·beast·winged·doll)을 정하고, 몹 ID 대역별 색 묶음에서 seed로 색을 고른다.
//   큰 판정(64×58)의 보스는 크기 1.9배다. atlas는 ID 순서 40종씩 나눈다(맵이 쓰는 몹 atlas만 읽게).
// - NPC: script 종류(상점·창고·전직·택시·이벤트 등)별 의상 계열에서 seed로 피부·헤어·얼굴·색을 고른다.
// - 장비: 원본 요구 레벨·직업이 모두 임시값(레벨 1, 공용)이라 슬롯 안 ID 순서로 6개씩(무기는 종류 안 5개씩) 시각 그룹을 만든다.
//   같은 그룹은 같은 그림·아이콘을 쓴다. 장신구·방패·펫 장비는 리그 slot이 없어 아이콘만 만든다.
// - 아이콘: 장비는 그룹 아이콘, 그 밖의 아이템은 분류(ID 앞 3자리)별 형태 + seed 색 변형이다. 같은 변수의 아이콘은 하나로 합친다.
// - 스킬: 스킬마다 아이콘(계열 색 판 + 효과 문양), 이펙트는 직업 계열 × 효과 종류(burst·streak·aura·swirl·cloud)로 나눠 공유한다.
// 원작 몹·NPC·장비의 이름·색·무늬를 프롬프트나 변수로 재현하지 않는다(역할·체형만 이어받는다).
//
// atlas 묶음(CL27 draw call): 캐릭터 한 명의 부위(몸·얼굴·헤어·장비·무기)는 모두 `pc-avatar`, 드롭·창에 쓰는 아이템 아이콘은 모두 `pc-icon`에
// 둔다. 부위가 슬롯별 atlas에 흩어지면 캐릭터마다 texture가 번갈아 바뀌어 묶음 그리기가 끊긴다(100명 장면 draw call 1,837 → CL27 기록).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REGIONS } from "./regions.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const readJson = path => JSON.parse(readFileSync(join(REPO_ROOT, path), "utf8"));

/** FNV-1a 32bit. 작업 변수를 ID에서 결정적으로 고른다(렌더 난수는 레시피의 seed 난수가 따로 맡는다). */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}
const pick = (list, key) => list[hash(key) % list.length];
const chunked = (sortedIds, size) => new Map(sortedIds.map((id, index) => [id, Math.floor(index / size)]));

// ---------- 몹 ----------

const FAMILY_RIG = { blob: "mob-blob", shell: "mob-blob", beast: "mob-legged", winged: "mob-flyer", fungus: "mob-boss", doll: "mob-boss" };
const FAMILY_WEIGHTS = [["blob", 22], ["beast", 20], ["fungus", 15], ["doll", 15], ["winged", 16], ["shell", 12]];
const NAME_FAMILY = [
  [/달팽이|snail|shell|껍질/i, "shell"], [/버섯|mush|fung/i, "fungus"], [/슬라임|slime|젤리/i, "blob"],
  [/돼지|pig|늑대|wolf|곰|bear|원숭이|monkey|balrog|발록|마왕/i, "beast"], [/새|bird|박쥐|bat|요정|fairy|pianus|피아누스|거대어/i, "winged"],
  [/인형|doll|toy|장난감|골렘|golem/i, "doll"]
];
/** 몹 ID 대역 → 색 묶음 후보(main, accent). 대역이 지역·레벨과 대략 이어지는 원본 ID 체계만 이어받는다. */
const MOB_COLORS = [
  { max: 1999999, main: ["pebble", "slug", "furAcorn", "petalBody", "moss", "fungusStem", "slimeGreen", "furPink"], accent: ["moss", "acornCap", "petal", "shellSpiral", "fungusCap", "accentPink"] },
  { max: 3999999, main: ["slimeBlue", "furGrey", "dollCloth", "furWhite", "hairChestnut", "slimePurple"], accent: ["accentBlue", "gem", "fungusCap", "accentYellow", "clothRed"] },
  { max: 5999999, main: ["furBlack", "shadow", "golem", "boneWhite", "metalDark", "hairAuburn"], accent: ["flame", "crystal", "accentYellow", "clothPurple", "copper"] },
  { max: 7999999, main: ["shadow", "furBlack", "golem", "flame", "slimePurple", "boneWhite"], accent: ["flame", "crystal", "gold", "clothRed", "gem"] },
  { max: 9199999, main: ["shadow", "flame", "furBlack", "golem", "metalDark"], accent: ["flame", "gold", "crystal", "clothRed"] },
  { max: 9399999, main: ["toyPink", "toyYellow", "toyBlue", "toyGreen", "dollCloth"], accent: ["toyBlue", "toyPink", "accentYellow", "gem"] },
  { max: Infinity, main: ["golem", "furGrey", "metal", "clothTan"], accent: ["clothRed", "accentBlue", "gold"] }
];
const EYES = ["round", "tall", "sleepy", "sharp", "sparkle", "button", "happy"];
const MOUTHS = ["smile", "open", "flat", "frown", "cat", "o"];

function mobFamily(mob, boss) {
  for (const [pattern, family] of NAME_FAMILY) if (pattern.test(mob.name)) return family;
  if (boss) return pick(["beast", "fungus", "doll", "blob"], `boss:${mob.mobId}`);
  const total = FAMILY_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
  let roll = hash(`family:${mob.mobId}`) % total;
  for (const [family, weight] of FAMILY_WEIGHTS) {
    if (roll < weight) return family;
    roll -= weight;
  }
  return "blob";
}

function mobJobs(add, skip) {
  const mobs = readJson("content/rules/combat.json").mobs;
  const actors = new Map(readJson("content/visuals/actors.json").actors.map(actor => [actor.contentId, actor]));
  const ids = mobs.map(mob => mob.mobId).sort((a, b) => a - b);
  const chunk = chunked(ids, 40);
  for (const mob of mobs) {
    const name = `mob/${mob.mobId}`;
    if (skip.has(name)) continue;
    const hitbox = actors.get(`mob:${mob.mobId}`)?.hitbox;
    const boss = (hitbox?.width ?? 0) >= 60;
    const family = mobFamily(mob, boss);
    const colors = MOB_COLORS.find(band => mob.mobId <= band.max);
    const key = String(mob.mobId);
    const size = boss ? 1.9 : 0.85 + (hash(`size:${key}`) % 31) / 100;
    add("mob", `pc-mob-${String(chunk.get(mob.mobId)).padStart(2, "0")}`, name, `mob.${family}`, {
      main: pick(colors.main, `main:${key}`), accent: pick(colors.accent, `accent:${key}`),
      eyeStyle: pick(EYES, `eye:${key}`), mouthStyle: pick(MOUTHS, `mouth:${key}`), ornament: hash(`orn:${key}`) % 4 !== 0, size: Math.round(size * 100) / 100
    }, {
      bindings: [{ section: "actors", id: `mob:${mob.mobId}`, set: name, frame: `${name}/full` }],
      catalog: { contentId: `mob:${mob.mobId}`, family, mobRig: FAMILY_RIG[family], boss, note: "CL26 계열 변형(임시 그림)" }
    });
  }
}

// ---------- NPC ----------

const SKINS = ["skin1", "skin2", "skin3", "skin4"];
const HAIRS = ["hairBrown", "hairDark", "hairBlonde", "hairAuburn", "hairChestnut", "hairAsh"];
const CLOTH = ["clothGreen", "clothTan", "clothBlue", "clothRed", "clothCream", "clothNavy", "clothPurple", "leather"];
/** script 종류 → 의상 계열(독자 결정): 앞치마 상인·긴 옷 관리인·갑옷풍 교관·여행복 안내원·평상복 주민 */
const ROLE_OUTFIT = {
  shop: "merchant", "repair-shop": "merchant", "repair-missing": "merchant", "repair-noop": "merchant", craft: "merchant",
  storage: "keeper", guild: "keeper", "pet-training": "keeper", "dialogue-stateful": "keeper", roger: "keeper",
  "job-advancement": "mentor", training: "mentor", "training-timed": "mentor",
  taxi: "traveler", "taxi-custom": "traveler", "taxi-vip": "traveler",
  "stylist-vip": "stylist", "stylist-random": "stylist", "dialogue-appearance": "stylist",
  event: "festival", "event-reward": "festival", "dialogue-exchange": "merchant"
};

function npcOutfit(role, key) {
  const main = pick(CLOTH, `main:${key}`);
  const trim = pick(["clothCream", "gold", "clothTan", "leather", "clothNavy"], `trim:${key}`);
  const pants = { main: pick(["clothNavy", "clothTan", "leather", "clothBlue", "clothCream"], `pants:${key}`), length: "long" };
  const shoes = { main: pick(["leather", "clothNavy", "wood"], `shoes:${key}`), height: 3 + (hash(`sh:${key}`) % 4), sole: "wood" };
  switch (role) {
    case "merchant":
      return { coat: { main: "clothCream", trim: main, sleeves: "long", hem: 4, belt: false, apron: main, collar: true }, pants, shoes };
    case "keeper":
      return { coat: { main, trim, sleeves: "long", hem: 8, belt: true, collar: true }, pants, shoes, cap: hash(`cap:${key}`) % 2 ? { main: pick(CLOTH, `capc:${key}`), trim, style: "hat" } : undefined };
    case "mentor":
      return { coat: { main: pick(["metal", "metalDark", "clothNavy", "clothPurple"], `m:${key}`), trim: "gold", sleeves: "long", hem: 5, belt: true, collar: false }, pants, shoes: { ...shoes, height: 7 }, gloves: { main: "leather", cuff: trim }, cape: hash(`cape:${key}`) % 2 ? { main, inner: "clothNavy", length: 30 } : undefined };
    case "traveler":
      return { coat: { main, trim, sleeves: "short", hem: 3, belt: true, collar: true }, pants: { ...pants, length: "shorts" }, shoes: { ...shoes, height: 6 }, cap: { main: pick(CLOTH, `capc:${key}`), trim, style: "beret" } };
    case "stylist":
      return { coat: { main: pick(["clothPurple", "accentPink", "clothBlue"], `m:${key}`), trim: "gold", sleeves: "long", hem: 6, belt: false, collar: true }, pants, shoes };
    case "festival":
      return { coat: { main: pick(["clothRed", "accentYellow", "accentPink"], `m:${key}`), trim: "clothCream", sleeves: "short", hem: 3, belt: true, collar: true }, pants, shoes, cap: { main: "clothRed", trim: "gold", style: "bandana" } };
    default:
      return { coat: { main, trim, sleeves: pick(["short", "long"], `sl:${key}`), hem: 3 + (hash(`hem:${key}`) % 4), belt: hash(`belt:${key}`) % 2 === 0, collar: true }, pants: { ...pants, length: pick(["long", "shorts"], `len:${key}`) }, shoes };
  }
}

function npcJobs(add, skip) {
  const npcs = readJson("content/visuals/actors.json").actors.filter(actor => actor.category === "npc");
  const rules = readJson("content/rules/npcs.json");
  const roleOf = new Map(rules.scripts.map(script => [script.npcId, ROLE_OUTFIT[script.kind] ?? "resident"]));
  for (const advancement of rules.jobAdvancements) roleOf.set(advancement.npcId, "mentor");
  const ids = npcs.map(npc => Number(npc.contentId.slice(4))).sort((a, b) => a - b);
  const chunk = chunked(ids, 60);
  for (const id of ids) {
    const name = `npc/${id}`;
    if (skip.has(name)) continue;
    const key = String(id);
    const role = roleOf.get(id) ?? "resident";
    const outfit = Object.fromEntries(Object.entries(npcOutfit(role, key)).filter(([, value]) => value !== undefined));
    add("humanoid", `pc-npc-${chunk.get(id)}`, name, "humanoid.composite", {
      skin: pick(SKINS, `skin:${key}`), gender: hash(`g:${key}`) % 2 ? "female" : "male", face: hash(`face:${key}`) % 11,
      hairStyle: hash(`hair:${key}`) % 12, hairColor: pick(HAIRS, `hc:${key}`), outfit
    }, {
      bindings: [{ section: "npcs", id: `npc:${id}`, set: name, frame: `${name}/full` }],
      catalog: { contentId: `npc:${id}`, role, note: "CL26 역할별 의상 변형(임시 그림)" }
    });
  }
}

// ---------- 장비·아이콘 ----------

const SLOT_OF_PREFIX = {
  100: "cap", 101: "face", 102: "eye", 103: "earring", 104: "coat", 105: "longcoat", 106: "pants", 107: "shoes", 108: "gloves",
  109: "shield", 110: "cape", 181: "petEquip"
};
const WEAPON_OF_PREFIX = {
  130: "oneHandedSword", 131: "oneHandedAxe", 132: "oneHandedBlunt", 133: "dagger", 137: "wand", 138: "staff", 140: "twoHandedSword",
  141: "twoHandedAxe", 142: "twoHandedBlunt", 143: "spear", 144: "polearm", 145: "bow", 146: "crossbow", 147: "claw"
};
/** 리그에 그리는 장비 slot → (기본 부위 frame) */
const EQUIP_MAIN_PART = { coat: "torso", longcoat: "torso", pants: "pelvis", shoes: "legFront", gloves: "handFront", cap: "front", cape: "back" };
const METALS = ["metal", "metalDark", "silver", "gold", "copper"];
const ACCENTS = ["gold", "copper", "gem", "clothRed", "accentPink", "clothGreen", "crystal"];

function equipLook(slot, key, grade) {
  const main = pick(CLOTH, `main:${key}`);
  const trim = pick(["clothCream", "gold", "clothTan", "leather", "clothNavy", "silver"], `trim:${key}`);
  switch (slot) {
    case "coat": return { main, trim, sleeves: pick(["short", "long", "none"], `sl:${key}`), hem: 2 + (hash(`hem:${key}`) % 5), belt: hash(`b:${key}`) % 2 === 0, collar: hash(`c:${key}`) % 3 !== 0 };
    case "longcoat": return { main, trim, sleeves: pick(["short", "long"], `sl:${key}`), hem: 10 + (hash(`hem:${key}`) % 5), belt: hash(`b:${key}`) % 2 === 0, collar: true, pantsMain: pick(CLOTH, `pm:${key}`) };
    case "pants": return { main, length: pick(["long", "shorts"], `len:${key}`), trim: hash(`t:${key}`) % 2 ? trim : undefined };
    case "shoes": return { main: pick(["leather", ...CLOTH], `main:${key}`), height: 3 + (hash(`h:${key}`) % 5), sole: pick(["wood", "leather", "metalDark"], `sole:${key}`) };
    case "gloves": return { main: pick(["leather", ...CLOTH, "metal"], `main:${key}`), cuff: trim };
    case "cap": return { main, trim, style: pick(["beret", "hat", "bandana", "hood"], `style:${key}`) };
    case "cape": return { main, inner: pick(CLOTH, `in:${key}`), length: 24 + (hash(`len:${key}`) % 14) };
    default: return { main, trim, grade };
  }
}

/** 아이템 분류(ID 앞 3자리) → 아이콘 형태와 색 후보(장비 외) */
const ICON_KIND = {
  200: { kind: "potion", colors: ["potionRed", "potionOrange", "potionWhite", "potionBlue", "accentPink", "slimeGreen"], big: true },
  201: { kind: "misc", item: "food", colors: ["potionRed", "accentYellow", "furAcorn", "accentPink"] },
  202: { kind: "misc", item: "food", colors: ["potionOrange", "accentYellow", "slimeGreen", "accentPink", "furAcorn", "potionBlue"] },
  203: { kind: "scroll", colors: ["clothBlue", "clothGreen", "accentYellow"] },
  204: { kind: "scroll", colors: ["clothBlue", "clothRed", "clothPurple", "clothGreen", "clothNavy", "accentYellow", "accentPink", "clothTan"], graded: true },
  205: { kind: "potion", colors: ["potionWhite", "accentBlue"] },
  206: { kind: "arrow", item: "arrow" },
  207: { kind: "misc", item: "star", colors: ["metal", "gold", "metalDark", "crystal", "flame"] },
  210: { kind: "misc", item: "bag", colors: ["clothRed", "clothPurple"] },
  212: { kind: "misc", item: "food", colors: ["accentPink"] },
  228: { kind: "misc", item: "book", colors: ["clothNavy"] },
  229: { kind: "misc", item: "book", colors: ["clothNavy", "clothRed", "clothGreen", "clothPurple"] },
  301: { kind: "misc", item: "chair", colors: ["plank", "clothRed", "clothBlue"] },
  399: { kind: "misc", item: "box", colors: ["clothTan", "clothRed", "clothBlue", "clothGreen", "clothPurple"] },
  400: { kind: "etc", colors: [] },
  401: { kind: "ore", colors: ["oreA", "oreB", "oreC", "oreD"] },
  402: { kind: "ore", colors: ["gem", "accentPink", "oreC", "crystal", "slimeGreen"] },
  403: { kind: "misc", item: "box", colors: ["clothTan", "clothRed", "clothBlue", "clothGreen", "clothPurple", "accentYellow"] },
  408: { kind: "misc", item: "gem", colors: ["gem", "crystal", "accentPink"] },
  413: { kind: "misc", item: "box", colors: ["metal", "plank", "copper"] },
  416: { kind: "misc", item: "book", colors: ["clothTan", "clothGreen"] },
  422: { kind: "misc", item: "gem", colors: ["gold"] },
  500: { kind: "misc", item: "egg", colors: ["accentPink", "accentBlue"] },
  504: { kind: "misc", item: "ticket", colors: ["accentBlue", "accentYellow"] },
  505: { kind: "misc", item: "ticket", colors: ["clothPurple", "accentPink"] },
  507: { kind: "misc", item: "ticket", colors: ["clothRed"] },
  512: { kind: "misc", item: "box", colors: ["accentPink", "accentYellow", "accentBlue"] },
  513: { kind: "misc", item: "gem", colors: ["accentYellow"] },
  515: { kind: "misc", item: "ticket", colors: ["clothGreen", "clothBlue", "accentPink", "accentYellow"] },
  517: { kind: "misc", item: "ticket", colors: ["accentBlue"] },
  518: { kind: "misc", item: "ticket", colors: ["accentYellow"] },
  522: { kind: "misc", item: "ticket", colors: ["clothPurple"] },
  545: { kind: "misc", item: "bag", colors: ["accentPink"] }
};
const ETC_ITEMS = ["moss-pebble", "acorn", "petal"];

function equipAndIconJobs(add, skip, skipBindings) {
  const items = readJson("content/rules/items.json").items;
  const iconSets = new Map(); // 아이콘 변수 signature → set 이름(같은 변수는 하나로 합친다)
  const iconFor = (params, atlas) => {
    const signature = JSON.stringify(params);
    if (iconSets.has(signature)) return iconSets.get(signature);
    const name = `icon/group/${iconSets.size + 1}`;
    iconSets.set(signature, name);
    add("icon", atlas, name, "icon.item", params, { catalog: { iconGroup: true } });
    return name;
  };
  const bySlot = new Map();
  for (const item of items) {
    if (skipBindings.has(String(item.itemId))) continue;
    const prefix = Math.floor(item.itemId / 10000);
    const slot = SLOT_OF_PREFIX[prefix] ?? (WEAPON_OF_PREFIX[prefix] ? `weapon:${WEAPON_OF_PREFIX[prefix]}` : undefined);
    if (item.category === 1 && slot) {
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      bySlot.get(slot).push(item);
      continue;
    }
    // 장비 외 아이템: 분류별 아이콘 변형
    const spec = ICON_KIND[prefix] ?? { kind: "misc", item: "box", colors: ["clothTan", "clothBlue"] };
    const variant = hash(`icon:${item.itemId}`);
    const params = { kind: spec.kind };
    if (spec.item) params.item = spec.item;
    if (spec.kind === "etc") params.item = ETC_ITEMS[variant % ETC_ITEMS.length];
    if (spec.colors?.length) params.color = spec.colors[variant % spec.colors.length];
    if (spec.big) params.big = variant % 3 === 0;
    if (spec.graded) params.grade = variant % 4;
    if (spec.kind === "arrow") params.item = item.itemId >= 2061000 ? "bolt" : "arrow";
    const icon = iconFor(params, "pc-icon");
    add.binding({ section: "items", id: String(item.itemId), icon });
  }
  // 장비: 슬롯 안 ID 순서로 묶는다
  for (const [slot, list] of [...bySlot].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    list.sort((a, b) => a.itemId - b.itemId);
    const weaponType = slot.startsWith("weapon:") ? slot.slice(7) : undefined;
    const size = weaponType ? 5 : 6;
    for (let start = 0; start < list.length; start += size) {
      const group = list.slice(start, start + size);
      const groupIndex = start / size + 1;
      const key = `${slot}:${groupIndex}`;
      const grade = Math.min(3, Math.floor((start / list.length) * 4));
      let equip;
      let equipFrame;
      let icon;
      if (weaponType) {
        const look = { type: weaponType, metal: pick(METALS, `metal:${key}`), accent: pick(ACCENTS, `acc:${key}`), grip: pick(["leather", "clothRed", "clothNavy", "wood"], `grip:${key}`) };
        equip = `weapon/${weaponType}/g${groupIndex}`;
        add("equip", "pc-avatar", equip, "equip.weapon", look, { catalog: { equipGroup: key, items: group.map(item => item.itemId) } });
        icon = iconFor({ kind: "weapon", type: weaponType, metal: look.metal, accent: look.accent, grade }, "pc-icon");
      } else if (EQUIP_MAIN_PART[slot]) {
        const look = equipLook(slot, key, grade);
        equip = `equip/${slot}/g${groupIndex}`;
        equipFrame = `${equip}/${EQUIP_MAIN_PART[slot]}`;
        add("equip", "pc-avatar", equip, `equip.${slot}`, look, { catalog: { equipGroup: key, items: group.map(item => item.itemId) } });
        const iconKind = slot === "longcoat" ? { kind: "longcoat" } : slot === "cape" ? { kind: "cape" } : { kind: "armor", slot };
        icon = iconFor({ ...iconKind, color: look.main, trim: look.trim ?? look.cuff ?? look.inner ?? "clothCream", grade }, "pc-icon");
      } else {
        // 리그에 그리지 않는 장비: 아이콘만
        const color = pick([...CLOTH, "gold", "silver", "gem", "crystal"], `main:${key}`);
        const params = slot === "shield" ? { kind: "shield", color, trim: pick(["gold", "silver", "copper"], `t:${key}`), grade }
          : slot === "earring" ? { kind: "accessory", item: "earring", color, grade }
            : slot === "eye" ? { kind: "accessory", item: "glasses", color, grade }
              : slot === "face" ? { kind: "accessory", item: "mask", color, grade }
                : { kind: "misc", item: "box", color, grade };
        icon = iconFor(params, "pc-icon");
      }
      for (const item of group) {
        const binding = { section: "items", id: String(item.itemId), icon };
        if (equip) binding.equip = equip;
        if (equipFrame) binding.equipFrame = equipFrame;
        if (weaponType) binding.weaponType = weaponType;
        add.binding(binding);
      }
    }
  }
}

// ---------- 스킬 ----------

/** 직업 ID(백의 자리까지) → 계열 이름·색(아이콘 판·문양, 이펙트 3색). 자체 결정 */
const SKILL_FAMILIES = [
  { test: job => job < 100, name: "beginner", plate: "accentYellow", glyph: "clothGreen", fx: ["#FFFFFF", "#FFF07A", "#E8C040"] },
  { test: job => job >= 100 && job < 200, name: "warrior", plate: "clothRed", glyph: "flame", fx: ["#FFF2D0", "#FF9A4A", "#D8602A"] },
  { test: job => job >= 210 && job < 220, name: "mage-fire", plate: "flame", glyph: "potionRed", fx: ["#FFE8C0", "#FF7A3A", "#B8402A"] },
  { test: job => job >= 220 && job < 230, name: "mage-ice", plate: "accentBlue", glyph: "ice", fx: ["#F0FBFF", "#7AD0FF", "#3A8ED8"] },
  { test: job => job >= 230 && job < 240, name: "mage-holy", plate: "accentWhite", glyph: "accentYellow", fx: ["#FFFFFF", "#FFF2B0", "#E8D07A"] },
  { test: job => job >= 200 && job < 300, name: "mage", plate: "clothPurple", glyph: "crystal", fx: ["#F4ECFF", "#B894F0", "#7A5AC8"] },
  { test: job => job >= 300 && job < 400, name: "bowman", plate: "clothGreen", glyph: "slimeGreen", fx: ["#F4FFE0", "#C8EE78", "#88B848"] },
  { test: job => job >= 400 && job < 500, name: "thief", plate: "clothNavy", glyph: "slimePurple", fx: ["#F2E8FF", "#C88AFF", "#8A5AC8"] },
  { test: () => true, name: "gm", plate: "gold", glyph: "accentPink", fx: ["#FFFFFF", "#FFD27A", "#E8A040"] }
];
/** 서버 효과 번호 → 아이콘 문양·이펙트 종류. 0 패시브 1 근접 2 원거리 3 마법 4 버프 5 회복 6 해제 7 소환 8 안개 9 순간이동, 그 밖은 버프·디버프 계열 */
const EFFECT_KIND = {
  0: ["passive", "aura"], 1: ["melee", "burst"], 2: ["ranged", "streak"], 3: ["magic", "burst"], 4: ["buff", "aura"], 5: ["heal", "aura"],
  6: ["heal", "aura"], 7: ["summon", "swirl"], 8: ["mist", "cloud"], 9: ["buff", "swirl"], 10: ["magic", "burst"], 11: ["summon", "swirl"], 12: ["buff", "aura"]
};

function skillJobs(add) {
  const skills = readJson("content/rules/abilities.json").skills;
  const effects = new Set();
  for (const skill of skills) {
    const family = SKILL_FAMILIES.find(entry => entry.test(skill.jobId));
    const [glyph, fx] = EFFECT_KIND[skill.effect] ?? ["buff", "aura"];
    const icon = `icon/skill/${skill.skillId}`;
    add("icon", "pc-icon-skill", icon, "icon.skill", { effect: glyph, color: family.glyph, plate: family.plate }, { catalog: { skillId: skill.skillId, family: family.name } });
    const effect = `fx/skill/${family.name}/${fx}`;
    if (!effects.has(effect)) {
      effects.add(effect);
      add("effect", "pc-fx-skill", effect, "effect.skill", { kind: fx, color: family.fx }, { catalog: { family: family.name, kind: fx } });
    }
    add.binding({ section: "skills", id: String(skill.skillId), icon, effect, effectFrame: `${effect}/0` });
  }
}

// ---------- 리액터·소환수·안개 ----------

const REACTOR_LOOKS = [
  ["crate", { wood: "toyYellow", plank: "toyPink" }], ["barrel", undefined], ["crystal-cluster", undefined], ["mushroom-cluster", undefined],
  ["toy-block", undefined], ["seashell", undefined], ["rock-mossy", undefined], ["stump", undefined]
];

function specialActorJobs(add) {
  const actors = readJson("content/visuals/actors.json").actors;
  const reactors = actors.filter(actor => actor.category === "reactor").map(actor => actor.contentId).sort();
  reactors.forEach((contentId, index) => {
    const id = contentId.slice("reactor:".length);
    const [kind, remap] = REACTOR_LOOKS[index % REACTOR_LOOKS.length];
    const params = remap ? { kind, remap } : { kind };
    add("object", "pc-reactor", `reactor/${id}`, "object.forest", params, {
      bindings: [{ section: "actors", id: contentId, set: `reactor/${id}`, frame: `reactor/${id}` }],
      catalog: { contentId, note: "CL26 리액터(임시 그림, 상태별 그림 없음)" }
    });
  });
  add("mob", "pc-reactor", "summon/default", "mob.winged", { main: "furWhite", accent: "accentBlue", eyeStyle: "happy", mouthStyle: "smile", size: 0.7 }, {
    bindings: [{ section: "actors", id: "ability:summon", set: "summon/default", frame: "summon/default/full" }],
    catalog: { contentId: "ability:summon", note: "소환수 공통 그림(스킬별 그림 없음)" }
  });
  // 펫: 펫 아이템(ID 500xxxx)마다 작은 네발 짐승 변형(클라이언트는 `pet:<아이템 ID>`로 찾는다)
  for (const item of readJson("content/rules/items.json").items.filter(value => Math.floor(value.itemId / 10000) === 500)) {
    add("mob", "pc-reactor", `pet/${item.itemId}`, "mob.beast", { main: pick(["hairChestnut", "furWhite", "furGrey", "hairBlonde"], `pet:${item.itemId}`), accent: "clothRed", eyeStyle: "happy", mouthStyle: "cat", ornament: false, size: 0.6 }, {
      bindings: [{ section: "actors", id: `pet:${item.itemId}`, set: `pet/${item.itemId}`, frame: `pet/${item.itemId}/full` }],
      catalog: { contentId: `pet:${item.itemId}`, note: "펫 임시 그림(전신만 쓴다)" }
    });
  }
  add("effect", "pc-reactor", "fx/mist", "effect.mist", { color: ["#E6F2E0", "#B8D8A8", "#88B078"] }, {
    bindings: [{ section: "actors", id: "ability:mist", set: "fx/mist", frame: "fx/mist" }],
    catalog: { contentId: "ability:mist", note: "안개 바닥 그림" }
  });
}

// ---------- 지역 세트 ----------

function regionJobs(add) {
  for (const region of REGIONS) {
    const remap = region.remap;
    add("terrain", `pc-terrain-${region.name}`, `terrain/${region.name}`, "terrain.forest", { remap, top: region.top, flowers: region.flowers }, { catalog: { region: region.name } });
    add("background", `pc-bg-${region.name}`, `bg/${region.name}`, "background.forest", { remap, skyline: region.skyline }, { catalog: { region: region.name } });
    for (const kind of region.objects) add("object", `pc-obj-${region.name}`, `obj/${region.name}/${kind}`, "object.forest", { kind, remap }, { catalog: { region: region.name } });
  }
}

/**
 * existing: 수직 단면 작업 목록(이름·binding 중복을 건너뛴다)
 * 돌려주는 항목에 binding만 있는 묶음(atlas 없음)은 없다. ID binding은 해당 그림 작업이나 아이콘 그룹 작업에 붙인다.
 */
export function buildWorldJobs(existing) {
  const out = [];
  const byName = new Map();
  const skip = new Set(existing.map(entry => entry.job.name));
  const boundItems = new Set(existing.flatMap(entry => entry.bindings).filter(binding => binding.section === "items").map(binding => binding.id));
  const add = (category, atlas, name, recipe, params = {}, extra = {}) => {
    if (byName.has(name)) throw new Error(`world 작업 이름이 중복된다: ${name}`);
    const entry = { category, atlas, job: { name, recipe, seed: name, params }, bindings: extra.bindings ?? [], catalog: extra.catalog };
    byName.set(name, entry);
    out.push(entry);
  };
  // 아이콘·장비 그룹처럼 여러 ID가 한 그림을 쓰는 binding은 그 그림 작업에 붙인다(atlas 묶음 단위로 index가 binding을 읽는다).
  add.binding = binding => {
    const owner = byName.get(binding.icon);
    if (!owner) throw new Error(`binding이 가리키는 그림 작업이 없다: ${binding.icon}`);
    owner.bindings.push(binding);
  };
  regionJobs(add);
  mobJobs(add, skip);
  npcJobs(add, skip);
  equipAndIconJobs(add, skip, boundItems);
  skillJobs(add);
  specialActorJobs(add);
  return out;
}
