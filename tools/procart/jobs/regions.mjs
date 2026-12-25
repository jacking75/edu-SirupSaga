// 지역 세트 정의(CL26). procart 작업(world.mjs)과 지역 기본 세트 JSON(write-regions.mjs)이 같은 표를 쓴다.
//
// - remap: 숲 레시피의 색 묶음 이름 → 지역 색 묶음(palette.json). 숲(forest)은 CL16 Poe 정식 그림이라 여기 없다.
// - top: 지형 윗면("grass" 풀잎·꽃, "flat" 매끈한 포장·눈·구름·블록), flowers: 풀 윗면 작은 꽃.
// - skyline: 가까운 배경 층 모양(background.ts SKYLINES), clouds: 구름 층을 쓸지(실내·동굴·물속은 쓰지 않는다).
// - objects: 이 지역 오브젝트 종류(object.ts KINDS). decor는 자동 장식 규칙이다(가중치·흔들림·놓는 곳).
// - maps: 지역 배정 규칙. 맵 ID 앞자리(prefix)나 맵 ID 목록으로 정한다. 어디에도 맞지 않으면 forest다.
// 이름·색은 독자 결정이며 원작 지역 그림을 따르지 않는다.

const tree = (sprite, weight, extra = {}) => ({ sprite, weight, sway: 0.25, on: ["ground", "island"], minWidth: 300, ...extra });
const small = (sprite, weight, extra = {}) => ({ sprite, weight, ...extra });

export const REGIONS = [
  {
    name: "woods", areaName: "깊은 숲 지역", top: "grass", flowers: true, skyline: "trees", clouds: true,
    remap: { leaf: "leafWoods", leafDark: "leafWoodsDark", soil: "soilWoods", sky: "skyWoods", hill: "hillWoods", hillFar: "hillFarWoods" },
    objects: ["tree-large", "tree-medium", "tree-dark", "tree-pine", "bush-small", "bush-large", "bush-flower-pink", "flower-blue", "flower-white",
      "mushroom-cluster", "rock-mossy", "stump", "log", "lantern-post", "house-small", "sign-board", "grass-tuft", "crystal-cluster"],
    decor: [tree("tree-large", 0.8, { on: ["ground"], minWidth: 400 }), tree("tree-dark", 1), tree("tree-pine", 0.6), small("bush-large", 1.5, { sway: 0.3 }),
      small("bush-flower-pink", 1, { sway: 0.4 }), small("flower-blue", 1, { sway: 0.6, front: true }), small("flower-white", 0.8, { sway: 0.6 }),
      small("mushroom-cluster", 1.2), small("rock-mossy", 0.8), small("grass-tuft", 2.5, { sway: 0.7, front: true }), small("crystal-cluster", 0.3), small("stump", 0.5)]
  },
  {
    name: "canyon", areaName: "바위 협곡 지역", top: "grass", flowers: false, skyline: "mesas", clouds: true,
    remap: { leaf: "grassDry", leafDark: "grassDryDark", soil: "soilCanyon", sky: "skyCanyon", hill: "hillCanyon", hillFar: "hillFarCanyon", rock: "rockCanyon", stone: "rockCanyon", roof: "clothRed" },
    objects: ["rock-large", "rock-small", "cactus", "stump", "log", "tree-pine", "bush-small", "crate", "barrel", "fence", "sign-arrow", "lantern-post", "grass-tuft", "house-small"],
    decor: [small("rock-large", 1, { on: ["ground"], minWidth: 300 }), small("rock-small", 2), small("cactus", 1.2), small("stump", 0.6), small("log", 0.4, { on: ["ground"] }),
      tree("tree-pine", 0.5), small("bush-small", 1.2, { sway: 0.3 }), small("grass-tuft", 2, { sway: 0.6, front: true }), small("crate", 0.3)]
  },
  {
    name: "city", areaName: "항구 뒷골목 도시", top: "flat", flowers: false, skyline: "buildings", clouds: true,
    remap: { leaf: "paveTop", leafDark: "paveTopDark", soil: "soilCity", sky: "skyCity", hill: "hillCity", hillFar: "hillFarCity", wall: "wallCity", roof: "roofCity" },
    objects: ["street-lamp", "crate", "barrel", "sign-board", "sign-arrow", "fence", "house-small", "rock-small", "stall", "pillar"],
    decor: [small("street-lamp", 1, { on: ["ground", "island"], minWidth: 200 }), small("crate", 1.5), small("barrel", 1.2), small("sign-board", 0.5), small("fence", 0.8, { on: ["ground"] }), small("rock-small", 0.5)]
  },
  {
    name: "harbor", areaName: "바닷가 항구 지역", top: "grass", flowers: true, skyline: "trees", clouds: true,
    remap: { leaf: "grassBeach", soil: "soilSand", sky: "skyHarbor", hill: "seaHill", hillFar: "seaFar" },
    objects: ["palm", "crate", "barrel", "lantern-post", "sign-board", "rock-small", "rock-large", "bush-small", "flower-yellow", "seashell", "fence", "house-small", "grass-tuft"],
    decor: [tree("palm", 1, { sway: 0.3 }), small("crate", 1), small("barrel", 0.8), small("seashell", 1.2), small("rock-small", 1), small("bush-small", 1.2, { sway: 0.3 }),
      small("flower-yellow", 0.8, { sway: 0.6, front: true }), small("grass-tuft", 2, { sway: 0.7, front: true })]
  },
  {
    name: "cave", areaName: "지하 동굴 지역", top: "grass", flowers: false, skyline: "spires", clouds: false,
    remap: { leaf: "mossCave", leafDark: "mossCaveDark", soil: "soilCave", sky: "skyCave", hill: "hillCave", hillFar: "hillFarCave" },
    objects: ["crystal-cluster", "rock-large", "rock-small", "rock-mossy", "mushroom-cluster", "crate", "barrel", "lantern-post", "stump", "log", "sign-arrow"],
    decor: [small("crystal-cluster", 1.2), small("rock-large", 0.8, { on: ["ground"], minWidth: 300 }), small("rock-small", 2), small("rock-mossy", 1), small("mushroom-cluster", 1.5),
      small("lantern-post", 0.4), small("crate", 0.4)]
  },
  {
    name: "sky", areaName: "구름 위 정원", top: "flat", flowers: false, skyline: "pillars", clouds: true,
    remap: { leaf: "cloudTop", leafDark: "cloudTopDark", soil: "soilMarble", sky: "skyHigh", hill: "hillSky", hillFar: "hillFarSky", roof: "roofSky", wall: "accentWhite" },
    objects: ["pillar", "flower-white", "flower-blue", "bush-flower-pink", "lantern-post", "house-small", "sign-board", "fence", "rock-small"],
    decor: [small("pillar", 0.8, { on: ["ground", "island"], minWidth: 250 }), small("flower-white", 1.5, { sway: 0.6, front: true }), small("flower-blue", 1.2, { sway: 0.6 }),
      small("bush-flower-pink", 1, { sway: 0.4 }), small("rock-small", 0.4)]
  },
  {
    name: "snow", areaName: "눈 덮인 산 지역", top: "flat", flowers: false, skyline: "trees", clouds: true,
    remap: { leaf: "snowTop", leafDark: "pineSnow", soil: "soilIce", sky: "skySnow", hill: "hillSnow", hillFar: "hillFarSnow", crystal: "ice", rock: "soilIce" },
    objects: ["tree-pine", "rock-large", "rock-small", "crystal-cluster", "crate", "barrel", "lantern-post", "house-small", "fence", "sign-board", "stump", "log"],
    decor: [tree("tree-pine", 1.4), small("rock-large", 0.6, { on: ["ground"], minWidth: 300 }), small("rock-small", 1.5), small("crystal-cluster", 0.8), small("stump", 0.5), small("lantern-post", 0.3)]
  },
  {
    name: "toy", areaName: "장난감 성 지역", top: "flat", flowers: false, skyline: "blocks", clouds: true,
    remap: { leaf: "toyGreen", leafDark: "toyBlue", soil: "soilToy", sky: "skyToy", hill: "hillToy", hillFar: "hillFarToy", wood: "toyYellow", plank: "toyPink", roof: "toyBlue", wall: "toyPink" },
    objects: ["toy-block", "tree-medium", "bush-flower-pink", "flower-yellow", "flower-pink", "lantern-post", "house-small", "sign-board", "fence", "crate", "barrel", "pillar"],
    decor: [small("toy-block", 1.5), tree("tree-medium", 0.8), small("bush-flower-pink", 1, { sway: 0.4 }), small("flower-yellow", 1, { sway: 0.6, front: true }),
      small("flower-pink", 1, { sway: 0.6, front: true }), small("lantern-post", 0.4), small("crate", 0.5)]
  },
  {
    name: "aqua", areaName: "바닷속 지역", top: "grass", flowers: false, skyline: "coral", clouds: false,
    remap: { leaf: "seagrass", leafDark: "seagrassDark", soil: "soilSeabed", sky: "skyAqua", hill: "hillAqua", hillFar: "hillFarAqua" },
    objects: ["coral", "seashell", "rock-large", "rock-mossy", "rock-small", "bush-large", "crystal-cluster", "crate", "barrel", "grass-tuft"],
    decor: [small("coral", 1.5, { sway: 0.2 }), small("seashell", 1.2), small("rock-mossy", 1), small("rock-small", 1), small("bush-large", 0.8, { sway: 0.5 }),
      small("crystal-cluster", 0.4), small("grass-tuft", 2, { sway: 0.8, front: true })]
  },
  {
    name: "market", areaName: "시장 거리", top: "flat", flowers: false, skyline: "buildings", clouds: false,
    remap: { leaf: "floorWood", leafDark: "floorWoodDark", soil: "soilMarket", sky: "skyMarket", hill: "hillMarket", hillFar: "hillFarMarket" },
    objects: ["stall", "crate", "barrel", "sign-board", "lantern-post", "street-lamp", "fence", "bush-small", "house-small", "pillar"],
    decor: [small("stall", 0.8, { on: ["ground"], minWidth: 300 }), small("crate", 1.5), small("barrel", 1.2), small("sign-board", 0.6), small("lantern-post", 0.6), small("bush-small", 0.6, { sway: 0.3 })]
  }
];

/**
 * 맵 → 지역 배정. 원작 맵 ID 앞자리 체계의 지역 구분만 이어받은 자체 배정이다.
 * 순서대로 처음 맞는 규칙을 쓴다. ids가 prefix보다 먼저다.
 */
export const MAP_REGION_RULES = [
  { region: "harbor", ids: [60000, 104000000, 110000000] },
  { region: "forest", ids: [1010000] },
  { region: "market", ids: [180000000] },
  { region: "woods", prefix: [101, 106, 108, 251] },
  { region: "canyon", prefix: [102] },
  { region: "city", prefix: [103, 190, 191, 192, 193, 195, 600, 801] },
  { region: "cave", prefix: [105, 280] },
  { region: "sky", prefix: [130, 200] },
  { region: "snow", prefix: [211] },
  { region: "toy", prefix: [220, 221, 922] },
  { region: "aqua", prefix: [230] },
  { region: "market", prefix: [910, 912] }
];

export function regionOfMap(mapId) {
  const id = Number(mapId);
  const prefix = Math.floor(id / 1000000);
  for (const rule of MAP_REGION_RULES) {
    if (rule.ids?.includes(id)) return rule.region;
    if (id >= 1000000 && rule.prefix?.includes(prefix)) return rule.region;
  }
  return "forest";
}
