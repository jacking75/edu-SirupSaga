// CL09 리그 자세 검사(계획 10.3). 실제 humanoid-v1 리그·클립·장비 규칙(client/public/assets 발행본)으로 다음 결함을 잡는다.
// (a) 좌우 반전: 오른쪽을 볼 때(flipX) handFront·weapon 뼈와 무기 부위 sprite가 몸(발 기준점) 기준으로 대칭이 아니다
//     (예: 반전을 위치에만 적용하고 회전 행렬에는 적용하지 않으면 무기가 몸 반대쪽을 향한다).
// (b) 모자 가림: 모자를 쓰면 숨겨야 할 헤어 slot(기본 hairFront, 후드는 hairFront·hairBack)이 그려진다.
// 정보 출력: stand1 자세의 부위 frame 경계(visualBounds 제안값 근거).
// 사용: node client/scripts/verify-rig-pose.mjs   (자산 빌드 후. 실패 시 종료 코드 1)
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assets = path.join(client, "public", "assets");
const entry = `
export { evaluatePose, RigRenderer, MATRIX_STRIDE } from './src/game/render/Rig';
export { avatarRigFromJson } from './src/game/render/avatar/AvatarRig';
export { slotFrameNames, resolveEquips } from './src/game/render/avatar/AvatarParts';
`;
const bundled = await build({ stdin: { contents: entry, resolveDir: client, loader: "ts" }, bundle: true, platform: "neutral", format: "esm", write: false, target: "es2022", logLevel: "silent" });
const m = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));

const readJson = async rel => JSON.parse(await readFile(path.join(assets, rel), "utf8"));
const index = await readJson("visual-index.json");
const entryRig = index.rigs?.["humanoid-v1"];
assert.ok(entryRig, "visual index에 humanoid-v1 리그가 없다(자산 빌드를 먼저 실행한다)");
const clipJsons = {};
for (const [name, rel] of Object.entries(entryRig.clips)) clipJsons[name] = await readJson(rel);
const avatar = m.avatarRigFromJson(await readJson(entryRig.rig), clipJsons);
const { rig, clips, rules } = avatar;
const S = m.MATRIX_STRIDE;
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
let checks = 0;

// ---- (a) 좌우 반전 대칭 ----
const bone = name => rig.boneIndex.get(name);
const fakeFrame = { texture: {}, u0: 0, v0: 0, u1: 1, v1: 1, width: 14, height: 43, origin: [7, 34] };
const weaponAttachments = { weapon: { frame: fakeFrame }, handFront: { frame: { ...fakeFrame, width: 14, height: 14, origin: [7, 4] } } };
const drawn = (clip, t, flipX) => {
  const pushes = [];
  const batch = { push: s => pushes.push({ x: s.x, y: s.y, matrix: [...s.matrix], frame: s.frame }) };
  const renderer = new m.RigRenderer();
  renderer.beginFrame();
  renderer.draw(batch, { rig, clip, timeMs: t, attachments: weaponAttachments, attachmentsKey: "w", x: 0, y: 0, z: 0, flipX });
  return pushes.find(p => p.frame === fakeFrame);
};
/** 부위 sprite의 한 점(frame 안 좌표)이 화면에 놓이는 위치: pivot 기준 상대 좌표에 2×2 행렬을 곱한다 */
const corner = (p, fx, fy) => {
  const [a, b, c, d] = p.matrix;
  const u = fx - fakeFrame.origin[0], v = fy - fakeFrame.origin[1];
  return [p.x + a * u + c * v, p.y + b * u + d * v];
};
for (const name of ["stand1", "walk1", "swingO1", "swingO2", "swingT1", "stabO1", "stabT1", "shoot1", "alert"]) {
  const clip = clips.get(name);
  assert.ok(clip, `클립 ${name}이 없다`);
  for (const t of [0, clip.duration * 0.3, clip.duration * 0.55, clip.duration * 0.8]) {
    const left = m.evaluatePose(rig, clip, t, false);
    const right = m.evaluatePose(rig, clip, t, true);
    for (const b of ["handFront", "weapon", "head", "legFront"]) {
      const o = bone(b) * S;
      assert.ok(near(right[o + 4], -left[o + 4]) && near(right[o + 5], left[o + 5]),
        `${name} t=${t}: 반전 시 ${b} 위치가 몸 기준 대칭이 아니다 (${left[o + 4].toFixed(2)},${left[o + 5].toFixed(2)}) ↔ (${right[o + 4].toFixed(2)},${right[o + 5].toFixed(2)})`);
      checks += 1;
    }
    // 무기 sprite의 날 끝(frame 맨 위 가운데)과 손잡이가 화면에서 x 대칭이어야 한다(행렬까지 반전되었는지)
    const l = drawn(clip, t, false), r = drawn(clip, t, true);
    for (const [fx, fy] of [[7, 0], [7, 34], [0, 43]]) {
      const [lx, ly] = corner(l, fx, fy);
      const [rx, ry] = corner(r, fx, fy);
      assert.ok(near(rx, -lx, 1e-4) && near(ry, ly, 1e-4),
        `${name} t=${t}: 반전 시 무기 sprite 점 (${fx},${fy})이 대칭이 아니다 (${lx.toFixed(2)},${ly.toFixed(2)}) ↔ (${rx.toFixed(2)},${ry.toFixed(2)})`);
      checks += 1;
    }
  }
}

// ---- (b) 모자 헤어 가림 ----
const items = index.items;
const face = { eyes: "open", mouth: "default" };
const look = equips => ({ gender: "male", skin: "1", face: "1", hair: "4", equips });
const slots = equips => m.slotFrameNames(look(equips), m.resolveEquips(equips, items), face, rules);
const bare = slots([1040002]);
assert.ok(bare.has("hairFront") && bare.has("hairBack"), "모자가 없는데 헤어 slot이 빠졌다");
const capped = slots([1040002, 1002067]);
assert.ok(capped.has("cap"), "모자(1002067) slot이 없다");
assert.ok(!capped.has("hairFront"), "모자를 쓰면 hairFront를 숨겨야 한다");
assert.ok(capped.has("hairBack"), "모자(앞·위 가림)는 hairBack을 남겨야 한다");
const hooded = slots(["equip/cap/sample-hood"]);
assert.ok(!hooded.has("hairFront") && !hooded.has("hairBack"), "후드는 hairFront·hairBack을 모두 숨겨야 한다");
const poe = m.slotFrameNames({ gender: "male", skin: "poe1", face: "poe1", hair: "poe1", equips: [] },
  m.resolveEquips(["equip/coat/poe1", "weapon/oneHandedSword/poe1"], items), face, rules, { hideWeapon: true });
assert.ok(!poe.has("weapon") && poe.get("coat") === "equip/coat/poe1/torso", "사다리·로프 무기 숨김 또는 Poe 상의 연결이 틀렸다");
checks += 6;

// ---- 정보: stand1 자세 부위 경계(visualBounds 제안 근거) ----
const atlasFrames = {};
for (const rel of Object.values(index.atlases)) Object.assign(atlasFrames, (await readJson(rel)).frames);
const bounds = (lk, equips) => {
  const names = m.slotFrameNames(lk, m.resolveEquips(equips, items), face, rules);
  const attachments = {};
  for (const [slot, name] of names) {
    const set = index.sets[name] ?? index.sets[name.replace("/female/", "/male/")];
    const f = set && atlasFrames[set.frame];
    if (f) attachments[slot] = { frame: { texture: {}, u0: 0, v0: 0, u1: 1, v1: 1, width: f.w, height: f.h, origin: f.origin } };
  }
  const pushes = [];
  const renderer = new m.RigRenderer();
  renderer.beginFrame();
  renderer.draw({ push: s => pushes.push({ x: s.x, y: s.y, matrix: [...s.matrix], frame: s.frame }) }, { rig, clip: clips.get("stand1"), timeMs: 0, attachments, x: 0, y: 0, z: 0 });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pushes) {
    const [a, b, c, d] = p.matrix;
    for (const [fx, fy] of [[0, 0], [p.frame.width, 0], [0, p.frame.height], [p.frame.width, p.frame.height]]) {
      const u = fx - p.frame.origin[0], v = fy - p.frame.origin[1];
      const x = p.x + a * u + c * v, y = p.y + b * u + d * v;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  return `x ${minX.toFixed(1)}~${maxX.toFixed(1)}, y ${minY.toFixed(1)}~${maxY.toFixed(1)} (폭 ${(maxX - minX).toFixed(1)}, 높이 ${(-minY).toFixed(1)} 위·${maxY.toFixed(1)} 아래, frame 여백 포함)`;
};
console.log(`정보: stand1 frame 경계 procart(헤어1·초기 장비, 무기 없음) ${bounds({ gender: "male", skin: "1", face: "1", hair: "1" }, [1040002, 1060002, 1072001])}`);
console.log(`정보: stand1 frame 경계 Poe A(무기 없음) ${bounds({ gender: "male", skin: "poe1", face: "poe1", hair: "poe1" }, ["equip/coat/poe1", "equip/pants/poe1", "equip/shoes/poe1"])}`);
console.log(`정보: stand1 frame 경계 Poe B(긴 헤어, 무기 없음) ${bounds({ gender: "male", skin: "poe1", face: "poe2", hair: "poe2" }, ["equip/coat/poe1", "equip/pants/poe1", "equip/shoes/poe1"])}`);
console.log(`verify-rig-pose: 통과 (검사 ${checks}개, 리그 root 크기 ${rig.bones[0].scaleX})`);
